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
