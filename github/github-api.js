// =============================================================================
// GFGHub – GitHub REST API Client
// Wraps GitHub API v3 with proper error handling, rate limit awareness,
// and safe token usage (token never logged)
// =============================================================================

import { Logger } from '../utils/logger.js';

const logger = new Logger('GitHubAPI');
const GITHUB_API_BASE = 'https://api.github.com';

export class GitHubAPI {
  /**
   * @param {string} token – GitHub Personal Access Token or OAuth token
   */
  constructor(token) {
    if (!token) throw new Error('GitHubAPI requires an authentication token');
    this._token = token; // Private — never logged
  }

  // ─── Auth ─────────────────────────────────────────────────────────────────

  /**
   * Fetch the authenticated user's profile.
   * @returns {Promise<Object>}
   */
  async getAuthenticatedUser() {
    return this._request('GET', '/user');
  }

  // ─── Repositories ─────────────────────────────────────────────────────────

  /**
   * List repositories for the authenticated user.
   * @param {Object} opts
   * @param {string} opts.type – 'owner' | 'all' | 'public' | 'private'
   * @param {number} opts.perPage
   * @returns {Promise<Array>}
   */
  async listRepositories({ type = 'owner', perPage = 100 } = {}) {
    const repos = await this._paginate('/user/repos', { type, per_page: perPage });
    return repos.map(r => ({
      id: r.id,
      name: r.name,
      fullName: r.full_name,
      private: r.private,
      defaultBranch: r.default_branch,
      url: r.html_url,
      description: r.description,
    }));
  }

  /**
   * Create a new repository for the authenticated user.
   * @param {Object} opts
   * @param {string} opts.name
   * @param {string} opts.description
   * @param {boolean} opts.private
   * @param {boolean} opts.autoInit – Initialize with a README
   * @returns {Promise<Object>}
   */
  async createRepository({ name, description = '', private: isPrivate = false, autoInit = true }) {
    const data = await this._request('POST', '/user/repos', {
      name,
      description,
      private: isPrivate,
      auto_init: autoInit,
    });
    return {
      name: data.name,
      fullName: data.full_name,
      private: data.private,
      defaultBranch: data.default_branch,
      url: data.html_url,
    };
  }

  /**
   * Check if a repository exists.
   * @param {string} owner
   * @param {string} repo
   * @returns {Promise<boolean>}
   */
  async repositoryExists(owner, repo) {
    try {
      await this._request('GET', `/repos/${owner}/${repo}`);
      return true;
    } catch (e) {
      if (e.status === 404) return false;
      throw e;
    }
  }

  // ─── Branches ─────────────────────────────────────────────────────────────

  /**
   * List branches for a repository.
   * @param {string} owner
   * @param {string} repo
   * @returns {Promise<Array<{name: string, protected: boolean}>>}
   */
  async getBranches(owner, repo) {
    const branches = await this._paginate(`/repos/${owner}/${repo}/branches`);
    return branches.map(b => ({ name: b.name, protected: b.protected }));
  }

  // ─── File Operations ──────────────────────────────────────────────────────

  /**
   * Get file content (and SHA) from the repository.
   * Returns null if the file doesn't exist.
   * @param {string} owner
   * @param {string} repo
   * @param {string} path – Path within the repository
   * @param {string} branch
   * @returns {Promise<{content: string, sha: string, encoding: string} | null>}
   */
  async getFileContent(owner, repo, path, branch = 'main') {
    try {
      const encodedPath = encodePath(path);
      const data = await this._request(
        'GET',
        `/repos/${owner}/${repo}/contents/${encodedPath}`,
        null,
        { ref: branch }
      );
      return {
        content: atob(data.content.replace(/\n/g, '')), // base64 → string
        sha: data.sha,
        encoding: data.encoding,
      };
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  /**
   * Create or update a file in the repository.
   * If sha is provided, it updates. Otherwise, it creates.
   * @param {Object} opts
   * @returns {Promise<{sha: string, commitUrl: string}>}
   */
  async putFileContent({ owner, repo, path, content, message, branch = 'main', sha = null }) {
    const encodedPath = encodePath(path);
    const body = {
      message,
      content: toBase64(content), // UTF-8 safe base64
      branch,
    };
    if (sha) body.sha = sha;

    const data = await this._request(
      'PUT',
      `/repos/${owner}/${repo}/contents/${encodedPath}`,
      body
    );

    return {
      sha: data.content.sha,
      commitUrl: data.commit.html_url,
    };
  }

  /**
   * Create multiple files in a single commit using the Git Tree API.
   * More efficient than individual file puts when creating multiple files.
   * @param {Object} opts
   * @param {string} opts.owner
   * @param {string} opts.repo
   * @param {string} opts.branch
   * @param {string} opts.commitMessage
   * @param {Array<{path: string, content: string}>} opts.files
   * @returns {Promise<{commitUrl: string, commitSha: string}>}
   */
  async createCommit({ owner, repo, branch, commitMessage, files }) {
    // 1. Get the current branch ref
    const refData = await this._request('GET', `/repos/${owner}/${repo}/git/ref/heads/${branch}`);
    const latestCommitSha = refData.object.sha;

    // 2. Get the base tree SHA from the latest commit
    const commitData = await this._request('GET', `/repos/${owner}/${repo}/git/commits/${latestCommitSha}`);
    const baseTreeSha = commitData.tree.sha;

    // 3. Create blobs for each file
    const treeItems = await Promise.all(files.map(async (file) => {
      const blobData = await this._request('POST', `/repos/${owner}/${repo}/git/blobs`, {
        content: file.content,
        encoding: 'utf-8',
      });
      return {
        path: file.path,
        mode: '100644',
        type: 'blob',
        sha: blobData.sha,
      };
    }));

    // 4. Create a new tree
    const treeData = await this._request('POST', `/repos/${owner}/${repo}/git/trees`, {
      base_tree: baseTreeSha,
      tree: treeItems,
    });

    // 5. Create the commit
    const newCommit = await this._request('POST', `/repos/${owner}/${repo}/git/commits`, {
      message: commitMessage,
      tree: treeData.sha,
      parents: [latestCommitSha],
    });

    // 6. Update the branch ref
    await this._request('PATCH', `/repos/${owner}/${repo}/git/refs/heads/${branch}`, {
      sha: newCommit.sha,
      force: false,
    });

    return {
      commitSha: newCommit.sha,
      commitUrl: `https://github.com/${owner}/${repo}/commit/${newCommit.sha}`,
    };
  }

  // ─── Internal Request Helper ──────────────────────────────────────────────

  /**
   * Make an authenticated request to the GitHub API.
   * @param {string} method – HTTP method
   * @param {string} path – API path (relative to base)
   * @param {Object|null} body – Request body
   * @param {Object} queryParams – URL query parameters
   * @returns {Promise<any>} – Parsed JSON response
   */
  async _request(method, path, body = null, queryParams = {}) {
    let url = `${GITHUB_API_BASE}${path}`;

    // Append query params
    const params = new URLSearchParams(queryParams);
    const queryString = params.toString();
    if (queryString) url += `?${queryString}`;

    const options = {
      method,
      headers: {
        'Authorization': `Bearer ${this._token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    };

    if (body !== null) {
      options.body = JSON.stringify(body);
    }

    logger.debug(`GitHub API ${method} ${path}`);

    const response = await fetch(url, options);

    // Rate limit warning
    const remaining = response.headers.get('X-RateLimit-Remaining');
    if (remaining && parseInt(remaining) < 10) {
      logger.warn('GitHub API rate limit low', { remaining });
    }

    if (!response.ok) {
      let errorMessage = `GitHub API error: ${response.status}`;
      try {
        const errorBody = await response.json();
        errorMessage = errorBody.message || errorMessage;
      } catch (_) { /* ignore parse error */ }

      const error = new Error(errorMessage);
      error.status = response.status;
      throw error;
    }

    // Handle 204 No Content
    if (response.status === 204) return null;

    return response.json();
  }

  /**
   * Paginate through all pages of a GitHub API endpoint.
   * @param {string} path
   * @param {Object} params
   * @returns {Promise<Array>}
   */
  async _paginate(path, params = {}) {
    const allItems = [];
    let page = 1;
    const perPage = params.per_page || 100;

    while (true) {
      const items = await this._request('GET', path, null, { ...params, page, per_page: perPage });
      if (!items || items.length === 0) break;
      allItems.push(...items);
      if (items.length < perPage) break;
      page++;
    }

    return allItems;
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Encode a repository file path for use in GitHub API URLs.
 * Each path segment is encoded individually so forward slashes are preserved.
 * e.g. "Easy/Two-Sum/solution.cpp" → "Easy/Two-Sum/solution.cpp" (slashes kept)
 * @param {string} path
 * @returns {string}
 */
function encodePath(path) {
  return path
    .split('/')
    .map(segment => encodeURIComponent(segment))
    .join('/');
}

/**
 * Encode a string to Base64, correctly handling UTF-8 (e.g. Unicode in code).
 * Replaces the deprecated btoa(unescape(encodeURIComponent(str))) pattern.
 * @param {string} str
 * @returns {string} – Base64 encoded string
 */
function toBase64(str) {
  // TextEncoder → Uint8Array → Base64
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

