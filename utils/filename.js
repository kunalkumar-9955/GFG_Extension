// =============================================================================
// GFGHub – Filename Utility
// Generates safe, consistent file and folder names for the GitHub repository
// =============================================================================

// ─── Language Extension Map ──────────────────────────────────────────────────

export const LANGUAGE_EXTENSIONS = {
  'c':           '.c',
  'c++':         '.cpp',
  'cpp':         '.cpp',
  'java':        '.java',
  'python':      '.py',
  'python 3':    '.py',
  'python3':     '.py',
  'javascript':  '.js',
  'js':          '.js',
  'typescript':  '.ts',
  'ts':          '.ts',
  'c#':          '.cs',
  'csharp':      '.cs',
  'go':          '.go',
  'golang':      '.go',
  'rust':        '.rs',
  'ruby':        '.rb',
  'swift':       '.swift',
  'kotlin':      '.kt',
  'scala':       '.scala',
  'php':         '.php',
  'r':           '.r',
  'perl':        '.pl',
  'haskell':     '.hs',
  'lua':         '.lua',
  'dart':        '.dart',
};

/**
 * Get the file extension for a given language string.
 * @param {string} language
 * @returns {string} – e.g. '.cpp'
 */
export function getFileExtension(language) {
  if (!language) return '.txt';
  const normalized = language.trim().toLowerCase();
  return LANGUAGE_EXTENSIONS[normalized] || '.txt';
}

/**
 * Sanitize a string for use as a file/folder name.
 * - Replaces spaces and separators with hyphens
 * - Removes unsafe characters
 * - Collapses consecutive hyphens
 * - Trims leading/trailing hyphens
 * - Max length: 100 characters
 * @param {string} name
 * @returns {string}
 */
export function sanitizeName(name) {
  if (!name) return 'Unknown';
  return name
    .trim()
    .replace(/[\s_/\\]+/g, '-')           // spaces/underscores/slashes → hyphen
    .replace(/[^a-zA-Z0-9\-\.]/g, '')     // remove unsafe chars
    .replace(/-{2,}/g, '-')               // collapse consecutive hyphens
    .replace(/^-+|-+$/g, '')              // trim leading/trailing hyphens
    .substring(0, 100)                    // max length
    || 'Unknown';
}

/**
 * Build the full repository path for a solution file.
 * Structure depends on the folderStructure setting.
 *
 * 'difficulty' (default):
 *   Easy/Two-Sum/solution.java
 *
 * 'flat':
 *   Two-Sum/solution.java
 *
 * @param {Object} params
 * @param {string} params.problemTitle
 * @param {string} params.difficulty
 * @param {string} params.language
 * @param {string} params.folderStructure
 * @returns {{ folder: string, solutionFile: string, readmeFile: string }}
 */
export function buildFilePaths({ problemTitle, difficulty, language, folderStructure = 'difficulty' }) {
  const safeProblemName = sanitizeName(problemTitle);
  const extension = getFileExtension(language);
  const safeDifficulty = sanitizeDifficulty(difficulty);

  let folder;
  if (folderStructure === 'flat') {
    folder = safeProblemName;
  } else {
    // Default: difficulty-based folder structure
    folder = `${safeDifficulty}/${safeProblemName}`;
  }

  return {
    folder,
    solutionFile: `${folder}/solution${extension}`,
    readmeFile:   `${folder}/README.md`,
  };
}

/**
 * Generate the solution filename (without folder path).
 * Used when checking for existing language-specific files.
 * @param {string} language
 * @returns {string} – e.g. 'solution.cpp'
 */
export function getSolutionFilename(language) {
  return `solution${getFileExtension(language)}`;
}

/**
 * Normalize difficulty to a safe folder name.
 * @param {string} difficulty
 * @returns {string}
 */
export function sanitizeDifficulty(difficulty) {
  if (!difficulty) return 'Uncategorized';
  const lower = difficulty.trim().toLowerCase();
  if (lower === 'easy' || lower === 'school') return 'Easy';
  if (lower === 'medium' || lower === 'basic') return 'Medium';
  if (lower === 'hard') return 'Hard';
  return 'Uncategorized';
}

/**
 * Generate a commit message for a new or updated solution.
 * @param {string} action – 'Add' | 'Update'
 * @param {string} problemTitle
 * @param {string} language
 * @returns {string}
 */
export function generateCommitMessage(action, problemTitle, language) {
  return `${action} solution: ${problemTitle} [${language}]`;
}
