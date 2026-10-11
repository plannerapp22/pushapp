# RLS audit of the live schema (12 Oct 2026)

Source: read-only catalog query on the live project. All four tables have RLS on,
and every policy targets `authenticated` only, so `anon` is locked out. The repo is
public and the anon key ships in the app, so these gaps matter. Table GRANTs and
indexes were not captured; check them when the live project is next reachable.

## Gaps, by severity

**High**
1. (confirmed on local) `profiles: read all` (`using true`): any signed-in user can list every user's
   phone number and Expo push token. This is full user-base enumeration. Fix in
   Step 5 (hashed matching): replace with self-read plus a narrow function.
2. (confirmed on local) `profiles: update own` has no column limit: a user can rewrite their own `phone`
   (which the app treats as identity). Restrict updates to `display_name` / `expo_push_token`.
3. `recipients: respond own` (UPDATE) allows changing any column. A recipient can
   change `push_id` and attach themselves to a push they were never invited to
   (then read it and, after a yes, its chat). Responding must go through
   `respond_to_push` (Step 8), with no direct UPDATE.
4. No server-side expiry, cancel or cap enforcement; `response` can be set directly,
   any time, to anything. Same fix as #3.

**Medium**
5. `recipients: creator insert` does not constrain `response` / `responded_at`, so a
   creator can insert a recipient with a forged Yes (which also grants chat access).
6. Probable infinite recursion: `pushes: recipient read` queries `push_recipients`,
   whose SELECT policy queries `pushes`. Postgres normally raises
   "infinite recursion detected in policy". **Confirmed on local:** a recipient's
   `select from pushes` fails with that error. Fix with security-definer helper functions.
7. Visibility model is not met: recipients can read only their own row, so invitees
   cannot see Yes names (Step 9); Nos-to-creator-only needs a defined view/function.
8. `expires_at` is nullable, `cap` is unenforced, and there is no cancelled status.

**Low**
9. `handle_new_user` is SECURITY DEFINER without `set search_path`; pin it.
10. No indexes beyond keys/uniques: add on `push_recipients(recipient_id)`,
    `messages(push_id, created_at)`.
11. `messages` has no UPDATE/DELETE policy (good, immutable) but also no block
    or cancelled-push checks (Steps 10, 16).
12. Confirm in the dashboard that phone sign-up rate limits are sensible and that
    nothing else (storage buckets, other schemas) is exposed.

## Not verified
The `auth.users` -> `handle_new_user` trigger is assumed (outside the queried schema).

## Status after migration 20261012020000 (local only, not yet applied to live)
Fixed and covered by `supabase/tests/database/schema_rls.test.sql`: #1 phone enumeration,
#2 phone rewrite, #3 re-pointing recipient rows, #5 forged Yes, #6 recursion, #8 required expiry,
#9 search_path, #10 indexes. Still open: #4 server-side expiry/cap on answers and #7 Yes-name
visibility (respond_to_push and visibility steps); #11 blocks; #12 dashboard checks.
Applying this to the live project is a deliberate step that needs Ben's go-ahead.
