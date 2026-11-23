# Rebuilding the backend from scratch

Requires Docker (OrbStack works) and Node. No global Supabase install needed.

```bash
npx supabase start      # applies supabase/migrations/* then supabase/seed.sql
npx supabase db reset   # wipe and re-apply everything
npx supabase stop
```

- Local ports are shifted to 553xx/8183 so it can run beside other local Supabase projects.
- Local phone login uses dummy Twilio values; test numbers 61400000001/2 take OTP `123456`.
- API: http://127.0.0.1:55321, DB: postgresql://postgres:postgres@127.0.0.1:55322/postgres.
  Put the local anon key (`npx supabase status`) in `.env` to point the app at it.
- The baseline migration was reconstructed by hand from a catalog query of the live
  project (see header of `20261012000000_baseline.sql` for what was not captured).
  `supabase db pull` failed against live (login-role permission error), so
  diff against live again when that works.
