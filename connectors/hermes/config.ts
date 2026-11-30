// Explicit runtime mode for the connector. There is no implicit fallback:
// an unknown or missing mode fails startup, Hermes mode fails without its
// runtime settings, and emulator mode is always labeled.

export type RuntimeMode = 'hermes' | 'emulator';

export interface ConnectorEnv {
  AGENTHQ_RUNTIME_MODE?: string;
  HERMES_BASE_URL?: string;
  HERMES_API_KEY?: string;
}

export type ResolvedRuntime =
  | { ok: true; mode: 'hermes'; hermesUrl: string; hermesKey: string }
  | { ok: true; mode: 'emulator' }
  | { ok: false; error: string };

export function resolveRuntimeMode(env: ConnectorEnv): ResolvedRuntime {
  const raw = (env.AGENTHQ_RUNTIME_MODE ?? '').trim();
  if (!raw) {
    return { ok: false, error: 'AGENTHQ_RUNTIME_MODE is required. Set it to "hermes" for a live runtime or "emulator" for the labeled development emulator.' };
  }
  if (raw !== 'hermes' && raw !== 'emulator') {
    return { ok: false, error: `AGENTHQ_RUNTIME_MODE "${raw}" is not a supported mode. Supported modes: hermes, emulator.` };
  }
  const hermesUrl = (env.HERMES_BASE_URL ?? '').trim();
  const hermesKey = (env.HERMES_API_KEY ?? '').trim();
  if (raw === 'emulator') {
    if (hermesUrl || hermesKey) {
      return { ok: false, error: 'AGENTHQ_RUNTIME_MODE=emulator but HERMES_BASE_URL/HERMES_API_KEY are set. Remove them or use AGENTHQ_RUNTIME_MODE=hermes. The connector never guesses.' };
    }
    return { ok: true, mode: 'emulator' };
  }
  if (!hermesUrl || !hermesKey) {
    return { ok: false, error: 'AGENTHQ_RUNTIME_MODE=hermes requires HERMES_BASE_URL and HERMES_API_KEY. Missing settings stop startup; the connector never substitutes the emulator.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(hermesUrl);
  } catch {
    return { ok: false, error: 'HERMES_BASE_URL is not a valid URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'HERMES_BASE_URL must use http or https.' };
  }
  return { ok: true, mode: 'hermes', hermesUrl, hermesKey };
}
