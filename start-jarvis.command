#!/bin/zsh
# Double-click this file to start Jarvis on a Mac.
# Keep the window it opens running: closing it stops Jarvis and both trading bots.
# While it runs, your Mac won't go to sleep on its own (the screen can still turn off).

cd "$(dirname "$0")"

# Use the copy of Node.js inside this folder if there is one.
if [ -x ./.tools/node/bin/node ]; then
  export PATH="$PWD/.tools/node/bin:$PATH"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js isn't installed. Get the LTS version from https://nodejs.org, then double-click this file again."
  read -r "?Press Return to close."
  exit 1
fi

[ -d node_modules ] || npm install
[ -f .env ] || cp .env.example .env

echo "Starting Jarvis. It opens in your browser in a moment."
( sleep 3; open "http://localhost:${PORT:-3000}" ) &
caffeinate -i npm start
