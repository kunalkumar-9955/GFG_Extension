// =============================================================================
// GFGHub – GFG Adapter v2 (Classic Script – Production Quality)
//
// STRATEGY (Multiple Layers):
//   Layer 1: Network interception (XHR/fetch) – most reliable for verdict
//   Layer 2: URL pattern + document title for problem detection
//   Layer 3: CodeMirror/Monaco/Ace APIs for code extraction
//   Layer 4: MutationObserver on DOM for verdict text as fallback
//   Layer 5: Button text matching for submit button
//
// IMPORTANT: GFG uses Next.js with hashed CSS module class names that CHANGE
// on every build. We NEVER rely on exact hashed class names as primary selectors.
// We use data attributes, aria labels, semantic roles, and text content instead.
// =============================================================================

(function () {

  // ─── Stable Selectors (not hashed by CSS modules) ──────────────────────────
  // Only use selectors that are stable across GFG deployments

  const STABLE_SELECTORS = {
    // Title: GFG consistently uses h1 as the problem title
    // The class names are hashed but the tag + position is stable
    problemTitle: [
      'h1',                          // Most stable – only one h1 on problem pages
      '[class*="title"] h1',
      '[class*="header"] h1',
      '.problem_heading',             // Sometimes used on older pages
    ],

    // Difficulty: Look for text that matches Easy/Medium/Hard in common containers
    difficulty: [
      '[class*="difficulty"]',
      '[class*="Difficulty"]',
      '[class*="level"]',
      '[class*="Level"]',
      '[class*="tag"]',               // Difficulty shown as a tag/chip
      '[title="Easy"]',
      '[title="Medium"]',
      '[title="Hard"]',
    ],

    // Submit button: Text-based detection is most reliable
    // We look for button elements containing submit-related text
    submitButton: [
      'button[data-testid="submit-btn"]',
      'button[aria-label*="submit" i]',
      'button[aria-label*="Submit" i]',
      '[class*="submit_btn"]',
      '[class*="submitBtn"]',
      '[class*="submit-btn"]',
      'button[class*="green"]',       // GFG's primary CTA is green
    ],

    // Code editor: These are from CodeMirror and are globally stable
    // CodeMirror uses consistent internal class names
    codeEditorCM6: '.cm-content[contenteditable="true"]',
    codeEditorCM5: '.CodeMirror-code',
    codeEditorCM5Root: '.CodeMirror',

    // Language selector
    languageSelector: [
      'select[name="language"]',
      '[class*="language"] select',
      '[class*="Language"] select',
      '[aria-label*="language" i] select',
      '[aria-label*="Language" i] select',
      'select[id*="lang"]',
      'select[class*="lang"]',
    ],

    // Problem description area
    description: [
      '[class*="problem-statement"]',
      '[class*="problems_problem_content"]',
      '[class*="content"] [class*="problem"]',
      '[class*="statement"]',
      '[class*="description"]',
      'article',
      'main .content',
    ],
  };

  // ─── Success / Failure Signal Patterns ──────────────────────────────────────

  const SUCCESS_TEXT_PATTERNS = [
    /\baccepted\b/i,
    /\bcorrect\b/i,
    /problem\s+solved\s+successfully/i,
    /congratulations/i,
    /all\s+test\s+cases\s+passed/i,
    /\d+\/\d+\s+test\s+cases\s+passed/i,   // "10/10 test cases passed"
    /score[:\s]+100/i,
  ];

  const FAILURE_TEXT_PATTERNS = [
    /wrong\s+answer/i,
    /compilation\s+error/i,
    /runtime\s+error/i,
    /time\s+limit\s+exceeded/i,
    /memory\s+limit\s+exceeded/i,
    /presentation\s+error/i,
    /segmentation\s+fault/i,
    /output\s+limit\s+exceeded/i,
    /\btle\b/,
    /\bmle\b/,
    /\bwa\b/,
    /\bce\b/,
    /\bre\b/,
  ];

  // ─── Network API Patterns (GFG submission endpoints) ──────────────────────────
  // These API endpoints have been observed from network inspection
  const SUBMIT_API_PATTERNS = [
    /\/api\/.*submit/i,
    /\/problems\/.*\/submit/i,
    /submitproblem/i,
    /submit_problem/i,
    /\/submit$/i,
    /geeksforgeeks\.org.*\/submit/i,
  ];

  const RESULT_API_PATTERNS = [
    /\/api\/.*result/i,
    /\/api\/.*verdict/i,
    /\/problems\/.*\/result/i,
    /judgeresult/i,
    /check_result/i,
    /getresult/i,
    /\/result$/i,
    /submissionresult/i,
  ];

  // ─── State ───────────────────────────────────────────────────────────────────

  let _networkInterceptInstalled = false;
  let _lastNetworkResult = null;   // Latest verdict from network
  let _networkResultCallbacks = [];

  // ─── MAIN-world bridge state ─────────────────────────────────────────────────
  // The MAIN-world bridge (main-world-bridge.js) is loaded by Chrome directly
  // via the "world": "MAIN" content_scripts entry in manifest.json.
  // NO script-tag injection is needed. We only keep a postMessage listener here.

  let _cachedCodeFromBridge = null;  // Last code received from MAIN world
  let _pendingBridgeResolvers = [];  // Promise resolvers waiting for a bridge reply
  let _bridgeRequestCounter = 0;
  let _bridgeListenerInstalled = false; // Listener installed at most once

  // ─── GFG Adapter Public API ──────────────────────────────────────────────────

  const GFGAdapter = {

    // ── Page Detection ──────────────────────────────────────────────────────

    /**
     * Returns true if this is a supported GFG problem page.
     */
    isSupportedProblemPage() {
      const url = window.location.href;

      // Primary: URL pattern check (most reliable)
      const isGFGProblemUrl = (
        /geeksforgeeks\.org\/problems\/[^/]+/i.test(url) ||
        /practice\.geeksforgeeks\.org\/problems\/[^/]+/i.test(url)
      );

      if (!isGFGProblemUrl) return false;

      // Secondary: confirm we're not on a list/category page
      const pathParts = window.location.pathname.split('/').filter(Boolean);
      // /problems/<slug>/1 or /problems/<slug>/ — must have at least 2 parts
      if (pathParts.length < 2) return false;

      return true;
    },

    // ── Problem Metadata ────────────────────────────────────────────────────

    getProblemTitle() {
      // Strategy 1: Find the main h1
      const h1s = document.querySelectorAll('h1');
      for (const h1 of h1s) {
        const text = h1.textContent?.trim();
        if (text && text.length > 2 && text.length < 200) {
          // Exclude "GeeksforGeeks" header h1 if present
          if (!text.toLowerCase().includes('geeksforgeeks') &&
              !text.toLowerCase().includes('practice')) {
            return text;
          }
        }
      }

      // Strategy 2: Document title parsing
      const title = document.title;
      if (title) {
        // GFG title format: "Problem Name - GeeksforGeeks"
        const parts = title.split(/[-|–]/);
        if (parts.length > 0) {
          const candidate = parts[0].trim();
          if (candidate && candidate.length > 2 && !candidate.toLowerCase().includes('geeks')) {
            return candidate;
          }
        }
      }

      // Strategy 3: URL slug
      return extractTitleFromUrl();
    },

    getProblemUrl() {
      const url = new URL(window.location.href);
      // Clean URL: keep origin + path, drop query params and hash
      return `${url.origin}${url.pathname}`.replace(/\/$/, '');
    },

    getDifficulty() {
      // Strategy 1: Look for known difficulty text in visible elements
      const allText = ['Easy', 'Medium', 'Hard', 'School', 'Basic'];
      for (const text of allText) {
        const els = findElementsByText(text, ['span', 'div', 'p', 'a', 'button', 'label']);
        for (const el of els) {
          const elText = el.textContent?.trim();
          if (elText === text || elText?.toLowerCase() === text.toLowerCase()) {
            return normalizeDifficulty(text);
          }
        }
      }

      // Strategy 2: Look for title/aria attributes
      const diffEl = document.querySelector('[title="Easy"], [title="Medium"], [title="Hard"]');
      if (diffEl) return normalizeDifficulty(diffEl.getAttribute('title'));

      // Strategy 3: URL sometimes contains difficulty
      const url = window.location.href;
      if (/difficulty=easy/i.test(url)) return 'Easy';
      if (/difficulty=medium/i.test(url)) return 'Medium';
      if (/difficulty=hard/i.test(url)) return 'Hard';

      return null;
    },

    getProblemDescription() {
      // Look for the problem statement container
      for (const sel of STABLE_SELECTORS.description) {
        try {
          const el = document.querySelector(sel);
          if (el) {
            const text = el.textContent?.trim();
            if (text && text.length > 20) {
              return text.length > 500 ? text.substring(0, 497) + '…' : text;
            }
          }
        } catch (_) {}
      }
      return null;
    },

    // ── Code Editor (getCurrentCode) ────────────────────────────────────────
    //
    // GFG uses Monaco Editor (as of 2024/2025). Monaco's JS instance lives in the
    // page MAIN world, which is INVISIBLE to content scripts (isolated world).
    //
    // Primary strategy:  Read _cachedCodeFromBridge (populated by the MAIN-world
    //                    bridge script injected at startup via installMainWorldBridge).
    //
    // Secondary strategy: DOM text extraction from Monaco's rendered lines.
    //                     This is less accurate but works without the bridge.
    //
    // getCurrentCode() is SYNCHRONOUS — it reads from the cache. Call
    // requestCodeFromBridge() first if you need a fresh value.

    getCurrentCode() {
      const logger = window.__GFGHub_Logger ? new window.__GFGHub_Logger('GFGAdapter') : console;

      // ── Strategy 1: MAIN-world bridge cache ─────────────────────────────────
      // Best accuracy — bridge has direct access to Monaco/Ace/CM instances
      if (_cachedCodeFromBridge && _cachedCodeFromBridge.trim().length > 0) {
        logger.info && logger.info(
          'Code extraction: bridge cache hit',
          { strategy: 'main-world-bridge', codeLength: _cachedCodeFromBridge.length }
        );
        return _cachedCodeFromBridge;
      }

      logger.info && logger.info('Code extraction: bridge cache empty, trying DOM strategies');

      // ── Strategy 2: Monaco .view-lines DOM text (isolated-world accessible) ──
      // Monaco renders each line of code as a <div class="view-line"> element.
      // We can read the text content, though special chars may differ slightly.
      const monacoContainer = document.querySelector('.monaco-editor');
      if (monacoContainer) {
        logger.info && logger.info('Code extraction: trying Monaco DOM view-lines');
        const code = extractFromMonacoDOM(monacoContainer);
        if (code && code.trim().length > 0) {
          logger.info && logger.info(
            'Code extraction: Monaco DOM succeeded',
            { strategy: 'monaco-dom-view-lines', codeLength: code.length }
          );
          return code;
        }
        logger.warn && logger.warn('Code extraction: Monaco DOM gave empty result');
      }

      // ── Strategy 3: Monaco hidden textarea ──────────────────────────────────
      // Monaco keeps a hidden textarea that stores raw text in some configurations
      if (monacoContainer) {
        logger.info && logger.info('Code extraction: trying Monaco hidden textarea');
        const ta = monacoContainer.querySelector('textarea.inputarea');
        if (ta && ta.value && ta.value.trim().length > 5) {
          logger.info && logger.info(
            'Code extraction: Monaco textarea succeeded',
            { strategy: 'monaco-textarea', codeLength: ta.value.length }
          );
          return ta.value;
        }
      }

      // ── Strategy 4: CodeMirror 6 (cm-content contenteditable) ───────────────
      logger.info && logger.info('Code extraction: trying CodeMirror 6');
      const cm6 = document.querySelector('.cm-content[contenteditable="true"]');
      if (cm6) {
        const code = extractCodeFromCM6(cm6);
        if (code && code.trim().length > 0) {
          logger.info && logger.info(
            'Code extraction: CodeMirror 6 succeeded',
            { strategy: 'codemirror6', codeLength: code.length }
          );
          return code;
        }
      }

      // ── Strategy 5: CodeMirror 5 ─────────────────────────────────────────────
      logger.info && logger.info('Code extraction: trying CodeMirror 5');
      const cm5 = document.querySelector('.CodeMirror-code');
      if (cm5) {
        const code = extractCodeFromCM5(cm5);
        if (code && code.trim().length > 0) {
          logger.info && logger.info(
            'Code extraction: CodeMirror 5 succeeded',
            { strategy: 'codemirror5', codeLength: code.length }
          );
          return code;
        }
      }

      // ── Strategy 6: Ace Editor DOM ───────────────────────────────────────────
      logger.info && logger.info('Code extraction: trying Ace Editor DOM');
      const aceCode = document.querySelector('.ace_content');
      if (aceCode) {
        const lines = aceCode.querySelectorAll('.ace_line');
        if (lines.length > 0) {
          const code = Array.from(lines).map(l => l.textContent).join('\n');
          if (code.trim().length > 0) {
            logger.info && logger.info(
              'Code extraction: Ace DOM succeeded',
              { strategy: 'ace-dom', codeLength: code.length }
            );
            return code;
          }
        }
      }

      // ── Strategy 7: Any sizable visible textarea ──────────────────────────────
      logger.info && logger.info('Code extraction: trying textarea fallback');
      const textareas = document.querySelectorAll('textarea');
      for (const ta of textareas) {
        if (ta.value && ta.value.trim().length > 5 && ta.offsetHeight > 50) {
          logger.info && logger.info(
            'Code extraction: textarea fallback succeeded',
            { strategy: 'textarea', codeLength: ta.value.length }
          );
          return ta.value;
        }
      }

      logger.warn && logger.warn('Code extraction: ALL strategies failed – returning null');
      return null;
    },

    // ── Async bridge request ─────────────────────────────────────────────────
    // Send a request to the MAIN-world bridge and return a Promise<string|null>.
    // Call this just before captureSnapshot() to populate the bridge cache.
    // The bridge is loaded by Chrome (no injection needed) so it's always ready.
    requestCodeFromBridge() {
      const logger = window.__GFGHub_Logger ? new window.__GFGHub_Logger('GFGAdapter') : console;

      // If bridge already populated the cache proactively, no round-trip needed
      if (_cachedCodeFromBridge && _cachedCodeFromBridge.trim().length > 0) {
        logger.info && logger.info(
          'requestCodeFromBridge: cache already hot',
          { codeLength: _cachedCodeFromBridge.length }
        );
        return Promise.resolve(_cachedCodeFromBridge);
      }

      return new Promise(function (resolve) {
        const reqId = ++_bridgeRequestCounter;

        // 2-second timeout — bridge should respond in < 50ms
        const timeout = setTimeout(function () {
          _pendingBridgeResolvers = _pendingBridgeResolvers.filter(r => r.id !== reqId);
          logger.warn && logger.warn('requestCodeFromBridge: timed out (2s) – will use DOM fallback');
          resolve(null);
        }, 2000);

        _pendingBridgeResolvers.push({
          id: reqId,
          resolve: function (code) {
            clearTimeout(timeout);
            resolve(code);
          },
        });

        window.postMessage({ type: 'GFGHUB_EXTRACT_CODE_REQUEST', requestId: reqId }, '*');
        logger.info && logger.info('requestCodeFromBridge: sent request', { reqId });
      });
    },

    // ── Language Detection ───────────────────────────────────────────────────

    getSelectedLanguage() {
      // Strategy 1: <select> element
      for (const sel of STABLE_SELECTORS.languageSelector) {
        try {
          const el = document.querySelector(sel);
          if (el && el.tagName === 'SELECT' && el.value) {
            const optText = el.options[el.selectedIndex]?.text;
            const lang = normalizeLanguage(optText || el.value);
            if (lang) return lang;
          }
        } catch (_) {}
      }

      // Strategy 2: Button showing selected language (dropdown trigger)
      // GFG often has a div/button showing the current language
      const langButtonCandidates = document.querySelectorAll(
        'button, [role="button"], [class*="dropdown"] > div'
      );
      const knownLangs = ['C++', 'C', 'Java', 'Python', 'Python 3', 'JavaScript', 'TypeScript', 'Go', 'Rust', 'C#', 'Ruby'];
      for (const el of langButtonCandidates) {
        const text = el.textContent?.trim();
        if (knownLangs.some(l => text === l || text?.startsWith(l + ' '))) {
          return normalizeLanguage(text);
        }
      }

      // Strategy 3: Check for CodeMirror mode (reveals language)
      const cmEl = document.querySelector(STABLE_SELECTORS.codeEditorCM5Root);
      if (cmEl?.CodeMirror) {
        try {
          const mode = cmEl.CodeMirror.getOption('mode');
          if (mode) return normalizeLanguage(typeof mode === 'string' ? mode : mode.name);
        } catch (_) {}
      }

      return null;
    },

    // ── Submit Button ────────────────────────────────────────────────────────

    findSubmitButton() {
      // Strategy 1: Specific attribute-based selectors
      for (const sel of STABLE_SELECTORS.submitButton) {
        try {
          const el = document.querySelector(sel);
          if (el && isVisible(el)) return el;
        } catch (_) {}
      }

      // Strategy 2: Text content matching (most reliable across GFG builds)
      const allButtons = document.querySelectorAll('button');
      const submitTexts = ['submit', 'run & submit', 'submit code', 'submit solution'];
      for (const btn of allButtons) {
        const text = btn.textContent?.trim().toLowerCase();
        if (submitTexts.some(t => text === t || text?.includes(t))) {
          if (isVisible(btn)) return btn;
        }
      }

      return null;
    },

    // ── MAIN-world bridge setup ───────────────────────────────────────────────
    // Installs the single postMessage listener that receives BOTH code and
    // verdict messages from the MAIN-world bridge (loaded via manifest world:MAIN).
    // Must be called once at startup from content-script.js.

    installMainWorldBridge() {
      if (_bridgeListenerInstalled) return;
      _bridgeListenerInstalled = true;

      const logger = window.__GFGHub_Logger ? new window.__GFGHub_Logger('GFGAdapter') : console;

      window.addEventListener('message', function (event) {
        if (event.source !== window) return;
        if (!event.data || !event.data.type) return;
        const { type, requestId, code, strategy, verdict, url, transport } = event.data;

        // ── Code: proactive push (bridge polled and found Monaco) ─────────────
        if (type === 'GFGHUB_CODE_AVAILABLE') {
          if (code && code.trim().length > 0) {
            _cachedCodeFromBridge = code;
            logger.info && logger.info(
              'Bridge proactive push – code cache populated',
              { strategy, codeLength: code.length }
            );
          }
          return;
        }

        // ── Code: on-demand response to requestCodeFromBridge() ─────────────
        if (type === 'GFGHUB_EXTRACT_CODE_RESULT') {
          if (code && code.trim().length > 0) {
            _cachedCodeFromBridge = code;
            logger.info && logger.info(
              'Bridge on-demand response – code cache updated',
              { strategy, codeLength: code.length }
            );
          } else {
            logger.warn && logger.warn('Bridge on-demand response – no code', { strategy });
          }
          const idx = _pendingBridgeResolvers.findIndex(r => r.id === requestId);
          if (idx !== -1) {
            _pendingBridgeResolvers[idx].resolve(code || null);
            _pendingBridgeResolvers.splice(idx, 1);
          }
          return;
        }

        // ── Verdict: MAIN-world network interceptor detected a result ─────────
        // GFG's React app calls fetch/XHR from the MAIN world — we must
        // intercept there (main-world-bridge.js) and relay here via postMessage.
        if (type === 'GFGHUB_VERDICT') {
          logger.info && logger.info(
            'Bridge verdict received',
            { verdict, transport, url: url ? url.slice(-80) : '' }
          );
          _lastNetworkResult = verdict;
          _networkResultCallbacks.forEach(cb => { try { cb(verdict); } catch (_) {} });
          return;
        }
      });

      logger.info && logger.info('Bridge postMessage listener installed (code + verdict)');
    },

    // ── Verdict Detection ────────────────────────────────────────────────────

    /**
     * Detect submission state from DOM.
     * 'accepted' | 'failed' | 'pending' | 'unknown'
     */
    detectSubmissionState() {
      // Strategy 1: Check cached network result first (most accurate)
      if (_lastNetworkResult) {
        const verdict = _lastNetworkResult;
        return verdict;
      }

      // Strategy 2: Scan DOM for verdict text
      return scanDOMForVerdict();
    },

    /**
     * Get the element to observe with MutationObserver.
     */
    getObservationTarget() {
      // Observe a stable, high-level container
      return (
        document.querySelector('main') ||
        document.querySelector('#app') ||
        document.querySelector('[class*="workspace"]') ||
        document.querySelector('[class*="editor"]') ||
        document.body
      );
    },

    // ── Network Interception (MAIN-world only) ───────────────────────────────
    //
    // IMPORTANT: Fetch/XHR patching in the isolated world does NOT intercept
    // page network calls. The actual interception is done in main-world-bridge.js
    // (MAIN world). Verdicts arrive here via the GFGHUB_VERDICT postMessage.
    //
    // installNetworkInterceptor() is now a no-op kept for API compatibility.
    // onNetworkVerdict() is the subscription API used by submission-detector.js.

    installNetworkInterceptor(onVerdict) {
      // Network interception now happens in main-world-bridge.js (MAIN world).
      // Isolated-world fetch/XHR patches are invisible to page scripts — removed.
      // Just register the callback; verdicts arrive via GFGHUB_VERDICT postMessage.
      if (onVerdict) _networkResultCallbacks.push(onVerdict);
      if (!_networkInterceptInstalled) {
        _networkInterceptInstalled = true;
        const logger = window.__GFGHub_Logger ? new window.__GFGHub_Logger('GFGAdapter') : console;
        logger.info && logger.info(
          'Network verdict subscription registered (interception in MAIN-world bridge)'
        );
      }
    },


    /** Subscribe to network-based verdicts */
    onNetworkVerdict(callback) {
      _networkResultCallbacks.push(callback);
    },

    /** Clear the last cached network result */
    clearNetworkResult() {
      _lastNetworkResult = null;
    },

    // ── Expose internals for debugging ──────────────────────────────────────
    _STABLE_SELECTORS: STABLE_SELECTORS,
    _SUCCESS_PATTERNS: SUCCESS_TEXT_PATTERNS,
    _FAILURE_PATTERNS: FAILURE_TEXT_PATTERNS,
  };

  // ─── Network Response Processing ─────────────────────────────────────────────

  function processAPIResponse(url, responseText, source) {
    if (!responseText) return;

    let data;
    try {
      data = JSON.parse(responseText);
    } catch (_) {
      // Not JSON — try text matching
      const verdict = detectVerdictFromText(responseText);
      if (verdict !== 'unknown') {
        notifyVerdict(verdict, url, source);
      }
      return;
    }

    // JSON response — search for verdict-like fields
    const verdict = detectVerdictFromObject(data);
    if (verdict !== 'unknown') {
      notifyVerdict(verdict, url, source);
    }
  }

  function detectVerdictFromObject(obj, depth = 0) {
    if (depth > 5 || !obj || typeof obj !== 'object') return 'unknown';

    // Check common verdict field names
    const verdictFields = ['verdict', 'status', 'result', 'submission_result', 'code', 'type'];
    for (const field of verdictFields) {
      if (field in obj) {
        const val = String(obj[field]).toLowerCase();
        if (SUCCESS_TEXT_PATTERNS.some(p => p.test(val))) return 'accepted';
        if (FAILURE_TEXT_PATTERNS.some(p => p.test(val))) return 'failed';
      }
    }

    // Recurse into nested objects
    for (const key of Object.keys(obj)) {
      const child = obj[key];
      if (child && typeof child === 'object') {
        const result = detectVerdictFromObject(child, depth + 1);
        if (result !== 'unknown') return result;
      }
    }

    // Full text search on the raw object string
    const str = JSON.stringify(obj).toLowerCase();
    if (SUCCESS_TEXT_PATTERNS.some(p => p.test(str))) return 'accepted';
    if (FAILURE_TEXT_PATTERNS.some(p => p.test(str))) return 'failed';

    return 'unknown';
  }

  function detectVerdictFromText(text) {
    const lower = text.toLowerCase();
    if (SUCCESS_TEXT_PATTERNS.some(p => p.test(lower))) return 'accepted';
    if (FAILURE_TEXT_PATTERNS.some(p => p.test(lower))) return 'failed';
    return 'unknown';
  }

  function notifyVerdict(verdict, url, source) {
    console.info(`[GFGHub][GFGAdapter] Network verdict: ${verdict} (${source}) from ${url}`);
    _lastNetworkResult = verdict;
    for (const cb of _networkResultCallbacks) {
      try { cb(verdict); } catch (_) {}
    }
  }

  function isSubmitAPI(url) {
    return SUBMIT_API_PATTERNS.some(p => p.test(url));
  }

  function isResultAPI(url) {
    return RESULT_API_PATTERNS.some(p => p.test(url));
  }

  // ─── DOM Verdict Scanning ─────────────────────────────────────────────────────

  function scanDOMForVerdict() {
    // Walk through the DOM looking for verdict-like text in visible elements
    const candidateSelectors = [
      '[class*="verdict"]',
      '[class*="Verdict"]',
      '[class*="result"]',
      '[class*="Result"]',
      '[class*="status"]',
      '[class*="Status"]',
      '[class*="popup"]',
      '[class*="modal"]',
      '[class*="toast"]',
      '[role="alert"]',
      '[role="dialog"]',
    ];

    for (const sel of candidateSelectors) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (!isVisible(el)) continue;
          const text = el.textContent?.toLowerCase() || '';
          if (!text) continue;
          if (SUCCESS_TEXT_PATTERNS.some(p => p.test(text))) return 'accepted';
          if (FAILURE_TEXT_PATTERNS.some(p => p.test(text))) return 'failed';
        }
      } catch (_) {}
    }

    // Check for loading indicators
    const spinners = document.querySelectorAll(
      '[class*="loading"], [class*="spinner"], [class*="loader"], [class*="Loader"]'
    );
    for (const el of spinners) {
      if (isVisible(el)) return 'pending';
    }

    return 'unknown';
  }

  // ─── Code Extraction Helpers ──────────────────────────────────────────────────

  function extractCodeFromCM6(cmContent) {
    // CM6 lines are in .cm-line elements
    const lines = cmContent.querySelectorAll('.cm-line');
    if (lines.length > 0) {
      return Array.from(lines).map(line => {
        // Preserve indentation using data-indent or the raw text
        return line.textContent || '';
      }).join('\n');
    }
    return cmContent.textContent || '';
  }

  function extractCodeFromCM5(cmCode) {
    const lines = cmCode.querySelectorAll('.CodeMirror-line');
    if (lines.length > 0) {
      return Array.from(lines).map(line => line.textContent || '').join('\n');
    }
    return cmCode.textContent || '';
  }

  /**
   * Extract code from Monaco Editor's rendered DOM.
   * Monaco renders each visible line as <div class="view-line">.
   * This works from the isolated world (no Monaco JS API needed).
   *
   * LIMITATION: Only visible (rendered) lines are in the DOM. For very long
   * files, Monaco virtualises lines and only renders the viewport. In that
   * case the bridge (main-world-bridge.js) should be used instead.
   *
   * @param {Element} monacoContainer – the .monaco-editor root element
   * @returns {string|null}
   */
  function extractFromMonacoDOM(monacoContainer) {
    // Monaco's code lines are inside .view-lines > .view-line
    const linesContainer = monacoContainer.querySelector('.view-lines');
    if (!linesContainer) return null;

    const viewLines = linesContainer.querySelectorAll('.view-line');
    if (viewLines.length === 0) return null;

    // Each .view-line has a data-lineNumber attribute or is positioned with 'top' style.
    // We sort them by their vertical position to reconstruct order correctly.
    const linesWithPos = Array.from(viewLines).map(el => {
      const top = parseFloat(el.style.top) || 0;
      return { top, text: el.textContent };
    });

    linesWithPos.sort((a, b) => a.top - b.top);

    const code = linesWithPos.map(l => l.text).join('\n');
    return code.length > 0 ? code : null;
  }


  // ─── Element Helpers ──────────────────────────────────────────────────────────

  function findElementsByText(text, tags = ['*']) {
    const results = [];
    const selector = tags.join(', ');
    const els = document.querySelectorAll(selector);
    for (const el of els) {
      const t = el.textContent?.trim();
      if (t && (t === text || t?.toLowerCase() === text.toLowerCase())) {
        results.push(el);
      }
    }
    return results;
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    return (
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      style.opacity !== '0' &&
      el.offsetParent !== null
    );
  }

  function extractTitleFromUrl() {
    const match = window.location.pathname.match(/\/problems\/([^/]+)/);
    if (!match) return 'Unknown Problem';
    return match[1]
      .split('-')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
      .replace(/\d+$/, '')
      .trim() || 'Unknown Problem';
  }

  function normalizeLanguage(lang) {
    if (!lang) return null;
    const trimmed = lang.trim();
    const lower = trimmed.toLowerCase();
    const map = {
      'c++': 'C++', 'cpp': 'C++', 'c plus plus': 'C++',
      'python3': 'Python 3', 'python 3': 'Python 3', 'python': 'Python', 'py': 'Python',
      'javascript': 'JavaScript', 'js': 'JavaScript',
      'typescript': 'TypeScript', 'ts': 'TypeScript',
      'java': 'Java',
      'c': 'C',
      'c#': 'C#', 'csharp': 'C#', 'c sharp': 'C#',
      'go': 'Go', 'golang': 'Go',
      'rust': 'Rust',
      'ruby': 'Ruby', 'rb': 'Ruby',
      'swift': 'Swift',
      'kotlin': 'Kotlin', 'kt': 'Kotlin',
      'scala': 'Scala',
      'php': 'PHP',
      'r': 'R',
      // CodeMirror mode names
      'text/x-c++src': 'C++',
      'text/x-java': 'Java',
      'text/x-python': 'Python',
      'text/javascript': 'JavaScript',
    };
    return map[lower] || trimmed;
  }

  function normalizeDifficulty(diff) {
    if (!diff) return null;
    const d = diff.trim().toLowerCase();
    if (d === 'easy' || d === 'school') return 'Easy';
    if (d === 'medium' || d === 'basic') return 'Medium';
    if (d === 'hard') return 'Hard';
    return null;
  }

  // ─── Expose globally ──────────────────────────────────────────────────────────

  window.__GFGHub_GFGAdapter = GFGAdapter;
  console.info('[GFGHub][GFGAdapter] v2 loaded');

})();
