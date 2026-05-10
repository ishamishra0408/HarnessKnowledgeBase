# Harness Knowledge Base

A local-first desktop knowledge base built with Electron. Import Markdown and text files, index them into searchable chunks, and ask natural language questions with cited answers — all running entirely on your machine with no external API calls.

## Features

- **Document import** — pick `.md` or `.txt` files from disk; they appear instantly in the sidebar
- **Metadata view** — filename, size, word count, and import date shown in the detail header
- **Document filtering** — live search across title and filename in the sidebar
- **Text indexing** — paragraph-aware chunking (~500 chars) with chunk count display
- **Citation-based Q&A** — keyword-overlap search returns answers with up to 3 cited source chunks
- **Notes persistence** — per-document Q&A notes saved to disk and restored on restart
- **Structured logging** — JSON-line logs written to `<userData>/logs/app-YYYY-MM-DD.log`
- **Architecture guardrails** — layer checker (`scripts/check-layers.js`) enforced on every test run

## Requirements

- [Node.js](https://nodejs.org/) 22 (via [nvm](https://github.com/nvm-sh/nvm) recommended)
- Electron is installed automatically via `npm install`

## Getting Started

```bash
# Install dependencies and run the smoke test
./init.sh

# Launch the app
npm start
```

`init.sh` sources nvm, switches to Node 22, runs `npm install`, and runs `npm test`.

## Usage

| Action | How |
|---|---|
| Import documents | Click **+ Import** in the sidebar → select `.md` / `.txt` files |
| Filter documents | Type in the filter box below the header |
| View document | Click any document name in the sidebar |
| Index a document | Open a document → click **Index** in the detail header |
| Ask a question | Q&A panel → **Ask** tab → type question → press **Ask** |
| Save notes | Q&A panel → **Notes** tab → fill in question + answer → **Save Note** |
| Delete a document | Open a document → click **Delete** |

## Project Structure

```
├── main.js                  — Electron main process; all IPC handlers
├── preload.js               — contextBridge (exposes window.kb.* to renderer)
├── renderer/
│   ├── index.html           — Single-page app shell
│   ├── renderer.js          — All UI logic (no Node.js access)
│   └── styles.css           — Dark theme, CSS variables
├── src/
│   ├── logger.js            — JSON-line logger (no Electron dependency)
│   └── services/
│       ├── chunker.js       — Paragraph-aware text chunker
│       ├── extractor.js     — Title / heading / firstPara extractor
│       └── qa-engine.js     — Keyword-overlap Q&A engine
├── scripts/
│   ├── smoke-test.js        — Structural smoke test + scope-control gates
│   ├── test-services.js     — 86 unit tests for pure-Node services
│   └── check-layers.js      — Architecture layer constraint checker
├── feature_list.json        — Feature status tracking (agent harness)
└── init.sh                  — Dev environment setup script
```

## Data Location

All user data is stored in Electron's `userData` directory (outside the repo):

```
<userData>/
  documents/               ← imported file copies
  chunks/<name>.json       ← indexed chunk arrays
  qa/<name>.json           ← saved notes per document
  documents-meta.json      ← metadata for all documents
  logs/app-YYYY-MM-DD.log  ← structured JSON-line log
```

No database. No build step. Changes to `renderer/` take effect on reload (`Ctrl+R`).

## Testing

```bash
# Full smoke test (file presence + syntax + 86 unit tests + layer check)
npm test

# Unit tests only
node scripts/test-services.js
```

## Architecture Notes

- **Renderer has no Node access** — `contextIsolation: true`, `nodeIntegration: false`; all IPC goes through `window.kb.*` exposed by `preload.js`
- **Services are pure Node** — `src/services/*.js` and `src/logger.js` have no Electron dependency and are independently unit-testable
- **Layer constraints** are enforced by `scripts/check-layers.js` on every `npm test` run; violations fail the build
- **No external APIs** — Q&A uses keyword overlap scoring; all processing is local
