import { unreachableAuthMessage } from '../authErrors';
import { supabaseEnv, type SupabasePublicEnv } from './config';

export interface AuthReachability {
  ok: boolean;
  host: string;
  message: string | null;
}

type HealthFetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Confirms GoTrue is reachable with the public anon key. Never uses a service-role key. */
export async function checkAuthReachable(
  env: SupabasePublicEnv | null = supabaseEnv(),
  fetchImpl: HealthFetch = fetch,
): Promise<AuthReachability> {
  if (!env) return { ok: false, host: '', message: null };
  let host = '';
  try {
    host = new URL(env.url).host;
  } catch {
    return { ok: false, host: '', message: unreachableAuthMessage('') };
  }
  try {
    const response = await fetchImpl(`${env.url.replace(/\/$/, '')}/auth/v1/health`, {
      headers: {
        apikey: env.anonKey,
        Authorization: `Bearer ${env.anonKey}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return { ok: false, host, message: unreachableAuthMessage(host, `HTTP ${response.status}`) };
    }
    return { ok: true, host, message: null };
  } catch (error) {
    const detail = error instanceof Error ? error.message : '';
    return { ok: false, host, message: unreachableAuthMessage(host, detail) };
  }
}
