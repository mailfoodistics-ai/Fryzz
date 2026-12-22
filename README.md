# FRYZ

Offline-first point of sale for a food cart: billing, tokens, live orders, kitchen work queue, inventory, expenses, employees and reports.

- Android app: Expo SDK 58, React Native, TypeScript, SQLite
- Cloud archive: authenticated Supabase daily snapshots, uploaded only when there are no unfinished orders
- No Play Store needed: build an APK and install it directly

## Start the app

```bash
npm install
npx expo start
```

## Run on a phone or emulator

```bash
npx expo run:android
```

## Checks

```bash
npm run typecheck        # TypeScript for the app
npm test                 # business logic tests on SQLite
npm run typecheck:worker # TypeScript for the Cloudflare Worker
```

## Docs

- `DEVELOPMENT_STATUS.md` - what is built, migrations, tests, open items
- `DEPLOYMENT.md` - database, Worker, APK, updates, Git and GitHub steps

## Version and updates

Change `expo.version` and `expo.android.versionCode` in `app.json` for each release.
Publish the APK on a GitHub Release. In the app open **More -> App updates**, paste the release API link, and tap **Check**.
