#!/usr/bin/env bash
# Agent startup script. Run this at the start of every session.
# Usage: ./init.sh
# Set RUN_START_COMMAND=1 to also launch the app.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

# Use a modern Node if nvm is available
if command -v nvm &>/dev/null 2>&1 || [ -f "$HOME/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  source "$HOME/.nvm/nvm.sh" 2>/dev/null || true
  nvm use 22 --silent 2>/dev/null || true
fi

echo "==> Node: $(node --version)  npm: $(npm --version)"
echo "==> Working directory: $PWD"

echo ""
echo "==> Syncing dependencies"
npm install --silent

echo ""
echo "==> Smoke test"
npm test

echo ""
echo "==> Start command:  npm start"

if [ "${RUN_START_COMMAND:-0}" = "1" ]; then
  echo "==> Starting the app"
  exec npm start
fi

echo "Set RUN_START_COMMAND=1 to launch the app automatically."
