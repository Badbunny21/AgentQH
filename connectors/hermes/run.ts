import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { emptyFlight, tick, type Flight } from './loop.ts';
import { createHqClient } from './hq.ts';
import { createEmulatorRuntime, createHermesRuntime, probeHermesIdempotency } from './runtime.ts';

function loadEnvFile(file: string) {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Z0-9_]+$/.test(key) || process.env[key]) continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadEnvFile('connectors/hermes/.env');

const baseUrl = process.env.AGENT_HQ_URL ?? '';
const agentKey = process.env.AGENT_KEY ?? '';
const anonKey = process.env.AGENT_HQ_ANON_KEY ?? '';
const hermesUrl = process.env.HERMES_BASE_URL ?? '';
const hermesKey = process.env.HERMES_API_KEY ?? '';
const once = process.argv.includes('--once');
const statePath = process.env.CONNECTOR_STATE || 'connectors/hermes/.state.json';

if (!baseUrl || !agentKey) {
  console.error('AGENT_HQ_URL and AGENT_KEY are required. See connectors/hermes/README.md.');
  process.exit(1);
}
if (Boolean(hermesUrl) !== Boolean(hermesKey)) {
  console.error('Set both HERMES_BASE_URL and HERMES_API_KEY, or leave both empty to use the development emulator.');
  process.exit(1);
}

const runtime = hermesUrl
  ? createHermesRuntime({ baseUrl: hermesUrl, apiKey: hermesKey })
  : createEmulatorRuntime();

async function announceRuntime(): Promise<void> {
  if (runtime.id === 'development-emulator') {
    console.log('Connector mode: development emulator. Results are not from a live Hermes agent.');
    return;
  }
  const idempotency = await probeHermesIdempotency(runtime);
  console.log(`Connector mode: Hermes API. ${idempotency} A completed assignment is the only proof of a live connection.`);
}

function loadState(): Record<string, Flight> {
  if (!existsSync(statePath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(statePath, 'utf8')) as { inFlight?: Record<string, Partial<Flight>> };
    const flights: Record<string, Flight> = {};
    for (const [id, flight] of Object.entries(parsed.inFlight ?? {})) {
      flights[id] = {
        ...emptyFlight(flight.leaseToken),
        runId: flight.runId ?? null,
        failures: flight.failures ?? 0,
        stopRequested: Boolean(flight.stopRequested),
        submitStarted: Boolean(flight.submitStarted),
        submitReplays: flight.submitReplays ?? 0,
      };
    }
    return flights;
  } catch {
    console.error('Could not read connector state. Starting with an empty in-flight map.');
    return {};
  }
}

function saveState(inFlight: Record<string, Flight>) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify({ inFlight }, null, 2));
}

const hq = createHqClient({ baseUrl, agentKey, anonKey: anonKey || undefined });
let inFlight = loadState();
let stopped = false;

process.on('SIGINT', () => {
  stopped = true;
  saveState(inFlight);
  process.exit(0);
});

async function cycle() {
  const result = await tick({ hq, runtime, inFlight });
  inFlight = result.inFlight;
  saveState(inFlight);
  for (const note of result.notes) {
    console.log(`${note.event} ${note.commandId}: ${note.detail}`);
  }
}

if (once) {
  announceRuntime().then(() => cycle()).catch(err => {
    console.error(err instanceof Error ? err.message : 'Connector failed');
    process.exit(1);
  });
} else {
  const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  try {
    await announceRuntime();
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'Could not read Hermes capabilities');
  }
  while (!stopped) {
    try {
      await cycle();
      await sleep(3000);
    } catch (err) {
      console.error(err instanceof Error ? err.message : 'Connector cycle failed');
      await sleep(5000);
    }
  }
}
