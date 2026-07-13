// =============================================================================
// GFGHub – MAIN World Bridge
//
// LOADED BY CHROME AS: content_scripts[1] with "world": "MAIN"
// Runs in the PAGE's JS context — can access window.monaco, window.fetch, XHR.
//
// IMPORTANT: Do NOT use chrome.* APIs here — they are unavailable in MAIN world
//            content scripts. Use only window.postMessage.
//
// RESPONSIBILITIES:
//   1. Code extraction  — reads Monaco/Ace/CM value, posts GFGHUB_CODE_AVAILABLE
//   2. Network verdict  — intercepts fetch/XHR, posts GFGHUB_VERDICT
// =============================================================================

(function () {
  'use strict';

  var PREFIX = '[GFGHub][Bridge]';

  // ═══════════════════════════════════════════════════════════════════════════
  // SECTION 1 — CODE EXTRACTION
  // ═══════════════════════════════════════════════════════════════════════════

  function tryGetCode() {
    // Strategy 1: Monaco via getEditors()
    try {
      if (typeof window.monaco !== 'undefined' && window.monaco.editor) {
        var editors = window.monaco.editor.getEditors();
        if (editors && editors.length > 0) {
          for (var i = editors.length - 1; i >= 0; i--) {
            try {
              var val = editors[i].getValue();
              if (val && val.trim().length > 0) {
                return { code: val, strategy: 'monaco.getEditors()[' + i + ']' };
              }
            } catch (_) {}
          }
        }
      }
    } catch (_) {}

    // Strategy 2: Monaco via getModels()
    try {
      if (typeof window.monaco !== 'undefined' && window.monaco.editor) {
        var models = window.monaco.editor.getModels();
        if (models && models.length > 0) {
          for (var j = models.length - 1; j >= 0; j--) {
            try {
              var mval = models[j].getValue();
              if (mval && mval.trim().length > 0) {
                return { code: mval, strategy: 'monaco.getModels()[' + j + ']' };
              }
            } catch (_) {}
          }
        }
      }
    } catch (_) {}

    // Strategy 3: Monaco instance on .monaco-editor DOM element
    try {
      var monacoEl = document.querySelector('.monaco-editor');
      if (monacoEl) {
        var keys = Object.keys(monacoEl);
        for (var k = 0; k < keys.length; k++) {
          try {
            var candidate = monacoEl[keys[k]];
            if (candidate && typeof candidate.getValue === 'function') {
              var cv = candidate.getValue();
              if (cv && cv.trim().length > 0) {
                return { code: cv, strategy: 'monacoEl.' + keys[k] + '.getValue()' };
              }
            }
            if (candidate && candidate._modelData) {
              var model = candidate._modelData.model;
              if (model && typeof model.getValue === 'function') {
                var dv = model.getValue();
                if (dv && dv.trim().length > 0) {
                  return { code: dv, strategy: 'monacoEl._modelData.model.getValue()' };
                }
              }
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    // Strategy 4: Ace Editor
    try {
      if (typeof window.ace !== 'undefined') {
        var aceEl = document.querySelector('.ace_editor');
        if (aceEl) {
          var av = window.ace.edit(aceEl).getValue();
          if (av && av.trim().length > 0) {
            return { code: av, strategy: 'ace.edit()' };
          }
        }
      }
    } catch (_) {}

    // Strategy 5: CodeMirror 5
    try {
      var cmEl = document.querySelector('.CodeMirror');
      if (cmEl && cmEl.CodeMirror) {
        var cmv = cmEl.CodeMirror.getValue();
        if (cmv && cmv.trim().length > 0) {
          return { code: cmv, strategy: 'CodeMirror5.getValue()' };
        }
      }
    } catch (_) {}

    // Strategy 6: CodeMirror 6
    try {
      var cm6El = document.querySelector('.cm-editor');
      if (cm6El) {
        var cmView = cm6El.cmView || cm6El.__cm || cm6El.cm;
        if (cmView && cmView.state && cmView.state.doc) {
          var cm6v = cmView.state.doc.toString();
          if (cm6v && cm6v.trim().length > 0) {
            return { code: cm6v, strategy: 'CodeMirror6.state.doc' };
          }
        }
      }
    } catch (_) {}

    return { code: null, strategy: 'none' };
  }

  // Respond to on-demand code extraction requests
  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    if (!event.data || event.data.type !== 'GFGHUB_EXTRACT_CODE_REQUEST') return;

    var requestId = event.data.requestId;
    var result = tryGetCode();

    console.info(PREFIX, 'Code request →', result.strategy,
      result.code ? ('(' + result.code.length + ' chars)') : '(empty)');

    window.postMessage({
      type:      'GFGHUB_EXTRACT_CODE_RESULT',
      requestId: requestId,
      code:      result.code,
      strategy:  result.strategy,
    }, '*');
  });

  // Proactive poller: push code as soon as Monaco is detected
  var _codePushed   = false;
  var _codePolls    = 0;
  var _maxCodePolls = 30; // 30 × 500ms = 15s

  function pollForCode() {
    if (_codePushed) return;
    _codePolls++;
    var result = tryGetCode();
    if (result.code) {
      _codePushed = true;
      console.info(PREFIX, 'Proactive code push →', result.strategy,
        '(' + result.code.length + ' chars)');
      window.postMessage({
        type:     'GFGHUB_CODE_AVAILABLE',
        code:     result.code,
        strategy: result.strategy,
      }, '*');
      return;
    }
    if (_codePolls < _maxCodePolls) {
      setTimeout(pollForCode, 500);
    } else {
      console.warn(PREFIX, 'Code poll exhausted — Monaco not found');
    }
  }

  setTimeout(pollForCode, 1000);

  // ═══════════════════════════════════════════════════════════════════════════
  // SECTION 2 — NETWORK VERDICT INTERCEPTION
  //
  // GFG's React app calls fetch/XHR from the MAIN world. Patching them here
  // (in MAIN world) intercepts those calls. Isolated-world patches are invisible
  // to page scripts — that is why the previous implementation never fired.
  // ═══════════════════════════════════════════════════════════════════════════

  // Verdict text patterns — must match gfg-adapter.js patterns
  var SUCCESS_PATTERNS = [
    /\baccepted\b/i,
    /problem[\s_]solved[\s_]successfully/i,
    /\bcorrect\b/i,
    /congratulations/i,
    /all\s+test\s+cases\s+passed/i,
    /\d+\/\d+\s+test\s+cases\s+passed/i,
    /score[:\s]+100/i,
  ];

  var FAILURE_PATTERNS = [
    /wrong[\s_]answer/i,
    /compilation[\s_]error/i,
    /runtime[\s_]error/i,
    /time[\s_]limit[\s_]exceeded/i,
    /memory[\s_]limit[\s_]exceeded/i,
    /presentation[\s_]error/i,
    /segmentation[\s_]fault/i,
    /output[\s_]limit[\s_]exceeded/i,
    /\btle\b/i,
    /\bmle\b/i,
  ];

  // GFG API URL patterns
  var SUBMIT_URL_PATTERNS = [
    /\/api\/.*submit/i,
    /\/problems\/.*\/submit/i,
    /submitproblem/i,
    /submit_problem/i,
    /\/submit$/i,
    /geeksforgeeks\.org.*\/submit/i,
  ];

  var RESULT_URL_PATTERNS = [
    /\/api\/.*result/i,
    /\/api\/.*verdict/i,
    /\/problems\/.*\/result/i,
    /judgeresult/i,
    /check_result/i,
    /getresult/i,
    /\/result$/i,
    /submissionresult/i,
    /\/api\/.*submission/i,
    /\/submissions\/\d+/i,
  ];

  function isSubmitUrl(url) {
    return SUBMIT_URL_PATTERNS.some(function (p) { return p.test(url); });
  }
  function isResultUrl(url) {
    return RESULT_URL_PATTERNS.some(function (p) { return p.test(url); });
  }
  function isInterestingUrl(url) {
    return isSubmitUrl(url) || isResultUrl(url);
  }

  function detectVerdictInText(text) {
    if (!text) return 'unknown';
    if (SUCCESS_PATTERNS.some(function (p) { return p.test(text); })) return 'accepted';
    if (FAILURE_PATTERNS.some(function (p) { return p.test(text); })) return 'failed';
    return 'unknown';
  }

  function detectVerdictInObject(obj, depth) {
    if (!depth) depth = 0;
    if (depth > 6 || !obj || typeof obj !== 'object') return 'unknown';

    var verdictFields = ['verdict', 'status', 'result', 'submission_result',
                        'submissionResult', 'judgeResult', 'code', 'type', 'message'];
    for (var i = 0; i < verdictFields.length; i++) {
      var f = verdictFields[i];
      if (f in obj) {
        var v = String(obj[f]).toLowerCase();
        if (SUCCESS_PATTERNS.some(function (p) { return p.test(v); })) return 'accepted';
        if (FAILURE_PATTERNS.some(function (p) { return p.test(v); })) return 'failed';
      }
    }

    // Recurse into children
    var keys = Object.keys(obj);
    for (var k = 0; k < keys.length; k++) {
      var child = obj[keys[k]];
      if (child && typeof child === 'object' && !Array.isArray(child)) {
        var r = detectVerdictInObject(child, depth + 1);
        if (r !== 'unknown') return r;
      }
    }

    // Full-text fallback on serialized JSON
    var str = JSON.stringify(obj).toLowerCase();
    if (SUCCESS_PATTERNS.some(function (p) { return p.test(str); })) return 'accepted';
    if (FAILURE_PATTERNS.some(function (p) { return p.test(str); })) return 'failed';

    return 'unknown';
  }

  function processResponse(url, responseText, transport) {
    if (!responseText) return;

    console.info(PREFIX, 'Response from', transport, url.slice(-80),
      '— length:', responseText.length);

    var verdict = 'unknown';
    try {
      var data = JSON.parse(responseText);
      verdict = detectVerdictInObject(data);
      console.info(PREFIX, 'Parsed JSON verdict:', verdict, '— top-level keys:',
        Object.keys(data).slice(0, 8).join(', '));
    } catch (_) {
      verdict = detectVerdictInText(responseText);
      console.info(PREFIX, 'Plain-text verdict:', verdict);
    }

    if (verdict !== 'unknown') {
      console.info(PREFIX, '>>> Verdict confirmed:', verdict, '— posting to isolated world');
      window.postMessage({
        type:      'GFGHUB_VERDICT',
        verdict:   verdict,
        url:       url,
        transport: transport,
      }, '*');
    }
  }

  // ── Patch fetch ─────────────────────────────────────────────────────────────
  (function patchFetch() {
    var _originalFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input
              : (input && input.url) ? input.url : '';

      if (isInterestingUrl(url)) {
        console.info(PREFIX, 'fetch intercepted:', url.slice(-100));
      }

      return _originalFetch.apply(this, arguments).then(function (response) {
        if (isInterestingUrl(url)) {
          response.clone().text().then(function (text) {
            processResponse(url, text, 'fetch');
          }).catch(function () {});
        }
        return response;
      });
    };
    console.info(PREFIX, 'fetch patched');
  })();

  // ── Patch XHR ───────────────────────────────────────────────────────────────
  (function patchXHR() {
    var OriginalXHR = window.XMLHttpRequest;

    function GFGHubXHR() {
      var xhr = new OriginalXHR();
      var _url = '';

      var _open = xhr.open.bind(xhr);
      xhr.open = function (method, url) {
        _url = url || '';
        if (isInterestingUrl(_url)) {
          console.info(PREFIX, 'XHR open:', _url.slice(-100));
        }
        return _open.apply(xhr, arguments);
      };

      xhr.addEventListener('load', function () {
        if (isInterestingUrl(_url)) {
          processResponse(_url, xhr.responseText, 'xhr');
        }
      });

      return xhr;
    }

    GFGHubXHR.prototype = OriginalXHR.prototype;
    window.XMLHttpRequest = GFGHubXHR;
    console.info(PREFIX, 'XHR patched');
  })();

  console.info(PREFIX, 'MAIN-world bridge loaded — code extraction + network interception active');

})();
