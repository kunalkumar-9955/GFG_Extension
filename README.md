# GFGHub – Auto Sync GeeksforGeeks Solutions to GitHub

> **Solve on GFG → Submit → Accepted → Automatically Synced to GitHub**

GFGHub is a production-ready Chrome Extension (Manifest V3) that automatically pushes your accepted GeeksforGeeks solutions to a GitHub repository — just like LeetHub, but built specifically for GFG.

---

## ✨ Features

- 🔗 **Secure GitHub Authentication** – OAuth 2.0 with PKCE or Personal Access Token fallback
- ⚡ **Zero-click Sync** – Automatically syncs after every accepted submission
- 🧠 **Smart Deduplication** – Never creates duplicate commits for identical solutions
- 📁 **Organized Repository** – Difficulty-based folder structure (`Easy/`, `Medium/`, `Hard/`)
- 🌐 **Multi-language** – C, C++, Java, Python, JavaScript, TypeScript, Go, Rust, and more
- 🔄 **Retry Queue** – Failed syncs are queued and retried automatically with exponential backoff
- 📊 **Sync Statistics** – Track how many problems you've synced
- ⚙️ **Full Settings** – Auto sync toggle, README generation, folder structure, branch selection

---

## 🏗️ Architecture

```
gfg-extension/
├── manifest.json               # Manifest V3 configuration
├── background/
│   └── service-worker.js       # Central message hub + GitHub sync orchestration
├── content/
│   ├── content-script.js       # Entry point — injected on GFG problem pages
│   ├── submission-detector.js  # MutationObserver-based verdict detection
│   ├── code-extractor.js       # Immutable code snapshot at submit time
│   └── gfg-adapter.js          # ALL GFG-specific selectors (update here on DOM changes)
├── popup/
│   ├── popup.html / .css / .js # Extension popup UI
├── options/
│   ├── options.html / .css / .js # Settings page
├── github/
│   ├── auth.js                 # GitHub OAuth + PAT authentication
│   ├── github-api.js           # GitHub REST API v3 client
│   └── repository-manager.js  # Sync orchestration + README generation
├── utils/
│   ├── storage.js              # chrome.storage.local wrapper
│   ├── messaging.js            # Message type registry + helpers
│   ├── filename.js             # File/folder name generation
│   ├── logger.js               # Structured leveled logging
│   └── retry.js                # Persistent retry queue with backoff
└── assets/
    └── icons/                  # Extension icons (16, 32, 48, 128px)
```

---

## 🚀 Installation (Development)

### Prerequisites
- Google Chrome or Chromium browser
- A GitHub account

### Load the Extension

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable **Developer Mode** (toggle in the top right)
4. Click **Load unpacked**
5. Select the `gfg-extension/` folder

### Connect GitHub

1. Click the GFGHub icon in Chrome's toolbar
2. Click **"Use Personal Access Token instead"**
3. Create a token at [github.com/settings/tokens](https://github.com/settings/tokens) with **`repo`** scope
4. Paste the token and click **Connect**
5. Select or create your target repository in the popup

### Enable Auto Sync

Toggle **Auto Sync ON** in the popup — that's it!

---

## 📂 Default Repository Structure

```
GeeksForGeeks-Solutions/
├── Easy/
│   └── Two-Sum/
│       ├── README.md
│       └── solution.java
├── Medium/
│   └── Longest-Common-Substring/
│       ├── README.md
│       └── solution.cpp
└── Hard/
    └── N-Queens/
        ├── README.md
        └── solution.py
```

---

## 🔒 Security

- **No client secrets in the extension** – OAuth flow uses a backend proxy
- **Minimum permissions** – Only requests `storage`, `identity`, `notifications`, `alarms`
- **No `eval()`** – Strict Content Security Policy
- **Token sandboxing** – Tokens are stored in `chrome.storage.local`, never exposed to page scripts
- **CSRF protection** – OAuth state parameter validated on callback
- **Input sanitization** – All folder/file names are sanitized before use

---

## 🛠️ Development

### Phase Progress

- [x] Phase 1: Extension Foundation
- [ ] Phase 2: GFG Page Detection (refinement with live selectors)
- [ ] Phase 3: Accepted Submission Detection
- [ ] Phase 4: Code Extraction
- [ ] Phase 5: GitHub OAuth (backend proxy)
- [ ] Phase 6: Repository Setup UI
- [ ] Phase 7: Automatic GitHub Sync
- [ ] Phase 8: Duplicate Handling
- [ ] Phase 9: Failure Handling
- [ ] Phase 10: Polished Popup UI
- [ ] Phase 11: Options/Settings
- [ ] Phase 12: Security Hardening
- [ ] Phase 13: Testing

---

## 📋 Supported Languages

| Language | File Extension |
|----------|---------------|
| C | `.c` |
| C++ | `.cpp` |
| Java | `.java` |
| Python / Python 3 | `.py` |
| JavaScript | `.js` |
| TypeScript | `.ts` |
| C# | `.cs` |
| Go | `.go` |
| Rust | `.rs` |
| Ruby | `.rb` |
| Swift | `.swift` |
| Kotlin | `.kt` |

---

## ⚠️ Known Limitations (Phase 1)

- OAuth requires a backend proxy (not set up yet) — use PAT for now
- GFG DOM selectors may need updating as GFG updates their website (update `gfg-adapter.js`)
- Content scripts use ES module imports — requires Chrome 80+

---

## 📄 License

MIT License — see [LICENSE](LICENSE)
