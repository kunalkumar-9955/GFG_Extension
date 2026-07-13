// =============================================================================
// GFGHub – Background Service Worker (MV3 / ES Module)
//
// ALL imports are STATIC (at the top of the file).
// Dynamic import() is forbidden in ServiceWorkerGlobalScope by the HTML spec
// and will crash Chrome MV3 service workers.
// =============================================================================

// ─── Static Imports (the ONLY correct way in MV3 service workers) ─────────────
import { Logger }            from '../utils/logger.js';
import { Storage }           from '../utils/storage.js';
import { MessageTypes, sendToPopup } from '../utils/messaging.js';
import { GitHubAuth }        from '../github/auth.js';          // ← was dynamic
import { GitHubAPI }         from '../github/github-api.js';
import { RepositoryManager } from '../github/repository-manager.js';
import { RetryQueue }        from '../utils/retry.js';

const logger = new Logger('ServiceWorker');

// ─── Initialization ──────────────────────────────────────────────────────────

logger.info('GFGHub Service Worker initializing…');

// Wire RetryQueue's sync function so it can call performSync directly
// (a service worker cannot send messages to itself via chrome.runtime.sendMessage)
RetryQueue.setSyncFunction(async (submissionData) => {
  const token = await Storage.get('githubToken');
  const repo  = await Storage.get('selectedRepo');
  if (!token) throw new Error('Not authenticated');
  if (!repo)  throw new Error('No repository configured');
  return await performSync(submissionData, token, repo);
});

// Alarm for periodic retry – create idempotently (clear first)
chrome.alarms.clear('retryFailedSyncs', () => {
  chrome.alarms.create('retryFailedSyncs', { periodInMinutes: 5 });
});

// ─── Extension Lifecycle ─────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  logger.info('Extension installed/updated', { reason: details.reason });

  if (details.reason === 'install') {
    await Storage.setDefaults({
      autoSync:        true,
      notifications:   true,
      includeReadme:   true,
      debugLogging:    false,
      defaultBranch:   'main',
      folderStructure: 'difficulty',   // 'difficulty' | 'flat'
      syncHistory:     [],
      pendingQueue:    [],
      stats:           { totalSynced: 0, lastSyncDate: null },
    });
    logger.info('Default settings initialized');
    // Guide the user to the options page on first install
    chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html') });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  logger.info('Browser started – checking pending sync queue');
  await RetryQueue.processPending();
});

// ─── Alarm Handler ───────────────────────────────────────────────────────────

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'retryFailedSyncs') {
    logger.info('Alarm fired: retrying failed syncs');
    await RetryQueue.processPending();
  }
});

// ─── Message Router ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) {
    logger.warn('Received malformed message', message);
    return false;
  }

  logger.debug('Message received', { type: message.type, from: sender.tab?.url });

  handleMessage(message, sender)
    .then((response) => sendResponse({ success: true,  data:  response         }))
    .catch((err)     => {
      logger.error('Message handler error', { type: message.type, error: err.message });
      sendResponse({ success: false, error: err.message });
    });

  return true; // Keep channel open for async response
});

// ─── Message Handlers ────────────────────────────────────────────────────────

async function handleMessage(message, sender) {
  switch (message.type) {

    // ── Auth ──────────────────────────────────────────────────────────────
    case MessageTypes.GITHUB_AUTH_START:
      return await handleGitHubAuthStart();

    case 'PAT_AUTH':
      return await handlePATAuth(message.data);

    case MessageTypes.GITHUB_AUTH_CALLBACK:
      return await handleGitHubAuthCallback(message.data);

    case MessageTypes.GITHUB_DISCONNECT:
      return await handleGitHubDisconnect();

    case MessageTypes.GET_AUTH_STATUS:
      return await handleGetAuthStatus();

    // ── Repository ────────────────────────────────────────────────────────
    case MessageTypes.REPO_LIST:
      return await handleListRepositories();

    case MessageTypes.REPO_CREATE:
      return await handleCreateRepository(message.data);

    case MessageTypes.REPO_SELECT:
      return await handleSelectRepository(message.data);

    case MessageTypes.REPO_GET_BRANCHES:
      return await handleGetBranches(message.data);

    // ── Sync ──────────────────────────────────────────────────────────────
    case MessageTypes.SUBMISSION_ACCEPTED:
      return await handleAcceptedSubmission(message.data, sender);

    case MessageTypes.RETRY_FAILED:
      return await RetryQueue.processPending();

    case MessageTypes.GET_SYNC_STATUS:
      return await handleGetSyncStatus();

    case MessageTypes.GET_STATS:
      return await handleGetStats();

    // ── Settings ──────────────────────────────────────────────────────────
    case MessageTypes.SETTINGS_GET:
      return await Storage.getAll();

    case MessageTypes.SETTINGS_SAVE:
      return await Storage.saveSettings(message.data);

    case MessageTypes.CLEAR_HISTORY:
      return await handleClearHistory();

    // ── Utility ───────────────────────────────────────────────────────────
    case MessageTypes.PING:
      return { alive: true, version: chrome.runtime.getManifest().version };

    default:
      logger.warn('Unknown message type', message.type);
      throw new Error(`Unknown message type: ${message.type}`);
  }
}

// ─── Auth Handlers ───────────────────────────────────────────────────────────
// GitHubAuth is now a STATIC import at the top of this file —
// no dynamic import() calls anywhere below this line.

async function handleGitHubAuthStart() {
  return await GitHubAuth.startOAuthFlow();
}

async function handlePATAuth(data) {
  if (!data?.pat) throw new Error('No Personal Access Token provided');
  return await GitHubAuth.authenticateWithPAT(data.pat);
}

async function handleGitHubAuthCallback(data) {
  return await GitHubAuth.handleCallback(data);
}

async function handleGitHubDisconnect() {
  await GitHubAuth.disconnect();
  await Storage.remove(['githubToken', 'githubUser', 'selectedRepo', 'selectedBranch']);
  logger.info('GitHub account disconnected');
  return { disconnected: true };
}

async function handleGetAuthStatus() {
  const token = await Storage.get('githubToken');
  const user  = await Storage.get('githubUser');
  return { connected: !!token, user: user || null };
}

// ─── Repository Handlers ─────────────────────────────────────────────────────

async function handleListRepositories() {
  const token = await Storage.get('githubToken');
  if (!token) throw new Error('Not authenticated with GitHub');
  const api = new GitHubAPI(token);
  return await api.listRepositories();
}

async function handleCreateRepository(data) {
  const token = await Storage.get('githubToken');
  if (!token) throw new Error('Not authenticated with GitHub');
  const manager = new RepositoryManager(token);
  return await manager.createRepository(data);
}

async function handleSelectRepository(data) {
  await Storage.set('selectedRepo',  data.repo);
  await Storage.set('selectedBranch', data.branch || 'main');
  logger.info('Repository selected', { repo: data.repo?.fullName, branch: data.branch });
  return { saved: true };
}

async function handleGetBranches(data) {
  const token = await Storage.get('githubToken');
  if (!token) throw new Error('Not authenticated with GitHub');
  const api = new GitHubAPI(token);
  return await api.getBranches(data.owner, data.repo);
}

// ─── Sync Handlers ───────────────────────────────────────────────────────────

async function handleAcceptedSubmission(submissionData, _sender) {
  logger.info('Accepted submission received', {
    title: submissionData?.problemTitle,
    lang:  submissionData?.language,
  });

  const validation = validateSubmissionData(submissionData);
  if (!validation.valid) {
    logger.warn('Invalid submission data', validation.errors);
    throw new Error(`Invalid submission data: ${validation.errors.join(', ')}`);
  }

  const autoSync = await Storage.get('autoSync');
  if (autoSync === false) {
    logger.info('Auto sync is OFF – skipping');
    return { skipped: true, reason: 'autoSyncOff' };
  }

  const token = await Storage.get('githubToken');
  if (!token) {
    logger.warn('Not authenticated – queuing submission');
    await RetryQueue.enqueue(submissionData, 'notAuthenticated');
    await notifyUser('authRequired');
    return { queued: true, reason: 'notAuthenticated' };
  }

  const repo = await Storage.get('selectedRepo');
  if (!repo) {
    logger.warn('No repository configured – queuing submission');
    await RetryQueue.enqueue(submissionData, 'noRepoConfigured');
    await notifyUser('repoRequired');
    return { queued: true, reason: 'noRepoConfigured' };
  }

  // First attempt — enqueue on failure for later retry
  try {
    return await performSync(submissionData, token, repo);
  } catch (err) {
    await RetryQueue.enqueue(submissionData, err.message);
    throw err;
  }
}

/**
 * Perform the actual GitHub sync.
 * Called by handleAcceptedSubmission (first attempt) AND by RetryQueue.
 */
async function performSync(submissionData, token, repo) {
  const branch         = (await Storage.get('selectedBranch'))  || 'main';
  const includeReadme  = (await Storage.get('includeReadme'))   !== false;
  const folderStructure = (await Storage.get('folderStructure')) || 'difficulty';

  const manager = new RepositoryManager(token);
  let result;

  try {
    result = await manager.syncSolution(
      submissionData, repo, branch,
      { includeReadme, folderStructure }
    );
  } catch (error) {
    logger.error('Sync failed', { error: error.message, problem: submissionData.problemTitle });
    await sendToPopup(MessageTypes.SYNC_FAILED, {
      problem: submissionData.problemTitle,
      error:   error.message,
    });
    throw error; // Let caller decide whether to enqueue
  }

  if (result.skipped) {
    logger.info('Sync skipped – duplicate submission', result.reason);
    return result;
  }

  // Record + notify on success
  await recordSyncSuccess(submissionData, result);

  await sendToPopup(MessageTypes.SYNC_SUCCESS, {
    problem:   submissionData.problemTitle,
    language:  submissionData.language,
    commitUrl: result.commitUrl,
  });

  await showSyncNotification(submissionData, result);

  logger.info('✅ Sync completed', { commitUrl: result.commitUrl });
  return result;
}

async function handleGetSyncStatus() {
  const pending = await RetryQueue.getQueue();
  const history = (await Storage.get('syncHistory')) || [];
  return {
    pending:  pending.length,
    lastSync: history[0] || null,
    history:  history.slice(0, 10),
  };
}

async function handleGetStats() {
  const stats   = (await Storage.get('stats')) || { totalSynced: 0, lastSyncDate: null };
  const pending = await RetryQueue.getQueue();
  return { ...stats, pendingCount: pending.length };
}

async function handleClearHistory() {
  await Storage.set('syncHistory', []);
  await Storage.set('stats', { totalSynced: 0, lastSyncDate: null });
  logger.info('Sync history cleared');
  return { cleared: true };
}

// ─── Notification Helpers ─────────────────────────────────────────────────────

async function showSyncNotification(submissionData, _result) {
  const enabled = (await Storage.get('notifications')) !== false;
  if (!enabled) return;
  chrome.notifications.create({
    type:     'basic',
    iconUrl:  chrome.runtime.getURL('assets/icons/icon48.png'),
    title:    '✅ GFGHub – Solution Synced!',
    message:  `${submissionData.problemTitle} [${submissionData.language}] pushed to GitHub`,
    priority: 1,
  });
}

async function notifyUser(reason) {
  const enabled = (await Storage.get('notifications')) !== false;
  if (!enabled) return;
  const messages = {
    authRequired: 'Please connect your GitHub account in GFGHub.',
    repoRequired: 'Please select a GitHub repository in GFGHub.',
  };
  chrome.notifications.create({
    type:     'basic',
    iconUrl:  chrome.runtime.getURL('assets/icons/icon48.png'),
    title:    '⚠️ GFGHub – Action Required',
    message:  messages[reason] || 'Action required in GFGHub.',
    priority: 2,
  });
}

// ─── Validation ───────────────────────────────────────────────────────────────

function validateSubmissionData(data) {
  const errors = [];
  if (!data)               { errors.push('data is null'); return { valid: false, errors }; }
  if (!data.problemTitle)  errors.push('missing problemTitle');
  if (!data.problemUrl)    errors.push('missing problemUrl');
  if (!data.code)          errors.push('missing code');
  if (!data.language)      errors.push('missing language');
  if (!data.submissionId)  errors.push('missing submissionId');
  return { valid: errors.length === 0, errors };
}

// ─── History Recording ────────────────────────────────────────────────────────

async function recordSyncSuccess(submissionData, result) {
  const history = (await Storage.get('syncHistory')) || [];
  const stats   = (await Storage.get('stats'))       || { totalSynced: 0, lastSyncDate: null };

  const entry = {
    problemTitle: submissionData.problemTitle,
    problemUrl:   submissionData.problemUrl,
    language:     submissionData.language,
    difficulty:   submissionData.difficulty || 'Unknown',
    syncedAt:     new Date().toISOString(),
    commitUrl:    result.commitUrl || null,
    action:       result.action    || 'created',
  };

  history.unshift(entry);
  if (history.length > 100) history.pop(); // Keep last 100

  stats.totalSynced  = (stats.totalSynced || 0) + 1;
  stats.lastSyncDate = entry.syncedAt;

  await Storage.set('syncHistory', history);
  await Storage.set('stats',       stats);
}

logger.info('GFGHub Service Worker ready ✅');
