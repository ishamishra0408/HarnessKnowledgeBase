'use strict';
/**
 * Architecture constraint checker.
 *
 * Enforces the layer rules described in ARCHITECTURE.md:
 *
 *   renderer   renderer/renderer.js must not contain any require() call.
 *              (Renderer runs in a browser context; all Node access goes through
 *              the preload bridge at window.kb.*.)
 *
 *   preload    preload.js may only require('electron').
 *              No Node built-ins, no services, no renderer imports.
 *
 *   services   src/services/*.js and src/logger.js must not require('electron')
 *              and must not import from the renderer/ directory.
 *
 *   main       main.js must not import from the renderer/ directory.
 *              (It may require services, Electron, and Node built-ins.)
 *
 * Exported as checkLayers(files) so test-services.js can call it with
 * synthetic file maps without touching disk.
 *
 * Returns: { violations: [{ file, rule, detail }], ok: boolean }
 */

const fs   = require('fs');
const path = require('path');

// ── Rule definitions ──────────────────────────────────────────

const RULES = [
  {
    layer: 'renderer',
    description: 'Renderer files must not use require() — use window.kb.* instead',
    match: file => path.basename(path.dirname(file)) === 'renderer' && file.endsWith('.js'),
    check(content, file) {
      // require( anywhere in the file is a violation.
      const hits = findRequireCalls(content);
      return hits.map(h => ({
        file,
        rule:   'renderer:no-require',
        detail: `require(${h.arg}) on line ${h.line} — renderer must use window.kb.* instead`,
      }));
    },
  },

  {
    layer: 'preload',
    description: 'Preload may only require("electron")',
    match: file => path.basename(file) === 'preload.js',
    check(content, file) {
      const violations = [];
      for (const h of findRequireCalls(content)) {
        if (h.arg !== 'electron') {
          violations.push({
            file,
            rule:   'preload:electron-only',
            detail: `require(${h.arg}) on line ${h.line} — preload may only require electron`,
          });
        }
      }
      return violations;
    },
  },

  {
    layer: 'services',
    description: 'Services must not require electron or import renderer paths',
    match: file => {
      const rel = file.replace(/\\/g, '/');
      return rel.includes('src/services/') || rel.includes('src/logger');
    },
    check(content, file) {
      const violations = [];
      for (const h of findRequireCalls(content)) {
        if (h.arg === 'electron') {
          violations.push({
            file,
            rule:   'services:no-electron',
            detail: `require(electron) on line ${h.line} — services must not depend on Electron`,
          });
        }
        if (/renderer/.test(h.arg)) {
          violations.push({
            file,
            rule:   'services:no-renderer',
            detail: `require(${h.arg}) on line ${h.line} — services must not import renderer code`,
          });
        }
      }
      return violations;
    },
  },

  {
    layer: 'main',
    description: 'Main process must not import from the renderer/ directory',
    match: file => path.basename(file) === 'main.js',
    check(content, file) {
      const violations = [];
      for (const h of findRequireCalls(content)) {
        if (/\.\/renderer\//.test(h.arg) || /^renderer\//.test(h.arg)) {
          violations.push({
            file,
            rule:   'main:no-renderer-import',
            detail: `require(${h.arg}) on line ${h.line} — main must not import renderer code`,
          });
        }
      }
      return violations;
    },
  },
];

// ── require() call extractor ──────────────────────────────────

const REQUIRE_RE = /\brequire\s*\(\s*(['"`])([^'"`\n]+)\1\s*\)/g;

function findRequireCalls(content) {
  const results = [];
  const lines   = content.split('\n');
  let   match;

  REQUIRE_RE.lastIndex = 0;
  while ((match = REQUIRE_RE.exec(content)) !== null) {
    // Count newlines before the match position to find line number.
    const before = content.slice(0, match.index);
    const line   = before.split('\n').length;

    // Skip single-line comments (crude but effective for our codebase).
    const lineText = lines[line - 1] || '';
    const trimmed  = lineText.trimStart();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

    results.push({ arg: match[2], line });
  }
  return results;
}

// ── Public API ────────────────────────────────────────────────

/**
 * @param {{ [filePath: string]: string }} files  Map of absolute/relative path → content.
 *   When omitted, reads the real project files from disk.
 */
function checkLayers(files) {
  const violations = [];

  for (const rule of RULES) {
    const targets = Object.entries(files).filter(([f]) => rule.match(f));
    for (const [file, content] of targets) {
      violations.push(...rule.check(content, file));
    }
  }

  return { violations, ok: violations.length === 0 };
}

/**
 * Reads the real project files and runs the layer check.
 * Returns the same shape as checkLayers().
 */
function checkLayersFromDisk(rootDir) {
  const PROJECT_FILES = [
    'main.js',
    'preload.js',
    'renderer/renderer.js',
    'src/logger.js',
    'src/services/chunker.js',
    'src/services/extractor.js',
    'src/services/qa-engine.js',
  ];

  const files = {};
  for (const rel of PROJECT_FILES) {
    const abs = path.join(rootDir, rel);
    if (fs.existsSync(abs)) {
      files[rel] = fs.readFileSync(abs, 'utf8');
    }
  }
  return checkLayers(files);
}

module.exports = { checkLayers, checkLayersFromDisk, findRequireCalls };
