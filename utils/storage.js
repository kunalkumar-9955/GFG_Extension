// =============================================================================
// GFGHub – Storage Utility
// Wraps chrome.storage.local with a clean Promise-based API
// All data is stored in chrome.storage.local (persistent, sandboxed)
// Sensitive tokens are stored with chrome.storage.local (NOT session storage)
// because service workers can restart and lose session data.
// =============================================================================

export const Storage = {
  // ── Core Get/Set ──────────────────────────────────────────────────────────

  /**
   * Get a single value by key.
   * @param {string} key
   * @returns {Promise<any>}
   */
  async get(key) {
    const result = await chrome.storage.local.get(key);
    return result[key];
  },

  /**
   * Get multiple values by keys.
   * @param {string[]} keys
   * @returns {Promise<Object>}
   */
  async getMultiple(keys) {
    return await chrome.storage.local.get(keys);
  },

  /**
   * Get all stored values.
   * @returns {Promise<Object>}
   */
  async getAll() {
    return await chrome.storage.local.get(null);
  },

  /**
   * Set a single key/value.
   * @param {string} key
   * @param {any} value
   */
  async set(key, value) {
    await chrome.storage.local.set({ [key]: value });
  },

  /**
   * Set multiple key/value pairs at once.
   * @param {Object} items
   */
  async setMultiple(items) {
    await chrome.storage.local.set(items);
  },

  /**
   * Remove a key or array of keys.
   * @param {string|string[]} keys
   */
  async remove(keys) {
    await chrome.storage.local.remove(keys);
  },

  /**
   * Clear ALL stored data. Use with caution.
   */
  async clear() {
    await chrome.storage.local.clear();
  },

  // ── Helpers ───────────────────────────────────────────────────────────────

  /**
   * Set defaults only for keys that don't already have a value.
   * Used during extension install to set initial settings.
   * @param {Object} defaults
   */
  async setDefaults(defaults) {
    const existing = await chrome.storage.local.get(null);
    const toSet = {};
    for (const [key, value] of Object.entries(defaults)) {
      if (!(key in existing)) {
        toSet[key] = value;
      }
    }
    if (Object.keys(toSet).length > 0) {
      await chrome.storage.local.set(toSet);
    }
  },

  /**
   * Save a subset of settings (merges with existing storage).
   * @param {Object} settings
   */
  async saveSettings(settings) {
    // Whitelist of settings that can be saved via this method
    const ALLOWED_SETTINGS = [
      'autoSync', 'notifications', 'includeReadme', 'debugLogging',
      'defaultBranch', 'folderStructure', 'selectedRepo', 'selectedBranch',
    ];
    const filtered = {};
    for (const key of ALLOWED_SETTINGS) {
      if (key in settings) filtered[key] = settings[key];
    }
    await chrome.storage.local.set(filtered);
    return { saved: true };
  },

  // ── Token Helpers (never logged) ──────────────────────────────────────────

  async saveToken(token) {
    await chrome.storage.local.set({ githubToken: token });
  },

  async getToken() {
    const result = await chrome.storage.local.get('githubToken');
    return result.githubToken || null;
  },

  async clearToken() {
    await chrome.storage.local.remove(['githubToken', 'githubUser']);
  },
};
