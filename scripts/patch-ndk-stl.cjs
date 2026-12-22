/**
 * Workaround for a known Android NDK 27.1 + React Native problem on Windows.
 *
 * The NDK CMake toolchain ignores ANDROID_STL=c++_shared, so native modules
 * fail to link with "undefined symbol: operator delete" and similar errors.
 * The fix links the C++ runtime in every native build.
 *
 * Run automatically after npm install (postinstall) and by hand:
 *   node scripts/patch-ndk-stl.cjs
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const NODE_MODULES = path.join(ROOT, 'node_modules');
const PACKAGES = [
  'react-native-screens',
  'react-native-safe-area-context',
  'react-native-svg',
  'react-native-reanimated',
  'react-native-worklets',
  'react-native-gesture-handler',
  'expo-modules-core',
  'expo-sqlite',
];
const SET_LINE = 'set(CMAKE_CXX_STANDARD_LIBRARIES "-lc++_shared ${CMAKE_CXX_STANDARD_LIBRARIES}")';

function findCMakeFiles(dir, found = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (entry.name === 'build' || entry.name === 'build-*' || entry.name === '.cxx' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) findCMakeFiles(full, found);
    else if (entry.name === 'CMakeLists.txt') found.push(full);
  }
  return found;
}

const files = [
  ...PACKAGES.flatMap((name) => {
    const pkg = path.join(NODE_MODULES, name, 'android');
    return fs.existsSync(pkg) ? findCMakeFiles(pkg) : [];
  }),
  ...findCMakeFiles(path.join(ROOT, 'android', 'app', 'src')),
];

let patched = 0;
for (const file of files) {
  let text = fs.readFileSync(file, 'utf8');
  if (text.includes(SET_LINE)) continue;
  if (!/\bproject\s*\(/i.test(text) && !/target_link_libraries\s*\(/.test(text) && !/add_library\s*\(/.test(text)) continue;
  if (/\bproject\s*\(/i.test(text)) {
    text = text.replace(/(\bproject\s*\([^)]*\))/i, `$1\n\n${SET_LINE}`);
  } else {
    text = `${SET_LINE}\n${text}`;
  }
  fs.writeFileSync(file, text);
  patched += 1;
  console.log(`patched ${path.relative(ROOT, file)}`);
}
// Keep CMake build files in a short folder so long Windows paths do not break
// the native build. This edits the generated app Gradle file; rerun after
// `expo prebuild`.
const appGradle = path.join(ROOT, 'android', 'app', 'build.gradle');
if (fs.existsSync(appGradle)) {
  let gradle = fs.readFileSync(appGradle, 'utf8');
  if (!gradle.includes('buildStagingDirectory')) {
    gradle = gradle.replace(/android \{\n/, 'android {\n    externalNativeBuild {\n        cmake {\n            buildStagingDirectory "../../../../o"\n        }\n    }\n\n');
    console.log('patched android/app/build.gradle (short CMake build folder)');
  }
  if (!gradle.includes('ANDROID_STL=c++_shared')) {
    gradle = gradle.replace(
      /(namespace '[^']+'\n)/,
      `$1    defaultConfig {\n        externalNativeBuild {\n            cmake {\n                arguments "-DANDROID_STL=c++_shared", "-DCMAKE_SHARED_LINKER_FLAGS=-lc++_shared"\n            }\n        }\n    }\n`,
    );
    console.log('patched android/app/build.gradle (shared C++ runtime for defaultConfig)');
  }
  if (!gradle.includes('-DCMAKE_SHARED_LINKER_FLAGS=-lc++_shared')) {
    gradle = gradle.replace(
      'arguments "-DCMAKE_OBJECT_PATH_MAX=200"',
      'arguments "-DCMAKE_OBJECT_PATH_MAX=200", "-DCMAKE_SHARED_LINKER_FLAGS=-lc++_shared"',
    );
    console.log('patched android/app/build.gradle (link shared C++ runtime)');
  }
  fs.writeFileSync(appGradle, gradle);
}

console.log(patched ? `NDK C++ patch: ${patched} file(s).` : 'NDK C++ patch: nothing to do.');
