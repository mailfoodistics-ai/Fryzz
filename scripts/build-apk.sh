#!/usr/bin/env bash
# Builds one APK for all Android CPU types, so the same file installs on any
# phone. Usage:
#   scripts/build-apk.sh            # release build (needs a signing key)
#   scripts/build-apk.sh debug      # debug build for testing
set -euo pipefail

MODE="${1:-release}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [ ! -d android ]; then
  npx expo prebuild --platform android --no-install
fi

if [ -z "${ANDROID_HOME:-}" ] && [ -d "$LOCALAPPDATA/Android/Sdk" ]; then
  export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
  export ANDROID_SDK_ROOT="$ANDROID_HOME"
fi

TASK="assembleRelease"
OUT="app/build/outputs/apk/release/app-release.apk"
NAME="fryz-universal.apk"
if [ "$MODE" = "debug" ]; then
  TASK="assembleDebug"
  OUT="app/build/outputs/apk/debug/app-debug.apk"
  NAME="fryz-universal-debug.apk"
fi

cd android
./gradlew "$TASK" -x lint -x test
cd ..

mkdir -p releases
cp "android/$OUT" "releases/$NAME"
echo
echo "APK ready: releases/$NAME"
echo "Install it on any Android 7+ phone."
