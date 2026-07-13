// =============================================================================
// GFGHub – Logger Utility (Content Script Version – Classic Script)
// Provides structured, leveled logging
// NOTE: This is the classic script version (no import/export).
//       The popup/options/background use logger.js with ES module syntax.
// =============================================================================

(function () {
  const LOG_PREFIX = '[GFGHub]';
  const LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
  let currentLevel = LEVELS.INFO;

  class Logger {
    constructor(module) {
      this.module = module;
      this.prefix = `${LOG_PREFIX}[${module}]`;
    }
    debug(msg, data) { if (currentLevel <= LEVELS.DEBUG) console.debug(this.prefix, msg, ...(data !== undefined ? [data] : [])); }
    info(msg, data)  { if (currentLevel <= LEVELS.INFO)  console.info(this.prefix, msg, ...(data !== undefined ? [data] : [])); }
    warn(msg, data)  { if (currentLevel <= LEVELS.WARN)  console.warn(this.prefix, msg, ...(data !== undefined ? [data] : [])); }
    error(msg, data) { if (currentLevel <= LEVELS.ERROR) console.error(this.prefix, msg, ...(data !== undefined ? [data] : [])); }

    static setDebugMode(enabled) { currentLevel = enabled ? LEVELS.DEBUG : LEVELS.INFO; }
    static isDebugMode() { return currentLevel === LEVELS.DEBUG; }
  }

  // Expose globally for all content scripts to use
  window.__GFGHub_Logger = Logger;
  window.__GFGHub_log = new Logger('GFGHub');
})();
