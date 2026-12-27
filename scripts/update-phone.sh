#!/usr/bin/env bash
# Rebuild the app from the current source and install it on the phone over USB.
# Your local data on the phone is kept.
#
# This script does NOT raise the version. Only scripts/release.sh raises the
# version. So a USB install keeps the released version number, and the update
# bar compares against the newest published release.
#
# Usage:
#   bash scripts/update-phone.sh
#
# What it does:
#   1. Copies src, assets, scripts, app.json, package.json and gradle.properties
#      to C:\b (short path for Gradle).
#   2. Writes the current version from app.json into the generated build.gradle.
#   3. Builds the release APK (signed with the same key every time).
#   4. Copies the APK to releases/fryz-<version>.apk.
#   5. Installs it on the connected phone with adb install -r.
#
# Set SKIP_INSTALL=1 to build only. scripts/release.sh uses that.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SHORT="/c/b"
ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb"

if [ ! -d "$SHORT" ]; then
  echo "Short path $SHORT is missing. See RUNBOOK.md Step 5." >&2
  exit 1
fi

echo "1/5 Copying source to $SHORT"
rm -rf "$SHORT/src" "$SHORT/assets" "$SHORT/scripts"
cp -r "$ROOT/src" "$SHORT/"
cp -r "$ROOT/assets" "$SHORT/"
cp -r "$ROOT/scripts" "$SHORT/"
cp "$ROOT/app.json" "$ROOT/package.json" "$SHORT/"
# Keep the build settings (architectures, shrinking) the same as the repo.
cp "$ROOT/android/gradle.properties" "$SHORT/android/gradle.properties"

# The app must be allowed to open the Android installer for in-app updates.
MAN="$SHORT/android/app/src/main/AndroidManifest.xml"
if ! grep -q "REQUEST_INSTALL_PACKAGES" "$MAN"; then
  sed -i '0,/android.permission.BLUETOOTH_CONNECT/s//android.permission.BLUETOOTH_CONNECT"\/>\n  <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES/' "$MAN"
  echo "   added the install-apk permission to the build manifest"
fi

# Android 13 and newer ask the user before an app may show a notification.
if ! grep -q "POST_NOTIFICATIONS" "$MAN"; then
  sed -i 's/android.permission.REQUEST_INSTALL_PACKAGES/android.permission.REQUEST_INSTALL_PACKAGES"\/>\n  <uses-permission android:name="android.permission.POST_NOTIFICATIONS/' "$MAN"
  echo "   added the notification permission to the build manifest"
fi

VERSION=$(cd "$ROOT" && node -p "require('./app.json').expo.version")
VCODE=$(cd "$ROOT" && node -p "require('./app.json').expo.android.versionCode")
echo "2/5 Using version $VERSION (code $VCODE) — unchanged by this script"

# Apply the version to the generated Gradle project too, so the installed APK
# carries the same version as app.json.
GSTR="$SHORT/android/app/build.gradle"
sed -i -E "s/versionCode [0-9]+/versionCode $VCODE/" "$GSTR"
sed -i -E "s/versionName \"[^\"]*\"/versionName \"$VERSION\"/" "$GSTR"
echo "   gradle now: $(grep -E 'versionCode|versionName' "$GSTR" | tr '\n' ' ')"

# Sign every build with the FRYZ release key when it is present. The phone
# only accepts an install when the key matches the installed app, and Play
# Protect treats a debug-signed app as a developer build.
KEYSTORE="$ROOT/secrets/fryz-release.keystore"
KEYPROPS="$ROOT/secrets/keystore.properties"
if [ -f "$KEYSTORE" ] && [ -f "$KEYPROPS" ]; then
  cp "$KEYSTORE" "$SHORT/android/app/fryz-release.keystore"
  cp "$KEYPROPS" "$SHORT/android/app/keystore.properties"
  node "$ROOT/scripts/patch-signing.cjs" "$GSTR" "$SHORT/android/app/keystore.properties"
else
  echo "   WARNING: secrets/fryz-release.keystore is missing, so the build uses the debug key." >&2
fi

echo "3/5 Building release APK (takes about 5-10 minutes)"
cd "$SHORT/android"
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
./gradlew assembleRelease -x lint -x test > "$SHORT/release-build.log" 2>&1

APK="$SHORT/android/app/build/outputs/apk/release/app-release.apk"
if [ ! -f "$APK" ]; then
  echo "Build failed. See $SHORT/release-build.log" >&2
  tail -20 "$SHORT/release-build.log" >&2
  exit 1
fi

echo "4/5 Copying APK to releases/fryz-$VERSION.apk"
mkdir -p "$ROOT/releases"
cp "$APK" "$ROOT/releases/fryz-$VERSION.apk"

if [ "${SKIP_INSTALL:-0}" = "1" ]; then
  echo "5/5 Skipped the phone install (SKIP_INSTALL=1)"
  exit 0
fi

echo "5/5 Installing on the phone"
"$ADB" install -r "$ROOT/releases/fryz-$VERSION.apk"

echo
echo "Done. FRYZ $VERSION is installed on the phone."
echo "Your sales data on the phone is kept."
echo "The version did not change. Run scripts/release.sh to publish a newer version."
