# FRYZ Deployment and Update Guide

This guide covers, in order:

1. Cloud database (Cloudflare D1)
2. Cloud API (Cloudflare Worker)
3. Connecting the phones
4. Building the Android APK
5. Installing the APK on phones
6. Sending updates without the Play Store
7. Version control with Git and GitHub
8. Backup and restore

You do not need a Play Store account at any step.

> **Website and GitHub release:** see `DEPLOY.md`. That file has the current
> repository, the website workflow and the release script. Only
> `scripts/release.sh` raises the app version.

---

## 1. Create the cloud database (D1)

Prerequisite: a free Cloudflare account.

```bash
cd workers
npm install -g wrangler        # once
wrangler login                 # opens the browser
wrangler d1 create fryz-db
```

Wrangler prints a `database_id`. Copy it into `workers/wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "fryz-db"
database_id = "PASTE_THE_ID_HERE"
```

Create the tables:

```bash
wrangler d1 execute fryz-db --file=schema.sql --remote
```

Check it:

```bash
wrangler d1 execute fryz-db --command="SELECT name FROM sqlite_master WHERE type='table';" --remote
```

## 2. Deploy the Worker

```bash
cd workers
wrangler secret put SETUP_KEY     # type a long random password; keep it safe
wrangler deploy
```

Wrangler prints a URL such as `https://fryz-api.your-name.workers.dev`.
Test it in a browser: `/api/health` must return `{"ok":true,...}`.

Set the same URL as `PUBLIC_BASE_URL` in `wrangler.toml` and deploy again if you use customer QR links.

## 3. Register each phone

A phone needs a device token to sync. Register it once:

```bash
curl -X POST https://YOUR-WORKER-URL/api/devices/register \
  -H "content-type: application/json" \
  -H "x-setup-key: YOUR_SETUP_KEY" \
  -d '{"businessId":"biz_main","name":"Manager phone","platform":"android"}'
```

The answer has `deviceId` and `token`. Copy the `token`; it is shown once.

In the app: **More → Sync status**

- Cloud URL: `https://YOUR-WORKER-URL`
- Device token: paste the token
- Public link base: the same Worker URL (used in customer QR codes)
- Tap **Test**, then **Save**.

Repeat for the Admin phone with a different name. Use the same `businessId` on both phones.
API base: the Worker also needs `PUBLIC_BASE_URL` for QR links; set it with `wrangler secret put` or the vars block.

## 4. Build the Android APK

### One APK for every phone

The project builds for all four Android CPU types by default. Use the helper:

```bash
npm run build:apk         # signed release build
npm run build:apk:debug   # test build
```

The result is `releases/fryz-universal.apk`. It installs on any Android 7.0+ phone.
Do not pass `-PreactNativeArchitectures=...` for the file you give to users; that limits the APK to one CPU type.

### Option A: local build (free, needs Android SDK and JDK 17)

```bash
npx expo prebuild --platform android --clean
cd android
./gradlew assembleRelease
```

The APK is at `android/app/build/outputs/apk/release/app-release.apk`.

A debug APK for testing is quicker:

```bash
npx expo run:android          # builds and installs on an emulator or USB phone
```

### Option B: EAS cloud build (no local SDK needed)

```bash
npm install -g eas-cli
eas login
eas build:configure
eas build -p android --profile preview
```

`preview` builds an installable APK. A `production` profile builds an AAB, which you do not need without the Play Store.

### Signing (important for updates)

Android only installs an update over an existing app when both APKs use the same signing key.
Create one key and keep it safe:

```bash
keytool -genkeypair -v -storetype PKCS12 \
  -keystore fryz-release.keystore \
  -alias fryz -keyalg RSA -keysize 2048 -validity 10000
```

Then tell Gradle to use it (`android/gradle.properties` or environment variables):

```properties
FRYZ_UPLOAD_STORE_FILE=fryz-release.keystore
FRYZ_UPLOAD_KEY_ALIAS=fryz
FRYZ_UPLOAD_STORE_PASSWORD=your-password
FRYZ_UPLOAD_KEY_PASSWORD=your-password
```

If you lose this key, phones cannot install future updates over the app. Back it up offline.

For EAS, `eas credentials` manages the key for you.

## 5. Install on the phones

1. Send the APK to the phone (USB cable, Google Drive, or a GitHub release link).
2. Open the file. Android asks to allow installs from that app. Allow it once.
3. Open FRYZ and complete onboarding. Each phone keeps its own local database.

## 6. Updates without the Play Store

FRYZ has a built-in update checker: **More → App updates**.

### Step 1: raise the version

In `app.json` raise `expo.version` and `expo.android.versionCode`:

```json
"version": "1.1.0",
"android": { "versionCode": 2 }
```

`versionCode` must always increase. Android uses it to decide that the APK is newer.

### Step 2: build the new APK

Use the same signing key as before. Example output name: `fryz-1.1.0.apk`.

### Step 3: publish it on GitHub Releases

On GitHub: **Releases → Draft a new release**

- Tag: `v1.1.0`
- Title: `FRYZ 1.1.0`
- Notes: what changed
- Attach `fryz-1.1.0.apk`
- Publish

The release API link is:

```
https://api.github.com/repos/mailfoodistics-ai/Fryzz/releases/latest
```

### Step 4: tell the phones the link

In the app: **More → App updates → Release link**, paste the link, tap **Save link**.

Do this once per phone. Home then shows an "Update ready" banner after the release. Tap it, then **Download and install**. The browser downloads the APK and Android installs it. Local sales data stays.

You can also use any static JSON file instead of GitHub:

```json
{
  "version": "1.1.0",
  "versionCode": 2,
  "apkUrl": "https://example.com/fryz-1.1.0.apk",
  "notes": "Faster checkout. Kitchen fixes."
}
```

### Optional: automatic manifest

`scripts/publish-release.sh` creates `update.json` next to the APK. Upload both anywhere public and use the JSON URL as the release link.

## 7. Version control (Git and GitHub)

The project is not a Git repository yet. First commit:

```bash
cd "C:/Users/Mujahid Islam Khan/Downloads/fryz"
git init
git add .
git commit -m "FRYZ POS: cart billing, kitchen queue, inventory, sync and updates"
```

Check that secrets are not committed. `.gitignore` already blocks `node_modules`, `dist`, `.env*.local`, `*.jks` and `*.keystore`. Keep the keystore outside the repository.

Create an empty repository on GitHub. Keep it **public** if you want free
GitHub Pages (a private repository needs a paid plan). Then:

```bash
git remote add origin https://github.com/mailfoodistics-ai/Fryzz.git
git branch -M main
git push -u origin main
```

### Release a version

```bash
# 1. raise the version, build the APK and publish the GitHub release
bash scripts/release.sh "What changed in this version"

# 2. commit the new version file and push
git add app.json
git commit -m "Release 1.1.0"
git push
```

`release.sh` is the only script that raises the version. `update-phone.sh` keeps
it, so a USB install never moves the version ahead of GitHub.

### Day-to-day updates

```bash
git add .
git commit -m "Describe the change"
git push
```

Never edit code only on a phone. Change the code here, commit, build, release.

## 8. Backup and restore

- In the app: **More → Backup & restore → Export** writes a full JSON backup. Share it to Drive or send it to yourself.
- Do this before every update. Updates do not delete data, but a backup is cheap insurance.
- Restore imports the file on a fresh install.
- Cloud sync is a copy, not a backup. Keep a monthly export.

## 9. Health checks after deploy

1. Worker: open `/api/health`. It must show `ok: true`.
2. App: **More → Sync status → Test** must pass.
3. Sell one test item. The queue count must fall to 0 when online.
4. Open the customer QR link on a second phone. It must show the token without login.
5. **More → App updates → Check** must find the newest release.
