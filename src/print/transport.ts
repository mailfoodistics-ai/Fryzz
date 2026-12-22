import { PermissionsAndroid, Platform } from 'react-native';

/**
 * Bluetooth printer transport for Android thermal ESC/POS printers (58 mm / 80 mm).
 *
 * The native driver ships in the app build (expo-bluetooth-thermal-printer).
 * It uses Bluetooth Classic (SPP/RFCOMM), which is what cheap receipt printers
 * use. Pair the printer in Android Bluetooth settings first.
 */

type BluetoothDevice = { name: string; address: string };

type ThermalModule = {
  isBluetoothEnabled: () => boolean;
  getBondedDevices: () => BluetoothDevice[];
  connect: (address: string) => Promise<BluetoothDevice>;
  disconnect: () => boolean;
  isConnected: () => boolean;
  getConnectedDevice: () => BluetoothDevice | null;
  writeBytes: (bytes: readonly number[] | number[]) => Promise<boolean>;
};

function loadDriver(): ThermalModule | null {
  if (Platform.OS !== 'android') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-bluetooth-thermal-printer') as ThermalModule;
    return typeof mod?.connect === 'function' ? mod : null;
  } catch {
    return null;
  }
}

/**
 * Reads the paper width from the printer name. Cheap printers put the model in
 * the Bluetooth name, for example "POS-58", "XP-80C" or "SEZNIK DEV".
 */
export function detectPaperWidth(name: string | null | undefined, fallback: 58 | 80 = 58): 58 | 80 {
  const text = (name ?? '').toLowerCase();
  if (/(^|[^0-9])80([^0-9]|$)/.test(text)) return 80;
  if (/(^|[^0-9])58([^0-9]|$)/.test(text)) return 58;
  // SEZNIK receipt printers are 58 mm.
  if (text.includes('seznik')) return 58;
  return fallback;
}

export type PrinterCapability = 'native' | 'unavailable';

export function printerCapability(): PrinterCapability {
  return loadDriver() ? 'native' : 'unavailable';
}

/** Android 12+ needs runtime Bluetooth permission before scanning or printing. */
export async function ensurePrinterPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const result = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
    ]);
    const connect = result[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT];
    const scan = result[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN];
    return connect !== PermissionsAndroid.RESULTS.DENIED && scan !== PermissionsAndroid.RESULTS.DENIED;
  } catch {
    // Older Android versions grant Bluetooth at install time.
    return true;
  }
}

/** Paired printers from Android Bluetooth settings. */
export async function scanPrinters(): Promise<BluetoothDevice[]> {
  const driver = loadDriver();
  if (!driver) throw new Error('This build has no Bluetooth printer driver. Rebuild the app to add it.');
  const allowed = await ensurePrinterPermission();
  if (!allowed) throw new Error('Bluetooth permission is off. Allow it in Android settings.');
  if (!driver.isBluetoothEnabled()) throw new Error('Bluetooth is off. Turn it on, then scan again.');
  const devices = driver.getBondedDevices();
  return devices.filter((device) => !!device.address);
}

export async function connectPrinter(address: string): Promise<BluetoothDevice> {
  const driver = loadDriver();
  if (!driver) throw new Error('This build has no Bluetooth printer driver. Rebuild the app to add it.');
  const allowed = await ensurePrinterPermission();
  if (!allowed) throw new Error('Bluetooth permission is off. Allow it in Android settings.');
  if (!driver.isBluetoothEnabled()) throw new Error('Bluetooth is off. Turn it on, then try again.');
  const current = driver.getConnectedDevice?.();
  if (driver.isConnected() && current?.address === address) return current;
  if (driver.isConnected()) driver.disconnect();
  return driver.connect(address);
}

export async function disconnectPrinter(): Promise<void> {
  const driver = loadDriver();
  if (!driver) return;
  if (driver.isConnected()) driver.disconnect();
}

export function connectedPrinterAddress(): string | null {
  const driver = loadDriver();
  if (!driver) return null;
  if (!driver.isConnected()) return null;
  return driver.getConnectedDevice?.()?.address ?? null;
}

export type PrintResult = { printed: boolean; reason?: string };

/**
 * Cheap Bluetooth printers (SEZNIK and similar) have a small buffer and drop
 * bytes when a whole receipt arrives at once. Send it in small pieces.
 */
const CHUNK_SIZE = 96;
const CHUNK_DELAY_MS = 12;

async function writeInChunks(driver: ThermalModule, bytes: Uint8Array): Promise<void> {
  for (let start = 0; start < bytes.length; start += CHUNK_SIZE) {
    const piece = Array.from(bytes.slice(start, start + CHUNK_SIZE));
    await driver.writeBytes(piece);
    if (start + CHUNK_SIZE < bytes.length) {
      await new Promise((resolve) => setTimeout(resolve, CHUNK_DELAY_MS));
    }
  }
}

/** Connect if needed, then send the ESC/POS bytes. Retries one time. */
export async function printBytes(bytes: Uint8Array, address: string | null): Promise<PrintResult> {
  const driver = loadDriver();
  if (!driver) {
    return { printed: false, reason: 'This build has no Bluetooth printer driver. Rebuild the app to add it.' };
  }
  if (!address) {
    return { printed: false, reason: 'No printer selected. Pick your printer in Settings → Printer.' };
  }
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await connectPrinter(address);
      await writeInChunks(driver, bytes);
      return { printed: true };
    } catch (error) {
      lastError = error;
      // A stale socket is the usual cause. Drop it and try one more time.
      try {
        if (driver.isConnected()) driver.disconnect();
      } catch {
        // Ignore a broken socket.
      }
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }
  return { printed: false, reason: lastError instanceof Error ? lastError.message : 'Print failed.' };
}
