// =============================================================================
// GFGHub – Options Page Script (Plain Script – no ES module imports)
// All background communication via chrome.runtime.sendMessage
// =============================================================================

// ─── Message Helper ───────────────────────────────────────────────────────────

function sendToBackground(type, data) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, data: data || null }, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response) { reject(new Error('No response')); return; }
      if (!response.success) { reject(new Error(response.error || type)); return; }
      resolve(response.data);
    });
  });
}

const MessageTypes = {
  GET_AUTH_STATUS:  'GET_AUTH_STATUS',
  GITHUB_AUTH_START:'GITHUB_AUTH_START',
  GITHUB_DISCONNECT:'GITHUB_DISCONNECT',
  PAT_AUTH:         'PAT_AUTH',
  REPO_LIST:        'REPO_LIST',
  REPO_CREATE:      'REPO_CREATE',
  REPO_SELECT:      'REPO_SELECT',
  RETRY_FAILED:     'RETRY_FAILED',
  GET_SYNC_STATUS:  'GET_SYNC_STATUS',
  SETTINGS_GET:     'SETTINGS_GET',
  SETTINGS_SAVE:    'SETTINGS_SAVE',
  CLEAR_HISTORY:    'CLEAR_HISTORY',
};

// ─── DOM Helpers ──────────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);
let _toastTimeout;

function showToast(message, type) {
  clearTimeout(_toastTimeout);
  const el = $('opt-toast');
  if (!el) return;
  el.textContent = message;
  el.className = `toast ${type || ''} show`;
  _toastTimeout = setTimeout(() => el.classList.remove('show'), 3500);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch (_) { return iso || ''; }
}

// ─── Navigation ───────────────────────────────────────────────────────────────

function initNavigation() {
  const sectionKeys = ['github', 'repository', 'sync', 'advanced'];

  document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      const key = this.dataset.section;
      document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
      this.classList.add('active');
      sectionKeys.forEach(k => {
        const s = $('section-' + k);
        if (s) s.classList.toggle('hidden', k !== key);
      });
    });
  });
}

// ─── State Load ───────────────────────────────────────────────────────────────

async function loadAll() {
  try {
    const [authResult, settingsResult, syncResult] = await Promise.allSettled([
      sendToBackground(MessageTypes.GET_AUTH_STATUS),
      sendToBackground(MessageTypes.SETTINGS_GET),
      sendToBackground(MessageTypes.GET_SYNC_STATUS),
    ]);

    const auth     = authResult.status === 'fulfilled' ? authResult.value : null;
    const settings = settingsResult.status === 'fulfilled' ? settingsResult.value : null;
    const sync     = syncResult.status === 'fulfilled' ? syncResult.value : null;

    renderAuth(auth);
    renderSettings(settings);
    renderHistory(sync?.history || []);
  } catch (err) {
    console.error('[GFGHub Options]', err);
  }

  const manifest = chrome.runtime.getManifest();
  const vEl = $('extension-version');
  if (vEl) vEl.textContent = `v${manifest.version}`;
}

// ─── Auth Rendering ───────────────────────────────────────────────────────────

function renderAuth(authStatus) {
  const connected = authStatus?.connected;
  const cardConn = $('card-connected');
  const cardNotConn = $('card-not-connected');
  const cardPat = $('card-pat');

  if (cardConn) cardConn.classList.toggle('hidden', !connected);
  if (cardNotConn) cardNotConn.classList.toggle('hidden', !!connected);
  if (cardPat) cardPat.classList.add('hidden');

  if (connected && authStatus?.user) {
    const u = authStatus.user;
    const avatar = $('opt-avatar');
    const name = $('opt-username');
    const email = $('opt-email');
    if (avatar) avatar.src = u.avatarUrl || `https://github.com/${u.login}.png`;
    if (name) name.textContent = u.name || u.login || '—';
    if (email) email.textContent = u.login ? `@${u.login}` : '—';
  }
}

// ─── Settings Rendering ───────────────────────────────────────────────────────

function renderSettings(settings) {
  if (!settings) return;

  const setCheck = (id, val) => { const el = $(id); if (el) el.checked = val; };
  const setVal   = (id, val) => { const el = $(id); if (el) el.value = val; };

  setCheck('setting-autosync', settings.autoSync !== false);
  setCheck('setting-readme',   settings.includeReadme !== false);
  setCheck('setting-notifications', settings.notifications !== false);
  setCheck('setting-debug',    settings.debugLogging === true);
  setVal('setting-folder', settings.folderStructure || 'difficulty');

  // Repo
  if (settings.selectedRepo) {
    const repo = settings.selectedRepo;
    const displayName = repo.fullName || repo.name || '';
    const sel = $('repo-select');
    if (sel && displayName) {
      sel.innerHTML = `<option value="${escapeHtml(displayName)}" selected>${escapeHtml(displayName)}</option>`;
    }
  }

  // Branch
  if (settings.selectedBranch) {
    const branchSel = $('branch-select');
    if (branchSel) {
      const exists = Array.from(branchSel.options).some(o => o.value === settings.selectedBranch);
      if (!exists) {
        const opt = document.createElement('option');
        opt.value = settings.selectedBranch;
        opt.textContent = settings.selectedBranch;
        branchSel.appendChild(opt);
      }
      branchSel.value = settings.selectedBranch;
    }
  }
}

// ─── History Rendering ────────────────────────────────────────────────────────

function renderHistory(history) {
  const list = $('history-list');
  if (!list) return;

  if (!history || history.length === 0) {
    list.innerHTML = '<div class="muted">No sync history yet.</div>';
    return;
  }

  list.innerHTML = history.slice(0, 20).map(item => `
    <div class="history-item">
      <div class="history-problem">
        <div class="history-problem-name">${escapeHtml(item.problemTitle)}</div>
        <div class="history-meta">
          ${escapeHtml(item.language)} · ${escapeHtml(item.difficulty || '')} · ${formatDate(item.syncedAt)}
        </div>
      </div>
      <div class="history-badge success">✓</div>
    </div>
  `).join('');
}

// ─── Event Listeners ──────────────────────────────────────────────────────────

function bindEvents() {
  // Auth
  safeClick('btn-opt-connect',    handleOAuthConnect);
  safeClick('btn-opt-pat',        showPATForm);
  safeClick('btn-opt-pat-save',   handlePATConnect);
  safeClick('btn-opt-pat-cancel', hidePATForm);
  safeClick('btn-opt-disconnect', handleDisconnect);

  // Repository
  safeClick('btn-refresh-repos',  loadRepositories);
  safeClick('btn-save-repo',      handleSaveRepo);
  safeClick('btn-create-repo',    handleCreateRepo);
  safeClick('btn-save-branch',    handleSaveBranch);

  // Sync settings
  safeClick('btn-save-sync',      handleSaveSyncSettings);

  // History
  safeClick('btn-clear-history',  handleClearHistory);

  // Advanced
  safeClick('btn-retry-pending',  handleRetryPending);
  safeClick('btn-clear-all',      handleClearAll);

  // Live debug toggle
  const dbg = $('setting-debug');
  if (dbg) {
    dbg.addEventListener('change', async function () {
      try {
        await sendToBackground(MessageTypes.SETTINGS_SAVE, { debugLogging: this.checked });
      } catch (_) {}
    });
  }
}

function safeClick(id, handler) {
  const el = $(id);
  if (el) el.addEventListener('click', handler);
}

// ─── Auth Handlers ────────────────────────────────────────────────────────────

async function handleOAuthConnect() {
  try {
    const result = await sendToBackground(MessageTypes.GITHUB_AUTH_START);
    renderAuth({ connected: result.connected, user: result.user });
    showToast('GitHub connected!', 'success');
  } catch (err) {
    showPATForm();
    const errEl = $('opt-pat-error');
    if (errEl) errEl.textContent = err.message;
  }
}

function showPATForm() {
  const nc = $('card-not-connected');
  const pat = $('card-pat');
  if (nc) nc.classList.add('hidden');
  if (pat) pat.classList.remove('hidden');
}

function hidePATForm() {
  const nc = $('card-not-connected');
  const pat = $('card-pat');
  if (pat) pat.classList.add('hidden');
  if (nc) nc.classList.remove('hidden');
}

async function handlePATConnect() {
  const input = $('opt-pat-input');
  const errEl = $('opt-pat-error');
  const token = input?.value?.trim();
  if (errEl) errEl.textContent = '';

  if (!token || token.length < 10) {
    if (errEl) errEl.textContent = 'Please enter a valid Personal Access Token.';
    return;
  }

  try {
    const result = await sendToBackground(MessageTypes.PAT_AUTH, { pat: token });
    if (input) input.value = '';
    hidePATForm();
    renderAuth({ connected: result.connected, user: result.user });
    showToast('GitHub connected!', 'success');
  } catch (err) {
    if (errEl) errEl.textContent = err.message;
  }
}

async function handleDisconnect() {
  if (!confirm('Disconnect GitHub account from GFGHub?')) return;
  try {
    await sendToBackground(MessageTypes.GITHUB_DISCONNECT);
    renderAuth({ connected: false, user: null });
    showToast('Disconnected', 'success');
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

// ─── Repository Handlers ──────────────────────────────────────────────────────

async function loadRepositories() {
  const select = $('repo-select');
  if (!select) return;
  select.innerHTML = '<option value="">Loading…</option>';
  select.disabled = true;
  try {
    const repos = await sendToBackground(MessageTypes.REPO_LIST);
    select.innerHTML = '<option value="">— Select a repository —</option>' +
      repos.map(r => `<option value="${escapeHtml(r.fullName)}">${escapeHtml(r.fullName)}</option>`).join('');
  } catch (err) {
    select.innerHTML = '<option value="">Failed to load</option>';
    showToast('Failed to load repos: ' + err.message, 'error');
  } finally {
    select.disabled = false;
  }
}

async function handleSaveRepo() {
  const sel = $('repo-select');
  const errEl = $('repo-error');
  const fullName = sel?.value;
  if (!fullName) {
    if (errEl) errEl.textContent = 'Please select a repository.';
    return;
  }
  if (errEl) errEl.textContent = '';
  const [owner, name] = fullName.split('/');
  try {
    await sendToBackground(MessageTypes.REPO_SELECT, {
      repo: { owner, name, fullName },
      branch: $('branch-select')?.value || 'main',
    });
    showToast('Repository saved!', 'success');
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

async function handleCreateRepo() {
  const name = $('new-repo-name')?.value?.trim() || 'GeeksForGeeks-Solutions';
  const desc = $('new-repo-desc')?.value?.trim() || '';
  const isPrivate = $('new-repo-private')?.checked || false;
  const errEl = $('repo-error');
  if (errEl) errEl.textContent = '';

  try {
    const repo = await sendToBackground(MessageTypes.REPO_CREATE, {
      name, description: desc, private: isPrivate,
    });
    showToast(`Repository "${repo.name}" created!`, 'success');
    await sendToBackground(MessageTypes.REPO_SELECT, {
      repo: { owner: repo.fullName.split('/')[0], name: repo.name, fullName: repo.fullName, url: repo.url },
      branch: repo.defaultBranch || 'main',
    });
    const repoSel = $('repo-select');
    if (repoSel) {
      repoSel.innerHTML = `<option value="${escapeHtml(repo.fullName)}" selected>${escapeHtml(repo.fullName)}</option>`;
    }
  } catch (err) {
    if (errEl) errEl.textContent = err.message;
    showToast('Create failed: ' + err.message, 'error');
  }
}

async function handleSaveBranch() {
  const branch = $('branch-select')?.value || 'main';
  try {
    const settings = await sendToBackground(MessageTypes.SETTINGS_GET);
    await sendToBackground(MessageTypes.REPO_SELECT, { repo: settings?.selectedRepo, branch });
    showToast('Branch saved!', 'success');
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

// ─── Sync Settings ────────────────────────────────────────────────────────────

async function handleSaveSyncSettings() {
  const getCheck = (id) => $(id)?.checked ?? true;
  const getVal   = (id) => $(id)?.value ?? '';

  const settings = {
    autoSync:        getCheck('setting-autosync'),
    includeReadme:   getCheck('setting-readme'),
    notifications:   getCheck('setting-notifications'),
    debugLogging:    getCheck('setting-debug'),
    folderStructure: getVal('setting-folder') || 'difficulty',
  };
  try {
    await sendToBackground(MessageTypes.SETTINGS_SAVE, settings);
    showToast('Settings saved!', 'success');
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

// ─── Advanced ────────────────────────────────────────────────────────────────

async function handleClearHistory() {
  if (!confirm('Clear all sync history? This cannot be undone.')) return;
  try {
    await sendToBackground(MessageTypes.CLEAR_HISTORY);
    renderHistory([]);
    showToast('History cleared', 'success');
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

async function handleRetryPending() {
  try {
    await sendToBackground(MessageTypes.RETRY_FAILED);
    showToast('Retry triggered!', 'success');
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

async function handleClearAll() {
  if (!confirm('Clear ALL GFGHub data? This will disconnect your GitHub account and delete all sync history.')) return;
  try {
    await chrome.storage.local.clear();
    showToast('All data cleared.', 'success');
    setTimeout(() => window.location.reload(), 1500);
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

// ─── Boot ─────────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', function () {
  initNavigation();
  bindEvents();
  loadAll();
});
