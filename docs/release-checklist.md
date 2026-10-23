# Release checklist (TestFlight, then App Store)

## Needs Ben (cannot be done from code)
1. **Apple Developer account** (US$99/yr) - https://developer.apple.com/programs/ - needed for TestFlight.
2. **Bundle ID decision** before the first build. Currently `com.pushfriends.app`; it is awkward to change later.
   Apple bundle IDs are global, so `com.pushfriends.app` may already be taken: a personal one such as
   `com.<yourname>.push` is safer.
3. ~~Support email~~ done: ben@haveaplan.xyz
   and set `EXPO_PUBLIC_SUPPORT_EMAIL` in `.env` / EAS.
4. **Vercel site** (needs your login) and the four environment variables in `web/README.md`.
5. **Supabase live project**: apply the migrations (see below), set `notify_url` / `service_key` in
   `app_config`, deploy the `send-notifications` function, turn on phone login with Twilio.
6. **Two real iPhones** to verify notifications and SMS invites.

## App Store privacy labels (App Store Connect > App Privacy)
Data linked to the user, used for App Functionality only; **no tracking**:
- Contact Info: Phone Number; Name (first name)
- Contacts: yes (hashed numbers leave the device; not stored)
- User Content: Other User Content (chat messages, pushes)
- Identifiers: Device ID (notification token)
Not collected: location, health, financial, browsing history, advertising data.

## Review requirements already built
Block user, report message, complaints email (Settings), account deletion (Profile),
contacts permission wording explains hashing.

## Build
`eas build --platform ios --profile production` then `eas submit --platform ios` (after the bundle ID is final).

## Before the first TestFlight build: give EAS the app settings
The phone build does NOT read your local `.env` (it is git-ignored). Add these once in the terminal
(you will be asked to choose the "production" environment; the values are the same ones as in your `.env`):

```bash
cd ~/Desktop/Projects/push
eas env:create --name EXPO_PUBLIC_SUPABASE_URL --value "https://pgsdnysspbjofwldezok.supabase.co" --environment production --visibility plaintext
eas env:create --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "<the sb_publishable_ key from your .env>" --environment production --visibility plaintext
eas env:create --name EXPO_PUBLIC_WEB_BASE_URL --value "https://push-web-blush.vercel.app" --environment production --visibility plaintext
eas env:create --name EXPO_PUBLIC_SUPPORT_EMAIL --value "ben@haveaplan.xyz" --environment production --visibility plaintext
```
(The anon key is designed to be public: it ships inside every copy of the app. Never put the *secret* key here.)

## Then, in plain steps
1. Decide the bundle ID and change it in `app.json` (`ios.bundleIdentifier`).
2. `eas login` (Expo account), then `eas build --platform ios --profile production`. EAS will ask you to sign in
   to your Apple Developer account (ben_lucas2@hotmail.com) and creates the certificates for you.
3. `eas submit --platform ios` uploads it to App Store Connect; it appears in TestFlight after Apple's automatic checks.
4. In App Store Connect > TestFlight, add your friends by email (up to 100 internal/external testers).
5. Optional: make a TestFlight *public link* and put it in `APP_INSTALL_URL` on Vercel so the web page's "Get Push" button points there.
