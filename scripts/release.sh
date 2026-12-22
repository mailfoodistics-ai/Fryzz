#!/usr/bin/env bash
# Publishes a new FRYZ version. This is the ONLY script that raises the app
# version. Phones read the newest GitHub release and offer the update by
# themselves.
#
# One-time setup:
#   1. Install the GitHub CLI: https://cli.github.com
#   2. Run: gh auth login
#   3. The folder must have a git remote that points to your repository.
#
# Usage:
#   bash scripts/release.sh "What changed in this version"
#
# What it does:
#   1. Raises version and versionCode in app.json.
#   2. Builds the release APK into releases/fryz-<version>.apk.
#   3. Creates GitHub release v<version> with that APK attached.
set -euo pipefail

NOTES="${1:-New version of FRYZ.}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v gh >/dev/null 2>&1; then
  echo "The GitHub CLI (gh) is missing. Install it from https://cli.github.com" >&2
  exit 1
fi

if ! git remote get-url origin >/dev/null 2>&1; then
  echo "This folder has no git remote called origin." >&2
  echo "Add it first: git remote add origin https://github.com/OWNER/REPO.git" >&2
  exit 1
fi

echo "1/4 Raising the version in app.json"
node -e '
const fs = require("fs");
const p = "app.json";
const j = JSON.parse(fs.readFileSync(p, "utf8"));
const a = j.expo.android;
a.versionCode = (a.versionCode || 1) + 1;
const parts = (j.expo.version || "1.0.0").split(".");
parts[2] = String((parseInt(parts[2] || "0", 10) || 0) + 1);
j.expo.version = parts.join(".");
fs.writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
console.log("   version " + j.expo.version + " (code " + a.versionCode + ")");
'

VERSION=$(node -p "require('./app.json').expo.version")
VCODE=$(node -p "require('./app.json').expo.android.versionCode")
APK="$ROOT/releases/fryz-$VERSION.apk"

echo "2/4 Building the APK"
SKIP_INSTALL=1 bash "$ROOT/scripts/update-phone.sh"

if [ ! -f "$APK" ]; then
  echo "The APK was not built: $APK" >&2
  exit 1
fi

# The website links to a fixed file name, so the download button keeps working
# after every release: /releases/latest/download/fryz.apk
STABLE_APK="$ROOT/releases/fryz.apk"
cp "$APK" "$STABLE_APK"

echo "3/4 Checking GitHub access"
if ! gh auth status >/dev/null 2>&1; then
  echo "Not logged in to GitHub. Run: gh auth login" >&2
  exit 1
fi
REPO=$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null || true)
if [ -z "$REPO" ]; then
  echo "GitHub does not know this remote, or you have no access to it." >&2
  echo "Check the remote: git remote -v" >&2
  exit 1
fi
if ! gh api "repos/$REPO" --jq '.permissions.push' 2>/dev/null | grep -q true; then
  echo "Your GitHub login cannot push to $REPO. Ask the owner for write access." >&2
  exit 1
fi
if [ -z "$(git ls-remote origin HEAD 2>/dev/null)" ]; then
  echo "$REPO is empty. Push the code first: git push -u origin main" >&2
  exit 1
fi

echo "4/4 Publishing release v$VERSION to $REPO"
# The versionCode line lets the app compare build numbers, not only version names.
gh release create "v$VERSION" "$STABLE_APK" \
  --title "FRYZ $VERSION" \
  --notes "versionCode: $VCODE

$NOTES"

echo
echo "Done. FRYZ $VERSION is on GitHub Releases in $REPO."
echo "Phones get it from More > App updates, or from the bar on the next app open."
echo "Remember to commit the new app.json: git add app.json && git commit -m \"Release $VERSION\""
