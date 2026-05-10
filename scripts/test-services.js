#!/usr/bin/env node
// Unit tests for src/services/*.js and src/logger.js — pure Node, no Electron required.
// Exit 0 on all-pass, exit 1 on any failure.

const path = require('path');
const fs   = require('fs');
const os   = require('os');
const ROOT = path.join(__dirname, '..');

const { chunkText }   = require(path.join(ROOT, 'src/services/chunker'));
const { extractMeta } = require(path.join(ROOT, 'src/services/extractor'));
const { query, scoreChunk, tokenize } = require(path.join(ROOT, 'src/services/qa-engine'));

let failures = 0;

function assert(label, condition, detail = '') {
  if (condition) {
    console.log(`  ✓  ${label}`);
  } else {
    console.log(`  ✗  ${label}${detail ? '  — ' + detail : ''}`);
    failures++;
  }
}

// ── chunkText ─────────────────────────────────────────────────
console.log('\n── chunker ──');

{
  const r = chunkText('');
  assert('empty string → []', r.length === 0);
}

{
  const r = chunkText('   \n\n  ');
  assert('whitespace-only → []', r.length === 0);
}

{
  const r = chunkText('Hello world.', 500);
  assert('single short para → 1 chunk', r.length === 1);
  assert('chunk has correct fields', 'index' in r[0] && 'text' in r[0] && 'charStart' in r[0] && 'charEnd' in r[0]);
  assert('chunk text matches input', r[0].text === 'Hello world.');
  assert('charStart is 0 for first chunk', r[0].charStart === 0);
}

{
  const a = 'A'.repeat(400);
  const b = 'B'.repeat(400);
  const r = chunkText(a + '\n\n' + b, 500);
  assert('two large paras → 2 chunks', r.length === 2, `got ${r.length}`);
  assert('chunk 0 index is 0', r[0].index === 0);
  assert('chunk 1 index is 1', r[1].index === 1);
}

{
  const a = 'A'.repeat(200);
  const b = 'B'.repeat(200);
  const r = chunkText(a + '\n\n' + b, 500);
  assert('two small paras that fit together → 1 chunk', r.length === 1, `got ${r.length}`);
}

{
  const single = 'X'.repeat(1200);
  const r = chunkText(single, 500);
  assert('single line > maxChars → multiple chunks', r.length > 1, `got ${r.length}`);
  for (const c of r) {
    assert(`chunk ${c.index} ≤ maxChars`, c.text.length <= 500, `len=${c.text.length}`);
  }
}

{
  const r = chunkText('Para one.\n\nPara two.\n\nPara three.', 500);
  assert('charStart of first chunk is 0', r[0].charStart === 0);
  assert('charEnd > charStart for each chunk', r.every(c => c.charEnd > c.charStart));
}

// ── extractMeta ───────────────────────────────────────────────
console.log('\n── extractor ──');

{
  const md = '# My Title\n\nSome paragraph text.\n\n## Heading Two';
  const r = extractMeta(md, 'doc.md');
  assert('H1 becomes title', r.title === 'My Title', `got "${r.title}"`);
  assert('headings includes both', r.headings.length === 2, `got ${r.headings.length}`);
  assert('headings[0] is H1 text', r.headings[0] === 'My Title');
  assert('headings[1] is H2 text', r.headings[1] === 'Heading Two');
  assert('firstPara is paragraph text', r.firstPara === 'Some paragraph text.', `got "${r.firstPara}"`);
}

{
  const txt = 'Just a plain text file.\nSecond line.';
  const r = extractMeta(txt, 'notes.txt');
  assert('no H1 → title falls back to filename without ext', r.title === 'notes', `got "${r.title}"`);
  assert('no headings → empty array', r.headings.length === 0);
  assert('firstPara is first line', r.firstPara === 'Just a plain text file.');
}

{
  const md = '## Only H2\n\nContent here.';
  const r = extractMeta(md, 'file.md');
  assert('H2-only doc → title falls back to filename', r.title === 'file', `got "${r.title}"`);
  assert('H2 appears in headings', r.headings.includes('Only H2'));
}

{
  const md = '# Title\n# Second H1\n\nParagraph.';
  const r = extractMeta(md, 'x.md');
  assert('only first H1 used as title', r.title === 'Title', `got "${r.title}"`);
  assert('both H1s in headings', r.headings.length === 2);
}

// ── tokenize ──────────────────────────────────────────────────
console.log('\n── qa-engine: tokenize ──');

{
  const r = tokenize('Hello world');
  assert('basic tokenize', r.includes('hello') && r.includes('world'));
}
{
  const r = tokenize('The quick brown fox');
  assert('stop words removed (the)', !r.includes('the'));
  assert('content words kept (quick)', r.includes('quick'));
}
{
  const r = tokenize('a is it');
  assert('all stop words → empty', r.length === 0, `got ${JSON.stringify(r)}`);
}

// ── scoreChunk ────────────────────────────────────────────────
console.log('\n── qa-engine: scoreChunk ──');

{
  const s = scoreChunk(['electron', 'document'], { text: 'Electron document viewer for knowledge management.' });
  assert('matching tokens → score > 0', s > 0, `got ${s}`);
}
{
  const s = scoreChunk(['elephant'], { text: 'No overlap here at all.' });
  assert('no overlap → score 0', s === 0, `got ${s}`);
}
{
  const s = scoreChunk([], { text: 'Anything' });
  assert('empty query → score 0', s === 0);
}

// ── query ─────────────────────────────────────────────────────
console.log('\n── qa-engine: query ──');

{
  const r = query('anything', []);
  assert('no chunks → answer explains indexing needed', r.answer.includes('No indexed'));
  assert('no chunks → empty citations', r.citations.length === 0);
}

{
  const chunks = [
    { docName: 'doc.md', index: 0, text: 'Electron is a framework for building desktop apps with JavaScript.', charStart: 0, charEnd: 60 },
    { docName: 'doc.md', index: 1, text: 'React is a JavaScript library for building user interfaces.', charStart: 62, charEnd: 120 },
  ];
  const r = query('electron framework desktop', chunks);
  assert('matching question → citations non-empty', r.citations.length > 0);
  assert('top citation is correct doc', r.citations[0].docName === 'doc.md');
  assert('citation has chunkIndex', typeof r.citations[0].chunkIndex === 'number');
  assert('citation has excerpt', typeof r.citations[0].excerpt === 'string');
  assert('citation has score', typeof r.citations[0].score === 'number');
  assert('answer is non-empty string', r.answer.length > 0);
}

{
  const chunks = [
    { docName: 'doc.md', index: 0, text: 'Completely unrelated content about zebras.', charStart: 0, charEnd: 40 },
  ];
  const r = query('xyzzy quantum flux', chunks);
  assert('zero-score question → no-match message', r.answer.includes('No relevant'));
  assert('zero-score question → empty citations', r.citations.length === 0);
}

{
  const chunks = Array.from({ length: 5 }, (_, i) => ({
    docName: 'doc.md', index: i, text: `knowledge base document chunk ${i}`, charStart: i * 50, charEnd: i * 50 + 40,
  }));
  const r = query('knowledge document', chunks);
  assert('max 3 citations returned', r.citations.length <= 3, `got ${r.citations.length}`);
}

// ── logger ────────────────────────────────────────────────────
console.log('\n── logger ──');

// Each test gets a fresh Logger instance to avoid singleton state bleed.
function freshLogger() {
  // Clear the require cache for logger so we get a new instance each time.
  const loggerPath = require.resolve(path.join(ROOT, 'src/logger'));
  delete require.cache[loggerPath];
  return require(loggerPath);
}

{
  // Logging before init() must not throw.
  const log = freshLogger();
  let threw = false;
  try { log.info('pre-init-test', { x: 1 }); } catch { threw = true; }
  assert('logging before init() does not throw', !threw);
  assert('logPath is null before init', log.logPath === null);
}

{
  // After init(), log file is created and entries are written.
  const log    = freshLogger();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-log-test-'));
  log.init(tmpDir);

  assert('logPath is set after init', typeof log.logPath === 'string' && log.logPath.length > 0);
  assert('log file ends with .log', log.logPath.endsWith('.log'));

  log.info('test-event', { key: 'value' });

  const lines = fs.readFileSync(log.logPath, 'utf8').trim().split('\n');
  assert('one line written to log file', lines.length === 1, `got ${lines.length}`);

  const entry = JSON.parse(lines[0]);
  assert('entry has ts field',    typeof entry.ts    === 'string');
  assert('entry has level field', entry.level        === 'info');
  assert('entry has event field', entry.event        === 'test-event');
  assert('entry has custom field', entry.key         === 'value');

  fs.rmSync(tmpDir, { recursive: true });
}

{
  // Multiple levels are written in order.
  const log    = freshLogger();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-log-test-'));
  log.init(tmpDir);

  log.debug('d', {});
  log.info ('i', {});
  log.warn ('w', {});
  log.error('e', {});

  const lines   = fs.readFileSync(log.logPath, 'utf8').trim().split('\n');
  const levels  = lines.map(l => JSON.parse(l).level);
  assert('debug written', levels.includes('debug'));
  assert('info written',  levels.includes('info'));
  assert('warn written',  levels.includes('warn'));
  assert('error written', levels.includes('error'));
  assert('all four levels in order', JSON.stringify(levels) === '["debug","info","warn","error"]');

  fs.rmSync(tmpDir, { recursive: true });
}

{
  // error() with an Error object serialises message and stack.
  const log    = freshLogger();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-log-test-'));
  log.init(tmpDir);

  const err = new Error('boom');
  log.error('test-error', { err });

  const entry = JSON.parse(fs.readFileSync(log.logPath, 'utf8').trim());
  assert('error entry has errMsg', entry.errMsg === 'boom');
  assert('error entry has stack',  typeof entry.stack === 'string' && entry.stack.includes('Error'));
  assert('err key is not in entry raw', !('err' in entry));

  fs.rmSync(tmpDir, { recursive: true });
}

{
  // minLevel filtering: setting minLevel:'warn' suppresses debug and info.
  const log    = freshLogger();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-log-test-'));
  log.init(tmpDir, { minLevel: 'warn' });

  log.debug('suppressed-debug', {});
  log.info ('suppressed-info',  {});
  log.warn ('kept-warn',        {});
  log.error('kept-error',       {});

  const content = fs.readFileSync(log.logPath, 'utf8').trim();
  const lines   = content ? content.split('\n') : [];
  assert('minLevel warn: only 2 lines written', lines.length === 2, `got ${lines.length}`);
  assert('minLevel warn: first kept line is warn',  JSON.parse(lines[0]).level === 'warn');
  assert('minLevel warn: second kept line is error', JSON.parse(lines[1]).level === 'error');

  fs.rmSync(tmpDir, { recursive: true });
}

{
  // Long string values are passed through without truncation in the log entry.
  const log    = freshLogger();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-log-test-'));
  log.init(tmpDir);

  const longVal = 'x'.repeat(200);
  log.info('long-field', { longVal });

  const entry = JSON.parse(fs.readFileSync(log.logPath, 'utf8').trim());
  assert('long field preserved in log entry', entry.longVal === longVal);

  fs.rmSync(tmpDir, { recursive: true });
}

// ── check-layers ──────────────────────────────────────────────
console.log('\n── check-layers ──');

const { checkLayers, findRequireCalls } = require(path.join(ROOT, 'scripts/check-layers'));

// Helper: build a minimal file map for checkLayers().
function files(map) { return map; }

// findRequireCalls
{
  const hits = findRequireCalls(`const x = require('fs');`);
  assert('findRequireCalls: finds one require', hits.length === 1);
  assert('findRequireCalls: arg is fs', hits[0].arg === 'fs');
  assert('findRequireCalls: line is 1', hits[0].line === 1);
}
{
  const hits = findRequireCalls(`// const x = require('fs');`);
  assert('findRequireCalls: skips line-comment', hits.length === 0);
}
{
  const src = `const a = require('path');\nconst b = require('os');`;
  const hits = findRequireCalls(src);
  assert('findRequireCalls: finds two requires', hits.length === 2);
  assert('findRequireCalls: line numbers correct', hits[0].line === 1 && hits[1].line === 2);
}

// renderer layer
{
  const r = checkLayers(files({ 'renderer/renderer.js': `/* no require */\nwindow.kb.listDocs();` }));
  assert('renderer: clean file → no violations', r.ok);
}
{
  const r = checkLayers(files({ 'renderer/renderer.js': `const fs = require('fs');` }));
  assert('renderer: require(fs) → violation', !r.ok);
  assert('renderer: rule is renderer:no-require', r.violations[0].rule === 'renderer:no-require');
}

// preload layer
{
  const r = checkLayers(files({ 'preload.js': `const { contextBridge } = require('electron');` }));
  assert('preload: require(electron) → clean', r.ok);
}
{
  const r = checkLayers(files({ 'preload.js': `const fs = require('fs');` }));
  assert('preload: require(fs) → violation', !r.ok);
  assert('preload: rule is preload:electron-only', r.violations[0].rule === 'preload:electron-only');
}
{
  // Multiple non-electron requires → multiple violations.
  const r = checkLayers(files({
    'preload.js': `const fs = require('fs');\nconst os = require('os');`,
  }));
  assert('preload: two bad requires → two violations', r.violations.length === 2);
}

// services layer
{
  const r = checkLayers(files({ 'src/services/chunker.js': `'use strict';\nfunction f(){} module.exports={f};` }));
  assert('services: clean file → no violations', r.ok);
}
{
  const r = checkLayers(files({ 'src/services/chunker.js': `const { app } = require('electron');` }));
  assert('services: require(electron) → violation', !r.ok);
  assert('services: rule is services:no-electron', r.violations[0].rule === 'services:no-electron');
}
{
  const r = checkLayers(files({ 'src/services/extractor.js': `const x = require('../renderer/renderer');` }));
  assert('services: renderer import → violation', !r.ok);
  assert('services: rule is services:no-renderer', r.violations[0].rule === 'services:no-renderer');
}
{
  // src/logger.js falls under services layer.
  const r = checkLayers(files({ 'src/logger.js': `const { app } = require('electron');` }));
  assert('logger (services layer): electron import → violation', !r.ok);
}

// main layer
{
  const r = checkLayers(files({ 'main.js': `const { app } = require('electron');\nconst fs = require('fs');` }));
  assert('main: electron + fs → no violation', r.ok);
}
{
  const r = checkLayers(files({ 'main.js': `const x = require('./renderer/index');` }));
  assert('main: renderer import → violation', !r.ok);
  assert('main: rule is main:no-renderer-import', r.violations[0].rule === 'main:no-renderer-import');
}

// Real project files must be clean.
{
  const { checkLayersFromDisk } = require(path.join(ROOT, 'scripts/check-layers'));
  const result = checkLayersFromDisk(ROOT);
  if (result.ok) {
    assert('real project files: no layer violations', true);
  } else {
    for (const v of result.violations) {
      assert(`real project: ${v.rule} in ${v.file}`, false, v.detail);
    }
  }
}

// ── Result ────────────────────────────────────────────────────
console.log('');
if (failures === 0) {
  console.log(`All tests passed (${Object.keys(require.cache).length - 1} modules loaded).\n`);
  process.exit(0);
} else {
  console.log(`${failures} test(s) failed.\n`);
  process.exit(1);
}
