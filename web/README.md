# Push web page (Vercel)

Serves `/p/<share_token>` (response page with link-preview tags), `POST /api/respond`, and `/privacy.html`.
Separate Vercel project from Planner: no shared accounts, data or code.

Environment variables (set in Vercel > Project > Settings > Environment Variables, never committed):
- `SUPABASE_URL` - project URL
- `SUPABASE_SERVICE_ROLE_KEY` - the Supabase secret key; only this server may call the web functions
- `IP_HASH_SALT` - any long random string (IPs are only stored as salted hashes)
- `APP_INSTALL_URL` - TestFlight public link now, App Store link later

Publish: `cd web && npx vercel --prod`. Test locally against `supabase start`: `node web/test/integration.mjs`.
The link-preview card is text only (title, time, place, going count); an image card is parked.
