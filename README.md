# Tech Radar

An Android and iPhone app for security issues and new features in AI, operating systems and
browsers, cloud and DevOps, and programming languages.

    collector/  runs every 30 minutes on GitHub Actions, builds data/feed.json, sends alerts
    app/        Expo (React Native) app that shows the feed

Alerts: critical security issues are pushed on the next run. Everything else arrives as one
digest after 9:00 AM India time (change TIMEZONE / DIGEST_HOUR in the workflow env).

## 1. Start the collector
1. Create a **public** GitHub repository named `tech-radar` and push this folder to it.
   The app reads the feed without a password, which is why it must be public.
2. Open Actions, choose "Collect tech news", press "Run workflow".
3. Check the log. Each source shows `ok` or `FAIL`. Fix or remove failing ones in
   `collector/sources.json`.

## 2. Run the app
1. Put your GitHub username in `app/config.ts`.
2. In `app/`: `npm install`, then `npx expo start`. Expo Go (SDK 58) shows the feed,
   but it cannot receive push notifications.

## 3. Turn on alerts (needs a development build)
1. `npm install -g eas-cli`, then in `app/`: `eas login`, `eas init`,
   `npx expo install expo-dev-client`.
2. Android: add Firebase (FCM V1) credentials, following
   https://docs.expo.dev/push-notifications/fcm-credentials/
3. iPhone: requires a paid Apple Developer account.
4. `eas build --profile development --platform android` (or `ios`), install it,
   then run `npx expo start`.
5. In the app, press "Set up alerts" and copy the token.
6. In GitHub: Settings > Secrets and variables > Actions, add `EXPO_PUSH_TOKEN`.

Change `com.example.techradar` in `app/app.json` to your own ID before building.

## Limits
- The first run records what already exists and sends no alerts.
- GitHub schedules can run late, so "instant" means within about 30 minutes or more.
- GitHub may pause schedules on inactive repositories; re-enable them in Actions.
- Sorting into security/feature/critical uses keywords and will sometimes be wrong.
- Exploited issues from vendors that match no topic appear under "Other" without an alert.
  Edit `VENDORS` in `collector/lib.mjs` to watch more.

## Tests
    cd collector && npm ci && npm test
