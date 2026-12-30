@echo off
title Hometown CRM - keep this window open
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed first. Install the LTS version from https://nodejs.org then run this again.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Your Node.js is too old. Install the current LTS version from https://nodejs.org then run this again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo First run: installing. This takes a minute or two...
  call npm ci --omit=dev --no-fund --no-audit
  if errorlevel 1 (
    echo The install did not finish. Check your internet connection and run this again.
    pause
    exit /b 1
  )
)
call npm run backup --silent
call npm run gh:launch --silent -- --if-used
set CRM_OPEN_BROWSER=1
call npm start --silent
pause
