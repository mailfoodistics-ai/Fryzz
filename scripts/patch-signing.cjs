#!/usr/bin/env node
/**
 * Points the Android release build at the FRYZ release key.
 *
 * Why: every APK must be signed with the same key, or the phone refuses the
 * install. The debug key works, but Play Protect treats a debug-signed app as
 * a developer build. A real release key looks normal.
 *
 * This script edits the generated android/app/build.gradle in the build folder.
 * It runs on every build from scripts/update-phone.sh, so a fresh Gradle
 * project always gets the key.
 *
 * Usage: node scripts/patch-signing.cjs android/app/build.gradle android/app/keystore.properties
 */
const fs = require('fs');
const path = require('path');

const gradlePath = process.argv[2];
const propsPath = process.argv[3];

if (!gradlePath || !propsPath) {
  console.error('usage: node scripts/patch-signing.cjs <build.gradle> <keystore.properties>');
  process.exit(1);
}

const props = Object.fromEntries(
  fs
    .readFileSync(propsPath, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const at = line.indexOf('=');
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    }),
);

const storeFile = props.storeFile;
const storePassword = props.storePassword;
const keyAlias = props.keyAlias;
const keyPassword = props.keyPassword || storePassword;

if (!storeFile || !storePassword || !keyAlias) {
  console.error('keystore.properties needs storeFile, storePassword and keyAlias');
  process.exit(1);
}

let text = fs.readFileSync(gradlePath, 'utf8');
const quote = (value) => "'" + String(value).replace(/'/g, "\\'") + "'";

const releaseConfig = [
  '        release {',
  `            storeFile file(${quote(path.basename(storeFile))})`,
  `            storePassword ${quote(storePassword)}`,
  `            keyAlias ${quote(keyAlias)}`,
  `            keyPassword ${quote(keyPassword)}`,
  '        }',
].join('\n');

if (!/fryz-release|release\s*\{\s*storeFile/.test(text.split('signingConfigs')[1] || '')) {
  const marker = 'signingConfigs {';
  const at = text.indexOf(marker);
  if (at === -1) {
    console.error('could not find signingConfigs in build.gradle');
    process.exit(1);
  }
  text = text.slice(0, at + marker.length) + '\n' + releaseConfig + text.slice(at + marker.length);
}

// The release build type must use the release key. It is the last signingConfig
// line inside buildTypes, because the debug type comes first.
const buildTypesAt = text.indexOf('buildTypes {');
if (buildTypesAt === -1) {
  console.error('could not find buildTypes in build.gradle');
  process.exit(1);
}
const head = text.slice(0, buildTypesAt);
const tail = text.slice(buildTypesAt);
const lastAt = tail.lastIndexOf('signingConfig signingConfigs.debug');
if (lastAt !== -1) {
  text = head + tail.slice(0, lastAt) + 'signingConfig signingConfigs.release' + tail.slice(lastAt + 'signingConfig signingConfigs.debug'.length);
} else if (!tail.includes('signingConfig signingConfigs.release')) {
  console.error('could not find the release signingConfig line');
  process.exit(1);
}

fs.writeFileSync(gradlePath, text);
console.log('   release build signs with ' + path.basename(storeFile) + ' (alias ' + keyAlias + ')');
