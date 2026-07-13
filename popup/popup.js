// =============================================================================
// GFGHub – Popup Script v2
// Manages the popup UI state and communicates with the background service worker
// =============================================================================

// ─── Constants ────────────────────────────────────────────────────────────────

const MessageTypes = {
  GITHUB_AUTH_START:   'GITHUB_AUTH_START',
  GITHUB_DISCONNECT:   'GITHUB_DISCONNECT',
  GET_AUTH_STATUS:     'GET_AUTH_STATUS',
  REPO_LIST:           'REPO_LIST',
  REPO_SELECT:         'REPO_SELECT',
  SUBMISSION_ACCEPTED: 'SUBMISSION_ACCEPTED',
  RETRY_FAILED:        'RETRY_FAILED',
  GET_SYNC_STATUS:     'GET_SYNC_STATUS',
  GET_STATS:           'GET_STATS',
  SETTINGS_GET:        'SETTINGS_GET',
  SETTINGS_SAVE:       'SETTINGS_SAVE',
  SYNC_SUCCESS:        'SYNC_SUCCESS',
  SYNC_FAILED:         'SYNC_FAILED',
  PING:                'PING',
  PAT_AUTH:            'PAT_AUTH',
};

// ─── Message Helper ───────────────────────────────────────────────────────────

function sendToBackground(type, data) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, data: data || null }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response) {
        reject(new Error('No response from background'));
        return;
      }
      if (!response.success) {
        reject(new Error(response.error || `Error from background: ${type}`));
        return;
      }
      resolve(response.data);
    });
  });
}

// ─── State ────────────────────────────────────────────────────────────────────

const appState = {
  authStatus: null,
  syncStatus: null,
  stats: null,
  settings: null,
};

// ─── DOM References ───────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);

const panels = {
  notConnected: $('panel-not-connected'),
  pat:          $('panel-pat'),
  connected:    $('panel-connected'),
};

const UI = {
  badgeEl:         $('autosync-badge'),
  badgeLabel:      $('badge-label'),
  btnConnectGitHub: $('btn-connect-github'),
  btnUsePat:        $('btn-use-pat'),
  btnPatBack:      $('btn-pat-back'),
  patInput:        $('pat-input'),
  btnPatConnect:   $('btn-pat-connect'),
  patError:        $('pat-error'),
  userAvatar:      $('user-avatar'),
  userName:        $('user-name'),
  userLogin:       $('user-login'),
  repoName:        $('repo-name'),
  btnOpenRepo:     $('btn-open-repo'),
  autosyncToggle:  $('autosync-toggle'),
  statsCount:      $('stats-count'),
  lastSyncContent: $('last-sync-content'),
  pendingAlert:    $('pending-alert'),
  pendingCountText:$('pending-count-text'),
  btnRetry:        $('btn-retry'),
  btnSettings:     $('btn-settings'),
  btnDisconnect:   $('btn-disconnect'),
  loadingOverlay:  $('loading-overlay'),
  loadingText:     $('loading-text'),
  toast:           $('toast'),
};

// ─── Initialization ───────────────────────────────────────────────────────────

async function init() {
  bindEventListeners();
  await loadState();
  render();
}

async function loadState() {
  try {
    // Load all state in parallel with independent fallbacks
    const [authStatus, syncStatus, stats, settings] = await Promise.allSettled([
      sendToBackground(MessageTypes.GET_AUTH_STATUS),
      sendToBackground(MessageTypes.GET_SYNC_STATUS),
      sendToBackground(MessageTypes.GET_STATS),
      sendToBackground(MessageTypes.SETTINGS_GET),
    ]);

    appState.authStatus  = authStatus.status === 'fulfilled' ? authStatus.value : { connected: false, user: null };
    appState.syncStatus  = syncStatus.status === 'fulfilled' ? syncStatus.value : null;
    appState.stats       = stats.status === 'fulfilled' ? stats.value : null;
    appState.settings    = settings.status === 'fulfilled' ? settings.value : null;
  } catch (error) {
    console.error('[GFGHub Popup] Failed to load state:', error);
    appState.authStatus = { connected: false, user: null };
  }
}

// ─── Render ───────────────────────────────────────────────────────────────────

function render() {
  const { authStatus, syncStatus, stats, settings } = appState;

  if (!authStatus?.connected) {
    showPanel('notConnected');
    updateBadge(false, false);
    return;
  }

  showPanel('connected');

  // User info
  const user = authStatus.user;
  if (user) {
    const avatarUrl = user.avatarUrl || `https://github.com/${user.login}.png`;
    UI.userAvatar.src = avatarUrl;
    UI.userAvatar.alt = user.login || '';
    UI.userName.textContent  = user.name || user.login || '—';
    UI.userLogin.textContent = user.login ? `@${user.login}` : '—';
  }

  // Repository
  const repo = settings?.selectedRepo;
  if (repo) {
    const displayName = repo.fullName || repo.name || 'Unknown';
    UI.repoName.textContent = displayName;
    UI.btnOpenRepo.disabled = false;
    UI.btnOpenRepo.onclick = () => {
      const url = repo.url || `https://github.com/${displayName}`;
      chrome.tabs.create({ url });
    };
  } else {
    UI.repoName.textContent = 'No repository selected';
    UI.btnOpenRepo.disabled = true;
    UI.btnOpenRepo.onclick = null;
  }

  // Auto Sync toggle
  const autoSync = settings?.autoSync !== false;
  UI.autosyncToggle.checked = autoSync;
  updateBadge(true, autoSync);

  // Stats
  const totalSynced = stats?.totalSynced || 0;
  UI.statsCount.textContent = `${totalSynced} problem${totalSynced !== 1 ? 's' : ''}`;

  // Last sync
  renderLastSync(syncStatus?.lastSync);

  // Pending queue warning
  const pendingCount = stats?.pendingCount || 0;
  if (pendingCount > 0) {
    UI.pendingAlert.classList.remove('hidden');
    UI.pendingCountText.textContent =
      `${pendingCount} submission${pendingCount !== 1 ? 's' : ''} waiting to sync`;
  } else {
    UI.pendingAlert.classList.add('hidden');
  }
}

function renderLastSync(lastSync) {
  if (!lastSync) {
    UI.lastSyncContent.innerHTML = '<span class="muted">No syncs yet</span>';
    return;
  }
  const timeAgo = formatTimeAgo(new Date(lastSync.syncedAt));
  UI.lastSyncContent.innerHTML = `
    <div class="last-sync-problem">${escapeHtml(lastSync.problemTitle)}</div>
    <div class="last-sync-meta">
      ${escapeHtml(lastSync.language)} · ${escapeHtml(lastSync.difficulty || '')} · ${timeAgo}
    </div>
  `;
}

function updateBadge(connected, autoSync) {
  if (!connected) {
    UI.badgeEl.classList.remove('active');
    UI.badgeLabel.textContent = 'Not connected';
    return;
  }
  if (autoSync) {
    UI.badgeEl.classList.add('active');
    UI.badgeLabel.textContent = 'Auto Sync ON';
  } else {
    UI.badgeEl.classList.remove('active');
    UI.badgeLabel.textContent = 'Auto Sync OFF';
  }
}

function showPanel(name) {
  Object.entries(panels).forEach(([key, el]) => {
    if (el) el.classList.toggle('hidden', key !== name);
  });
}

// ─── Event Listeners ──────────────────────────────────────────────────────────

function bindEventListeners() {
  UI.btnConnectGitHub?.addEventListener('click', handleConnectGitHub);
  UI.btnUsePat?.addEventListener('click', () => showPanel('pat'));
  UI.btnPatBack?.addEventListener('click', () => showPanel('notConnected'));
  UI.btnPatConnect?.addEventListener('click', handleConnectWithPAT);
  UI.patInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleConnectWithPAT();
  });
  UI.autosyncToggle?.addEventListener('change', handleToggleAutoSync);
  UI.btnRetry?.addEventListener('click', handleRetry);
  UI.btnSettings?.addEventListener('click', () => chrome.runtime.openOptionsPage());
  UI.btnDisconnect?.addEventListener('click', handleDisconnect);
}

// ─── Action Handlers ──────────────────────────────────────────────────────────

async function handleConnectGitHub() {
  showLoading('Redirecting to GitHub…');
  try {
    const result = await sendToBackground(MessageTypes.GITHUB_AUTH_START);
    appState.authStatus = { connected: result.connected, user: result.user };
    await loadState();
    render();
    showToast('GitHub connected!', 'success');
  } catch (error) {
    // OAuth not configured — guide to PAT
    showPanel('pat');
    if (UI.patError) UI.patError.textContent = 'OAuth not configured. Please use a Personal Access Token.';
  } finally {
    hideLoading();
  }
}

async function handleConnectWithPAT() {
  const token = UI.patInput?.value?.trim();
  if (UI.patError) UI.patError.textContent = '';

  if (!token || token.length < 10) {
    if (UI.patError) UI.patError.textContent = 'Please enter a valid Personal Access Token.';
    return;
  }

  showLoading('Verifying token…');
  try {
    // Send to background — the background worker handles the PAT auth
    // so the raw token is only handled in the secure background context
    const result = await sendToBackground(MessageTypes.PAT_AUTH, { pat: token });
    if (UI.patInput) UI.patInput.value = '';
    appState.authStatus = { connected: result.connected, user: result.user };
    await loadState();
    render();
    showToast('GitHub connected!', 'success');
  } catch (error) {
    if (UI.patError) UI.patError.textContent = error.message;
  } finally {
    hideLoading();
  }
}

async function handleToggleAutoSync() {
  const newValue = UI.autosyncToggle?.checked;
  updateBadge(true, newValue);
  try {
    await sendToBackground(MessageTypes.SETTINGS_SAVE, { autoSync: newValue });
    if (appState.settings) appState.settings.autoSync = newValue;
    showToast(`Auto Sync ${newValue ? 'enabled' : 'disabled'}`, 'success');
  } catch (error) {
    // Revert
    if (UI.autosyncToggle) UI.autosyncToggle.checked = !newValue;
    updateBadge(true, !newValue);
    showToast('Failed to save: ' + error.message, 'error');
  }
}

async function handleRetry() {
  showLoading('Retrying…');
  try {
    await sendToBackground(MessageTypes.RETRY_FAILED);
    await loadState();
    render();
    showToast('Retry triggered!', 'success');
  } catch (error) {
    showToast('Retry failed: ' + error.message, 'error');
  } finally {
    hideLoading();
  }
}

async function handleDisconnect() {
  if (!confirm('Disconnect GitHub from GFGHub?')) return;
  showLoading('Disconnecting…');
  try {
    await sendToBackground(MessageTypes.GITHUB_DISCONNECT);
    appState.authStatus = { connected: false, user: null };
    appState.settings = null;
    render();
    showToast('Disconnected from GitHub', 'success');
  } catch (error) {
    showToast('Disconnect failed: ' + error.message, 'error');
  } finally {
    hideLoading();
  }
}

// ─── Real-time Background Messages ────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message) => {
  if (!message?.type) return;
  if (message.type === MessageTypes.SYNC_SUCCESS) {
    loadState().then(render);
    showToast(`✅ Synced: ${message.data?.problem || 'Solution'}`, 'success');
  } else if (message.type === MessageTypes.SYNC_FAILED) {
    loadState().then(render);
    showToast(`❌ Sync failed: ${message.data?.error || 'Unknown error'}`, 'error');
  }
});

// ─── UI Helpers ──────────────────────────────────────────────────────────────

function showLoading(text) {
  if (UI.loadingText) UI.loadingText.textContent = text || 'Loading…';
  if (UI.loadingOverlay) UI.loadingOverlay.classList.remove('hidden');
}

function hideLoading() {
  if (UI.loadingOverlay) UI.loadingOverlay.classList.add('hidden');
}

let _toastTimeout;
function showToast(message, type) {
  clearTimeout(_toastTimeout);
  if (!UI.toast) return;
  UI.toast.textContent = message;
  UI.toast.className = `toast ${type || ''}`;
  UI.toast.classList.add('show');
  _toastTimeout = setTimeout(() => {
    UI.toast.classList.remove('show');
  }, 3000);
}

function formatTimeAgo(date) {
  if (!date || isNaN(date)) return '';
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60)   return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─── Boot ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', init);
