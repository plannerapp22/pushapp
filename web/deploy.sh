#!/usr/bin/env bash
# One-time Netlify setup + deploy for the Push web page. Run from the web/ folder.
# Needs: `npx netlify login` done first. Asks for the Supabase secret key privately.
set -euo pipefail
cd "$(dirname "$0")"
SITE_NAME="${1:-push-friends}"
SUPABASE_URL="https://pgsdnysspbjofwldezok.supabase.co"

echo "Creating (or reusing) Netlify site: $SITE_NAME"
npx netlify sites:create --name "$SITE_NAME" --disable-linking >/dev/null 2>&1 || echo "(site already exists, reusing)"
npx netlify link --name "$SITE_NAME" >/dev/null

read -rs -p "Paste the Supabase service_role key (hidden), then Enter: " KEY; echo
npx netlify env:set SUPABASE_URL "$SUPABASE_URL" --context production >/dev/null
npx netlify env:set SUPABASE_SERVICE_ROLE_KEY "$KEY" --secret --context production >/dev/null
npx netlify env:set IP_HASH_SALT "$(openssl rand -hex 24)" --secret --context production >/dev/null
npx netlify env:set APP_INSTALL_URL "https://testflight.apple.com" --context production >/dev/null
unset KEY

npm install --silent
npx netlify deploy --prod --dir=public --functions=netlify/functions
echo "Done. Your site address is shown above (Website URL)."
