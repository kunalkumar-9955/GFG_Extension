// =============================================================================
// GFGHub – Submission Detector v3 (Classic Script)
//
// Detection flow:
//   1. Submit click → capture code snapshot (bridge cache is already warm)
//   2. PRIMARY:  MAIN-world bridge intercepts fetch/XHR → GFGHUB_VERDICT
//               → arrives via GFGAdapter._networkResultCallbacks
//   3. FALLBACK: Active DOM polling every 500ms looking for verdict UI elements
//   4. FALLBACK: MutationObserver watches DOM for verdict text changes
//   5. Dedup via fingerprint set prevents double-sync
// =============================================================================

(function () {
  const logger = window.__GFGHub_Logger
    ? new window.__GFGHub_Logger('SubmissionDetector')
    : console;

  let GFGAdapter    = null;
  let CodeExtractor = null;

  // ─── State ────────────────────────────────────────────────────────────────────

  const _syncedFingerprints       = new Set();
  let   _currentPendingSubmission  = null;
  let   _observer                  = null;
  let   _debounceTimer             = null;
  let   _safetyTimer               = null;
  let   _domPollTimer              = null;

  // Verdicts that arrive BEFORE onSubmitClicked() stores the pending snapshot.
  // Drained immediately when the pending submission is set.
  let   _verdictQueue              = null; // 'accepted' | 'failed' | null

  const DEBOUNCE_MS      = 400;
  const SAFETY_MS        = 90000;   // 90s total before giving up
  const DOM_POLL_MS      = 500;     // check DOM every 500ms
  const DOM_POLL_MAX_MS  = 60000;   // stop DOM polling after 60s

  // ─── Init ─────────────────────────────────────────────────────────────────────

  function init() {
    GFGAdapter    = window.__GFGHub_GFGAdapter;
    CodeExtractor = window.__GFGHub_CodeExtractor;
    if (!GFGAdapter || !CodeExtractor) {
      logger.error && logger.error('Critical dependencies missing – check load order');
      return false;
    }
    return true;
  }

  // ─── Public API ───────────────────────────────────────────────────────────────

  const SubmissionDetector = {

    /**
     * Start monitoring. Install network callback + MutationObserver + DOM poller.
     * Call once per page load (or after SPA navigation).
     */
    start() {
      if (!init()) return;
      this.stop();

      // ── PRIMARY: Network verdict via MAIN-world bridge ─────────────────────
      // The bridge's fetch/XHR patches fire in the MAIN world and post
      // GFGHUB_VERDICT → gfg-adapter listens → calls _networkResultCallbacks.
      GFGAdapter.installNetworkInterceptor(function (verdict) {
        logger.info && logger.info('Network verdict callback fired', { verdict });

        if (verdict === 'accepted') {
          if (_currentPendingSubmission) {
            // Normal path — pending submission is already set
            logger.info && logger.info('Accepted verdict matched with pending submission');
            handleAcceptedResult('network-bridge');
          } else {
            // Race: verdict arrived before onSubmitClicked() stored pending
            logger.warn && logger.warn(
              'Accepted verdict arrived before pending submission was set – queuing'
            );
            _verdictQueue = 'accepted';
          }
        } else if (verdict === 'failed') {
          logger.info && logger.info('Network: non-accepted verdict', { verdict });
          // Clear the queue if it had a wrong earlier value
          _verdictQueue = null;
          // Give DOM 3s to show the result before clearing pending state
          setTimeout(function () {
            if (_currentPendingSubmission) {
              logger.info && logger.info('Network failed confirmed – clearing pending');
              resetPending();
            }
          }, 3000);
        }
      });

      // ── FALLBACK: MutationObserver (DOM changes) ───────────────────────────
      startMutationObserver();

      logger.info && logger.info('SubmissionDetector started (network-bridge + DOM observer + DOM poller)');
    },

    stop() {
      if (_observer) { _observer.disconnect(); _observer = null; }
      clearTimeout(_debounceTimer);
      clearTimeout(_safetyTimer);
      clearTimeout(_domPollTimer);
      logger.debug && logger.debug('SubmissionDetector stopped');
    },

    /**
     * Called from content-script.js SYNCHRONOUSLY at submit click time.
     * Bridge cache is warm from proactive poll — captureSnapshot() returns immediately.
     */
    onSubmitClicked() {
      if (!init()) return null;

      logger.info && logger.info('onSubmitClicked: capturing snapshot synchronously');
      GFGAdapter.clearNetworkResult();
      _verdictQueue = null; // clear any stale queued verdict from previous submit

      const snapshot = CodeExtractor.captureSnapshot();
      if (!snapshot) {
        logger.warn && logger.warn('Snapshot capture returned null – bridge cache may be cold');
        return null;
      }

      const fingerprint  = CodeExtractor.generateFingerprint(
        snapshot.problemUrl, snapshot.language, snapshot.code);
      const submissionId = CodeExtractor.generateSubmissionId(fingerprint);

      _currentPendingSubmission = {
        ...snapshot,
        fingerprint,
        submissionId,
        status:      'pending',
        submittedAt: new Date().toISOString(),
      };

      CodeExtractor.storeSnapshot(submissionId, _currentPendingSubmission);

      logger.info && logger.info('✅ Pending submission stored', {
        title:       snapshot.problemTitle,
        language:    snapshot.language,
        fingerprint,
        codeLength:  snapshot.code.length,
      });

      // ── Drain verdict queue ────────────────────────────────────────────────
      // If a verdict arrived before this call (race condition), process it now.
      if (_verdictQueue === 'accepted') {
        logger.info && logger.info('Draining queued accepted verdict → triggering sync');
        _verdictQueue = null;
        // Defer by one tick so pending is fully set before handler reads it
        setTimeout(function () { handleAcceptedResult('network-bridge-queued'); }, 0);
      } else if (_verdictQueue === 'failed') {
        logger.info && logger.info('Draining queued failed verdict → clearing pending');
        _verdictQueue = null;
        setTimeout(function () { resetPending(); }, 3000);
      } else {
        // Start DOM poller + safety timeout
        startDOMPoller();
        clearTimeout(_safetyTimer);
        _safetyTimer = setTimeout(function () {
          if (_currentPendingSubmission) {
            logger.warn && logger.warn('Safety timeout (90s) – no verdict received, resetting');
            resetPending();
          }
        }, SAFETY_MS);
      }

      return _currentPendingSubmission;
    },

    /**
     * Update the code in the pending submission.
     * Called by content-script.js if the bridge returns better code after submit.
     */
    updatePendingCode(newCode) {
      if (!_currentPendingSubmission) return;
      if (!newCode || newCode.trim().length === 0) return;
      logger.info && logger.info('Pending submission code updated via bridge refresh', {
        oldLength: _currentPendingSubmission.code.length,
        newLength: newCode.length,
      });
      _currentPendingSubmission.code = newCode;
      // Recalculate fingerprint with new code
      _currentPendingSubmission.fingerprint = CodeExtractor.generateFingerprint(
        _currentPendingSubmission.problemUrl,
        _currentPendingSubmission.language,
        newCode
      );
    },

    reset() { resetPending(); },

    isSynced(fp) { return _syncedFingerprints.has(fp); },

    checkCurrentState() {
      if (!_currentPendingSubmission || !GFGAdapter) return;
      const state = GFGAdapter.detectSubmissionState();
      logger.debug && logger.debug('Manual state check', { state });
      if (state === 'accepted') handleAcceptedResult('manual-check');
      else if (state === 'failed') resetPending();
    },
  };

  // ─── DOM Poller ───────────────────────────────────────────────────────────────
  // Active polling every 500ms — catches verdicts that appear without DOM mutations
  // or arrive before the MutationObserver is observing.

  function startDOMPoller() {
    clearTimeout(_domPollTimer);
    const startedAt = Date.now();

    function poll() {
      if (!_currentPendingSubmission) return; // resolved already
      if (Date.now() - startedAt > DOM_POLL_MAX_MS) {
        logger.debug && logger.debug('DOM poller stopped (60s limit reached)');
        return;
      }

      const verdict = scanDOMForVerdict();

      if (verdict === 'accepted') {
        handleAcceptedResult('dom-poll');
        return;
      }

      // IMPORTANT: Do NOT clear pending on DOM 'failed' or 'unknown'.
      // DOM state is unreliable mid-render (loading spinners, error flashes).
      // Only network-confirmed non-accepted verdicts (from the bridge callback)
      // are authoritative enough to clear pending state.
      // The DOM poller is only here to DETECT 'accepted'.

      // 'failed', 'pending', 'unknown' — keep polling
      _domPollTimer = setTimeout(poll, DOM_POLL_MS);
    }

    // Start polling 1.5s after submit (give GFG time to show result)
    _domPollTimer = setTimeout(poll, 1500);
  }

  // ─── MutationObserver ─────────────────────────────────────────────────────────

  function startMutationObserver() {
    if (!GFGAdapter) return;
    const target = GFGAdapter.getObservationTarget();
    if (!target) {
      logger.warn && logger.warn('No observation target for MutationObserver');
      return;
    }

    _observer = new MutationObserver(function () {
      if (!_currentPendingSubmission) return;
      clearTimeout(_debounceTimer);
      _debounceTimer = setTimeout(handleDOMMutation, DEBOUNCE_MS);
    });

    _observer.observe(target, {
      childList:       true,
      subtree:         true,
      characterData:   true,
      attributes:      true,
      attributeFilter: ['class', 'style', 'data-result', 'data-status', 'aria-label'],
    });
  }

  function handleDOMMutation() {
    if (!_currentPendingSubmission || !GFGAdapter) return;
    const verdict = scanDOMForVerdict();
    logger.debug && logger.debug('DOM mutation → verdict scan', { verdict });
    // Only act on accepted — never clear pending from DOM-only 'failed'
    if (verdict === 'accepted') handleAcceptedResult('dom-mutation');
    // 'failed', 'pending', 'unknown' → preserve pending, keep waiting
    else {
      logger.debug && logger.debug('DOM mutation: pending submission preserved', { verdict });
    }
  }

  // ─── DOM Verdict Scanner ──────────────────────────────────────────────────────
  // Actively looks for GFG's current verdict UI elements.

  function scanDOMForVerdict() {
    // ── Check GFGAdapter's cached network result first ─────────────────────
    if (GFGAdapter && GFGAdapter.detectSubmissionState) {
      const cached = GFGAdapter.detectSubmissionState();
      if (cached === 'accepted' || cached === 'failed') return cached;
    }

    // ── GFG-specific selectors (2024/2025 UI) ─────────────────────────────
    // These cover the result modal, verdict badge, and status text GFG renders
    const gfgResultSelectors = [
      // Result modal / popup
      '[class*="Result"]',
      '[class*="result"]',
      '[class*="Verdict"]',
      '[class*="verdict"]',
      // Submission status badge
      '[class*="status"]',
      '[class*="Status"]',
      // Toast notifications
      '[class*="toast"]',
      '[class*="Toast"]',
      '[class*="notification"]',
      // Generic modal / dialog
      '[role="dialog"]',
      '[role="alert"]',
      '[role="status"]',
      // Score / points section
      '[class*="score"]',
      '[class*="Score"]',
      '[class*="point"]',
    ];

    const SUCCESS_STRINGS = [
      'accepted', 'problem solved successfully', 'correct answer',
      'congratulations', 'all test cases passed', 'score: 100',
      'correct', 'passed',
    ];
    const FAILURE_STRINGS = [
      'wrong answer', 'compilation error', 'runtime error',
      'time limit exceeded', 'memory limit exceeded', 'presentation error',
      'segmentation fault', 'output limit exceeded',
      'tle', 'mle', 'wa', 'ce', 're',
    ];

    for (const sel of gfgResultSelectors) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (!isElementVisible(el)) continue;
          const text = (el.textContent || '').toLowerCase().trim();
          if (!text || text.length < 2) continue;

          if (SUCCESS_STRINGS.some(s => text.includes(s))) {
            logger.info && logger.info('DOM verdict: ACCEPTED', { selector: sel, text: text.slice(0, 80) });
            return 'accepted';
          }
          if (FAILURE_STRINGS.some(s => text.includes(s))) {
            logger.info && logger.info('DOM verdict: FAILED', { selector: sel, text: text.slice(0, 80) });
            return 'failed';
          }
        }
      } catch (_) {}
    }

    // ── Check for loading/judging spinner (still pending) ─────────────────
    const spinnerSelectors = [
      '[class*="loading"]', '[class*="spinner"]', '[class*="loader"]',
      '[class*="judging"]', '[class*="Judging"]', '[class*="running"]',
    ];
    for (const sel of spinnerSelectors) {
      try {
        const el = document.querySelector(sel);
        if (el && isElementVisible(el)) return 'pending';
      } catch (_) {}
    }

    return 'unknown';
  }

  // ─── Accept Handler ───────────────────────────────────────────────────────────

  function handleAcceptedResult(source) {
    if (!_currentPendingSubmission) {
      logger.warn && logger.warn(
        'handleAcceptedResult called but no pending submission',
        { source, verdictQueue: _verdictQueue }
      );
      return;
    }

    const submission = _currentPendingSubmission;
    clearTimeout(_safetyTimer);
    clearTimeout(_domPollTimer);
    resetPending(); // Clear BEFORE async dispatch (prevents double-trigger)

    if (_syncedFingerprints.has(submission.fingerprint)) {
      logger.info && logger.info('Already synced – skipping duplicate', { fp: submission.fingerprint });
      return;
    }
    _syncedFingerprints.add(submission.fingerprint);

    logger.info && logger.info('✅ Accepted verdict matched with pending submission – triggering GitHub sync', {
      source,
      title:       submission.problemTitle,
      language:    submission.language,
      codeLength:  submission.code.length,
    });

    dispatchToBackground(submission);
  }

  // ─── Background Dispatch ───────────────────────────────────────────────────────

  function dispatchToBackground(submission) {
    const payload = {
      problemTitle: submission.problemTitle,
      problemUrl:   submission.problemUrl,
      code:         submission.code,
      language:     submission.language,
      difficulty:   submission.difficulty,
      description:  submission.description,
      submissionId: submission.submissionId,
      solvedAt:     new Date().toISOString(),
    };

    logger.info && logger.info('Sending SUBMISSION_ACCEPTED to background', {
      title:    payload.problemTitle,
      language: payload.language,
    });

    showSyncIndicator('syncing');

    chrome.runtime.sendMessage(
      { type: 'SUBMISSION_ACCEPTED', data: payload },
      function (response) {
        if (chrome.runtime.lastError) {
          logger.error && logger.error('sendMessage failed', chrome.runtime.lastError.message);
          showSyncIndicator('error');
          return;
        }
        if (response && response.success) {
          const data = response.data || {};
          if (data.skipped) {
            logger.info && logger.info('Sync skipped (duplicate)', { reason: data.reason });
            showSyncIndicator('skipped');
          } else {
            logger.info && logger.info('✅ Synced to GitHub successfully!');
            showSyncIndicator('success');
          }
        } else {
          logger.error && logger.error('Background rejected sync', response && response.error);
          showSyncIndicator('error');
        }
      }
    );
  }

  // ─── In-page Sync Indicator ───────────────────────────────────────────────────

  function showSyncIndicator(status) {
    const existing = document.getElementById('gfghub-sync-indicator');
    if (existing) existing.remove();

    const cfg = {
      syncing: { bg: '#1a3a2a', border: '#2f8d46', text: '🔄 GFGHub: Syncing to GitHub…',       color: '#5af07c' },
      success: { bg: '#1a3a2a', border: '#3fb950', text: '✅ GFGHub: Synced to GitHub!',         color: '#3fb950' },
      error:   { bg: '#3a1a1a', border: '#f85149', text: '❌ GFGHub: Sync failed. Check extension.', color: '#f85149' },
      skipped: { bg: '#1a2a3a', border: '#58a6ff', text: 'ℹ️ GFGHub: Already synced (duplicate).', color: '#58a6ff' },
    };
    const c = cfg[status] || cfg.syncing;

    const el = document.createElement('div');
    el.id = 'gfghub-sync-indicator';
    el.style.cssText = `
      position: fixed;
      top: 16px; right: 16px;
      z-index: 999999;
      padding: 10px 18px;
      background: ${c.bg};
      border: 1.5px solid ${c.border};
      border-radius: 8px;
      color: ${c.color};
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px; font-weight: 600;
      box-shadow: 0 4px 20px rgba(0,0,0,0.5);
      pointer-events: none;
      transition: opacity 0.3s;
    `;
    el.textContent = c.text;
    document.body.appendChild(el);

    setTimeout(function () {
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 350);
    }, 4500);
  }

  // ─── Utilities ────────────────────────────────────────────────────────────────

  function resetPending() {
    _currentPendingSubmission = null;
    clearTimeout(_safetyTimer);
    clearTimeout(_domPollTimer);
    if (GFGAdapter) GFGAdapter.clearNetworkResult();
  }

  function isElementVisible(el) {
    if (!el) return false;
    const s = window.getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  // ─── Expose ───────────────────────────────────────────────────────────────────

  window.__GFGHub_SubmissionDetector = SubmissionDetector;
  window.__GFGHub_showSyncIndicator  = showSyncIndicator;

})();
