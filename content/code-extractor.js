// =============================================================================
// GFGHub – Code Extractor (Classic Script – Content Script Compatible)
//
// Calls GFGAdapter.getCurrentCode() to get the code, then assembles the
// full submission snapshot with all required fields.
//
// NOTE: By the time captureSnapshot() is called, content-script.js has
// already awaited requestCodeFromBridge() so the bridge cache in GFGAdapter
// is populated. getCurrentCode() reads that cache as its first strategy.
// =============================================================================

(function () {
  const logger = window.__GFGHub_Logger ? new window.__GFGHub_Logger('CodeExtractor') : console;

  const _snapshots = new Map();

  // ─── Fingerprinting ──────────────────────────────────────────────────────────

  function hashCode(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36);
  }

  // ─── Main API ────────────────────────────────────────────────────────────────

  const CodeExtractor = {

    /**
     * Capture a complete submission snapshot.
     * Returns null if any required field is missing.
     *
     * IMPORTANT: Call GFGAdapter.requestCodeFromBridge() and await it BEFORE
     * calling captureSnapshot() so the bridge cache is warm.
     */
    captureSnapshot() {
      const GFGAdapter = window.__GFGHub_GFGAdapter;
      if (!GFGAdapter) {
        logger.warn && logger.warn('GFGAdapter not loaded');
        return null;
      }

      logger.info && logger.info('captureSnapshot() called – extracting all fields');

      // ── Extract each field and log what we get ────────────────────────────

      const code = GFGAdapter.getCurrentCode();
      logger.info && logger.info('Field: code', {
        present: !!code,
        length: code ? code.trim().length : 0,
      });

      const language = GFGAdapter.getSelectedLanguage();
      logger.info && logger.info('Field: language', { value: language || '(null)' });

      const problemTitle = GFGAdapter.getProblemTitle();
      logger.info && logger.info('Field: problemTitle', { value: problemTitle ? problemTitle.substring(0, 60) : '(null)' });

      const problemUrl   = GFGAdapter.getProblemUrl();
      const difficulty   = GFGAdapter.getDifficulty();
      const description  = GFGAdapter.getProblemDescription();

      // ── Validate required fields ───────────────────────────────────────────

      const missing = [];
      if (!code || code.trim().length === 0) missing.push('code');
      if (!language)    missing.push('language');
      if (!problemTitle) missing.push('problemTitle');

      if (missing.length > 0) {
        logger.warn && logger.warn('Snapshot capture failed – missing required fields', {
          code:         !!code,
          language:     !!language,
          problemTitle: !!problemTitle,
          missing:      missing.join(', '),
        });
        return null;
      }

      const snapshot = {
        code:         code.trim(),
        language,
        problemTitle: problemTitle.trim(),
        problemUrl,
        difficulty:   difficulty || 'Unknown',
        description:  description || '',
        capturedAt:   new Date().toISOString(),
      };

      logger.info && logger.info('✅ Snapshot captured successfully', {
        title:      snapshot.problemTitle.substring(0, 60),
        language:   snapshot.language,
        difficulty: snapshot.difficulty,
        codeLength: snapshot.code.length,
      });

      return snapshot;
    },

    // ─── Snapshot Storage ──────────────────────────────────────────────────────

    storeSnapshot(fingerprint, snapshot) {
      _snapshots.set(fingerprint, snapshot);
      // Keep at most 10 snapshots in memory
      if (_snapshots.size > 10) {
        const firstKey = _snapshots.keys().next().value;
        _snapshots.delete(firstKey);
      }
    },

    consumeSnapshot(fingerprint) {
      const snap = _snapshots.get(fingerprint);
      if (snap) _snapshots.delete(fingerprint);
      return snap || null;
    },

    getLatestSnapshot() {
      if (_snapshots.size === 0) return null;
      const lastKey = Array.from(_snapshots.keys()).pop();
      return _snapshots.get(lastKey);
    },

    // ─── Fingerprinting ───────────────────────────────────────────────────────

    /**
     * Generate a stable fingerprint for a submission.
     * Used for in-session deduplication.
     */
    generateFingerprint(problemUrl, language, code) {
      return `${problemUrl}::${language}::${hashCode(code)}`;
    },

    generateSubmissionId(fingerprint) {
      return `${fingerprint}::${Date.now()}`;
    },
  };

  window.__GFGHub_CodeExtractor = CodeExtractor;

})();
