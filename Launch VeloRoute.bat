@echo off
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is not installed. Please download and install the LTS version from https://nodejs.org/
  pause
  exit /b 1
)

echo Starting VeloRoute at http://localhost:5173 ...
start "" "http://localhost:5173"
node server.mjs
pause
