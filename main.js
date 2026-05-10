'use strict';
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path   = require('path');
const fs     = require('fs');
const logger = require('./src/logger');

const { chunkText }            = require('./src/services/chunker');
const { extractMeta }          = require('./src/services/extractor');
const { query: qaQuery }       = require('./src/services/qa-engine');

// ── Data paths (set in initPaths, used everywhere) ────────────
let DATA_DIR, QA_DIR, CHUNKS_DIR, META_FILE;

function initPaths() {
  const base = app.getPath('userData');
  DATA_DIR   = path.join(base, 'documents');
  QA_DIR     = path.join(base, 'qa');
  CHUNKS_DIR = path.join(base, 'chunks');
  META_FILE  = path.join(base, 'documents-meta.json');
  logger.init(path.join(base, 'logs'));
}

// ── IPC handler wrapper: logs entry/exit/errors, measures time ─
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    const t0 = Date.now();
    logger.debug('ipc:enter', { channel, args: args.map(summarise) });
    try {
      const result = await fn(event, ...args);
      logger.debug('ipc:ok', { channel, ms: Date.now() - t0 });
      return result;
    } catch (err) {
      logger.error('ipc:error', { channel, ms: Date.now() - t0, err });
      // Re-throw so Electron passes it back to the renderer as a rejection.
      throw err;
    }
  });
}

// Trim long strings so log lines stay readable.
function summarise(v) {
  if (typeof v === 'string' && v.length > 120) return v.slice(0, 120) + '…';
  return v;
}

// ── Meta helpers ──────────────────────────────────────────────
function readMeta() {
  if (!fs.existsSync(META_FILE)) return [];
  try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8')); }
  catch (err) {
    logger.error('meta:read-failed', { err });
    return [];
  }
}

function writeMeta(records) {
  try {
    fs.writeFileSync(META_FILE, JSON.stringify(records, null, 2), 'utf8');
  } catch (err) {
    logger.error('meta:write-failed', { err });
    throw err;
  }
}

function buildRecord(name, content) {
  const stat = fs.statSync(path.join(DATA_DIR, name));
  const { title, headings, firstPara } = extractMeta(content, name);
  return {
    name, title, headings, firstPara,
    importedAt:  new Date().toISOString(),
    size:        stat.size,
    words:       content.trim().split(/\s+/).filter(Boolean).length,
    tags:        [],
    indexStatus: 'unindexed',
    chunkCount:  0,
  };
}

// ── Bootstrap ─────────────────────────────────────────────────
function ensureDataDirs() {
  [DATA_DIR, QA_DIR, CHUNKS_DIR].forEach(dir => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      logger.info('startup:dir-created', { dir });
    }
  });

  const sample = path.join(DATA_DIR, 'welcome.md');
  if (!fs.existsSync(sample)) {
    fs.writeFileSync(sample, [
      '# Welcome to Knowledge Base',
      '',
      'This is your first document. Add `.md` or `.txt` files via the',
      'Import button in the sidebar.',
      '',
      '## Getting Started',
      '',
      '1. Click **Import** to pick files from your disk.',
      '2. Click a document name to view it and see its metadata.',
      '3. Click **Index** to split it into searchable chunks.',
      '4. Use the Q&A panel to ask questions — answers cite your documents.',
    ].join('\n'), 'utf8');
    logger.info('startup:seed-created', { file: sample });
  }

  // Backfill meta for any on-disk files without a record.
  const records = readMeta();
  const names   = fs.readdirSync(DATA_DIR).filter(f => /\.(md|txt)$/i.test(f));
  let backfilled = 0;
  for (const name of names) {
    if (!records.find(r => r.name === name)) {
      const content = fs.readFileSync(path.join(DATA_DIR, name), 'utf8');
      records.push(buildRecord(name, content));
      backfilled++;
    }
  }
  if (backfilled > 0) {
    writeMeta(records);
    logger.info('startup:meta-backfilled', { count: backfilled });
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200, height: 780, minWidth: 760, minHeight: 520,
    title: 'Knowledge Base',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  logger.info('startup:window-created');
}

// ── IPC handlers ──────────────────────────────────────────────

handle('docs:list', () => {
  const records = readMeta();
  logger.info('docs:list', { count: records.length });
  return records;
});

handle('docs:read', (_e, docName) => {
  const p = path.join(DATA_DIR, docName);
  if (!p.startsWith(DATA_DIR)) throw new Error(`Path traversal rejected: ${docName}`);
  const content = fs.readFileSync(p, 'utf8');
  logger.debug('docs:read', { name: docName, bytes: content.length });
  return content;
});

handle('docs:stat', (_e, docName) => {
  const p = path.join(DATA_DIR, docName);
  if (!p.startsWith(DATA_DIR)) throw new Error(`Path traversal rejected: ${docName}`);
  const stat    = fs.statSync(p);
  const content = fs.readFileSync(p, 'utf8');
  return {
    size:  stat.size,
    words: content.trim().split(/\s+/).filter(Boolean).length,
    mtime: stat.mtime.toISOString(),
  };
});

handle('docs:import', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Import documents',
    buttonLabel: 'Import',
    filters: [{ name: 'Documents', extensions: ['md', 'txt'] }],
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    logger.info('docs:import', { outcome: 'cancelled' });
    return null;
  }

  const records  = readMeta();
  const imported = [];

  for (const src of result.filePaths) {
    const name   = path.basename(src);
    const dest   = path.join(DATA_DIR, name);
    const isNew  = !fs.existsSync(dest);
    const srcStat = fs.statSync(src);

    fs.copyFileSync(src, dest);
    const content = fs.readFileSync(dest, 'utf8');
    const rec     = buildRecord(name, content);

    const idx = records.findIndex(r => r.name === name);
    if (idx >= 0) records[idx] = rec; else records.push(rec);

    imported.push(rec);
    logger.info('docs:import', { name, sizeBytes: srcStat.size, isNew, title: rec.title });
  }

  writeMeta(records);
  return imported;
});

handle('docs:delete', (_e, docName) => {
  const docPath   = path.join(DATA_DIR,   docName);
  const chunkPath = path.join(CHUNKS_DIR, docName + '.json');
  const qaPath    = path.join(QA_DIR,     docName + '.json');

  const removed = { doc: false, chunks: false, qa: false };
  if (fs.existsSync(docPath))   { fs.unlinkSync(docPath);   removed.doc    = true; }
  if (fs.existsSync(chunkPath)) { fs.unlinkSync(chunkPath); removed.chunks = true; }
  if (fs.existsSync(qaPath))    { fs.unlinkSync(qaPath);    removed.qa     = true; }

  const before  = readMeta();
  const records = before.filter(r => r.name !== docName);
  writeMeta(records);
  logger.info('docs:delete', { name: docName, removed });
  return true;
});

handle('index:doc', (_e, docName) => {
  const docPath = path.join(DATA_DIR, docName);
  if (!docPath.startsWith(DATA_DIR)) throw new Error(`Path traversal rejected: ${docName}`);

  const t0      = Date.now();
  const content = fs.readFileSync(docPath, 'utf8');
  const chunks  = chunkText(content);
  const meta    = extractMeta(content, docName);

  const chunkPath = path.join(CHUNKS_DIR, docName + '.json');
  fs.writeFileSync(chunkPath, JSON.stringify(chunks.map(c => ({ ...c, docName })), null, 2), 'utf8');

  const records = readMeta();
  const idx     = records.findIndex(r => r.name === docName);
  if (idx >= 0) {
    records[idx].indexStatus = 'indexed';
    records[idx].chunkCount  = chunks.length;
    records[idx].title       = meta.title;
    records[idx].headings    = meta.headings;
    records[idx].firstPara   = meta.firstPara;
    writeMeta(records);
  }

  logger.info('index:doc', { name: docName, chunks: chunks.length, durationMs: Date.now() - t0 });
  return { chunkCount: chunks.length, title: meta.title };
});

handle('index:status', () => {
  const records     = readMeta();
  const indexed     = records.filter(r => r.indexStatus === 'indexed');
  const totalChunks = indexed.reduce((s, r) => s + (r.chunkCount || 0), 0);
  return {
    phase:       indexed.length > 0 ? 'ready' : 'idle',
    indexed:     indexed.length,
    total:       records.length,
    totalChunks,
  };
});

handle('index:chunks', () => {
  const allChunks = [];
  if (!fs.existsSync(CHUNKS_DIR)) return allChunks;
  for (const f of fs.readdirSync(CHUNKS_DIR)) {
    if (!f.endsWith('.json')) continue;
    try {
      allChunks.push(...JSON.parse(fs.readFileSync(path.join(CHUNKS_DIR, f), 'utf8')));
    } catch (err) {
      logger.warn('index:chunks:corrupt-file', { file: f, err });
    }
  }
  return allChunks;
});

handle('qa:query', (_e, question) => {
  const allChunks = [];
  if (fs.existsSync(CHUNKS_DIR)) {
    for (const f of fs.readdirSync(CHUNKS_DIR)) {
      if (!f.endsWith('.json')) continue;
      try {
        allChunks.push(...JSON.parse(fs.readFileSync(path.join(CHUNKS_DIR, f), 'utf8')));
      } catch (err) {
        logger.warn('qa:query:corrupt-file', { file: f, err });
      }
    }
  }
  const result = qaQuery(question, allChunks);
  logger.info('qa:query', {
    question: question.slice(0, 80),
    chunksScanned: allChunks.length,
    citations: result.citations.length,
  });
  return result;
});

handle('qa:load', (_e, docName) => {
  const p = path.join(QA_DIR, docName + '.json');
  if (!fs.existsSync(p)) return [];
  return JSON.parse(fs.readFileSync(p, 'utf8'));
});

handle('qa:save', (_e, docName, entries) => {
  fs.writeFileSync(path.join(QA_DIR, docName + '.json'), JSON.stringify(entries, null, 2), 'utf8');
  logger.debug('qa:save', { name: docName, entries: entries.length });
  return true;
});

handle('dirs:data', () => DATA_DIR);

// ── App lifecycle ─────────────────────────────────────────────
app.whenReady().then(() => {
  initPaths();
  logger.info('startup', {
    version:  app.getVersion(),
    userData: app.getPath('userData'),
    platform: process.platform,
    nodeVersion: process.version,
  });
  ensureDataDirs();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  logger.info('shutdown', { platform: process.platform });
  if (process.platform !== 'darwin') app.quit();
});
