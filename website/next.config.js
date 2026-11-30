const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } = require('next/constants');
const { checkProductionServerStamp, checkWebBuildConfig, sha256hex } = require('./scripts/deployGuard.cjs');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Z0-9_]+$/.test(key)) continue;
    // Website files are the source for website settings. An inherited value
    // from the shell or from the mobile app does not win.
    if (!key.startsWith('NEXT_PUBLIC_') && key !== 'AGENTHQ_WEB_TARGET' && key !== 'AGENTHQ_ALLOW_SYNTHETIC_PIN') continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

// The website reads only its own configuration. It never inherits the mobile
// app's .env from the repository root, and there is no EXPO_PUBLIC_* fallback.
// .env.local is applied after Next's own files so a production-local file
// cannot point this app at another project.
loadEnvFile(path.join(__dirname, '.env.local'));

function stampPath() {
  return path.join(__dirname, '.next', 'agenthq-build-stamp.json');
}

function readBuildId() {
  const file = path.join(__dirname, '.next', 'BUILD_ID');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
}

/** @type {import('next').NextConfig} */
const nextConfig = (phase) => {
  const deployment = phase === PHASE_PRODUCTION_BUILD || phase === PHASE_PRODUCTION_SERVER;
  const verdict = checkWebBuildConfig(process.env, { requireTarget: deployment });
  if (!verdict.ok) {
    const text = verdict.errors.join('\n - ');
    throw new Error(`AgentHQ website configuration refused:\n - ${text}`);
  }
  if (phase === PHASE_PRODUCTION_SERVER) {
    let stamp = null;
    if (fs.existsSync(stampPath())) {
      try { stamp = JSON.parse(fs.readFileSync(stampPath(), 'utf8')); } catch { stamp = null; }
    }
    const server = checkProductionServerStamp({
      stamp,
      buildId: readBuildId(),
      env: process.env,
    });
    if (!server.ok) {
      throw new Error(`AgentHQ website configuration refused:\n - ${server.errors.join('\n - ')}`);
    }
  }

  const buildId = phase === PHASE_PRODUCTION_BUILD ? crypto.randomBytes(16).toString('hex') : undefined;
  const key = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  return {
    reactStrictMode: true,
    outputFileTracingRoot: path.join(__dirname, '..'),
    ...(buildId ? { generateBuildId: async () => buildId } : {}),
    env: {
      NEXT_PUBLIC_SUPABASE_URL: verdict.url,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: key,
      ...(verdict.target ? { AGENTHQ_WEB_TARGET: verdict.target } : {}),
    },
    webpack: (config, { dev }) => {
      if (buildId && !dev) {
        config.plugins.push({
          apply(compiler) {
            compiler.hooks.done.tap('AgentHQBuildStamp', () => {
              fs.mkdirSync(path.dirname(stampPath()), { recursive: true });
              const stamp = {
                buildId,
                origin: verdict.url,
                keySha256: sha256hex(key),
                pinSha256: require('./config/stagingPin.cjs').anonKeySha256,
                pinKind: verdict.pinKind,
                writtenAt: new Date().toISOString(),
              };
              fs.writeFileSync(stampPath(), `${JSON.stringify(stamp)}\n`);
            });
          },
        });
      }
      return config;
    },
  };
};

module.exports = nextConfig;
