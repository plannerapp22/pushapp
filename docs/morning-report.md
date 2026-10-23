# Morning report (16 Oct 2026)

Plain-English summary of the overnight work. Everything is committed in `~/Desktop/Projects/push`
(branch `feature/app-store-prep`). Nothing was pushed to GitHub. Nothing on your **live** Supabase or Vercel was changed
overnight, except what you approved earlier in the day (deleting the old SMS function).

## The big news: the app ran for the first time
I ran the web version of the app against a private test database on your Mac and clicked through it like a user.
It works end to end: sign in with a code, name step, contacts step, create a push, the invitee sees it and answers
Yes, chat opens and messages send, organiser edits time/place, History shows old pushes, profile, and the web page for
people without the app (answer with name + optional number).

## Real bugs found by running it (all fixed, each with a commit)
1. **Home list was broken** for people who received pushes (a database "ambiguous relationship" error caused by my newer tables).
   Fixed, plus a test (`node scripts/api-smoke.mjs`) so it can't come back unnoticed.
2. **New users were never asked for contacts permission** (the step was skipped after login). Now the order is
   phone -> code -> **name** -> **contacts** -> app.
3. **No name step**: people showed up as "someone" or as a phone number. Added "What should friends call you?".
4. **Pasted/auto-filled login codes didn't work** (only one digit went in). Fixed, so iPhone SMS auto-fill works.
5. **Chat didn't show your own message** until the live connection delivered it. Now refreshes right after sending and
   re-checks every few seconds. Also enabled the live-updates setting in a migration (it was missing from the repo).
6. **Crash in the new name screen** (needed a safe-area wrapper) - caught and fixed before you saw it.
7. Error handling: contact sync, Home loading, a push that has gone/blocked now show a message instead of hanging.
8. Web page: harmless clipboard error silenced.

## Security review
All tables have row-level security. I removed unnecessary privileges for the public key and internal tables, locked
internal functions, and closed two small information leaks (new migration `20261016000000_hardening`). 150+ database
checks pass.

## What YOU need to do (in this order)
1. **Twilio login codes** (nothing works for real users until this is done):
   Twilio console > Verify > Services > Create new "Push" > copy the Service SID (starts `VA`). Copy Account SID (`AC`) and
   Auth Token from the console home. Then Supabase > Authentication > Providers > Phone > enable > Twilio Verify > paste all three > Save.
2. **Live database updates** (each: open the SQL editor, paste, Run, expect Success). Skip any you already ran:
   - Part 3, notifications (contains a secret, kept outside the repo):
     `pbcopy < ~/Desktop/Projects/push-private/live-part3-notifications-CONTAINS-SECRET.sql`
   - Part 4, security hardening: `pbcopy < ~/Desktop/Projects/push/docs/live-upgrade-4.sql`
   - Part 5, live chat updates: `pbcopy < ~/Desktop/Projects/push/docs/live-upgrade-5.sql`
   SQL editor: https://supabase.com/dashboard/project/pgsdnysspbjofwldezok/sql/new
3. **Redeploy the web page** (small fix): `cd ~/Desktop/Projects/push/web && npx vercel deploy --prod --yes`
4. **Try it on your iPhone**: install **Expo Go** from the App Store, then in Terminal:
   `cd ~/Desktop/Projects/push && npx expo start` and scan the QR code with the Camera app.
   (Needs step 1 first, because the app talks to your live project.) Contacts, text invites and notifications can only be
   checked on a real phone - please try each and tell me what breaks.
5. **Roll the leaked Supabase secret key** (it appeared in the terminal and chat): Supabase > Project Settings > API Keys >
   regenerate the secret key; then paste the new one into Vercel (push-web > Settings > Environment Variables > `SUPABASE_SERVICE_ROLE_KEY`) and redeploy.
6. **TestFlight**: decide the bundle ID, then follow `docs/release-checklist.md` (it now includes the exact EAS commands).

## Decisions still open
- Bundle ID (you said leave it; it is still `com.pushfriends.app`).
- Whether to push the code to GitHub (the repo is public; I did not push).

## Things to know
- Anything using pop-up confirmations (cancel push, report, block, delete account) only works on a phone, not in a browser.
  I verified those at the database level instead.
- I did not touch visual design (as you asked).
- A temporary local-testing setting file was created and has been deleted. If the app on your phone ever shows
  "network request failed", check `ls -a ~/Desktop/Projects/push | grep env.development` is empty.
- Leftover empty `push-friends-*` sites on Netlify can be deleted whenever you like.
