'use strict';

const fs   = require('fs');
const path = require('path');

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };

class Logger {
  constructor() {
    this._logPath = null;
    this._minLevel = LEVELS.debug;
  }

  // Called once by main.js after app paths are known.
  init(logDir, { minLevel = 'debug' } = {}) {
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    const date = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    this._logPath  = path.join(logDir, `app-${date}.log`);
    this._minLevel = LEVELS[minLevel] ?? LEVELS.debug;
  }

  _write(level, event, fields = {}) {
    if ((LEVELS[level] ?? 0) < this._minLevel) return;

    const entry = { ts: new Date().toISOString(), level, event, ...fields };
    const line  = JSON.stringify(entry);

    // Always write to stdout so Electron's terminal output captures it.
    process.stdout.write(line + '\n');

    if (this._logPath) {
      try {
        fs.appendFileSync(this._logPath, line + '\n', 'utf8');
      } catch (_) {
        // If the log file can't be written we degrade silently; never crash the app.
      }
    }
  }

  debug(event, fields) { this._write('debug', event, fields); }
  info (event, fields) { this._write('info',  event, fields); }
  warn (event, fields) { this._write('warn',  event, fields); }

  // Accepts an optional Error object; serialises message + stack automatically.
  error(event, fields = {}) {
    const { err, ...rest } = fields;
    const errFields = err instanceof Error
      ? { errMsg: err.message, stack: err.stack }
      : {};
    this._write('error', event, { ...rest, ...errFields });
  }

  // Returns the path written to (null before init).
  get logPath() { return this._logPath; }
}

module.exports = new Logger();
