function hostFromUrl(url?: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

function errorParts(error: unknown): { name: string; message: string; status?: number; code: string } {
  if (!error || typeof error !== 'object') {
    return { name: '', message: typeof error === 'string' ? error : '', code: '' };
  }
  const record = error as { name?: unknown; message?: unknown; status?: unknown; code?: unknown };
  return {
    name: typeof record.name === 'string' ? record.name : '',
    message: typeof record.message === 'string' ? record.message : '',
    status: typeof record.status === 'number' ? record.status : undefined,
    code: typeof record.code === 'string' ? record.code : '',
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
  return `Could not reach the authentication service${where}. ${causeClause(detail)}An inactive or paused project stops resolving that hostname until it is restored. Nothing was signed in.`;
}

/**
 * Turn an Auth response into a sentence a person can act on.
 * Transport failures replace the browser's "Failed to fetch".
 * Credential, confirmation, and rate-limit responses stay specific.
 */
export function authFailureMessage(error: unknown, projectUrl?: string | null): string {
  if (isAuthNetworkFailure(error)) {
    return unreachableAuthMessage(hostFromUrl(projectUrl), errorParts(error).message);
  }
  const { message, code } = errorParts(error);
  const text = `${code} ${message}`.toLowerCase();
  if (text.includes('over_email_send_rate_limit') || text.includes('email rate limit')) {
    return 'Staging could not send another email. The built-in mailer allows two confirmation or reset emails per hour, and that limit has been reached. No account was created and no password was changed. Wait about an hour and try again.';
  }
  if (text.includes('email_not_confirmed') || text.includes('email not confirmed')) {
    return 'This email is registered on staging, but it is not confirmed yet. Open the confirmation link in your inbox, then sign in. The password was not rejected.';
  }
  if (text.includes('invalid_credentials') || text.includes('invalid login credentials')) {
    return 'That email and password do not match an account on this staging site. An account created in the production mobile app is not copied here. Create an account on this site, or reset the password if you already registered here.';
  }
  if (text.includes('email_address_invalid') || text.includes('unable to validate email') || (text.includes('email address') && text.includes('invalid'))) {
    return 'That email address was rejected. Use a real inbox. Reserved addresses such as example.com cannot register.';
  }
  if (text.includes('user_already_exists') || text.includes('already registered') || text.includes('already been registered')) {
    return 'An account with this email already exists on staging. Sign in, or reset the password. A second account was not created.';
  }
  if (text.includes('weak_password') || text.includes('password should be')) {
    return 'That password is too short for staging. Use at least 6 characters.';
  }
  if (text.includes('redirect') && (text.includes('not allowed') || text.includes('invalid'))) {
    return 'Staging refused the return address for the email link, so the message was not sent. Nothing was changed.';
  }
  const cleaned = message.trim();
  return cleaned || 'The request failed. Nothing was changed.';
}

/** Shown when signup succeeds but email confirmation is still required. */
export function signupConfirmationMessage(existingAccount: boolean): string {
  if (existingAccount) {
    return 'No new session was opened. If this email is already registered on staging, sign in or reset the password. A second confirmation email is not sent for an address that is already in use.';
  }
  return 'Account created on staging. Open the confirmation email and use that link before signing in. The link returns you to this site. You are not signed in yet.';
}
