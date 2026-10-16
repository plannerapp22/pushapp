# Overnight autonomous work log (started 16 Oct 2026)

**Any new session: read this file first, then continue with the first unchecked task.**
Update the checkboxes and the Heartbeat line as you go, and commit after each task.

## Rules (from Ben)
- Auto mode: make common-sense decisions. Plain-language notes. One commit per task.
- NEVER: change the live Supabase or Vercel projects, push to GitHub, enter credentials, roll keys,
  or change the bundle ID (Ben has not decided; leave `com.push.app`). Visual design polish is out of scope.
- Local only: `npx supabase start` (ports 553xx), tests via `npx supabase test db`, `npm test`, `node web/test/integration.mjs`.
- If `supabase start` fails with memory errors, run `orbctl start` and retry; avoid `db reset` if possible.
- Things that need Ben go in "Needs Ben" below, never attempted.

## SAFETY: local vs live
The repo's `.env` points at the LIVE Supabase. ALWAYS start the web app with `EXPO_NO_DOTENV=1` plus explicit
`EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321 EXPO_PUBLIC_SUPABASE_ANON_KEY=<local anon>` (anon key from
`npx supabase status -o env`) and `--clear`. Before any sign-in click, verify in the browser console that
`process.env.EXPO_PUBLIC_SUPABASE_URL` is the 127.0.0.1 one AND that fetches go to 127.0.0.1 (a patched window.fetch log).
(On 16 Oct one request to the live auth endpoint slipped through before this was fixed; it returned 401, nothing changed.)

## Heartbeat
Last update: 2026-10-16T10:31:15Z

## Tasks
- [x] 0. Repair node_modules (npm ci) so Expo can run
- [x] 1. Run the web build of the app (`npx expo start --web`) with `.env` pointed at LOCAL Supabase
        (URL http://127.0.0.1:55321, anon key from `npx supabase status -o env`; do NOT commit .env).
        Use the built-in browser. Sign in with test numbers 61400000001 / 61400000002, OTP 123456.
- [ ] 2. Walk every flow on screen and fix what breaks: sign in, create push, respond (yes/no/full/expired),
        detail screen visibility, chat (+system messages, mute), edit/cancel, block/report, delete account,
        Home list + History, claim code screen. Skip native-only bits (contacts, SMS, notifications).
- [ ] 3. Web page flow in the browser against local DB: link preview HTML, answer with/without phone,
        then sign up in the app and confirm the answer attaches. Fix issues.
- [ ] 4. Run /code-review style pass over the whole repo (correctness + security). Fix real findings with tests.
- [ ] 5. Make the app robust: network errors (Alert not crash), empty states, loading states, double-tap protection.
- [ ] 6. Check `eas.json` / `app.json` are build-ready (bundle ID stays as is); update docs/release-checklist.md.
- [ ] 7. Write docs/morning-report.md in plain English for Ben: what was fixed, what was found, what still needs him.

## Needs Ben (do not attempt)
- Twilio phone login in Supabase dashboard (Verify service) - Ben said he'd do this
- Run SQL part 3 on live (notifications switch-on): on his clipboard earlier; script at scratchpad live3.sql (contains a secret, not in git)
- Apple Developer account sign-in, bundle ID decision, EAS build/TestFlight
- Roll the leaked Supabase secret key, then update it in Vercel
- Real iPhone checks (notifications, SMS invites, contacts)

## Log
- First run OK (web): splash screen renders. Dev server: env EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321 + local anon key, `npx expo start --web --port 8081`; open http://localhost:8081 in built-in browser (first load ~60s).
- 16 Oct: Old send-push-sms function deleted from live (approved by Ben). send-notifications deployed (live). Landing page live.
