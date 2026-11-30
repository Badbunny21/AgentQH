import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  checkProductionServerStamp, checkWebBuildConfig, STAGING_PROJECT_REF, PRODUCTION_PROJECT_REF,
} = require('../website/scripts/deployGuard.cjs');
const pin = require('../website/config/stagingPin.cjs');

const STAGING_URL = `https://${STAGING_PROJECT_REF}.supabase.co`;
const PRODUCTION_URL = `https://${PRODUCTION_PROJECT_REF}.supabase.co`;
const SYNTHETIC = 'sb_publishable_synthetic_local_validation_key';

function jwt(payload) {
  const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.fakesignature`;
}
const fp = key => createHash('sha256').update(key, 'utf8').digest('hex');
const anonJwt = jwt({ role: 'anon', ref: STAGING_PROJECT_REF, iss: 'supabase' });
const prodAnonJwt = jwt({ role: 'anon', ref: PRODUCTION_PROJECT_REF, iss: 'supabase' });
const serviceJwt = jwt({ role: 'service_role', ref: STAGING_PROJECT_REF, iss: 'supabase' });
const build = { requireTarget: true };
const approvedEnv = {
  AGENTHQ_WEB_TARGET: 'staging',
  NEXT_PUBLIC_SUPABASE_URL: STAGING_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: SYNTHETIC,
};

const REVIEWED_STAGING_PIN = '15d7c6ec109d878cf7483a5a848ec87a6a3c19924bed65bb3797390ea14bda8c';

test('the trusted pin is the reviewed staging publishable key', () => {
  assert.equal(pin.pinKind, 'reviewed-staging');
  assert.equal(pin.projectRef, STAGING_PROJECT_REF);
  assert.equal(pin.origin, STAGING_URL);
  assert.equal(pin.anonKeySha256, REVIEWED_STAGING_PIN);
  assert.notEqual(pin.anonKeySha256, fp(SYNTHETIC));
  const refused = checkWebBuildConfig({
    ...approvedEnv,
    AGENTHQ_WEB_APPROVED_KEY_SHA256: fp(SYNTHETIC),
  }, build);
  assert.equal(refused.ok, false);
  const syntheticPin = { ...pin, anonKeySha256: fp(SYNTHETIC), pinKind: 'synthetic-local-validation' };
  const local = checkWebBuildConfig({
    ...approvedEnv,
    AGENTHQ_WEB_APPROVED_KEY_SHA256: fp('sb_publishable_someotherprojectkey'),
  }, { ...build, trustedPin: syntheticPin });
  assert.equal(local.ok, true, local.errors.join('; '));
  assert.equal(local.url, STAGING_URL);
});

test('a hash of the supplied key does not approve that key', () => {
  const forged = 'sb_publishable_forgedstagingkey000';
  const v = checkWebBuildConfig({
    ...approvedEnv,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: forged,
    AGENTHQ_WEB_APPROVED_KEY_SHA256: fp(forged),
  }, build);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(error => error.includes('trusted staging credential pin')));
});

test('a forged anon JWT is rejected even when its own hash is supplied', () => {
  const v = checkWebBuildConfig({
    ...approvedEnv,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonJwt,
    AGENTHQ_WEB_APPROVED_KEY_SHA256: fp(anonJwt),
  }, build);
  assert.equal(v.ok, false);
});

test('an injected test pin can approve one exact key and still ignores the env fingerprint', () => {
  const trustedPin = { ...pin, anonKeySha256: fp(anonJwt), pinKind: 'test-pin' };
  const good = checkWebBuildConfig({
    ...approvedEnv,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonJwt,
    AGENTHQ_WEB_APPROVED_KEY_SHA256: fp(SYNTHETIC),
  }, { ...build, trustedPin });
  assert.equal(good.ok, true, good.errors.join('; '));
  const bad = checkWebBuildConfig({
    ...approvedEnv,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: SYNTHETIC,
    AGENTHQ_WEB_APPROVED_KEY_SHA256: fp(SYNTHETIC),
  }, { ...build, trustedPin });
  assert.equal(bad.ok, false);
});

test('service-role and secret keys are rejected', () => {
  for (const key of [serviceJwt, 'sb_secret_abcdef123456']) {
    const v = checkWebBuildConfig({ ...approvedEnv, NEXT_PUBLIC_SUPABASE_ANON_KEY: key, AGENTHQ_WEB_APPROVED_KEY_SHA256: fp(key) }, build);
    assert.equal(v.ok, false, key.slice(0, 12));
  }
});

test('paths, ports, query strings, fragments and embedded credentials are rejected', () => {
  const urls = [
    `${STAGING_URL}/rest/v1?trace=probe`,
    `${STAGING_URL}/rest/v1`,
    `${STAGING_URL}?trace=probe`,
    `${STAGING_URL}#session`,
    `https://user:pass@${STAGING_PROJECT_REF}.supabase.co`,
    `https://${STAGING_PROJECT_REF}.supabase.co:8443`,
    `http://${STAGING_PROJECT_REF}.supabase.co`,
  ];
  for (const url of urls) {
    const v = checkWebBuildConfig({ ...approvedEnv, NEXT_PUBLIC_SUPABASE_URL: url }, build);
    assert.equal(v.ok, false, url);
  }
});

test('production and unknown projects are rejected', () => {
  const production = checkWebBuildConfig({ ...approvedEnv, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: prodAnonJwt }, build);
  assert.equal(production.ok, false);
  assert.ok(production.errors.some(error => error.includes('production') || error.includes('exact approved')));
  const unknown = checkWebBuildConfig({ ...approvedEnv, NEXT_PUBLIC_SUPABASE_URL: 'https://zzzzzzzzzzzzzzzzzzzz.supabase.co' }, build);
  assert.equal(unknown.ok, false);
});

test('missing settings, missing target and unknown targets are rejected', () => {
  assert.equal(checkWebBuildConfig({ AGENTHQ_WEB_TARGET: 'staging' }, build).ok, false);
  assert.equal(checkWebBuildConfig({ NEXT_PUBLIC_SUPABASE_URL: STAGING_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: SYNTHETIC }, build).ok, false);
  const unknownTarget = checkWebBuildConfig({ ...approvedEnv, AGENTHQ_WEB_TARGET: 'production' }, build);
  assert.equal(unknownTarget.ok, false);
});

test('mobile production settings cannot configure the website', () => {
  const v = checkWebBuildConfig({ ...approvedEnv, EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY: prodAnonJwt }, build);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(error => error.includes('EXPO_PUBLIC')));
});

test('errors do not include the credential or the pin', () => {
  const secrets = [SYNTHETIC, anonJwt, serviceJwt, pin.anonKeySha256, fp(anonJwt)];
  const v = checkWebBuildConfig({
    ...approvedEnv,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: serviceJwt,
    AGENTHQ_WEB_APPROVED_KEY_SHA256: pin.anonKeySha256,
  }, build);
  assert.equal(v.ok, false);
  for (const error of v.errors) {
    for (const secret of secrets) assert.equal(error.includes(secret), false);
  }
});

test('local dev without a target is allowed only when unconfigured', () => {
  assert.equal(checkWebBuildConfig({}, { requireTarget: false }).ok, true);
  const prod = checkWebBuildConfig({ NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: prodAnonJwt }, { requireTarget: false });
  assert.equal(prod.ok, false);
});

test('next start rejects a missing, stale, or synthetic stamp unless the local override is set', () => {
  const stamp = {
    buildId: 'build-a',
    origin: STAGING_URL,
    keySha256: fp(SYNTHETIC),
    pinSha256: pin.anonKeySha256,
    pinKind: 'synthetic-local-validation',
  };
  const env = { ...approvedEnv, AGENTHQ_ALLOW_SYNTHETIC_PIN: '1' };
  assert.equal(checkProductionServerStamp({ stamp, buildId: 'build-a', env }).ok, true);
  assert.equal(checkProductionServerStamp({ stamp, buildId: 'build-b', env }).ok, false);
  assert.equal(checkProductionServerStamp({ stamp: null, buildId: 'build-a', env }).ok, false);
  const published = checkProductionServerStamp({ stamp, buildId: 'build-a', env: approvedEnv });
  assert.equal(published.ok, false);
  assert.ok(published.errors.some(error => error.includes('synthetic')));
  const wrongKey = checkProductionServerStamp({
    stamp,
    buildId: 'build-a',
    env: { ...env, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_otherkey000000000' },
  });
  assert.equal(wrongKey.ok, false);
});
