// =============================================================================
// GFGHub – Logger Utility
// Provides structured, leveled logging with optional debug mode
// =============================================================================

const LOG_PREFIX = '[GFGHub]';

// Log levels
const LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };

// Current minimum log level (INFO by default, DEBUG in dev mode)
let currentLevel = LEVELS.INFO;

export class Logger {
  /**
   * @param {string} module – Name of the module creating this logger instance
   */
  constructor(module) {
    this.module = module;
    this.prefix = `${LOG_PREFIX}[${module}]`;
  }

  // ── Public API ────────────────────────────────────────────────────────────

  debug(message, data) {
    if (currentLevel <= LEVELS.DEBUG) {
      console.debug(`${this.prefix} ${message}`, ...(data !== undefined ? [data] : []));
    }
  }

  info(message, data) {
    if (currentLevel <= LEVELS.INFO) {
      console.info(`${this.prefix} ${message}`, ...(data !== undefined ? [data] : []));
    }
  }

  warn(message, data) {
    if (currentLevel <= LEVELS.WARN) {
      console.warn(`${this.prefix} ${message}`, ...(data !== undefined ? [data] : []));
    }
  }

  error(message, data) {
    if (currentLevel <= LEVELS.ERROR) {
      console.error(`${this.prefix} ${message}`, ...(data !== undefined ? [data] : []));
    }
  }

  // ── Static API ────────────────────────────────────────────────────────────

  static setDebugMode(enabled) {
    currentLevel = enabled ? LEVELS.DEBUG : LEVELS.INFO;
    console.info(`${LOG_PREFIX} Debug logging ${enabled ? 'ENABLED' : 'DISABLED'}`);
  }

  static isDebugMode() {
    return currentLevel === LEVELS.DEBUG;
  }
}

// Expose globally for content scripts that cannot use ES modules
if (typeof window !== 'undefined') {
  window.__GFGHub_Logger = Logger;
}
