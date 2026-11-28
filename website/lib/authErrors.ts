function hostFromUrl(url?: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

function errorParts(error: unknown): { name: string; message: string; status?: number } {
  if (!error || typeof error !== 'object') {
    return { name: '', message: typeof error === 'string' ? error : '' };
  }
  const record = error as { name?: unknown; message?: unknown; status?: unknown };
  return {
    name: typeof record.name === 'string' ? record.name : '',
    message: typeof record.message === 'string' ? record.message : '',
    status: typeof record.status === 'number' ? record.status : undefined,
  };
}

/** True when the browser or runtime never received an HTTP response from Auth. */
export function isAuthNetworkFailure(error: unknown): boolean {
  const { name, message, status } = errorParts(error);
  if (status === 0) return true;
  const text = `${name} ${message}`.toLowerCase();
  return (
    name === 'AuthRetryableFetchError' ||
    text.includes('failed to fetch') ||
    text.includes('network request failed') ||
    text.includes('load failed') ||
    text.includes('fetch failed') ||
    text.includes('enotfound') ||
    text.includes('econnrefused') ||
    text.includes('getaddrinfo') ||
    text.includes('networkerror')
  );
}

function causeClause(detail: string): string {
  const text = detail.toLowerCase();
  if (text.includes('enotfound') || text.includes('getaddrinfo') || text.includes('nxdomain') || text.includes('could not resolve')) {
    return 'The project hostname does not resolve. ';
  }
  if (text.includes('timeout') || text.includes('timed out') || text.includes('abort')) {
    return 'The request timed out. ';
  }
  const http = detail.match(/HTTP\s+(\d{3})/i);
  if (http) return `The auth service returned HTTP ${http[1]}. `;
  return 'The browser received no response, which it reports as "Failed to fetch." ';
}

export function unreachableAuthMessage(host: string, detail = ''): string {
  const where = host ? ` at ${host}` : '';
  return `Could not reach the authentication service${where}. ${causeClause(detail)}The website uses the same Supabase project as the mobile app. An inactive or paused project stops resolving that hostname until it is restored.`;
}

/** Keep Auth API messages such as "Invalid login credentials". Replace transport failures. */
export function authFailureMessage(error: unknown, projectUrl?: string | null): string {
  if (isAuthNetworkFailure(error)) {
    return unreachableAuthMessage(hostFromUrl(projectUrl), errorParts(error).message);
  }
  const message = errorParts(error).message.trim();
  return message || 'Sign-in failed.';
}
