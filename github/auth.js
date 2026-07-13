// =============================================================================
// GFGHub – GitHub Authentication
// Implements GitHub OAuth using chrome.identity.launchWebAuthFlow
// The client secret is NOT stored in the extension.
// We use GitHub's Device Flow or a minimal backend proxy for the token exchange.
//
// ARCHITECTURE NOTE:
// Option A (Recommended for production): Use a small backend to protect the
// client secret. The extension sends the auth code to the backend, which
// exchanges it for a token and returns it.
//
// Option B (Development fallback): Use a GitHub Personal Access Token (PAT).
// The user manually creates a PAT with 'repo' scope and pastes it.
// This option is simpler but requires user education.
//
// For Phase 1, we implement the PAT flow so the extension works without a
// backend. The OAuth flow will be implemented in Phase 5 using a proxy.
// =============================================================================

import { Storage } from '../utils/storage.js';
import { Logger } from '../utils/logger.js';
import { GitHubAPI } from './github-api.js';

const logger = new Logger('GitHubAuth');

// ─── OAuth Configuration ──────────────────────────────────────────────────────
// Replace these with your real OAuth app credentials.
// The CLIENT_SECRET must NEVER be in the extension — it lives in the backend.
// See: https://docs.github.com/en/apps/oauth-apps/building-oauth-apps

const OAUTH_CONFIG = {
  // This is the client ID of your GitHub OAuth App (safe to be in the extension)
  clientId: '__GITHUB_OAUTH_CLIENT_ID__',
  // Your backend proxy URL for token exchange (see backend/auth-proxy/README.md)
  backendUrl: '__AUTH_BACKEND_URL__',
  // Scopes: 'repo' for private repos, 'public_repo' for only public
  scope: 'repo user:email',
  redirectUri: chrome.identity.getRedirectURL('github'),
};

export const GitHubAuth = {

  // ── OAuth Flow ────────────────────────────────────────────────────────────

  /**
   * Start the GitHub OAuth flow using chrome.identity.launchWebAuthFlow.
   * The authorization code is exchanged via the backend proxy.
   * @returns {Promise<{connected: boolean, user: Object}>}
   */
  async startOAuthFlow() {
    logger.info('Starting GitHub OAuth flow');

    const state = generateState();
    await Storage.set('oauthState', state);

    const authUrl = buildAuthUrl(state);
    logger.debug('OAuth URL built', { redirectUri: OAUTH_CONFIG.redirectUri });

    let redirectUrl;
    try {
      redirectUrl = await chrome.identity.launchWebAuthFlow({
        url: authUrl,
        interactive: true,
      });
    } catch (error) {
      logger.error('OAuth flow failed or cancelled', error.message);
      throw new Error('GitHub authorization was cancelled or failed.');
    }

    if (!redirectUrl) {
      throw new Error('No redirect URL received from GitHub.');
    }

    return await this.handleCallback({ redirectUrl });
  },

  /**
   * Handle the OAuth callback and exchange the code for a token.
   * @param {{ redirectUrl: string }} data
   */
  async handleCallback({ redirectUrl }) {
    logger.info('Handling OAuth callback');

    const url = new URL(redirectUrl);
    const code = url.searchParams.get('code');
    const returnedState = url.searchParams.get('state');
    const error = url.searchParams.get('error');

    if (error) {
      throw new Error(`GitHub OAuth error: ${error}`);
    }

    // CSRF protection: validate state
    const savedState = await Storage.get('oauthState');
    await Storage.remove('oauthState');
    if (!savedState || returnedState !== savedState) {
      throw new Error('OAuth state mismatch – possible CSRF attack');
    }

    if (!code) {
      throw new Error('No authorization code received from GitHub');
    }

    // Exchange code for token via backend proxy
    const token = await exchangeCodeForToken(code);

    // Fetch user info to verify the token
    const api = new GitHubAPI(token);
    const user = await api.getAuthenticatedUser();

    // Persist (token never logged)
    await Storage.saveToken(token);
    await Storage.set('githubUser', {
      login: user.login,
      name: user.name,
      avatarUrl: user.avatar_url,
      profileUrl: user.html_url,
    });

    logger.info('GitHub authentication successful', { user: user.login });
    return { connected: true, user: { login: user.login, name: user.name, avatarUrl: user.avatar_url } };
  },

  // ── PAT Flow (Development Fallback) ───────────────────────────────────────

  /**
   * Authenticate using a Personal Access Token.
   * Validates the token by fetching the user profile.
   * @param {string} pat – Personal Access Token
   * @returns {Promise<{connected: boolean, user: Object}>}
   */
  async authenticateWithPAT(pat) {
    if (!pat || pat.trim().length < 10) {
      throw new Error('Invalid Personal Access Token');
    }

    const token = pat.trim();
    const api = new GitHubAPI(token);

    let user;
    try {
      user = await api.getAuthenticatedUser();
    } catch (error) {
      throw new Error('Invalid token or insufficient permissions. Make sure the token has "repo" scope.');
    }

    // Persist
    await Storage.saveToken(token);
    await Storage.set('githubUser', {
      login: user.login,
      name: user.name || user.login,
      avatarUrl: user.avatar_url,
      profileUrl: user.html_url,
    });

    logger.info('PAT authentication successful', { user: user.login });
    return {
      connected: true,
      user: { login: user.login, name: user.name || user.login, avatarUrl: user.avatar_url },
    };
  },

  // ── Disconnect ────────────────────────────────────────────────────────────

  async disconnect() {
    await Storage.clearToken();
    logger.info('GitHub account disconnected');
  },

  // ── State Check ───────────────────────────────────────────────────────────

  async getStatus() {
    const token = await Storage.getToken();
    const user = await Storage.get('githubUser');
    return { connected: !!token, user: user || null };
  },
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function buildAuthUrl(state) {
  const params = new URLSearchParams({
    client_id: OAUTH_CONFIG.clientId,
    redirect_uri: OAUTH_CONFIG.redirectUri,
    scope: OAUTH_CONFIG.scope,
    state,
    allow_signup: 'false',
  });
  return `https://github.com/login/oauth/authorize?${params}`;
}

function generateState() {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return Array.from(array, b => b.toString(16).padStart(2, '0')).join('');
}

async function exchangeCodeForToken(code) {
  // In Phase 5, this will call the backend proxy.
  // For now, throw a clear error directing to the PAT flow.
  const backendUrl = OAUTH_CONFIG.backendUrl;

  if (backendUrl.startsWith('__')) {
    throw new Error(
      'OAuth backend not configured. Please use a Personal Access Token for now. ' +
      'See the extension settings page to connect with a PAT.'
    );
  }

  const response = await fetch(`${backendUrl}/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Token exchange failed: ${response.status} – ${body}`);
  }

  const data = await response.json();
  if (!data.access_token) {
    throw new Error('Backend did not return an access token');
  }

  return data.access_token;
}
