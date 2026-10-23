# Baseline (11 Oct 2026)

## Could not run on iOS simulator
- Xcode is not installed on this machine (only Command Line Tools; `xcrun simctl` missing). The app has **not** been run. Install Xcode, then rerun the baseline.
- `npx tsc --noEmit` passes (exit 0).
- `npx expo export --platform web` fails: `Cannot find module '../../../export/embed/xcodeCompilerLogger'` inside `node_modules/@expo/cli`. Looks like a corrupt/partial install; try `rm -rf node_modules && npm ci`.

## App shape
- Expo SDK 54 / RN 0.81. Bundle ID `com.pushfriends.app`. Dark UI.
- Screens: auth (Splash, Phone, OTP, ContactsSync), app (Home 394, CreatePush 478, PushDetail 613, Chat 346, Profile 341, Activity stub 48 lines).
- Supabase tables used by the client: `profiles`, `pushes`, `push_recipients`, `messages`. Chat is started manually via `pushes.chat_started`.
- `src/lib/contacts.ts` hard-codes +61 normalisation (replace in Step 3).
- `supabase/functions/send-push-sms` sends invites via Twilio and contains `id_PLACEHOLDER` in the App Store link (both to be removed/replaced in Step 11).

## push2/
Untouched blank Expo SDK 55 template (default App.tsx, bare package.json, no src). Nothing to salvage; removed.

## Repo hygiene
- `.env` / `.env.save` hold only the Supabase URL and anon key; never committed. Now ignored (`.env.*`), `.env.example` added.
- `supabase/` (config.toml + the SMS function) is still untracked; to be committed in Step 2.
