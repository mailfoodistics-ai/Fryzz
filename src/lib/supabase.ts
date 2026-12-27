import { createClient } from '@supabase/supabase-js';
import { requireOptionalNativeModule } from 'expo-modules-core';

type SecureStoreNativeModule = {
  getValueWithKeyAsync?: (key: string, options?: Record<string, unknown>) => Promise<string | null>;
  setValueWithKeyAsync?: (value: string, key: string, options?: Record<string, unknown>) => Promise<void>;
  deleteValueWithKeyAsync?: (key: string, options?: Record<string, unknown>) => Promise<void>;
};

let secureStoreModule: SecureStoreNativeModule | null | undefined;
let warnedMissingSecureStore = false;
const volatileSession = new Map<string, string>();

function getSecureStore(): SecureStoreNativeModule | null {
  if (secureStoreModule === undefined) {
    secureStoreModule = requireOptionalNativeModule<SecureStoreNativeModule>('ExpoSecureStore');
    if ((!secureStoreModule?.getValueWithKeyAsync || !secureStoreModule.setValueWithKeyAsync || !secureStoreModule.deleteValueWithKeyAsync) && !warnedMissingSecureStore) {
      warnedMissingSecureStore = true;
      console.warn('Expo SecureStore is not in this Android binary. Rebuild the native app to persist Supabase sessions securely.');
    }
  }
  return secureStoreModule;
}

export async function hasSecureSessionStorage(): Promise<boolean> {
  const store = getSecureStore();
  return !!(store?.getValueWithKeyAsync && store.setValueWithKeyAsync && store.deleteValueWithKeyAsync);
}

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

const secureStorage = {
  getItem: async (key: string) => {
    const store = getSecureStore();
    return store?.getValueWithKeyAsync ? store.getValueWithKeyAsync(key, {}) : volatileSession.get(key) ?? null;
  },
  setItem: async (key: string, value: string) => {
    const store = getSecureStore();
    if (store?.setValueWithKeyAsync) await store.setValueWithKeyAsync(value, key, {});
    else volatileSession.set(key, value);
  },
  removeItem: async (key: string) => {
    const store = getSecureStore();
    if (store?.deleteValueWithKeyAsync) await store.deleteValueWithKeyAsync(key, {});
    else volatileSession.delete(key);
  },
};

export const supabase = createClient(supabaseUrl || 'https://not-configured.supabase.co', supabaseAnonKey || 'not-configured', {
  auth: {
    storage: secureStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

export const isSupabaseConfigured = (): boolean =>
  Boolean(supabaseUrl && supabaseAnonKey);

const noopStorage = {
  getItem: async () => null,
  setItem: async () => {},
  removeItem: async () => {},
};

/**
 * Creates a Supabase Auth account for a new manager without touching the
 * signed-in owner session. Supabase sends the verification email when email
 * confirmation is turned on in the project.
 */
export async function cloudSignUpAccount(
  email: string,
  password: string,
  /** The app page that the confirmation email opens. */
  emailRedirectTo?: string,
): Promise<{ existing: boolean; needsVerification: boolean }> {
  const temp = createClient(supabaseUrl || 'https://not-configured.supabase.co', supabaseAnonKey || 'not-configured', {
    auth: { storage: noopStorage, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await temp.auth.signUp({
    email,
    password,
    options: emailRedirectTo ? { emailRedirectTo } : undefined,
  });
  if (error) {
    if (/already registered|already exists|user already/i.test(error.message)) {
      return { existing: true, needsVerification: false };
    }
    throw new Error(error.message);
  }
  // Supabase returns no identities for an email that already has an account.
  const existing = (data.user?.identities?.length ?? 0) === 0;
  return { existing, needsVerification: !existing && !data.session };
}