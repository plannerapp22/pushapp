# Push web page (Netlify)

Serves `/p/<share_token>` (the response page with link-preview tags) and `POST /api/respond`.

Environment variables (set in Netlify, never committed):
- `SUPABASE_URL` - project URL
- `SUPABASE_SERVICE_ROLE_KEY` - secret key; only this server may call the web functions
- `IP_HASH_SALT` - any long random string (IPs are stored only as salted hashes)
- `APP_INSTALL_URL` - TestFlight public link now, App Store link later

Test locally against `supabase start`: `node web/test/integration.mjs`.
The link-preview card is text only (title, time, place, going count); an image card is parked.
