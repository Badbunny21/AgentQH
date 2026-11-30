/** Accept only a same-site path. Reject protocol-relative and absolute URLs. */
export function safeInternalPath(value: string | null | undefined, fallback = '/app'): string {
  if (!value) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') || value.includes('://')) return fallback;
  return value;
}

/** Where Supabase should return the browser after a confirmation or recovery email. */
export function authCallbackUrl(origin: string, next: string): string {
  const base = origin.replace(/\/+$/, '');
  const path = safeInternalPath(next);
  return `${base}/auth/callback?next=${encodeURIComponent(path)}`;
}

export interface CallbackSession {
  next: string;
  code: string;
  tokenHash: string;
  type: string;
  accessToken: string;
  refreshToken: string;
}

/**
 * Read a Supabase return URL. PKCE uses `code`. Older verify links put the
 * session in the fragment, which a server redirect cannot see.
 */
export function callbackSession(href: string): CallbackSession {
  const url = new URL(href);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const type = hash.get('type') || url.searchParams.get('type') || '';
  const requested = safeInternalPath(url.searchParams.get('next'));
  return {
    next: type === 'recovery' ? '/login/reset' : requested,
    code: url.searchParams.get('code') || '',
    tokenHash: url.searchParams.get('token_hash') || '',
    type,
    accessToken: hash.get('access_token') || '',
    refreshToken: hash.get('refresh_token') || '',
  };
}
