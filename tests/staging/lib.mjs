// Shared helpers for the hosted staging checks. See hosted.http.mjs for how to run them.
// Nothing here prints a key, a JWT, an agent key or a lease token.

import { createHash, randomBytes } from 'node:crypto';

const PRODUCTION_REF = 'bucmsetslcfmgbqwvilb';

export const url = (process.env.STAGING_SUPABASE_URL ?? '').replace(/\/$/, '');
export const anonKey = process.env.STAGING_ANON_KEY ?? '';
const serviceKey = process.env.STAGING_SERVICE_ROLE_KEY ?? '';
export const keep = process.env.STAGING_KEEP === '1';

if (!url || !anonKey || !serviceKey) {
  console.error('STAGING_SUPABASE_URL, STAGING_ANON_KEY and STAGING_SERVICE_ROLE_KEY are required. Use tests/staging/run.sh.');
  process.exit(2);
}
if (url.includes(PRODUCTION_REF)) {
  console.error('Refusing to run: this URL is the production project.');
  process.exit(2);
}
if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) {
  console.error('Refusing to run: STAGING_SUPABASE_URL is not a hosted Supabase project URL.');
  process.exit(2);
}

const results = [];
export function check(name, pass, detail = '') {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}

export const sha256Hex = text => createHash('sha256').update(text, 'utf8').digest('hex');
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function http(method, path, { headers = {}, body } = {}) {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

export const asUser = jwt => ({ apikey: anonKey, Authorization: `Bearer ${jwt}` });
export const asAnon = () => ({ apikey: anonKey, Authorization: `Bearer ${anonKey}` });
export const asAgent = key => ({ apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'x-agent-key': key });
const asService = () => ({ apikey: serviceKey, Authorization: `Bearer ${serviceKey}` });
export const fn = name => `/functions/v1/${name}`;

const users = [];

/** A confirmed auth user that exists only for this run. The service-role key is used for this and for deletion, nothing else. */
export async function createSyntheticUser(tag) {
  const email = `synthetic-${tag}-${Date.now()}-${randomBytes(3).toString('hex')}@agenthq-staging.test`;
  const password = randomBytes(24).toString('base64url');
  const created = await http('POST', '/auth/v1/admin/users', {
    headers: asService(),
    body: { email, password, email_confirm: true, user_metadata: { synthetic: true, purpose: 'hosted-http-check' } },
  });
  if (created.status >= 300 || !created.data?.id) throw new Error(`could not create synthetic user (${created.status})`);
  const session = await http('POST', '/auth/v1/token?grant_type=password', {
    headers: { apikey: anonKey },
    body: { email, password },
  });
  if (session.status !== 200 || !session.data?.access_token) throw new Error(`could not sign in synthetic user (${session.status})`);
  const user = { id: created.data.id, email, jwt: session.data.access_token };
  users.push(user);
  return user;
}

/** Registers an agent for the user and issues its key, through the same paths the web app uses. */
export async function registerAgent(user, name, bio) {
  const inserted = await http('POST', '/rest/v1/agents', {
    headers: { ...asUser(user.jwt), Prefer: 'return=representation' },
    body: { user_id: user.id, name, role: 'Synthetic', status: 'offline', activity: 'Not connected', bio },
  });
  const agentId = inserted.data?.[0]?.id;
  if (!agentId) throw new Error(`could not register agent (${inserted.status})`);
  const issued = await http('POST', fn('agent-key-issue'), { headers: asUser(user.jwt), body: { agentId } });
  const agentKey = issued.data?.apiKey ?? '';
  if (!/^ahq_[0-9a-f]{48}$/.test(agentKey)) throw new Error(`could not issue agent key (${issued.status})`);
  return { agentId, agentKey };
}

/** Runs the checks, removes the synthetic users (unless STAGING_KEEP=1), prints the summary and exits. */
export async function run(main) {
  console.log(`Target: ${url}`);
  console.log(`Started: ${new Date().toISOString()}\n`);
  try {
    await main();
  } catch (err) {
    check('script completed', false, err instanceof Error ? err.message : String(err));
  } finally {
    if (keep) {
      console.log('\nSTAGING_KEEP=1: synthetic users and their records were left in place.');
      for (const user of users) console.log(`  kept synthetic user ${user.email}`);
    } else {
      for (const user of users) {
        const removed = await http('DELETE', `/auth/v1/admin/users/${user.id}`, { headers: asService() });
        check(`cleanup: synthetic user removed (${user.email.split('-').slice(0, 2).join('-')})`, removed.status === 200, `HTTP ${removed.status}`);
      }
    }
  }
  const failed = results.filter(item => !item.pass);
  console.log(`\nFinished: ${new Date().toISOString()}`);
  console.log(`${results.length} checks, ${results.length - failed.length} passed, ${failed.length} failed.`);
  if (failed.length) {
    console.log('Failed checks:');
    for (const item of failed) console.log(`  - ${item.name}${item.detail ? `  [${item.detail}]` : ''}`);
  }
  process.exit(failed.length ? 1 : 0);
}
