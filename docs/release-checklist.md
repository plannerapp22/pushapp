# Release checklist (TestFlight, then App Store)

## Needs Ben (cannot be done from code)
1. **Apple Developer account** (US$99/yr) - https://developer.apple.com/programs/ - needed for TestFlight.
2. **Bundle ID decision** before the first build. Currently `com.push.app`; it is awkward to change later.
   Apple bundle IDs are global, so `com.push.app` may already be taken: a personal one such as
   `com.<yourname>.push` is safer.
3. **Support/complaints email address** - replace `SUPPORT_EMAIL_TODO` in `web/public/privacy.html`
   and set `EXPO_PUBLIC_SUPPORT_EMAIL` in `.env` / EAS.
4. **Netlify site** (needs your login) and the four environment variables in `web/README.md`.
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
