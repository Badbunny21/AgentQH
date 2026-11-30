'use strict';
const crypto = require('crypto');
const trustedPin = require('../config/stagingPin.cjs');

// Fail-closed deployment configuration guard for the AgentHQ website.
//
// The approved origin and the SHA-256 of the approved public credential live
// in website/config/stagingPin.cjs. A fingerprint supplied next to the key
// does not approve that key. This module never prints the key or the digest.
//
// Build-time limits: `next build` and `next start` can refuse a bad
// configuration and a stale .next directory. A host that serves an already
// uploaded static bundle, or a copied .next tree, without running `next start`
// does not execute this guard. Delete the previous build output before
// publishing, and do not publish a tree whose stamp pinKind is
// synthetic-local-validation.

const STAGING_PROJECT_REF = trustedPin.projectRef;
const PRODUCTION_PROJECT_REF = 'bucmsetslcfmgbqwvilb';
const TARGETS = new Set(['staging']);

function sha256hex(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function decodeJwtPayload(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1]) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function classifyKey(key) {
  const value = String(key || '');
  if (!value) return { kind: 'missing' };
  if (value.startsWith('sb_secret_')) return { kind: 'secret' };
  if (value.startsWith('sb_publishable_')) return { kind: 'publishable' };
  const payload = decodeJwtPayload(value);
  if (payload) return { kind: 'jwt', role: payload.role || '', ref: payload.ref || '' };
  if (value.length >= 20 && !/your-|placeholder|example/i.test(value)) return { kind: 'unrecognized' };
  return { kind: 'invalid' };
}

function resolvePin(options) {
  const pin = options.trustedPin || trustedPin;
  return {
    origin: String(pin.origin || '').replace(/\/+$/, ''),
    projectRef: String(pin.projectRef || ''),
    anonKeySha256: String(pin.anonKeySha256 || '').trim().toLowerCase(),
    pinKind: String(pin.pinKind || trustedPin.pinKind || ''),
  };
}

function parseOrigin(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    return { error: 'NEXT_PUBLIC_SUPABASE_URL is not a valid URL' };
  }
  if (parsed.protocol !== 'https:') return { error: 'NEXT_PUBLIC_SUPABASE_URL must use https' };
  if (parsed.username || parsed.password) return { error: 'NEXT_PUBLIC_SUPABASE_URL must not contain embedded credentials' };
  if (parsed.port) return { error: 'NEXT_PUBLIC_SUPABASE_URL must not contain a port' };
  if (parsed.search) return { error: 'NEXT_PUBLIC_SUPABASE_URL must not contain a query string' };
  if (parsed.hash) return { error: 'NEXT_PUBLIC_SUPABASE_URL must not contain a fragment' };
  if (parsed.pathname !== '/' && parsed.pathname !== '') return { error: 'NEXT_PUBLIC_SUPABASE_URL must not contain a path' };
  const host = parsed.hostname;
  const match = /^([a-z0-9]{20})\.supabase\.co$/.exec(host);
  if (!match) return { error: 'NEXT_PUBLIC_SUPABASE_URL is not a hosted Supabase project URL (https://<ref>.supabase.co)' };
  return { origin: `https://${host}`, ref: match[1] };
}

/**
 * Validate website build configuration.
 * options.requireTarget: true for `next build` and `next start`.
 * options.trustedPin: unit tests only. next.config.js does not pass it.
 * Returns { ok, errors, target, url, ref, keyKind, pinKind }. Never includes the key.
 */
function checkWebBuildConfig(env, options = {}) {
  const requireTarget = Boolean(options.requireTarget);
  const pin = resolvePin(options);
  const errors = [];
  const target = (env.AGENTHQ_WEB_TARGET || '').trim();
  const url = (env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const key = (env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();

  if (env.EXPO_PUBLIC_SUPABASE_URL || env.EXPO_PUBLIC_SUPABASE_ANON_KEY) {
    errors.push('EXPO_PUBLIC_* mobile settings must not be used for the website. Set NEXT_PUBLIC_* explicitly. The website does not fall back to the mobile production project.');
  }
  if (requireTarget && !target) {
    errors.push('AGENTHQ_WEB_TARGET is required for a deployment build (only "staging" is currently allowed).');
  }
  if (target && !TARGETS.has(target)) {
    errors.push(`AGENTHQ_WEB_TARGET "${target}" is not a recognized deployment target. Allowed: staging.`);
  }

  const validating = Boolean(target) || Boolean(url) || Boolean(key) || requireTarget;
  let ref = '';
  let keyKind = 'missing';
  let normalizedUrl = '';
  if (validating) {
    if (!/^[0-9a-f]{64}$/.test(pin.anonKeySha256) || pin.origin !== `https://${pin.projectRef}.supabase.co`) {
      errors.push('The trusted staging pin in website/config/stagingPin.cjs is missing or malformed. A fingerprint supplied with the build does not replace it.');
    }
    if (!url) {
      errors.push('NEXT_PUBLIC_SUPABASE_URL is required.');
    } else {
      const parsed = parseOrigin(url);
      if (parsed.error) {
        errors.push(parsed.error);
      } else {
        ref = parsed.ref;
        normalizedUrl = parsed.origin;
        if (parsed.origin !== pin.origin) {
          if (ref === PRODUCTION_PROJECT_REF) {
            errors.push('NEXT_PUBLIC_SUPABASE_URL points at the production project. The website refuses to use it.');
          } else {
            errors.push('NEXT_PUBLIC_SUPABASE_URL is not the exact approved staging origin.');
          }
        }
      }
    }
    const classified = classifyKey(key);
    keyKind = classified.kind;
    let acceptablePublicKey = false;
    if (classified.kind === 'missing') {
      errors.push('NEXT_PUBLIC_SUPABASE_ANON_KEY is required.');
    } else if (classified.kind === 'secret') {
      errors.push('NEXT_PUBLIC_SUPABASE_ANON_KEY is a secret key. Only the public anon/publishable key may be bundled.');
    } else if (classified.kind === 'jwt') {
      if (classified.role === 'service_role') {
        errors.push('NEXT_PUBLIC_SUPABASE_ANON_KEY is a service-role key. Only the public anon key may be bundled.');
      } else if (classified.role !== 'anon') {
        errors.push('NEXT_PUBLIC_SUPABASE_ANON_KEY is not an anon credential.');
      } else if (ref && classified.ref && classified.ref !== ref) {
        errors.push('NEXT_PUBLIC_SUPABASE_ANON_KEY belongs to a different project than NEXT_PUBLIC_SUPABASE_URL.');
      } else if (target === 'staging' && !classified.ref) {
        errors.push('Cannot verify the anon credential belongs to the approved staging project.');
      } else {
        acceptablePublicKey = true;
      }
    } else if (classified.kind === 'publishable') {
      acceptablePublicKey = true;
    } else {
      errors.push('NEXT_PUBLIC_SUPABASE_ANON_KEY is not a recognized public Supabase credential.');
    }

    if (acceptablePublicKey) {
      if (!/^[0-9a-f]{64}$/.test(pin.anonKeySha256)) {
        errors.push('The trusted staging credential pin is not configured.');
      } else if (sha256hex(key) !== pin.anonKeySha256) {
        errors.push('NEXT_PUBLIC_SUPABASE_ANON_KEY does not match the trusted staging credential pin. A hash of the supplied key is not approval.');
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    target,
    url: normalizedUrl,
    ref,
    keyKind,
    pinKind: pin.pinKind,
  };
}

/**
 * `next start` refuses when the stamp from this build is missing or belongs
 * to another build, origin, pin, or key.
 */
function checkProductionServerStamp(input) {
  const errors = [];
  const stamp = input && input.stamp;
  const buildId = String(input && input.buildId || '').trim();
  const env = input && input.env || {};
  const pin = resolvePin(input || {});
  const key = String(env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  const origin = String(env.NEXT_PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  if (!stamp || typeof stamp !== 'object') {
    errors.push('The production build stamp is missing. Refusing to serve a stale or unstamped .next directory.');
    return { ok: false, errors };
  }
  if (!buildId || stamp.buildId !== buildId) {
    errors.push('The production build stamp does not match this .next build. Refusing to serve another build.');
  }
  if (stamp.origin !== pin.origin || origin !== pin.origin || stamp.origin !== origin) {
    errors.push('The production build stamp origin does not match the trusted staging origin and the current configuration.');
  }
  if (stamp.pinSha256 !== pin.anonKeySha256 || !/^[0-9a-f]{64}$/.test(String(stamp.pinSha256 || ''))) {
    errors.push('The production build stamp does not match the trusted staging credential pin.');
  }
  if (!key || stamp.keySha256 !== sha256hex(key)) {
    errors.push('The production build stamp does not match the current public credential.');
  }
  if (stamp.pinKind === 'synthetic-local-validation' && env.AGENTHQ_ALLOW_SYNTHETIC_PIN !== '1') {
    errors.push('This build was stamped with the synthetic local validation pin. Set AGENTHQ_ALLOW_SYNTHETIC_PIN=1 only for a local check. Do not publish it.');
  }
  return { ok: errors.length === 0, errors };
}

module.exports = {
  checkWebBuildConfig,
  checkProductionServerStamp,
  classifyKey,
  sha256hex,
  STAGING_PROJECT_REF,
  PRODUCTION_PROJECT_REF,
};
