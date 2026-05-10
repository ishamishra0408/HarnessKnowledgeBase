# Session Handoff

## Verified Now

**All 11 features passing.**

- `node scripts/smoke-test.js` → all checks passed (2026-05-09).
- 86 unit tests pass: chunker (16), extractor (12), qa-engine (18), logger (16), check-layers (24).
- Architecture layer check: 0 violations across all 7 scanned project files.
- Scope gates clean: single_active_feature ✓, passing_requires_evidence ✓, do_not_skip_verification ✓.

## Changed This Session

**kb-011 — Document filtering**

- `renderer/index.html` — `.filter-row` div (text input + `×` button) and `#filter-count` div inserted between `.sidebar-header` and `<ul id="doc-list">`.
- `renderer/renderer.js`:
  - State: `let allDocs = []` (master IPC copy, never mutated by filter), `let filterQuery = ''` (lowercase string).
  - Element refs: `filterInput`, `btnFilterClear`, `filterCount`.
  - `applyFilter()` — standalone function; filters `allDocs` by `filterQuery` using `.toLowerCase().includes()`; shows `X of Y` count when query active; shows "No matching documents" italic `<li>` on zero matches; shows "No documents — click + Import" when `allDocs` empty; re-applies `.active` class to `activeDoc` in filtered set.
  - `loadDocList()` — refactored: stores IPC result in `allDocs`, then calls `applyFilter()` (all DOM rendering moved out).
  - Event listeners: `input` (updates `filterQuery`, toggles × button), `keydown Escape` (clears filter), `btnFilterClear click` (clears filter, refocuses input).
- `renderer/styles.css` — `.filter-row`, `#filter-input`, `.btn-filter-clear`, `.filter-count` — split-pill input+button design, all colours from existing CSS vars.

**Role-separation experiment (this session's methodology)**
- Three trials of kb-011: Generator only → Generator+Evaluator → Planner+Generator+Evaluator.
- All three trials produced passing implementations. Evaluators found zero kb-011 issues across both trials. Planner produced the most explicit implementation plan. Final implementation from Trial 3.

## Broken or Unverified

- `deleteNote()` rollback bug (pre-existing, not introduced this session): in `renderer/renderer.js` the catch block does `noteEntries.splice(idx, 0, noteEntries[idx])` after the entry was already spliced out — `noteEntries[idx]` is now the next element (or `undefined`). Low severity; `loadNotes()` re-syncs from disk on next doc select.
- No 10 MB import size guard (PRODUCT.md constraint).
- No automated Electron/UI tests — smoke test is structural and logic-level only.
- No real LLM for semantic Q&A.

## Next Best Step

All kb-001..kb-011 passing.

**Option A (quick fix): Fix `deleteNote()` rollback bug**
- File: `renderer/renderer.js`, `deleteNote(idx)` function.
- After `noteEntries.splice(idx, 1)`, store the removed entry first: `const removed = noteEntries.splice(idx, 1)[0]` and restore with `noteEntries.splice(idx, 0, removed)`.
- No IPC changes, no smoke test changes needed.

**Option B: Enforce 10 MB import size limit**
- Where: `docs:import` handler in `main.js`. Check `fs.statSync(src).size > 10 * 1024 * 1024` before `copyFileSync`. Return `{ error: 'File too large', name, sizeBytes }`. Renderer calls `showError()` on the returned error.
- Test: pure function `isFileTooLarge(sizeBytes)` can be unit-tested without Electron.

## Commands

- **Startup:** `./init.sh`
- **Smoke test (all gates + 86 unit tests + layer check):** `node scripts/smoke-test.js`
- **Unit tests only:** `node scripts/test-services.js`
- **Launch app:** `npm start`  (requires Node 22 via nvm; `./init.sh` handles this)
- **Log file location:** `$(node -e "const {app}=require('electron'); app.whenReady().then(()=>console.log(app.getPath('userData')))")/logs/app-YYYY-MM-DD.log`
