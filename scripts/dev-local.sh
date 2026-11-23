#!/usr/bin/env bash
# Restart the web dev server for LOCAL testing and warm the bundle (Metro does not pick up edits on this machine).
# Needs .env.development.local pointing at http://127.0.0.1:55321 (see docs/overnight-progress.md). Delete that file when done!
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env.development.local ] || { echo "Missing .env.development.local - refusing to start (would use LIVE .env)"; exit 1; }
grep -q "127.0.0.1:55321" .env.development.local || { echo "env file is not local - refusing"; exit 1; }
pkill -f "expo start" 2>/dev/null || true; sleep 2
CI=1 nohup npx expo start --web --port 8081 --clear > /tmp/push-expo.log 2>&1 &
until curl -s -o /dev/null http://localhost:8081; do sleep 3; done
curl -s -o /dev/null "http://localhost:8081/index.ts.bundle?platform=web&dev=true&hot=false&lazy=true&transform.engine=hermes&transform.routerRoot=app&unstable_transformProfile=hermes-stable"
echo "dev server ready on http://localhost:8081 (local Supabase)"
