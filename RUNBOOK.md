# FRYZ Run Book

Follow the steps in order. The app runs on any Android phone (Android 7 or newer). It is not tied to one phone or one emulator.

---

## Step 1: Prepare the computer (one time)

Install:

1. **Node.js 20 or newer** - https://nodejs.org
2. **Android Studio** - https://developer.android.com/studio
   Open Android Studio → **More Actions → SDK Manager**.
   Install: Android SDK Platform 36, Build-Tools 36, NDK 27.1.12297006, CMake 3.22.1.
3. **JDK 17** (Android Studio includes one).

Check in a terminal:

```bash
node -v
java -version
```

## Step 2: Install the project (one time)

```bash
cd "C:/Users/Mujahid Islam Khan/Downloads/fryz"
npm install
```

`npm install` also runs the Android C++ patch. This patch fixes a known Windows build error. You do not need to run it by hand.

## Step 3: Start the app on any phone (fastest way to test)

1. Put the phone and computer on the same Wi-Fi.
2. On the phone, install **Expo Go** from the Play Store.
3. On the computer:

```bash
npx expo start
```

4. Scan the QR code with Expo Go.
5. The app opens. SQLite, billing, kitchen and history work in Expo Go.
6. Bluetooth printing shows a print preview. A normal printer needs the installed APK (Step 5).

This is enough to test and fix bugs on any phone. No cable is needed.

### If the QR scan does not work

Use a USB cable:

1. Phone: **Settings → About → tap Build number 7 times**.
2. Phone: **Developer options → USB debugging → on**.
3. Connect the cable. Accept the prompt on the phone.
4. Run:

```bash
npx expo run:android
```

The first build takes 5 to 15 minutes.

## Step 4: The database

The app has two databases. You do not need the cloud one to use the app.

### 4a. Local database (automatic)

- It is a SQLite file on the phone.
- It is created on first open. Migrations run by themselves.
- No setup and no internet are needed.
- Each phone keeps its own data.

### 4b. Cloud copy (optional, for two phones)

Do this only when you want sync. Full details are in `DEPLOYMENT.md`.

1. Create a free Cloudflare account.
2. Run:

```bash
cd workers
npm install -g wrangler
wrangler login
wrangler d1 create fryz-db
```

3. Copy the printed `database_id` into `workers/wrangler.toml`.
4. Create the tables:

```bash
wrangler d1 execute fryz-db --file=schema.sql --remote
```

5. Set the setup key and deploy:

```bash
wrangler secret put SETUP_KEY
wrangler deploy
```

6. Open `https://YOUR-WORKER-URL/api/health`. It must show `"ok":true`.
7. Register a phone:

```bash
curl -X POST https://YOUR-WORKER-URL/api/devices/register \
  -H "content-type: application/json" \
  -H "x-setup-key: YOUR_SETUP_KEY" \
  -d '{"businessId":"biz_main","name":"Owner phone"}'
```

8. In the app: **More → Sync status**. Paste the Cloud URL and the device token. Tap **Test**, then **Save**.

Do the same on the second phone with the same `businessId`.

## Step 5: Build one APK that installs on any Android phone

The app supports four CPU types: `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`. One APK works on all phones. Minimum Android version is 7.0.

```bash
npm run build:apk
```

The APK is copied to `releases/fryz-universal.apk`.

For a quick test build that uses the debug key:

```bash
npm run build:apk:debug
```

Output: `releases/fryz-universal-debug.apk`.

### Install on any phone

1. Send the APK to the phone (USB, Google Drive, or a link).
2. Tap the file. Allow "Install unknown apps" for that app once.
3. Open FRYZ. Complete onboarding.

The debug APK is for testing. For real use, sign the release build as shown in `DEPLOYMENT.md`.

### If the build fails on Windows with "Filename longer than 260 characters"

The project folder path is long. Choose one:

- Enable Windows long paths (administrator PowerShell):
  `reg add "HKLM\SYSTEM\CurrentControlSet\Control\FileSystem" /v LongPathsEnabled /t REG_DWORD /d 1 /f`
- Or copy the project to a short path, for example `C:\fryz`, and build there.

## Step 6: Test checklist

Use demo data for a fast start. On the last onboarding step, turn on **Load demo data**.

Test on one phone first:

1. Onboarding finishes and the login screen opens.
2. Sign in as Owner with the email and password you set.
3. Home shows sales, orders, tokens and low stock.
4. Billing: add items, take cash payment, finish the bill. A token and bill preview appear.
5. Live Orders: open the token, add one item, record part payment.
6. Kitchen: Demand shows the new quantity. Prepare a batch. Allocate to the token. Hand over. The handed item leaves the queue.
7. Finish all kitchen items. The token leaves Kitchen.
8. History: the finished token appears. Search its number. Reprint the bill.
9. Inventory: stock fell by the recipe quantity once. Add stock with a purchase.
10. More → App updates: paste a release link and tap Check.
11. Turn on airplane mode. Make a sale. It must save. Turn the network back on. The pending count goes down.

Then test two phones with the cloud copy from Step 4b.

## Step 7: Fix bugs

1. Change the code on the computer.
2. Save the file. The phone reloads by itself in Expo Go.
3. Check the terminal for red errors.
4. Run the checks:

```bash
npm run typecheck
npm test
npm run typecheck:worker
```

5. `npm test` runs 46 checks on real order, kitchen and inventory code. All must pass.
6. Repeat Step 6 for the changed area.

## Step 8: Deploy only when you say so

Nothing is deployed until you ask. When you are ready:

```bash
git add .
git commit -m "Describe the change"
git tag v1.1.0
git push origin main --tags
```

Then build the APK, create a GitHub Release with the tag, attach the APK, and paste the release link in **More → App updates**. Full steps are in `DEPLOYMENT.md`.

## Quick reference

| Task | Command |
| --- | --- |
| Run on phone via QR | `npx expo start` |
| Run on phone via USB | `npx expo run:android` |
| Type check | `npm run typecheck` |
| Logic tests | `npm test` |
| Worker type check | `npm run typecheck:worker` |
| Universal APK | `npm run build:apk` |
| Debug APK | `npm run build:apk:debug` |
| API type check for the web bundle | `npx expo export --platform android` |
