#!/usr/bin/env bash
# Publishes the Push web page to the live Netlify site (push-friends-572).
# The secret key is set once in the Netlify website (see web/README.md), not here.
set -euo pipefail
cd "$(dirname "$0")"
npm install --silent
npx netlify link --name "${1:-push-friends-572}" >/dev/null
npx netlify deploy --prod --no-build --dir="$PWD/public" --functions="$PWD/netlify/functions"
