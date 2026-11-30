import test from 'node:test';
import assert from 'node:assert/strict';
import { authFailureMessage, isAuthNetworkFailure, unreachableAuthMessage } from '../website/lib/authErrors.ts';

const projectUrl = 'https://bucmsetslcfmgbqwvilb.supabase.co';

test('a browser Failed to fetch names the Supabase host and the paused-project cause', () => {
  const message = authFailureMessage(new TypeError('Failed to fetch'), projectUrl);
  assert.equal(isAuthNetworkFailure(new TypeError('Failed to fetch')), true);
  assert.match(message, /bucmsetslcfmgbqwvilb\.supabase\.co/);
  assert.match(message, /Failed to fetch/);
  assert.match(message, /paused project/);
  assert.match(message, /Nothing was signed in/);
  assert.notEqual(message, 'Failed to fetch');
});

test('credential, confirmation, and rate-limit errors say what to do', () => {
  const invalid = authFailureMessage({ name: 'AuthApiError', code: 'invalid_credentials', message: 'Invalid login credentials', status: 400 }, projectUrl);
  assert.match(invalid, /do not match an account on this staging site/);
  assert.match(invalid, /production mobile app/);
  const unconfirmed = authFailureMessage({ name: 'AuthApiError', code: 'email_not_confirmed', message: 'Email not confirmed', status: 400 }, projectUrl);
  assert.match(unconfirmed, /not confirmed yet/);
  assert.match(unconfirmed, /password was not rejected/);
  const limited = authFailureMessage({ name: 'AuthApiError', code: 'over_email_send_rate_limit', message: 'email rate limit exceeded', status: 429 }, projectUrl);
  assert.match(limited, /two confirmation or reset emails per hour/);
  assert.match(limited, /No account was created/);
  assert.equal(isAuthNetworkFailure({ name: 'AuthApiError', message: 'Invalid login credentials', status: 400 }), false);
});

test('a hostname lookup failure says the project does not resolve', () => {
  const message = unreachableAuthMessage(
    'bucmsetslcfmgbqwvilb.supabase.co',
    'getaddrinfo ENOTFOUND bucmsetslcfmgbqwvilb.supabase.co',
  );
  assert.match(message, /does not resolve/);
  assert.match(message, /bucmsetslcfmgbqwvilb\.supabase\.co/);
});
