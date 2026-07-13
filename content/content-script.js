// =============================================================================
// GFGHub – Content Script Entry Point (Classic Script)
// This is the last script loaded by manifest → orchestrates everything
// =============================================================================

(function () {
  const logger = window.__GFGHub_Logger ? new window.__GFGHub_Logger('ContentScript') : console;
  const GFGAdapter         = window.__GFGHub_GFGAdapter;
  const SubmissionDetector = window.__GFGHub_SubmissionDetector;

  if (!GFGAdapter || !SubmissionDetector) {
    console.error('[GFGHub] Critical dependencies not loaded. Extension will not work on this page.');
    return;
  }

  logger.info && logger.info('GFGHub content script loaded', { url: window.location.href });

  // ── Guard: Only run on supported problem pages ─────────────────────────────
  if (!GFGAdapter.isSupportedProblemPage()) {
    logger.debug && logger.debug('Not a supported problem page – inactive');
    return;
  }

  logger.info && logger.info('Supported GFG problem page detected – initializing');

  // ── Install MAIN-world bridge immediately ──────────────────────────────────
  // The bridge gives us access to Monaco/Ace/CM JS instances that are invisible
  // from the content script's isolated world.
  GFGAdapter.installMainWorldBridge();

  setup();

  // ─── Setup ─────────────────────────────────────────────────────────────────

  function setup() {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', attachToPage);
    } else {
      attachToPage();
    }
    listenForNavigation();
  }

  function attachToPage() {
    // Wait for React/Next.js to render the editor (usually 1-2s)
    setTimeout(function () {
      attachSubmitListener();
      SubmissionDetector.start();

      // Do an initial code extraction check so bridge cache is warm
      GFGAdapter.requestCodeFromBridge().then(function (code) {
        if (code) {
          logger.info && logger.info('GFGHub is active ✅ – bridge warmed up', { codeLength: code.length });
        } else {
          // Bridge returned nothing – log what DOM strategies can see
          const domCode = GFGAdapter.getCurrentCode();
          if (domCode) {
            logger.info && logger.info('GFGHub is active ✅ – DOM fallback available', { codeLength: domCode.length });
          } else {
            logger.warn && logger.warn('GFGHub is active – editor not yet detected (will retry on submit)');
          }
        }
      });

      // Notify popup/background (best-effort)
      chrome.runtime.sendMessage({
        type: 'PING',
        data: {
          onProblemPage: true,
          problemTitle: GFGAdapter.getProblemTitle(),
        },
      }, function () {
        if (chrome.runtime.lastError) { /* expected if popup not open */ }
      });
    }, 1500);
  }

  // ── Submit Button ──────────────────────────────────────────────────────────

  function attachSubmitListener() {
    const btn = GFGAdapter.findSubmitButton();
    if (btn) {
      btn.addEventListener('click', handleSubmitClick, { capture: true });
      logger.info && logger.info('Submit button listener attached');
    } else {
      logger.warn && logger.warn('Submit button not found – watching for it');
      waitForSubmitButton();
    }
  }

  /**
   * On submit click:
   *
   * CRITICAL ORDERING — must happen synchronously at click time:
   *   1. Call onSubmitClicked() NOW to store _currentPendingSubmission.
   *      Bridge cache is already warm from the proactive poller, so
   *      getCurrentCode() returns immediately without waiting.
   *
   *   2. Non-blocking: request a fresh bridge snapshot in the background.
   *      If it returns better code (longer / more accurate), update the
   *      pending submission via updatePendingCode().
   *
   * WHY this order matters:
   *   GFG's submission API can respond in < 200ms (especially on fast networks).
   *   If we awaited the bridge first (old approach), the verdict arrived before
   *   _currentPendingSubmission was set → "no pending submission" warning.
   */
  function handleSubmitClick() {
    logger.info && logger.info('Submit clicked – storing pending submission synchronously');

    // ── Step 1: Store pending immediately (synchronous) ──────────────────────
    const pending = SubmissionDetector.onSubmitClicked();

    if (pending) {
      logger.info && logger.info('Pending submission stored', {
        title:      pending.problemTitle,
        language:   pending.language,
        codeLength: pending.code.length,
      });
    } else {
      // Bridge cache was cold and DOM also failed — try bridge then retry
      logger.warn && logger.warn('Snapshot null at click time – will retry after bridge responds');
    }

    // ── Step 2: Non-blocking bridge refresh ───────────────────────────────────
    // If cache was already hot this resolves instantly (no network round-trip).
    // If it returns code that differs from what we captured, update the pending.
    GFGAdapter.requestCodeFromBridge().then(function (bridgeCode) {
      if (!bridgeCode) return;

      if (!pending) {
        // Initial capture failed — retry now that bridge has responded
        logger.info && logger.info('Bridge responded – retrying snapshot', { codeLength: bridgeCode.length });
        SubmissionDetector.onSubmitClicked();
        return;
      }

      if (bridgeCode.length > pending.code.length) {
        // Bridge gave us more complete code (e.g. virtualised lines were missing)
        logger.info && logger.info('Bridge refresh: updating pending code', {
          old: pending.code.length,
          new: bridgeCode.length,
        });
        SubmissionDetector.updatePendingCode(bridgeCode);
      }
    });
  }


  function waitForSubmitButton() {
    const obs = new MutationObserver(function () {
      const btn = GFGAdapter.findSubmitButton();
      if (btn) {
        obs.disconnect();
        btn.addEventListener('click', handleSubmitClick, { capture: true });
        logger.info && logger.info('Submit button found (late) – listener attached');
      }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(function () { obs.disconnect(); }, 30000);
  }

  // ── SPA Navigation ─────────────────────────────────────────────────────────

  function listenForNavigation() {
    let lastUrl = window.location.href;
    const navObs = new MutationObserver(function () {
      const currentUrl = window.location.href;
      if (currentUrl !== lastUrl) {
        lastUrl = currentUrl;
        logger.info && logger.info('Navigation detected', { newUrl: currentUrl });
        SubmissionDetector.stop();
        SubmissionDetector.reset();
        if (GFGAdapter.isSupportedProblemPage()) {
          setTimeout(function () {
            GFGAdapter.installMainWorldBridge(); // re-warm after SPA nav
            attachSubmitListener();
            SubmissionDetector.start();
          }, 2000);
        }
      }
    });
    navObs.observe(document.body, { childList: true, subtree: false });
  }

  // ── Message Listener ───────────────────────────────────────────────────────

  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || !message.type) return false;

    if (message.type === 'GET_SYNC_STATUS') {
      sendResponse({
        success: true,
        data: {
          onProblemPage: GFGAdapter.isSupportedProblemPage(),
          problemTitle:  GFGAdapter.getProblemTitle(),
          problemUrl:    GFGAdapter.getProblemUrl(),
          language:      GFGAdapter.getSelectedLanguage(),
          difficulty:    GFGAdapter.getDifficulty(),
        },
      });
      return true;
    }

    return false;
  });

})();
