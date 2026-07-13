// =============================================================================
// GFGHub – Messaging Utility
// Central definition of all message types + helpers for cross-context comms
// =============================================================================

// ─── Message Type Registry ────────────────────────────────────────────────────
// All runtime messages MUST use one of these defined types.
// This prevents typos and makes message routing explicit.

export const MessageTypes = {
  // Auth
  GITHUB_AUTH_START:    'GITHUB_AUTH_START',
  GITHUB_AUTH_CALLBACK: 'GITHUB_AUTH_CALLBACK',
  GITHUB_DISCONNECT:    'GITHUB_DISCONNECT',
  GET_AUTH_STATUS:      'GET_AUTH_STATUS',

  // Repository
  REPO_LIST:            'REPO_LIST',
  REPO_CREATE:          'REPO_CREATE',
  REPO_SELECT:          'REPO_SELECT',
  REPO_GET_BRANCHES:    'REPO_GET_BRANCHES',

  // Sync (content → background)
  SUBMISSION_ACCEPTED:  'SUBMISSION_ACCEPTED',
  RETRY_FAILED:         'RETRY_FAILED',

  // Status (background → popup)
  SYNC_SUCCESS:         'SYNC_SUCCESS',
  SYNC_FAILED:          'SYNC_FAILED',
  SYNC_SKIPPED:         'SYNC_SKIPPED',
  GET_SYNC_STATUS:      'GET_SYNC_STATUS',
  GET_STATS:            'GET_STATS',

  // Settings
  SETTINGS_GET:         'SETTINGS_GET',
  SETTINGS_SAVE:        'SETTINGS_SAVE',
  CLEAR_HISTORY:        'CLEAR_HISTORY',

  // Utility
  PING:                 'PING',
  LOG:                  'LOG',
};

// ─── Send to Background ───────────────────────────────────────────────────────

/**
 * Send a message to the background service worker.
 * Returns the response data or throws on error.
 * @param {string} type – One of MessageTypes
 * @param {any} data – Payload
 * @returns {Promise<any>}
 */
export async function sendToBackground(type, data = null) {
  const message = { type, data };
  const response = await chrome.runtime.sendMessage(message);

  if (!response) {
    throw new Error(`No response from background for message type: ${type}`);
  }
  if (!response.success) {
    throw new Error(response.error || `Background error for ${type}`);
  }
  return response.data;
}

// ─── Send to Popup ────────────────────────────────────────────────────────────

/**
 * Send a message from the background to all active popup views.
 * Silently ignores if no popup is open (no receiver error).
 * @param {string} type
 * @param {any} data
 */
export async function sendToPopup(type, data = null) {
  try {
    await chrome.runtime.sendMessage({ type, data });
  } catch (_err) {
    // Popup may not be open — this is normal
  }
}

// ─── Content Script Listener Setup ───────────────────────────────────────────

/**
 * Register a message listener in a content script or popup.
 * Automatically wraps async handlers correctly.
 * @param {Object} handlers – { [MessageType]: async (data, sender) => any }
 */
export function registerMessageHandlers(handlers) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.type) return false;

    const handler = handlers[message.type];
    if (!handler) return false;

    handler(message.data, sender)
      .then((result) => sendResponse({ success: true, data: result }))
      .catch((err) => sendResponse({ success: false, error: err.message }));

    return true; // Keep channel open
  });
}
