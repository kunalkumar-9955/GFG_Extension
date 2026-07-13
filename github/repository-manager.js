// =============================================================================
// GFGHub – Repository Manager
// Orchestrates syncing a solution to the GitHub repository
// Handles deduplication, create vs update logic, README generation
// =============================================================================

import { Logger } from '../utils/logger.js';
import { GitHubAPI } from './github-api.js';
import {
  buildFilePaths,
  generateCommitMessage,
  getFileExtension,
  sanitizeName,
} from '../utils/filename.js';

const logger = new Logger('RepoManager');

export class RepositoryManager {
  constructor(token) {
    this.api = new GitHubAPI(token);
  }

  // ─── Repository Setup ─────────────────────────────────────────────────────

  /**
   * Create a new repository.
   * @param {{ name: string, description: string, private: boolean }} data
   */
  async createRepository(data) {
    logger.info('Creating repository', { name: data.name });
    const repo = await this.api.createRepository({
      name: data.name || 'GeeksForGeeks-Solutions',
      description: data.description || 'My GeeksForGeeks solutions, auto-synced by GFGHub',
      private: data.private || false,
      autoInit: true, // Creates default branch and initial commit
    });
    logger.info('Repository created', { fullName: repo.fullName });
    return repo;
  }

  // ─── Solution Sync ────────────────────────────────────────────────────────

  /**
   * Sync an accepted solution to the GitHub repository.
   * @param {Object} submissionData
   * @param {{ owner: string, name: string, fullName: string }} repo
   * @param {string} branch
   * @param {{ includeReadme: boolean, folderStructure: string }} options
   * @returns {Promise<{ action: 'created'|'updated'|'skipped', commitUrl?: string, reason?: string }>}
   */
  async syncSolution(submissionData, repo, branch, options = {}) {
    const { includeReadme = true, folderStructure = 'difficulty' } = options;

    const { owner, name: repoName } = parseRepo(repo);

    const paths = buildFilePaths({
      problemTitle: submissionData.problemTitle,
      difficulty: submissionData.difficulty,
      language: submissionData.language,
      folderStructure,
    });

    logger.info('Syncing solution', {
      problem: submissionData.problemTitle,
      path: paths.solutionFile,
    });

    // ── Check for existing solution ──────────────────────────────────────────

    const existing = await this.api.getFileContent(owner, repoName, paths.solutionFile, branch);

    if (existing) {
      // Check if the code is identical — if so, skip
      if (existing.content.trim() === submissionData.code.trim()) {
        logger.info('Identical solution already exists – skipping', paths.solutionFile);
        return { action: 'skipped', reason: 'identicalCode' };
      }

      // Different code: update the existing solution
      return await this._updateSolution(
        owner, repoName, branch, paths, submissionData, existing.sha, includeReadme
      );
    }

    // ── Check for solution in another language ────────────────────────────────
    // (Other language files in the same folder are left untouched)

    // Create new solution
    return await this._createSolution(
      owner, repoName, branch, paths, submissionData, includeReadme
    );
  }

  // ─── Private Helpers ──────────────────────────────────────────────────────

  async _createSolution(owner, repo, branch, paths, data, includeReadme) {
    const files = [
      { path: paths.solutionFile, content: data.code },
    ];

    if (includeReadme) {
      files.push({
        path: paths.readmeFile,
        content: generateReadme(data),
      });
    }

    const commitMessage = generateCommitMessage('Add', data.problemTitle, data.language);

    try {
      const result = await this.api.createCommit({
        owner, repo, branch, commitMessage, files,
      });
      logger.info('Solution created', { commitUrl: result.commitUrl });
      return { action: 'created', commitUrl: result.commitUrl };
    } catch (error) {
      // Fallback to individual file PUT if tree API fails
      logger.warn('Tree API failed, falling back to individual file PUT', error.message);
      return await this._createSolutionFallback(owner, repo, branch, paths, data, includeReadme, commitMessage);
    }
  }

  async _createSolutionFallback(owner, repo, branch, paths, data, includeReadme, commitMessage) {
    let commitResult;

    // Create solution file
    commitResult = await this.api.putFileContent({
      owner, repo,
      path: paths.solutionFile,
      content: data.code,
      message: commitMessage,
      branch,
    });

    // Create README
    if (includeReadme) {
      await this.api.putFileContent({
        owner, repo,
        path: paths.readmeFile,
        content: generateReadme(data),
        message: `docs: Add README for ${data.problemTitle}`,
        branch,
      });
    }

    return { action: 'created', commitUrl: commitResult.commitUrl };
  }

  async _updateSolution(owner, repo, branch, paths, data, existingSha, includeReadme) {
    const commitMessage = generateCommitMessage('Update', data.problemTitle, data.language);

    // Update solution file
    const result = await this.api.putFileContent({
      owner, repo,
      path: paths.solutionFile,
      content: data.code,
      message: commitMessage,
      branch,
      sha: existingSha,
    });

    // Update README if it exists
    if (includeReadme) {
      const existingReadme = await this.api.getFileContent(owner, repo, paths.readmeFile, branch);
      await this.api.putFileContent({
        owner, repo,
        path: paths.readmeFile,
        content: generateReadme(data),
        message: `docs: Update README for ${data.problemTitle}`,
        branch,
        sha: existingReadme?.sha || null,
      });
    }

    logger.info('Solution updated', { commitUrl: result.commitUrl });
    return { action: 'updated', commitUrl: result.commitUrl };
  }
}

// ─── README Generator ─────────────────────────────────────────────────────────

function generateReadme(data) {
  const {
    problemTitle,
    problemUrl,
    difficulty = 'Unknown',
    language,
    description,
    solvedAt,
  } = data;

  const date = solvedAt
    ? new Date(solvedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
    : new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  let readme = `# ${problemTitle}\n\n`;
  readme += `| Property | Value |\n`;
  readme += `|----------|-------|\n`;
  readme += `| **Difficulty** | ${difficulty} |\n`;
  readme += `| **Language** | ${language} |\n`;
  readme += `| **Solved On** | ${date} |\n`;
  readme += `| **Problem Link** | [View on GeeksforGeeks](${problemUrl}) |\n\n`;

  if (description && description.length > 0 && description.length <= 500) {
    // Only include short descriptions to avoid copyright concerns
    readme += `## Problem Summary\n\n${description}\n\n`;
  }

  readme += `## Solution\n\n`;
  readme += `See the solution file in this directory.\n\n`;
  readme += `---\n`;
  readme += `*Auto-synced by [GFGHub](https://github.com/your-repo/gfg-hub) Chrome Extension*\n`;

  return readme;
}

// ─── Repo Parsing ─────────────────────────────────────────────────────────────

/**
 * Extract owner and name from a repository object.
 * Supports { owner, name }, { fullName: 'owner/repo' }, or { name: 'owner/repo' }.
 */
function parseRepo(repo) {
  if (repo.owner && repo.name) {
    return { owner: repo.owner, name: repo.name };
  }
  const fullName = repo.fullName || repo.name;
  const [owner, name] = fullName.split('/');
  if (!owner || !name) throw new Error(`Invalid repository reference: ${JSON.stringify(repo)}`);
  return { owner, name };
}
