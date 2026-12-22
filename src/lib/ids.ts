import * as Crypto from 'expo-crypto';

export function uuid(): string {
  try {
    return Crypto.randomUUID();
  } catch {
    // Fallback for runtimes without randomUUID.
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }
}

/** URL-safe random token, 32 hex characters. Used for public order links. */
export function secureToken(bytes = 16): string {
  const array = Crypto.getRandomBytes(bytes);
  return Array.from(array)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomSalt(): string {
  return secureToken(8);
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}:fryz`);
}
