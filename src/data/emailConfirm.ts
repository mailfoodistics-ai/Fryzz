import * as Linking from 'expo-linking';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

/**
 * The email confirmation link of Supabase.
 *
 * The link opens the app on the login page, with the result in the address:
 * `fryz://login#access_token=…&type=signup` for a good confirmation, or
 * `fryz://login#error=access_denied&error_description=…` for a failed one.
 * The login page reads that address and shows one plain line.
 *
 * Add this address in Supabase: Authentication -> URL Configuration ->
 * Redirect URLs: fryz://login
 */

/** The address that the confirmation email opens. */
export function emailConfirmUrl(): string {
  try {
    return Linking.createURL('login');
  } catch {
    return 'fryz://login';
  }
}

export type ConfirmResult = { ok: boolean; text: string };

function paramsFromUrl(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const hashIndex = url.indexOf('#');
  const hash = hashIndex >= 0 ? url.slice(hashIndex + 1) : '';
  const queryEnd = hashIndex >= 0 ? hashIndex : url.length;
  const queryStart = url.indexOf('?');
  const query = queryStart >= 0 && queryStart < queryEnd ? url.slice(queryStart + 1, queryEnd) : '';
  for (const part of `${query}&${hash}`.split('&')) {
    if (!part) continue;
    const split = part.indexOf('=');
    const key = split >= 0 ? part.slice(0, split) : part;
    const value = split >= 0 ? part.slice(split + 1) : '';
    try {
      out[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
    } catch {
      out[key] = value;
    }
  }
  return out;
}

/** Reads the answer in the link. Null when the link is not a confirmation. */
export function confirmMessageFromUrl(url: string | null): ConfirmResult | null {
  if (!url) return null;
  const params = paramsFromUrl(url);
  if (!params.access_token && !params.error && !params.error_code && !params.error_description) return null;
  const problem = params.error_description || params.error_code || params.error;
  if (problem) {
    const words = problem.replace(/_/g, ' ').trim();
    return {
      ok: false,
      text: /expired|invalid/i.test(words)
        ? 'This confirmation link is old or already used. Ask the owner to send a new one.'
        : `Email confirmation failed. ${words}`,
    };
  }
  return { ok: true, text: 'Email confirmed. Sign in below with your email and password.' };
}

/**
 * Reads the link and, when it is a good confirmation, keeps the cloud session
 * on this phone. An owner who is already signed in to the cloud keeps the
 * session they have.
 */
export async function applyConfirmLink(url: string | null): Promise<ConfirmResult | null> {
  const result = confirmMessageFromUrl(url);
  if (!result?.ok || !isSupabaseConfigured()) return result;
  const params = paramsFromUrl(url ?? '');
  if (!params.access_token || !params.refresh_token) return result;
  try {
    const current = await supabase.auth.getSession();
    if (!current.data.session) {
      await supabase.auth.setSession({
        access_token: params.access_token,
        refresh_token: params.refresh_token,
      });
    }
  } catch {
    // The email is confirmed even when this phone cannot keep the session.
  }
  return result;
}
