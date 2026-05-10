#!/usr/bin/env node
// Structural smoke test + scope-control gates.
// Enforces feature_list.json rules (single_active_feature, passing_requires_evidence).
// Run: node scripts/smoke-test.js

const fs   = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

let pass = true;
function check(label, ok, detail = '') {
  const mark = ok ? '✓' : '✗';
  console.log(`  ${mark}  ${label}${detail ? '  (' + detail + ')' : ''}`);
  if (!ok) pass = false;
}

// ── 1. Required files ─────────────────────────────────────────
console.log('\n── File presence ──');
const REQUIRED_FILES = [
  'main.js',
  'preload.js',
  'renderer/index.html',
  'renderer/renderer.js',
  'renderer/styles.css',
  'src/logger.js',
  'src/services/chunker.js',
  'src/services/extractor.js',
  'src/services/qa-engine.js',
  'scripts/smoke-test.js',
  'scripts/test-services.js',
  'scripts/check-layers.js',
  'feature_list.json',
  'AGENTS.md',
  'ARCHITECTURE.md',
  'claude-progress.md',
  'session-handoff.md',
];
for (const rel of REQUIRED_FILES) {
  const exists = fs.existsSync(path.join(ROOT, rel));
  check(rel, exists, exists ? '' : 'MISSING');
}

// ── 2. JS syntax checks ───────────────────────────────────────
console.log('\n── Syntax check (node --check) ──');
const SYNTAX_FILES = [
  'main.js',
  'preload.js',
  'renderer/renderer.js',
  'src/logger.js',
  'src/services/chunker.js',
  'src/services/extractor.js',
  'src/services/qa-engine.js',
  'scripts/smoke-test.js',
  'scripts/test-services.js',
  'scripts/check-layers.js',
];
for (const f of SYNTAX_FILES) {
  const abs = path.join(ROOT, f);
  if (!fs.existsSync(abs)) { check(f, false, 'file missing, skipped'); continue; }
  try {
    execSync(`node --check "${abs}"`, { stdio: 'pipe' });
    check(f, true);
  } catch (e) {
    check(f, false, e.stderr.toString().split('\n')[0]);
  }
}

// ── 3. feature_list.json sanity ───────────────────────────────
console.log('\n── feature_list.json sanity ──');
let fl;
try {
  fl = JSON.parse(fs.readFileSync(path.join(ROOT, 'feature_list.json'), 'utf8'));
  check('parses as valid JSON', true);
  check('has features array', Array.isArray(fl.features));
  check('project name is set', fl.project !== 'replace-with-project-name', fl.project);
  check('last_updated is set',  fl.last_updated !== 'YYYY-MM-DD', fl.last_updated);
} catch (e) {
  check('feature_list.json parse', false, e.message);
  fl = null;
}

// ── 4. Scope-control gates (enforce feature_list.json rules) ──
console.log('\n── Scope-control gates ──');
if (fl) {
  // Gate: single_active_feature
  if (fl.rules && fl.rules.single_active_feature) {
    const active = fl.features.filter(f => f.status === 'in_progress');
    check(
      'single_active_feature: at most 1 in_progress',
      active.length <= 1,
      active.length > 1 ? `VIOLATION — in_progress: ${active.map(f => f.id).join(', ')}` : ''
    );
  }

  // Gate: passing_requires_evidence
  if (fl.rules && fl.rules.passing_requires_evidence) {
    const noEvidence = fl.features.filter(
      f => f.status === 'passing' && (!Array.isArray(f.evidence) || f.evidence.length === 0)
    );
    check(
      'passing_requires_evidence: all passing features have evidence',
      noEvidence.length === 0,
      noEvidence.length > 0 ? `VIOLATION — no evidence: ${noEvidence.map(f => f.id).join(', ')}` : ''
    );
  }

  // Gate: do_not_skip_verification
  if (fl.rules && fl.rules.do_not_skip_verification) {
    const skipped = fl.features.filter(
      f => f.status === 'passing' && (!Array.isArray(f.verification) || f.verification.length === 0)
    );
    check(
      'do_not_skip_verification: all passing features have verification steps',
      skipped.length === 0,
      skipped.length > 0 ? `VIOLATION — no verification: ${skipped.map(f => f.id).join(', ')}` : ''
    );
  }

  // Informational: list current statuses
  console.log('\n     Feature statuses:');
  for (const f of fl.features) {
    const ev = Array.isArray(f.evidence) ? f.evidence.length : 0;
    console.log(`       ${f.id}  ${f.status.padEnd(12)}  evidence:${ev}  "${f.title}"`);
  }
}

// ── 5. Service unit tests ─────────────────────────────────────
console.log('\n── Service unit tests ──');
const testFile = path.join(ROOT, 'scripts/test-services.js');
if (fs.existsSync(testFile)) {
  try {
    const out = execSync(`node "${testFile}"`, { stdio: 'pipe', encoding: 'utf8' });
    // Print each line indented
    out.split('\n').filter(l => l.trim()).forEach(l => console.log('  ' + l));
    check('test-services.js: all tests pass', true);
  } catch (e) {
    const out = (e.stdout || '') + (e.stderr || '');
    out.split('\n').filter(l => l.trim()).forEach(l => console.log('  ' + l));
    check('test-services.js: all tests pass', false, 'see output above');
  }
} else {
  check('test-services.js: all tests pass', false, 'file missing');
}

// ── 6. Architecture layer constraints (kb-010) ────────────────
console.log('\n── Architecture layer constraints ──');
const checkLayersFile = path.join(ROOT, 'scripts/check-layers.js');
if (fs.existsSync(checkLayersFile)) {
  try {
    const { checkLayersFromDisk } = require(checkLayersFile);
    const result = checkLayersFromDisk(ROOT);
    if (result.ok) {
      check('no cross-layer violations', true);
    } else {
      for (const v of result.violations) {
        check(`${v.rule} in ${v.file}`, false, v.detail);
      }
    }
  } catch (e) {
    check('check-layers.js: ran without error', false, e.message);
  }
} else {
  check('check-layers.js: present', false, 'file missing, skipped');
}

// ── Result ────────────────────────────────────────────────────
console.log('');
if (pass) {
  console.log('All checks passed.\n');
  process.exit(0);
} else {
  console.log('One or more checks failed.\n');
  process.exit(1);
}
