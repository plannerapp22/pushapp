# Final QA against the acceptance criteria (12 Oct 2026)

Legend: PASSED = automated test run on the local rebuilt database; NOT YET = needs a real phone,
the live project, or an account only Ben has.

| Criterion | Status | Evidence |
|---|---|---|
| Fresh checkout rebuilds the database with RLS and runs locally | PASSED | `supabase db reset` applies all 12 migrations; `docs/backend-rebuild.md` |
| No secrets in git history; `.env.example` exists | PASSED | History scan found none; only dummy local-dev values in `supabase/config.toml` |
| AU phone formats normalise; hashed matching returns only registered users, stores nothing about non-matches | PASSED | `phone.test.ts` (17), `match_contacts.test.sql` |
| Push needs a respond-by time; expired push cannot be answered; cap incl. organiser holds under concurrency | PASSED | `schema_rls`, `respond_to_push` tests; `tests/concurrency/cap.sh` (8 simultaneous Yes, cap 3 -> exactly 2) |
| Yes names visible to invitees; Nos to organiser only; pending is a count | PASSED | `visibility.test.sql` |
| Chat opens at first Yes; later Yeses see history; text only | PASSED (server) | `chat.test.sql`; app screens untested on device |
| Organiser can edit time/place and cancel with system messages and notifications | PASSED (server) | `edit_cancel.test.sql`, `notifications.test.sql` |
| No-app person: link, preview card, answer with name, sign up, land in thread with answer attached | PARTLY | Web page + endpoint + claim function tested locally. NOT YET: deployed Netlify site, real chat-app preview card, signing up in the app. Note: claim uses a code (see decision below). |
| Invites go via sender's own SMS/share sheet; no server SMS remains | PASSED (code) | Server SMS function deleted from repo. NOT YET: on a real iPhone; also check the live project for leftovers (see below) |
| Block, report, account deletion | PASSED (server) | `block_report.test.sql`, `delete_account.test.sql`. UI untested on device |
| Four notification types arrive on a real device; chats can be muted | NOT YET | Triggers/outbox tested; edge function written but not run against Expo or a phone |
| TestFlight build installs and runs the full loop on two phones | NOT YET | Needs Apple account, bundle ID decision, EAS build |

## Known gaps / things I could not verify
- The app has never been run: Xcode is not installed here. Type-checking passes and all logic is tested
  at the database/unit level, but the screens have not been seen. Expect small UI breakages on first run.
- The baseline migration was reconstructed by hand from the live project (CLI pull failed). Compare
  against live before applying anything there.
- Live project still has the old schema and the old policies (phone-number leak, policy recursion).
- Visual design was deliberately skipped (per Ben).
