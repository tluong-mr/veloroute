#!/bin/bash
cd "$(dirname "$0")"

# Start VeloRoute server if not already listening on port 5173
if ! lsof -iTCP:5173 -sTCP:LISTEN >/dev/null 2>&1; then
  node server.mjs &
  SERVER_PID=$!
  sleep 1
else
  SERVER_PID=""
fi

# Open in Google Chrome if installed (required for Web Bluetooth), else default browser
if [ -d "/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" "http://localhost:5173"
else
  open "http://localhost:5173"
fi

if [ -n "$SERVER_PID" ]; then
  echo "VeloRoute is running at http://localhost:5173 (press Ctrl+C to stop)"
  wait "$SERVER_PID"
fi
