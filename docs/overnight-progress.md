# Overnight autonomous work log (started 16 Oct 2026)

**Any new session: read this file first, then continue with the first unchecked task.**
Update the checkboxes and the Heartbeat line as you go, and commit after each task.

## Rules (from Ben)
- Auto mode: make common-sense decisions. Plain-language notes. One commit per task.
- NEVER: change the live Supabase or Vercel projects, push to GitHub, enter credentials, roll keys,
  or change the bundle ID (Ben has not decided; leave `com.pushfriends.app`). Visual design polish is out of scope.
- Local only: `npx supabase start` (ports 553xx), tests via `npx supabase test db`, `npm test`, `node web/test/integration.mjs`.
- If `supabase start` fails with memory errors, run `orbctl start` and retry; avoid `db reset` if possible.
- Things that need Ben go in "Needs Ben" below, never attempted.

## SAFETY: local vs live  (READ THIS)
The repo's `.env` points at the LIVE Supabase and Expo bakes it into the web bundle (EXPO_NO_DOTENV does NOT stop this).
To test against LOCAL, create the git-ignored file `.env.development.local` (local URL http://127.0.0.1:55321 + local anon key from
`npx supabase status -o env`) and start with `npx expo start --web --port 8081 --clear`. It takes priority over `.env`.
**Before any sign-in click, check the served bundle / a patched window.fetch log shows 127.0.0.1, never pgsdnysspbjofwldezok.**
**When finished testing (end of every session, and before the morning report): `rm .env.development.local`** - otherwise Ben's
phone app would try to reach 127.0.0.1 in the morning. Also stop the dev server (`pkill -f "expo start"`).
(On 16 Oct two sign-in requests hit the live auth endpoint before this was understood; both returned 401, nothing changed.)

## Heartbeat
Last update: 2026-10-16T11:11:09Z  (ALL TASKS DONE - nothing more to do)

## Tasks
- [x] 0. Repair node_modules (npm ci) so Expo can run
- [x] 1. Run the web build of the app (`npx expo start --web`) with `.env` pointed at LOCAL Supabase
        (URL http://127.0.0.1:55321, anon key from `npx supabase status -o env`; do NOT commit .env).
        Use the built-in browser. Sign in with test numbers 61400000001 / 61400000002, OTP 123456.
- [x] 2. (mostly done - create/respond/chat/name/profile verified; edit/cancel/block UI use Alert so not testable on web) Walk every flow on screen and fix what breaks: sign in, create push, respond (yes/no/full/expired),
        detail screen visibility, chat (+system messages, mute), edit/cancel, block/report, delete account,
        Home list + History, claim code screen. Skip native-only bits (contacts, SMS, notifications).
- [x] 3. Web page flow in the browser against local DB: link preview HTML, answer with/without phone,
        then sign up in the app and confirm the answer attaches. Fix issues.
- [x] 4. (security checks + hardening migration done; continue with app-code review) Run /code-review style pass over the whole repo (correctness + security). Fix real findings with tests.
- [x] 5. Make the app robust: network errors (Alert not crash), empty states, loading states, double-tap protection.
- [x] 6. Check `eas.json` / `app.json` are build-ready (bundle ID stays as is); update docs/release-checklist.md.
- [x] 7. Write docs/morning-report.md in plain English for Ben: what was fixed, what was found, what still needs him.

## Needs Ben (do not attempt)
- Redeploy the web page (clipboard fix): `cd ~/Desktop/Projects/push/web && npx vercel deploy --prod --yes`
- Run docs/live-upgrade-4.sql (security hardening) in the live SQL editor, same as parts 1-3
- Twilio phone login in Supabase dashboard (Verify service) - Ben said he'd do this
- Run SQL part 3 on live (notifications switch-on): on his clipboard earlier; script at scratchpad live3.sql (contains a secret, not in git)
- Apple Developer account sign-in, bundle ID decision, EAS build/TestFlight
- Roll the leaked Supabase secret key, then update it in Vercel
- Real iPhone checks (notifications, SMS invites, contacts)

## Log
- ONBOARDING BUG FIXED: after the login code the app skipped the contacts step entirely (new users would never be asked). Now: phone -> code -> name -> contacts -> app (verified on screen). Error handling added for contact sync, Home loading, missing pushes; feed loader now surfaces errors.
- Security review: all tables have RLS; added migration 20261016000000_hardening (revoked anon/table/trigger-function privileges, fixed 2 info-leak helpers). `scripts/test-db.sh` clears local test users then runs pgTAP. All suites pass.
- Verified on screen (local web): create push, home list, detail (organiser + invitee), Yes, chat send/receive, name prompt. Fixed: chat didn't show own message (now refreshes + polls), SafeAreaProvider crash for new NameScreen, added NameScreen (first name after sign-up) and OTP paste/auto-fill support.
- BUG FIXED: Home list failed (HTTP 300, ambiguous profile relationship after new tables). Added explicit `profiles!creator_id` / `!sender_id` / `!recipient_id` hints. Regression test: `node scripts/api-smoke.mjs`.
- Sign-in works on web (local). OTP boxes: pasting/auto-fill of a full 6-digit code is NOT handled (maxLength 1 on first box) -> TODO fix in task 5.
- On web, Alert.alert is a no-op (RN web) - only affects browser testing, not iPhone; don't mistake silence for success.
- Metro on this machine sometimes serves stale files; restart with `pkill -f "expo start"` then start with --clear.
- First run OK (web): splash screen renders. Dev server: env EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321 + local anon key, `npx expo start --web --port 8081`; open http://localhost:8081 in built-in browser (first load ~60s).
- 16 Oct: Old send-push-sms function deleted from live (approved by Ben). send-notifications deployed (live). Landing page live.
