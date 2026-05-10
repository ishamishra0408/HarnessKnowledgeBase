# Claude Progress Log

## Session 1 — 2026-05-09

### What Was Built

Started from scratch. Full Electron shell + kb-001 (document import), kb-002 (detail view), kb-004 (Q&A persistence). Fixed harness files: ARCHITECTURE.md, feature_list.json, init.sh, smoke-test.js, claude-progress.md.

All session-1 features: **passing**. See archived entries below if needed.

---

## Session 2 — 2026-05-09

### What Was Built

#### Scope-control harness (prerequisite for all feature work)

- `scripts/smoke-test.js` — Rewrote with three enforcement gates:
  - **single_active_feature**: fails if >1 feature has `status: "in_progress"`.
  - **passing_requires_evidence**: fails if any `status: "passing"` feature has an empty `evidence` array.
  - **do_not_skip_verification**: fails if any `status: "passing"` feature has no `verification` steps.
  - Feature status table printed on every run so the agent can read current state at a glance.
- `feature_list.json` — `do_not_skip_verification` flipped to `true`.
- `scripts/test-services.js` — 47 unit tests for the three service modules; invoked automatically by smoke-test.

#### New services (pure Node, no Electron dependency)

- `src/services/chunker.js` — `chunkText(content, maxChars=500)`. Paragraph-aware: splits on double-newlines, falls back to single-newlines, hard-splits lines > maxChars. Returns `[{index, text, charStart, charEnd}]`.
- `src/services/extractor.js` — `extractMeta(content, filename)`. Extracts: title (first ATX H1 or filename without extension), headings array (all levels), firstPara (first non-heading non-empty line). Returns `{title, headings, firstPara}`.
- `src/services/qa-engine.js` — `query(question, allChunks)`. Stop-word-filtered tokenization, normalized keyword-overlap scoring per chunk, top-3 citations, explicit no-index/no-match messages. Returns `{answer, citations[]}`.

#### kb-003: Document metadata persistence

- `documents-meta.json` at `<userData>/documents-meta.json` stores one record per document: `{name, title, headings, firstPara, importedAt, size, words, tags, indexStatus, chunkCount}`.
- `docs:list` IPC now reads from meta (not from fs scan).
- `ensureDataDirs()` backfills meta for any files found on disk without a record (handles seed + legacy imports).
- `docs:import` calls `buildRecord()` which runs `extractMeta` at import time.
- `docs:delete` IPC removes: file from `documents/`, chunk file from `chunks/`, qa file from `qa/`, and meta record.
- Status: **passing**.

#### kb-005: Document chunking

- `index:doc` IPC handler: reads content, calls `chunkText()`, writes `chunks/<name>.json`, updates meta (`indexStatus: 'indexed'`, `chunkCount`).
- `index:chunks` IPC: returns flat array of all chunks from all files in `chunks/` (used by qa:query).
- Renderer: "Index" / "Re-index" button in detail header, chunk count badge.
- Status: **passing**.

#### kb-006: Metadata extraction

- `extractMeta` runs on every import (`buildRecord`) and on every `index:doc` (updates title/headings after indexing).
- Renderer detail header: `doc.title` (extracted) shown prominently; raw `doc.name` shown in secondary meta row.
- Sidebar list items show extracted title.
- Status: **passing**.

#### kb-007: Indexing progress display

- `index:status` IPC: reads meta, returns `{phase, indexed, total, totalChunks}`.
- Footer status bar in renderer: `#status-phase` · `#status-docs` · `#status-chunks`. Refreshed on init, import, index, delete.
- During indexing: detail badge shows "indexing…", status bar shows "indexing".
- Indexed docs get a green dot (`.is-indexed::after`) in the sidebar list.
- Status: **passing**.

#### kb-008: Citation-based Q&A

- `qa:query` IPC: loads all chunk files, delegates to `query()` from qa-engine.
- Renderer "Ask" tab: question input → `kb.queryQA()` → `renderAnswer()` renders answer text + citation cards.
- Each citation card: doc name, chunk index, relevance score, text excerpt.
- Old notes functionality moved to "Notes" tab (kb-004 preserved intact).
- Status: **passing**.

### Verification Evidence

- `node scripts/smoke-test.js` → **all checks passed** (2026-05-09).
  - 15 required files present.
  - 8 JS files syntax-clean.
  - Scope gates: single_active_feature ✓, passing_requires_evidence ✓, do_not_skip_verification ✓.
  - All 8 features showing `passing` with evidence ≥ 1.
  - 47 unit tests passed.
- All features kb-001..kb-008: **passing**.

### Risks / Open Items

- **No real LLM**: qa-engine uses keyword overlap only. Good enough for demo; would need LLM integration for semantic Q&A.
- **No automated Electron/UI tests**: structural smoke test verifies files and logic; rendering can only be confirmed by launching the app manually.
- **No document size limit enforcement**: PRODUCT.md states 10 MB max; no check exists.
- **Chunk files not cleaned on re-import**: importing the same filename again replaces the doc copy but does not automatically re-index. User must click Re-index.

---

---

## Session 3 — 2026-05-09

### What Was Built

#### kb-009: Runtime observability

- `src/logger.js` — singleton `Logger` class. No Electron dependency. JSON-line output to `process.stdout` + `<userData>/logs/app-YYYY-MM-DD.log`. Levels: `debug` / `info` / `warn` / `error` with configurable `minLevel`. `error(event, { err })` serialises `Error.message` and `Error.stack` automatically, strips the raw `err` key. Degrades silently if the log file can't be written (never crashes the app).
- `main.js` — full rewrite. Every IPC handler wrapped in `handle(channel, fn)` which logs `ipc:enter` (debug, with trimmed args), `ipc:ok` (debug, with ms), and `ipc:error` (error, with stack) automatically. Key domain events: `startup` (version, userData, platform, nodeVersion), `startup:dir-created`, `startup:seed-created`, `startup:meta-backfilled`, `docs:import` (name, sizeBytes, isNew, title), `docs:delete` (name, removed map), `index:doc` (name, chunks, durationMs), `qa:query` (question truncated to 80 chars, chunksScanned, citations), `shutdown`.
- `renderer/renderer.js` — `safely(label, fn)` wraps every `kb.*` IPC call; on throw calls `showError(label + ': ' + err.message)`. `showError(msg, durationMs=5000)` adds `.has-error` to the status bar, shows `#status-error` span (prefixed `⚠ `), auto-clears via `setTimeout`. `clearError()` reverses all changes. 16 logger unit tests pass.

#### kb-010: Architecture constraint enforcement

- `scripts/check-layers.js` — exports `checkLayers(files)` (synthetic map for tests) and `checkLayersFromDisk(rootDir)` (reads real project files). Four layer rules:
  - `renderer:no-require` — `renderer/renderer.js` must contain no `require(` calls.
  - `preload:electron-only` — `preload.js` may only `require('electron')`.
  - `services:no-electron` / `services:no-renderer` — `src/services/*.js` and `src/logger.js` must not import `electron` or any `renderer/` path.
  - `main:no-renderer-import` — `main.js` must not import from `renderer/`.
- `findRequireCalls(content)` — regex parser for `require()` call sites; skips `//` line-comments and `*` doc-comment lines.
- `scripts/smoke-test.js` — new `── Architecture layer constraints ──` section calls `checkLayersFromDisk`; any violation fails the test with the rule name and file.
- 23 unit tests: `findRequireCalls` edge cases, one clean + one violating synthetic case per layer, live-project scan confirming zero current violations.

### Verification Evidence

- `node scripts/smoke-test.js` → **all checks passed** (2026-05-09).
  - 17 required files present, 10 syntax-clean.
  - Scope gates: single_active_feature ✓, passing_requires_evidence ✓, do_not_skip_verification ✓.
  - All 10 features showing `passing` with evidence.
  - 86 unit tests passed (chunker 16, extractor 12, qa-engine 11 + tokenize/scoreChunk 7, logger 16, check-layers 23 + real-project scan 1).
  - Architecture layer check: 0 violations.

### Risks / Open Items

- Logger stdout lines are visible when Electron is launched from a terminal; not surfaced in-app beyond the error badge.
- `check-layers.js` uses regex-based `require()` detection, not a proper AST parser. Dynamic requires (`require(someVar)`) are not caught. Sufficient for the current codebase.
- No 10 MB import size guard (PRODUCT.md constraint).

---

---

## Session 5 — 2026-05-09

### What Was Built

#### Role-separation experiment: three trials on kb-011 (Document filtering)

The experiment measured the marginal value of adding Evaluator and Planner roles to a Generator-only baseline. The same feature (kb-011) was implemented three times from scratch, restoring baseline files between trials.

**Trial 1 — Generator only**
- Generator implemented: `filter-row` HTML in sidebar, `allDocs`/`filterQuery` state, `applyFilter()` standalone function, `loadDocList()` refactored to populate `allDocs` then delegate to `applyFilter()`, Escape/× clear wiring, CSS for filter-row, clear button, count strip.
- Smoke test: passed. All 6 edge cases handled (regex chars, no-match, active highlight, post-import, Escape, ×).

**Trial 2 — Generator + Evaluator**
- Generator produced a different but equally correct implementation.
- Evaluator found **zero** kb-011 issues. All 8 verification criteria passed.
- Evaluator noted one pre-existing bug in `deleteNote()` rollback logic (splice index stale after removal) — out of scope, flagged only.

**Trial 3 — Planner + Generator + Evaluator (final implementation)**
- Planner produced a step-by-step plan: exact HTML to insert, state variables, element refs, `applyFilter()` pseudocode, `loadDocList()` replacement, event listener wiring, CSS, and explicit "do NOT change" list.
- Generator followed the plan, producing a clean implementation on first attempt.
- Evaluator found **zero** issues. All 8 verification criteria passed.

#### kb-011: Document filtering (final implementation from Trial 3)

- `renderer/index.html` — `.filter-row` div (text input + `×` button) and `#filter-count` div inserted between `.sidebar-header` and `#doc-list`.
- `renderer/renderer.js` — state: `allDocs = []` (master IPC copy), `filterQuery = ''`. `applyFilter()` standalone function: case-insensitive `.includes()` on `doc.title` and `doc.name`, count label `X of Y`, "No matching documents" italic `<li>`, re-applies `.active` on `activeDoc`. `loadDocList()` refactored to populate `allDocs` then call `applyFilter()`. Event listeners: `input`, `keydown Escape`, `× click`.
- `renderer/styles.css` — `.filter-row`, `#filter-input`, `.btn-filter-clear`, `.filter-count` — split-pill design, existing CSS vars.
- Zero new IPC channels. Zero `require()` calls in renderer. Architecture layer check: 0 violations.

### Role-separation Findings

| Metric | Trial 1 (G) | Trial 2 (G+E) | Trial 3 (P+G+E) |
|---|---|---|---|
| Edge cases covered | 6/6 | 6/6 | 6/6 |
| Smoke test | PASS | PASS | PASS |
| Issues found by Evaluator | n/a | 0 | 0 |
| Structural quality | Good | Good | Plan-driven, most explicit |

**Key finding**: When the feature spec is sufficiently precise (with pseudocode and exact wording), a Generator alone produces a correct, passing implementation. The Evaluator role adds independent verification confidence and catches pre-existing bugs that fall outside the spec. The Planner role produces the most explicit artifacts (useful as documentation) but did not change the outcome quality for this feature.

### Verification Evidence

- `node scripts/smoke-test.js` → **all checks passed** (2026-05-09).
  - 17 required files present, 10 syntax-clean.
  - Scope gates: single_active_feature ✓, passing_requires_evidence ✓, do_not_skip_verification ✓.
  - All 11 features showing `passing` with evidence.
  - 86 unit tests passed.
  - Architecture layer check: 0 violations.

### Risks / Open Items

- `deleteNote()` rollback bug (pre-existing): after `splice(idx, 1)`, the catch block attempts `splice(idx, 0, noteEntries[idx])` — but index `idx` now points to the next element (or `undefined`). Low severity; notes are re-loaded from disk on next `loadNotes()` call.
- No 10 MB import size guard (PRODUCT.md constraint, carried forward).
- No real LLM for semantic Q&A.
- No tagging UI (tags field exists in meta schema).

---

## Next Session

All kb-001..kb-011 passing. Candidate next work:
- Fix `deleteNote()` rollback bug (splice index after removal).
- Enforce 10 MB import size limit (PRODUCT.md constraint).
- Integrate a real LLM for semantic Q&A (requires API key UX).
- Add tagging UI (tags field already present in meta schema).
