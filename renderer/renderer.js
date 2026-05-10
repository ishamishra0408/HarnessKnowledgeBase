/* globals window, document, kb */
'use strict';

let activeDoc   = null; // metadata record from docs:list
let noteEntries = [];   // [{ q, a }]
let errorTimer  = null;
let allDocs     = [];   // master copy from IPC; never filtered in place
let filterQuery = '';   // current lowercase filter string

// ── Element refs ──────────────────────────────────────────────
const docList        = document.getElementById('doc-list');
const docPlaceholder = document.getElementById('doc-placeholder');
const docDetail      = document.getElementById('doc-detail');
const docBody        = document.getElementById('doc-body');
const detailTitle    = document.getElementById('detail-title');
const detailName     = document.getElementById('detail-name');
const detailSize     = document.getElementById('detail-size');
const detailWords    = document.getElementById('detail-words');
const detailMtime    = document.getElementById('detail-mtime');
const detailBadge    = document.getElementById('detail-index-badge');
const btnIndex       = document.getElementById('btn-index');
const btnDeleteDoc   = document.getElementById('btn-delete-doc');
const qaDirHint      = document.getElementById('data-dir-hint');
const filterInput    = document.getElementById('filter-input');
const btnFilterClear = document.getElementById('btn-filter-clear');
const filterCount    = document.getElementById('filter-count');
const qaDocLabel     = document.getElementById('qa-doc-label');

// Ask tab
const qaSearchForm = document.getElementById('qa-search-form');
const qaQuestion   = document.getElementById('qa-question');
const btnAsk       = document.getElementById('btn-ask');
const qaAnswerArea = document.getElementById('qa-answer-area');
const qaAnswerText = document.getElementById('qa-answer-text');
const qaCitations  = document.getElementById('qa-citations');

// Notes tab
const notesList    = document.getElementById('notes-list');
const notesForm    = document.getElementById('notes-form');
const noteQuestion = document.getElementById('note-question');
const noteAnswer   = document.getElementById('note-answer');
const btnSaveNote  = document.getElementById('btn-save-note');

// Status bar (kb-007 + kb-009)
const statusBar    = document.getElementById('status-bar');
const statusPhase  = document.getElementById('status-phase');
const statusDocs   = document.getElementById('status-docs');
const statusChunks = document.getElementById('status-chunks');
const statusErr    = document.getElementById('status-error');

// ── Error surface (kb-009) ────────────────────────────────────
// Shows a timed error badge in the status bar; auto-clears after durationMs.
function showError(msg, durationMs = 5000) {
  statusBar.classList.add('has-error');
  statusErr.textContent = msg;
  statusErr.classList.remove('hidden');

  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => clearError(), durationMs);
}

function clearError() {
  statusBar.classList.remove('has-error');
  statusErr.classList.add('hidden');
  statusErr.textContent = '';
  errorTimer = null;
}

// Thin wrapper: runs an async operation, surfaces any thrown error.
async function safely(label, fn) {
  try {
    return await fn();
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    showError(`${label}: ${msg}`);
    // Re-throw so callers can bail out of further work (e.g. don't auto-select after a failed import).
    throw err;
  }
}

// ── Tabs ──────────────────────────────────────────────────────
document.querySelectorAll('.qa-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.qa-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
    tab.classList.add('active');
    document.getElementById('tab-' + tab.dataset.tab).classList.remove('hidden');
  });
});

// ── Document list ─────────────────────────────────────────────
async function loadDocList() {
  const docs = await safely('Load list', () => kb.listDocs());
  allDocs = docs || [];
  applyFilter();
}

function applyFilter() {
  const q = filterQuery.trim();

  if (allDocs.length === 0) {
    docList.innerHTML = '';
    const li = document.createElement('li');
    li.textContent = 'No documents — click + Import';
    li.style.fontStyle = 'italic';
    docList.appendChild(li);
    filterCount.classList.add('hidden');
    return;
  }

  const filtered = q
    ? allDocs.filter(d =>
        (d.title || '').toLowerCase().includes(q) ||
        (d.name  || '').toLowerCase().includes(q))
    : allDocs;

  if (q) {
    filterCount.textContent = `${filtered.length} of ${allDocs.length}`;
    filterCount.classList.remove('hidden');
  } else {
    filterCount.classList.add('hidden');
  }

  docList.innerHTML = '';

  if (filtered.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'No matching documents';
    li.style.fontStyle = 'italic';
    docList.appendChild(li);
    return;
  }

  for (const doc of filtered) {
    const li = document.createElement('li');
    li.textContent = doc.title || doc.name;
    li.title = doc.name;
    if (doc.indexStatus === 'indexed') li.classList.add('is-indexed');
    if (activeDoc && activeDoc.name === doc.name) li.classList.add('active');
    li.addEventListener('click', () => selectDoc(doc, li));
    docList.appendChild(li);
  }
}

// ── Document select ───────────────────────────────────────────
async function selectDoc(doc, li) {
  document.querySelectorAll('#doc-list li').forEach(el => el.classList.remove('active'));
  li.classList.add('active');
  activeDoc = doc;

  let content, stat;
  try {
    [content, stat] = await Promise.all([
      safely('Read document', () => kb.readDoc(doc.name)),
      safely('Read metadata', () => kb.statDoc(doc.name)),
    ]);
  } catch {
    // showError already called inside safely(); leave panel in prior state.
    return;
  }

  detailTitle.textContent = doc.title || doc.name;
  detailName.textContent  = doc.name;
  detailSize.textContent  = formatBytes(stat.size);
  detailWords.textContent = `${stat.words.toLocaleString()} words`;
  detailMtime.textContent = `Modified ${formatDate(stat.mtime)}`;
  updateIndexBadge(doc);

  docBody.textContent = content;
  docPlaceholder.classList.add('hidden');
  docDetail.classList.remove('hidden');

  qaDocLabel.textContent = doc.title || doc.name;
  noteQuestion.disabled  = false;
  noteAnswer.disabled    = false;
  btnSaveNote.disabled   = false;

  await loadNotes();
}

function updateIndexBadge(doc) {
  if (doc.indexStatus === 'indexed') {
    detailBadge.textContent = `${doc.chunkCount} chunks`;
    detailBadge.className   = 'index-badge indexed';
    btnIndex.textContent    = 'Re-index';
  } else {
    detailBadge.textContent = 'not indexed';
    detailBadge.className   = 'index-badge unindexed';
    btnIndex.textContent    = 'Index';
  }
}

// ── Document import ───────────────────────────────────────────
async function importDocs() {
  btnImport.disabled    = true;
  btnImport.textContent = 'Importing…';
  try {
    const imported = await safely('Import', () => kb.importDocs());
    if (imported && imported.length > 0) {
      await loadDocList();
      const firstLi = [...docList.querySelectorAll('li')]
        .find(li => li.title === imported[0].name);
      if (firstLi) selectDoc(imported[0], firstLi);
      await refreshStatusBar();
    }
  } catch { /* error already shown by safely() */ } finally {
    btnImport.disabled    = false;
    btnImport.textContent = '+ Import';
  }
}

// ── Document delete ───────────────────────────────────────────
async function deleteActiveDoc() {
  if (!activeDoc) return;
  const confirmed = window.confirm(
    `Delete "${activeDoc.title || activeDoc.name}"?\n` +
    'This removes the file, its index, and all saved notes.'
  );
  if (!confirmed) return;

  try {
    await safely('Delete', () => kb.deleteDoc(activeDoc.name));
  } catch { return; }

  activeDoc = null;
  docPlaceholder.classList.remove('hidden');
  docDetail.classList.add('hidden');
  qaDocLabel.textContent = '';
  noteQuestion.disabled  = true;
  noteAnswer.disabled    = true;
  btnSaveNote.disabled   = true;
  notesList.innerHTML    = '';
  qaAnswerArea.classList.add('hidden');

  await loadDocList();
  await refreshStatusBar();
}

// ── Indexing ──────────────────────────────────────────────────
async function indexActiveDoc() {
  if (!activeDoc) return;
  btnIndex.disabled       = true;
  btnIndex.textContent    = 'Indexing…';
  detailBadge.textContent = 'indexing…';
  detailBadge.className   = 'index-badge indexing';
  statusPhase.textContent = 'indexing';

  try {
    const result = await safely('Index', () => kb.indexDoc(activeDoc.name));
    activeDoc.indexStatus = 'indexed';
    activeDoc.chunkCount  = result.chunkCount;
    if (result.title) activeDoc.title = result.title;
    updateIndexBadge(activeDoc);
    await loadDocList();
    await refreshStatusBar();
  } catch {
    // Revert badge to unindexed state on failure.
    updateIndexBadge(activeDoc);
  } finally {
    btnIndex.disabled    = false;
    btnIndex.textContent = activeDoc && activeDoc.indexStatus === 'indexed' ? 'Re-index' : 'Index';
  }
}

// ── Status bar ────────────────────────────────────────────────
async function refreshStatusBar() {
  try {
    const s = await safely('Status', () => kb.indexStatus());
    statusPhase.textContent  = s.phase;
    statusDocs.textContent   = `Indexed: ${s.indexed} / ${s.total}`;
    statusChunks.textContent = `Chunks: ${s.totalChunks}`;
  } catch { /* error shown; status bar already reflects problem */ }
}

// ── Citation Q&A ──────────────────────────────────────────────
qaSearchForm.addEventListener('submit', async e => {
  e.preventDefault();
  const q = qaQuestion.value.trim();
  if (!q) return;

  btnAsk.disabled    = true;
  btnAsk.textContent = 'Searching…';
  qaAnswerArea.classList.add('hidden');

  try {
    const result = await safely('Ask', () => kb.queryQA(q));
    renderAnswer(result);
    qaAnswerArea.classList.remove('hidden');
  } catch { /* error shown */ } finally {
    btnAsk.disabled    = false;
    btnAsk.textContent = 'Ask';
  }
});

function renderAnswer(result) {
  qaAnswerText.textContent = result.answer;
  qaCitations.innerHTML    = '';
  if (!result.citations.length) return;

  const header = document.createElement('div');
  header.className   = 'citations-header';
  header.textContent = `Sources (${result.citations.length})`;
  qaCitations.appendChild(header);

  for (const cite of result.citations) {
    const card    = document.createElement('div');
    card.className = 'citation-card';

    const top = document.createElement('div');
    top.className = 'citation-top';
    top.innerHTML =
      `<span class="cite-doc">${escHtml(cite.docName)}</span>` +
      `<span class="cite-meta">chunk ${cite.chunkIndex} · score ${cite.score.toFixed(2)}</span>`;

    const excerpt = document.createElement('div');
    excerpt.className   = 'cite-excerpt';
    excerpt.textContent = cite.excerpt;

    card.appendChild(top);
    card.appendChild(excerpt);
    qaCitations.appendChild(card);
  }
}

// ── Notes ─────────────────────────────────────────────────────
async function loadNotes() {
  if (!activeDoc) return;
  try {
    noteEntries = await safely('Load notes', () => kb.loadNotes(activeDoc.name));
  } catch { noteEntries = []; }
  renderNotes();
}

function renderNotes() {
  notesList.innerHTML = '';
  if (!noteEntries.length) {
    const empty = document.createElement('div');
    empty.className   = 'qa-empty';
    empty.textContent = 'No notes yet.';
    notesList.appendChild(empty);
    return;
  }
  for (let i = 0; i < noteEntries.length; i++) {
    const entry = noteEntries[i];
    const div   = document.createElement('div');
    div.className = 'qa-entry';

    const q   = document.createElement('div'); q.className = 'q'; q.textContent = entry.q;
    const a   = document.createElement('div'); a.className = 'a'; a.textContent = entry.a;
    const act = document.createElement('div'); act.className = 'qa-entry-actions';
    const del = document.createElement('button');
    del.className   = 'btn-delete';
    del.textContent = 'Delete';
    del.addEventListener('click', () => deleteNote(i));
    act.appendChild(del);
    div.appendChild(q); div.appendChild(a); div.appendChild(act);
    notesList.appendChild(div);
  }
  notesList.scrollTop = notesList.scrollHeight;
}

async function deleteNote(idx) {
  noteEntries.splice(idx, 1);
  try {
    await safely('Save notes', () => kb.saveNotes(activeDoc.name, noteEntries));
  } catch { /* restore the entry on failure */ noteEntries.splice(idx, 0, noteEntries[idx]); }
  renderNotes();
}

notesForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (!activeDoc) return;
  const q = noteQuestion.value.trim();
  const a = noteAnswer.value.trim();
  if (!q || !a) return;
  noteEntries.push({ q, a });
  try {
    await safely('Save note', () => kb.saveNotes(activeDoc.name, noteEntries));
    noteQuestion.value = '';
    noteAnswer.value   = '';
  } catch { noteEntries.pop(); }
  renderNotes();
});

// ── Resizer ───────────────────────────────────────────────────
const sidebar = document.getElementById('sidebar');
const resizer = document.getElementById('resizer');
let dragging  = false;
resizer.addEventListener('mousedown', e => { dragging = true; resizer.classList.add('dragging'); e.preventDefault(); });
document.addEventListener('mousemove', e => { if (dragging) sidebar.style.width = Math.min(Math.max(e.clientX, 160), 500) + 'px'; });
document.addEventListener('mouseup',  () => { if (dragging) { dragging = false; resizer.classList.remove('dragging'); } });

// ── Button wiring ─────────────────────────────────────────────
const btnImport  = document.getElementById('btn-import');
const btnRefresh = document.getElementById('btn-refresh');
btnImport.addEventListener('click',    importDocs);
btnRefresh.addEventListener('click',   () => loadDocList().catch(()=>{}));
btnIndex.addEventListener('click',     indexActiveDoc);
btnDeleteDoc.addEventListener('click', deleteActiveDoc);

// ── Filter ────────────────────────────────────────────────────
filterInput.addEventListener('input', () => {
  filterQuery = filterInput.value.toLowerCase();
  btnFilterClear.classList.toggle('hidden', filterQuery === '');
  applyFilter();
});

filterInput.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    filterInput.value = '';
    filterQuery = '';
    btnFilterClear.classList.add('hidden');
    applyFilter();
  }
});

btnFilterClear.addEventListener('click', () => {
  filterInput.value = '';
  filterQuery = '';
  btnFilterClear.classList.add('hidden');
  filterInput.focus();
  applyFilter();
});

// ── Helpers ───────────────────────────────────────────────────
function formatBytes(b) {
  if (b < 1024)    return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1048576).toFixed(1)} MB`;
}
function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ── Init ──────────────────────────────────────────────────────
(async () => {
  try {
    const dir = await safely('Init', () => kb.dataDir());
    qaDirHint.textContent = `📁 ${dir}`;
  } catch { qaDirHint.textContent = '(data dir unavailable)'; }

  await loadDocList().catch(() => {});
  await refreshStatusBar().catch(() => {});
})();
