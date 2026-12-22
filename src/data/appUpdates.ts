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

/** Fixed release link. The app always reads the newest GitHub release here. */
export const RELEASE_MANIFEST_URL = 'https://api.github.com/repos/mailfoodistics-ai/Fryzz/releases/latest';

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

export async function checkForUpdate(): Promise<UpdateCheck> {
  const settings = await getUpdateSettings();
  if (!settings.manifestUrl) throw new Error('Set the update link first.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  let raw: RawRelease;
  try {
    const response = await fetch(settings.manifestUrl, {
      headers: { accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    // 403 and 429 mean the address used its calls for this hour. Do not keep
    // asking. The screens wait longer after this error.
    if (response.status === 403 || response.status === 429) {
      throw new Error('GitHub is busy. The app will try again later.');
    }
    if (!response.ok) throw new Error(`Update server answered ${response.status}.`);
    raw = (await response.json()) as RawRelease;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('The update server did not answer. Try again.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
  const latest = parseRelease(raw);
  if (!latest) throw new Error('The update link has no APK file.');
  const current = currentVersion();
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
 * The GitHub download link answers with a redirect to a file server. Following
 * that redirect first makes the download itself start at once. The answer is
 * kept in memory, so a second try starts with no wait.
 */
const directLinks = new Map<string, string>();

export async function prepareUpdateDownload(apkUrl: string): Promise<string> {
  const cached = directLinks.get(apkUrl);
  if (cached) return cached;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await fetch(apkUrl, { method: 'HEAD', redirect: 'follow', signal: controller.signal });
      const finalUrl = response.url;
      if (response.ok && finalUrl && /^https:\/\//i.test(finalUrl)) {
        directLinks.set(apkUrl, finalUrl);
        return finalUrl;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // The redirect lookup failed. Use the original link.
  }
  return apkUrl;
}

/**
 * Downloads the new APK inside the app, then opens the Android installer.
 * The user stays in FRYZ while the file downloads. Android asks for the
 * install permission the first time, and local data stays.
 */
export async function downloadAndInstallUpdate(
  apkUrl: string,
  onProgress?: (progress: DownloadProgress) => void,
): Promise<void> {
  if (!/^https:\/\//i.test(apkUrl)) throw new Error('The update link must start with https://');
  if (Platform.OS !== 'android') throw new Error('In-app updates work on Android only.');

  const target = `${FileSystem.cacheDirectory}fryz-update.apk`;
  // Clear the old file and find the direct link at the same time, so the
  // download starts without an extra wait.
  const [, url] = await Promise.all([
    FileSystem.deleteAsync(target, { idempotent: true }).catch(() => undefined),
    prepareUpdateDownload(apkUrl),
  ]);

  const download = FileSystem.createDownloadResumable(url, target, {}, (data) => {
    const total = data.totalBytesExpectedToWrite || 0;
    const bytes = data.totalBytesWritten || 0;
    onProgress?.({ bytes, total, percent: total > 0 ? Math.min(100, Math.round((bytes / total) * 100)) : 0 });
  });

  const result = await download.downloadAsync();
  if (!result?.uri) throw new Error('The download did not finish. Check your internet and try again.');

  const info = await FileSystem.getInfoAsync(result.uri);
  if (!info.exists || (info.size ?? 0) < 100_000) throw new Error('The downloaded file is not a valid app file.');

  const contentUri = await FileSystem.getContentUriAsync(result.uri);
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

export function formatBytes(bytes: number | null): string {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}
