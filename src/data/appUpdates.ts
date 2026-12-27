import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import { getSetting, setSetting } from './settings';

/**
 * In-app updates without the Play Store.
 *
 * The app reads a small release manifest (a GitHub release API response or a
 * static JSON file) and compares it with the installed version. When a newer
 * APK exists, the app opens its download link. Android then installs it with
 * one tap. No store account, no review, no remote code execution.
 */

export const UPDATES_KEY = 'updates';

/**
 * The release page feed. It is a plain file, not the GitHub API, so it has no
 * hourly call limit. The API limit made the app show "GitHub is busy".
 */
export const RELEASE_FEED_URL = 'https://github.com/mailfoodistics-ai/Fryzz/releases.atom';

/**
 * The download link of the newest file stays the same on every release.
 * scripts/release.sh always attaches the APK with this name.
 */
export const LATEST_APK_URL = 'https://github.com/mailfoodistics-ai/Fryzz/releases/latest/download/fryz.apk';

/** Kept for older saved settings. */
export const RELEASE_MANIFEST_URL = RELEASE_FEED_URL;

/** The last good answer. The phone uses it when GitHub does not answer. */
const LAST_RELEASE_KEY = 'update_last_release';

export type UpdateSettings = {
  /** GitHub API link, e.g. https://api.github.com/repos/user/fryz/releases/latest */
  manifestUrl: string | null;
  autoCheck: boolean;
};

export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = { manifestUrl: RELEASE_MANIFEST_URL, autoCheck: true };

export type ReleaseInfo = {
  version: string;
  versionCode: number;
  apkUrl: string;
  notes: string;
  releasedAt: string | null;
  sizeBytes: number | null;
  mandatory: boolean;
};

export type UpdateCheck = {
  currentVersion: string;
  currentVersionCode: number;
  latest: ReleaseInfo;
  hasUpdate: boolean;
};

type RawRelease = {
  tag_name?: string;
  name?: string;
  body?: string;
  notes?: string;
  published_at?: string;
  releasedAt?: string;
  version?: string;
  versionCode?: number;
  apkUrl?: string;
  mandatory?: boolean;
  assets?: { name: string; browser_download_url: string; size?: number }[];
};

export async function getUpdateSettings(): Promise<UpdateSettings> {
  const stored = await getSetting<UpdateSettings>(UPDATES_KEY, DEFAULT_UPDATE_SETTINGS);
  // The link is fixed in the app now, so an older saved link is ignored.
  return { manifestUrl: RELEASE_MANIFEST_URL, autoCheck: stored.autoCheck !== false };
}

export async function saveUpdateSettings(patch: Partial<UpdateSettings>): Promise<void> {
  const current = await getUpdateSettings();
  await setSetting(UPDATES_KEY, { ...current, ...patch });
}

export function currentVersion(): { version: string; versionCode: number } {
  const config = Constants.expoConfig;
  return {
    version: config?.version ?? '1.0.0',
    versionCode: Number(config?.android?.versionCode ?? 1),
  };
}

function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((part) => Number(part) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((part) => Number(part) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/** Accepts a GitHub release response or the simple static manifest. */
/**
 * The release notes start with "versionCode: 12" (scripts/release.sh adds it),
 * so a GitHub release carries the build number too.
 */
function versionCodeFromNotes(notes: string): number {
  const match = notes.match(/versionCode\s*[:=]\s*(\d+)/i);
  return match ? Number(match[1]) : 0;
}

export function parseRelease(raw: RawRelease): ReleaseInfo | null {
  const version = (raw.version ?? raw.tag_name ?? raw.name ?? '').replace(/^v/i, '').trim();
  if (!version) return null;
  const apkAsset = raw.assets?.find((asset) => asset.name.toLowerCase().endsWith('.apk'));
  const apkUrl = raw.apkUrl ?? apkAsset?.browser_download_url ?? null;
  if (!apkUrl) return null;
  const notes = (raw.notes ?? raw.body ?? '').trim();
  return {
    version,
    versionCode: Number(raw.versionCode ?? 0) || versionCodeFromNotes(notes),
    apkUrl,
    notes: notes.replace(/^versionCode\s*[:=]\s*\d+\s*/i, '').trim(),
    releasedAt: raw.releasedAt ?? raw.published_at ?? null,
    sizeBytes: apkAsset?.size ?? null,
    mandatory: raw.mandatory === true,
  };
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function stripTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/[pP]>|<\/[dD][iI][vV]>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Reads the first release from the release page feed. */
export function parseReleaseFeed(xml: string): ReleaseInfo | null {
  const entry = xml.split('<entry>')[1];
  if (!entry) return null;
  const id = entry.match(/<id>([^<]*)<\/id>/)?.[1] ?? '';
  const title = decodeEntities(entry.match(/<title>([^<]*)<\/title>/)?.[1] ?? '');
  const updated = entry.match(/<updated>([^<]*)<\/updated>/)?.[1] ?? null;
  const content = decodeEntities(entry.match(/<content[^>]*>([\s\S]*?)<\/content>/)?.[1] ?? '');
  const text = stripTags(content);
  // The feed tag is "v1.0.39". The title is "FRYZ 1.0.39".
  const version = (id.match(/\/v?(\d+(?:\.\d+)*)$/)?.[1] ?? title.match(/(\d+(?:\.\d+)+)/)?.[1] ?? '').trim();
  if (!version) return null;
  // The link of this one release, not the moving "latest" link. The phone then
  // always gets this version, and the cached file name changes with it.
  const href = entry.match(/<link[^>]*href="([^"]+)"/i)?.[1] ?? '';
  const pinned = href.replace(/\/releases\/tag\//i, '/releases/download/');
  const apkUrl = /\/releases\/download\//i.test(pinned) ? `${pinned.replace(/\/$/, '')}/fryz.apk` : LATEST_APK_URL;
  return {
    version,
    versionCode: versionCodeFromNotes(text),
    apkUrl,
    notes: text.replace(/^versionCode\s*[:=]\s*\d+\s*/i, '').trim(),
    releasedAt: updated,
    sizeBytes: null,
    mandatory: false,
  };
}

async function readReleaseFeed(): Promise<ReleaseInfo> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(RELEASE_FEED_URL, {
      headers: { accept: 'application/atom+xml, application/xml' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`The update server answered ${response.status}.`);
    const latest = parseReleaseFeed(await response.text());
    if (!latest) throw new Error('The update page has no version yet.');
    await setSetting(LAST_RELEASE_KEY, latest);
    return latest;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('The update server did not answer. Try again.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads the newest version. When GitHub does not answer, the last good answer
 * is used, so a phone on a weak signal can still install the update.
 */
export async function checkForUpdate(): Promise<UpdateCheck> {
  const current = currentVersion();
  let latest: ReleaseInfo | null = null;
  let problem: unknown = null;
  try {
    latest = await readReleaseFeed();
  } catch (error) {
    problem = error;
  }
  if (!latest) latest = await getSetting<ReleaseInfo | null>(LAST_RELEASE_KEY, null);
  if (!latest) {
    throw problem instanceof Error ? problem : new Error('Could not check for updates.');
  }
  const hasUpdate =
    latest.versionCode > 0 && current.versionCode > 0
      ? latest.versionCode > current.versionCode
      : compareVersions(latest.version, current.version) > 0;
  return { currentVersion: current.version, currentVersionCode: current.versionCode, latest, hasUpdate };
}

/** Opens the APK link in the browser. Android downloads it and offers Install. */
export async function downloadUpdate(apkUrl: string): Promise<void> {
  if (!/^https:\/\//i.test(apkUrl)) throw new Error('The update link must start with https://');
  await Linking.openURL(apkUrl);
}

export type DownloadProgress = { bytes: number; total: number; percent: number };

/**
 * The APK file name carries the version and the link, so a file of an older
 * release is never installed by mistake.
 */
function updateFileName(apkUrl: string, version?: string): string {
  const tag = (version ?? '').replace(/[^a-z0-9._-]/gi, '').slice(0, 20);
  const tail = apkUrl.split('/').pop() ?? '';
  const clean = tail.replace(/[^a-z0-9._-]/gi, '').slice(-40);
  let hash = 0;
  for (let i = 0; i < apkUrl.length; i += 1) hash = (hash * 31 + apkUrl.charCodeAt(i)) | 0;
  const code = Math.abs(hash).toString(36);
  return `fryz-update-${tag ? `${tag}-` : ''}${code}-${clean || 'app.apk'}`;
}

/**
 * Downloads the new APK inside the app, then opens the Android installer.
 * The user stays in FRYZ while the file downloads. Android asks for the
 * install permission the first time, and local data stays.
 *
 * The download starts at once. The app does not ask the link for its redirect
 * first, because that wait made the start slow. The download library follows
 * the redirect itself.
 */
export async function downloadAndInstallUpdate(
  apkUrl: string,
  onProgress?: (progress: DownloadProgress) => void,
  version?: string,
): Promise<void> {
  if (!/^https:\/\//i.test(apkUrl)) throw new Error('The update link must start with https://');
  if (Platform.OS !== 'android') throw new Error('In-app updates work on Android only.');

  const name = updateFileName(apkUrl, version);
  const target = `${FileSystem.cacheDirectory}${name}`;
  // A file of an older release keeps the old version even with a new name, so
  // every old update file goes before the download starts.
  await clearUpdateFile(name).catch(() => undefined);

  // A finished file of this same release needs no new download.
  const kept = await FileSystem.getInfoAsync(target).catch(() => null);
  const keptUsable = kept?.exists === true && (kept.size ?? 0) > 100_000;

  if (!keptUsable) {
    await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => undefined);
  }

  // The screen must show the first state before the big file starts.
  onProgress?.({ bytes: 0, total: 0, percent: 0 });

  // The file arrives in many small parts. One screen update every 300 ms keeps
  // the phone free for the download itself.
  let lastShown = Date.now();
  const reportProgress = (data: { totalBytesExpectedToWrite: number; totalBytesWritten: number }) => {
    const total = data.totalBytesExpectedToWrite || 0;
    const bytes = data.totalBytesWritten || 0;
    const percent = total > 0 ? Math.min(100, Math.round((bytes / total) * 100)) : 0;
    const now = Date.now();
    if (percent >= 100 || now - lastShown >= 300) {
      lastShown = now;
      onProgress?.({ bytes, total, percent });
    }
  };

  const download = keptUsable
    ? null
    : FileSystem.createDownloadResumable(apkUrl, target, { headers: { accept: '*/*' } }, reportProgress);

  const result = keptUsable ? null : await download?.downloadAsync();
  const uri = result?.uri ?? target;
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists || (info.size ?? 0) < 100_000) {
    await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => undefined);
    throw new Error('The download did not finish. Check your internet and try again.');
  }

  const contentUri = await FileSystem.getContentUriAsync(uri);
  try {
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: contentUri,
      type: 'application/vnd.android.package-archive',
      flags: 1,
    });
  } catch {
    // No installer app answered. Let the user open the file by hand.
    await Linking.openURL(apkUrl);
  }
}

/**
 * Removes kept APK files, for example after a failed install.
 * Keep one name to hold that file.
 */
export async function clearUpdateFile(keep?: string): Promise<void> {
  try {
    const folder = FileSystem.cacheDirectory ?? '';
    const names = await FileSystem.readDirectoryAsync(folder);
    await Promise.all(
      names
        .filter((name) => name.startsWith('fryz-update-') && name.toLowerCase().endsWith('.apk'))
        .filter((name) => name !== keep)
        .map((name) => FileSystem.deleteAsync(`${folder}${name}`, { idempotent: true }).catch(() => undefined)),
    );
  } catch {
    // No cache folder: nothing to clear.
  }
}

export function formatBytes(bytes: number | null): string {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}
