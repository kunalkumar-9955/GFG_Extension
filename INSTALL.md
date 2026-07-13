# GFGHub – Quick Install Guide

## Step 1: Load in Chrome

1. Open Chrome → type `chrome://extensions/` in address bar → Enter
2. Enable **Developer Mode** (toggle, top-right corner)
3. Click **"Load unpacked"**
4. Navigate to and select: `C:\Users\Kunal Kumar\Desktop\gfg extension`
5. The GFGHub extension should appear with the green icon ✅

> If you see any errors, open the **"Errors"** button on the extension card.

---

## Step 2: Connect GitHub (PAT Method)

1. Click the **GFGHub icon** in Chrome toolbar
2. Click **"Use Personal Access Token instead"**
3. Create a token:
   - Go to: https://github.com/settings/tokens/new
   - Note: `GFGHub Extension`
   - Expiration: 90 days (or No expiration)
   - Scopes: ✅ **repo** (full control of private repositories)
   - Click **Generate token** → **Copy the token**
4. Paste the token into the GFGHub popup → Click **Connect with Token**
5. You should see your GitHub profile appear ✅

---

## Step 3: Select or Create a Repository

1. After connecting, click **⚙️ Settings** in the popup
2. Go to the **Repository** section
3. Either:
   - **Create New**: Enter `GeeksForGeeks-Solutions` → click Create
   - **Select Existing**: Click Refresh → select a repo → Save
4. The popup now shows your repository name ✅

---

## Step 4: Test the Extension

1. Go to a GFG problem: https://www.geeksforgeeks.org/problems/two-sum--150872/1
2. Open DevTools Console (F12) — you should see:
   ```
   [GFGHub][GFGAdapter] v2 loaded
   [GFGHub][ContentScript] GFGHub is active on this problem page ✅
   ```
3. Write a correct solution, click **Submit**
4. When the result shows "Accepted", watch for the **green overlay** in the top-right:
   ```
   🔄 GFGHub: Syncing to GitHub…
   ✅ GFGHub: Synced to GitHub!
   ```
5. Check your GitHub repo — the solution should be there!

---

## Verify on GitHub

Your repository will have this structure:
```
GeeksForGeeks-Solutions/
├── Easy/
│   └── Two-Sum/
│       ├── README.md        ← problem metadata
│       └── solution.cpp     ← your code
```

---

## Troubleshooting

| Issue | Solution |
|-------|---------|
| Extension doesn't load | Check `chrome://extensions/` for errors |
| No `[GFGHub]` logs | Make sure you're on `/problems/*` URL |
| PAT connection fails | Ensure token has `repo` scope |
| Sync indicator not showing | Open DevTools, check console for errors |
| Submit detected but no sync | Check if Auto Sync is ON in popup |
| Selector issue (wrong code) | Open console, run: `window.__GFGHub_GFGAdapter.getCurrentCode()` |

---

## Debug Console Commands

```js
// Run these on a GFG problem page (F12 → Console)

// Check all extraction:
const a = window.__GFGHub_GFGAdapter;
console.log({
  title: a.getProblemTitle(),
  difficulty: a.getDifficulty(),
  language: a.getSelectedLanguage(),
  code: a.getCurrentCode()?.substring(0, 100) + '...',
  submitBtn: !!a.findSubmitButton(),
});

// Test sync indicator:
window.__GFGHub_showSyncIndicator('success');

// Simulate accepted verdict:
window.__GFGHub_SubmissionDetector.onSubmitClicked();
```
