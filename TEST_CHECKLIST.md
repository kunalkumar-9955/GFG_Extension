# GFGHub – Test Checklist

Last updated: 2026-07-13

---

## How to Run Tests

1. Load the extension unpacked in Chrome (`chrome://extensions/` → Load unpacked → select `gfg extension/`)
2. Open a GFG problem: `https://www.geeksforgeeks.org/problems/two-sum--150872/1`
3. Open DevTools Console (F12) to watch `[GFGHub]` log messages
4. Follow each test case below

---

## Phase 1: Extension Loads ✅

| # | Test | Expected | Status |
|---|------|----------|--------|
| 1.1 | Load extension unpacked | No errors in `chrome://extensions/` | ☐ |
| 1.2 | Click GFGHub toolbar icon | Popup opens showing "Not Connected" state | ☐ |
| 1.3 | Click Settings button | Options page opens in new tab | ☐ |
| 1.4 | Open DevTools on popup | No console errors | ☐ |
| 1.5 | Open DevTools on options page | No console errors | ☐ |
| 1.6 | Open DevTools on GFG problem page | See `[GFGHub][ContentScript] GFGHub is active` | ☐ |
| 1.7 | Non-problem GFG page (e.g. homepage) | Content script silently inactive | ☐ |

---

## Phase 2: GitHub Authentication ✅

| # | Test | Expected | Status |
|---|------|----------|--------|
| 2.1 | Click "Connect with GitHub" in popup | OAuth redirect or message about backend | ☐ |
| 2.2 | Click "Use Personal Access Token" | PAT input panel shown | ☐ |
| 2.3 | Enter invalid PAT (wrong format) | Error message shown, no crash | ☐ |
| 2.4 | Enter valid PAT with `repo` scope | Connected state shown with avatar + username | ☐ |
| 2.5 | Reload extension, reopen popup | Still connected (token persisted) | ☐ |
| 2.6 | Click Disconnect | "Not Connected" state, token cleared | ☐ |
| 2.7 | Connect with expired/invalid token | Clear error message, no crash | ☐ |

---

## Phase 3: Repository Setup ✅

| # | Test | Expected | Status |
|---|------|----------|--------|
| 3.1 | After auth: go to Settings → Repository | Repository section shown | ☐ |
| 3.2 | Click "Refresh" in repo list | Repositories load from GitHub | ☐ |
| 3.3 | Select a repository → Save | Saved, shown in popup | ☐ |
| 3.4 | Create new repo "GeeksForGeeks-Solutions" | Repo created on GitHub, auto-selected | ☐ |
| 3.5 | Select branch → Save | Branch persisted | ☐ |

---

## Phase 4: GFG Page Detection ✅

Open browser console on a GFG problem page and verify:

| # | Test | Expected | Status |
|---|------|----------|--------|
| 4.1 | Navigate to `/problems/two-sum--150872/1` | `[GFGHub][ContentScript] GFGHub is active` in console | ☐ |
| 4.2 | In console: `window.__GFGHub_GFGAdapter.getProblemTitle()` | Returns "Two Sum" or similar | ☐ |
| 4.3 | `window.__GFGHub_GFGAdapter.getDifficulty()` | Returns "Easy", "Medium", or "Hard" | ☐ |
| 4.4 | `window.__GFGHub_GFGAdapter.getSelectedLanguage()` | Returns current language (e.g. "C++") | ☐ |
| 4.5 | `window.__GFGHub_GFGAdapter.getCurrentCode()` | Returns the current code in editor | ☐ |
| 4.6 | `window.__GFGHub_GFGAdapter.findSubmitButton()` | Returns the Submit button element | ☐ |
| 4.7 | Navigate away to a different GFG problem | Extension re-initializes on new problem | ☐ |

---

## Phase 5: Accepted Submission Detection ✅

| # | Test | Expected | Status |
|---|------|----------|--------|
| 5.1 | Submit a CORRECT solution | Sync indicator appears on page: "🔄 GFGHub: Syncing..." | ☐ |
| 5.2 | Sync completes successfully | Indicator changes to "✅ GFGHub: Synced to GitHub!" | ☐ |
| 5.3 | Popup shows last sync with problem name | Problem appears in "Last Synced" | ☐ |
| 5.4 | GitHub repo has new commit with correct file | File at `Easy/Two-Sum/solution.cpp` | ☐ |
| 5.5 | Submit WRONG ANSWER | No sync triggered, no indicator | ☐ |
| 5.6 | Submit COMPILATION ERROR | No sync triggered | ☐ |
| 5.7 | Submit RUNTIME ERROR | No sync triggered | ☐ |
| 5.8 | Submit TIME LIMIT EXCEEDED | No sync triggered | ☐ |

---

## Phase 6: Code Extraction ✅

| # | Test | Expected | Status |
|---|------|----------|--------|
| 6.1 | Submit C++ solution | `solution.cpp` pushed to GitHub | ☐ |
| 6.2 | Submit Java solution | `solution.java` pushed to GitHub | ☐ |
| 6.3 | Submit Python solution | `solution.py` pushed to GitHub | ☐ |
| 6.4 | Submit JavaScript solution | `solution.js` pushed to GitHub | ☐ |
| 6.5 | Edit code AFTER clicking Submit | Syncs the PRE-SUBMIT snapshot, not the edited version | ☐ |
| 6.6 | README.md generated | Contains title, difficulty, URL, language, date | ☐ |

---

## Phase 7: Duplicate Handling ✅

| # | Test | Expected | Status |
|---|------|----------|--------|
| 7.1 | Submit same correct code twice | Second submission NOT pushed (duplicate) | ☐ |
| 7.2 | Submit same problem with different (improved) code | Solution file UPDATED with new commit | ☐ |
| 7.3 | Solve same problem in C++, then Java | Both `solution.cpp` AND `solution.java` exist | ☐ |
| 7.4 | Solve same problem in Python again | `solution.py` updated, `solution.cpp` untouched | ☐ |

---

## Phase 8: Failure Handling ✅

| # | Test | Expected | Status |
|---|------|----------|--------|
| 8.1 | Disconnect internet before solving | Submission queued locally | ☐ |
| 8.2 | Reconnect internet | Auto-retry syncs the queued submission | ☐ |
| 8.3 | Revoke GitHub token | Extension shows pending, queues submission | ☐ |
| 8.4 | Click "Retry Failed Syncs" button | Queue processed immediately | ☐ |
| 8.5 | Delete the configured repo on GitHub | Error shown, submission stays queued | ☐ |

---

## Phase 9: Settings ✅

| # | Test | Expected | Status |
|---|------|----------|--------|
| 9.1 | Toggle Auto Sync OFF | No syncing when problems solved | ☐ |
| 9.2 | Toggle Auto Sync ON | Syncing resumes | ☐ |
| 9.3 | Disable "Include README" | Only `solution.*` pushed, no README.md | ☐ |
| 9.4 | Set Folder Structure to "Flat" | File at `Two-Sum/solution.cpp` (no difficulty prefix) | ☐ |
| 9.5 | Enable Debug Logging | Verbose `[GFGHub]` logs appear in console | ☐ |
| 9.6 | Clear History | History empty, stats reset to 0 | ☐ |

---

## Phase 10: Edge Cases ✅

| # | Test | Expected | Status |
|---|------|----------|--------|
| 10.1 | Submit during slow network (judging takes >5s) | Still detects verdict when it arrives | ☐ |
| 10.2 | Multiple rapid submissions | Each detected independently, no mix-up | ☐ |
| 10.3 | Problem with special chars in title (e.g. "N-Queens") | File path sanitized correctly | ☐ |
| 10.4 | Browser restart with queued sync | Queue retried on startup | ☐ |
| 10.5 | Extension reload (disable/enable) | Re-attaches to open GFG tabs | ☐ |
| 10.6 | GFG page full reload | Content script re-initializes | ☐ |
| 10.7 | SPA navigation between problems | Extension resets state for new problem | ☐ |
| 10.8 | No repository configured | Submission queued, user notified | ☐ |
| 10.9 | Rate limit hit (>5000 API calls/hour) | Graceful warning, retry after reset | ☐ |

---

## Console Debug Commands

Run these in browser DevTools on a GFG problem page:

```js
// Check if adapter loaded
window.__GFGHub_GFGAdapter

// Test all extraction methods
const a = window.__GFGHub_GFGAdapter;
console.log('Title:', a.getProblemTitle());
console.log('URL:', a.getProblemUrl());
console.log('Difficulty:', a.getDifficulty());
console.log('Language:', a.getSelectedLanguage());
console.log('Code length:', a.getCurrentCode()?.length);
console.log('Submit button:', a.findSubmitButton());
console.log('Is supported:', a.isSupportedProblemPage());

// Simulate an accepted verdict
window.__GFGHub_SubmissionDetector.onSubmitClicked();
// Then manually trigger accepted:
// window.__GFGHub_GFGAdapter._networkResultCallbacks[0]?.('accepted');

// Check sync indicator
window.__GFGHub_showSyncIndicator('success');
```
