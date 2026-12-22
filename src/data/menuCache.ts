import * as FileSystem from 'expo-file-system/legacy';
import type { MenuItem } from './menu';

const CACHE_FILE = `${FileSystem.documentDirectory ?? ''}menu_cache.json`;

// Synchronous in-memory cache, populated on first load.
let memoryCache: MenuItem[] | null = null;

export function getMemoryMenuCache(): MenuItem[] | null {
  return memoryCache;
}

export function setMemoryMenuCache(items: MenuItem[]): void {
  memoryCache = items;
}

export async function readMenuCache(): Promise<MenuItem[] | null> {
  if (memoryCache) return memoryCache;
  try {
    const info = await FileSystem.getInfoAsync(CACHE_FILE);
    if (!info.exists) return null;
    const raw = await FileSystem.readAsStringAsync(CACHE_FILE);
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      memoryCache = parsed as MenuItem[];
      return memoryCache;
    }
    return null;
  } catch {
    return null;
  }
}

export async function writeMenuCache(items: MenuItem[]): Promise<void> {
  memoryCache = items;
  try {
    await FileSystem.writeAsStringAsync(CACHE_FILE, JSON.stringify(items));
  } catch {
    // ignore cache write failures
  }
}