#!/bin/sh
# macOS (double-click) and Linux (run it in a terminal). Keep the window open.
cd "$(dirname "$0")" || exit 1
if ! node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" 2>/dev/null; then
  echo "Install the current LTS version of Node.js from https://nodejs.org then run this again."
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "First run: installing. This takes a minute or two..."
  npm ci --omit=dev --no-fund --no-audit || exit 1
fi
npm run backup --silent
CRM_OPEN_BROWSER=1 npm start --silent
