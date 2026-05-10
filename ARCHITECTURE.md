# Architecture — Knowledge Base Electron App

## Reality Check

The current implementation is **vanilla JavaScript + plain HTML/CSS**, not the TypeScript/React
stack described in an earlier planning document. This file reflects the code that actually exists.

## Project Layout

```
/
├── main.js           — Electron main process; IPC handlers; data-dir bootstrap
├── preload.js        — contextBridge bridge (window.kb.*) between main and renderer
├── renderer/
│   ├── index.html    — Single-page shell; split-pane layout (sidebar + content)
│   ├── renderer.js   — All UI logic: doc list, detail view, Q&A form, resizer
│   └── styles.css    — Dark-theme CSS variables; flex layout
├── package.json      — Electron dependency; npm start / npm test scripts
├── init.sh           — Agent startup: install → smoke test → print start command
└── data/             — NOT committed; seeded at runtime by main.js into userData
```

## Electron Layers

### Main Process (`main.js`)

Owns the Node.js process. Responsibilities:

- Creates `BrowserWindow` with `contextIsolation: true`, `nodeIntegration: false`.
- Bootstraps two data directories under `app.getPath('userData')`:
  - `documents/` — copies of imported files (`.md`, `.txt`)
  - `qa/`        — one JSON file per document storing Q&A entries
- Seeds `documents/welcome.md` on first run if `documents/` is empty.
- Registers IPC handlers (see table below).

**IPC channels**

| Channel         | Direction       | Payload in            | Payload out            |
|-----------------|-----------------|-----------------------|------------------------|
| `docs:list`     | renderer → main | —                     | `[{name, path}]`       |
| `docs:read`     | renderer → main | `docPath`             | file content string    |
| `docs:stat`     | renderer → main | `docPath`             | `{size, words, mtime}` |
| `docs:import`   | renderer → main | —                     | `[{name, path}]` or `null` |
| `qa:load`       | renderer → main | `docName`             | `[{q, a}]`             |
| `qa:save`       | renderer → main | `docName`, `[{q, a}]` | `true`                 |
| `dirs:data`     | renderer → main | —                     | absolute path string   |

### Preload (`preload.js`)

Exposes `window.kb` with exactly the channels above. No other Node APIs reach the renderer.

```js
window.kb = {
  listDocs(),          // → [{name, path}]
  readDoc(path),       // → string
  statDoc(path),       // → {size, words, mtime}
  importDocs(),        // → [{name, path}] | null
  loadQA(name),        // → [{q, a}]
  saveQA(name, arr),   // → true
  dataDir(),           // → string
}
```

### Renderer (`renderer/`)

Single HTML page with two panels:

```
+-------------------+------------------------------------------+
| Sidebar           | Doc viewer (detail header + raw content) |
|  [Import] [⟳]    |                                          |
|  document list    | Q&A panel (list + form)                  |
+-------------------+------------------------------------------+
```

- `renderer.js` — event-driven, no framework. Key functions:
  - `loadDocList()` — calls `kb.listDocs()`, renders `<li>` items.
  - `selectDoc(doc, li)` — calls `kb.readDoc` + `kb.statDoc`, renders detail header and content.
  - `importDocs()` — calls `kb.importDocs()`, then reloads the list.
  - `loadQA()` / `renderQA()` — load and display Q&A entries for the active doc.

## Data Storage

```
<userData>/
  documents/            ← imported file copies (plain .md / .txt)
    welcome.md          ← seeded on first run
    <any-imported>.md
  qa/
    <docName>.json      ← [{q, a}] array, one file per document
```

No database. No build step. Edits to `renderer/` take effect on reload (`Ctrl+R`).

## Key Invariants

1. Main process never imports renderer code.
2. Renderer never imports `fs`, `path`, or `electron`.
3. All file paths coming from the renderer are validated against `DATA_DIR` before use.
4. `npm start` is always a working entry point — no build required.
