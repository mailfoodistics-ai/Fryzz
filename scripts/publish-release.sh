#!/usr/bin/env bash
# Creates update.json for a built APK. Upload both files to any public host,
# or use the GitHub release API link directly.
#
# Usage:
#   scripts/publish-release.sh 1.1.0 2 android/app/build/outputs/apk/release/app-release.apk "Faster checkout"
#
# Output: releases/update.json
set -euo pipefail

VERSION="${1:-}"
VERSION_CODE="${2:-}"
APK_PATH="${3:-android/app/build/outputs/apk/release/app-release.apk}"
NOTES="${4:-}"

if [ -z "$VERSION" ] || [ -z "$VERSION_CODE" ]; then
  echo "Usage: $0 <version> <versionCode> [apkPath] [notes]" >&2
  exit 1
fi
if [ ! -f "$APK_PATH" ]; then
  echo "APK not found: $APK_PATH" >&2
  exit 1
fi

mkdir -p releases
APK_NAME="fryz-${VERSION}.apk"
cp "$APK_PATH" "releases/${APK_NAME}"

cat > releases/update.json <<JSON
{
  "version": "${VERSION}",
  "versionCode": ${VERSION_CODE},
  "apkUrl": "https://REPLACE_WITH_HOST/${APK_NAME}",
  "notes": "${NOTES}",
  "releasedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON

echo "Created releases/${APK_NAME} and releases/update.json"
echo "1. Upload both files to a public host (GitHub Release assets work)."
echo "2. Put the real URL of the APK into releases/update.json."
echo "3. Use the JSON URL as the Release link in More -> App updates."
