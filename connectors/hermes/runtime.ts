// Runtime adapters. The emulator is explicit. Hermes is used only when configured.
// Official runs API checked 25 November 2026:
// https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server

export interface RuntimeUsage {
  availability: 'measured' | 'unavailable';
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  provider: string | null;
  model: string | null;
}

export type RuntimeEvent =
  | { type: 'still_running'; message: string }
  | { type: 'result'; message: string; usage: RuntimeUsage }
  | { type: 'error'; message: string; failureClass: 'terminal' | 'auth' }
  | { type: 'unknown'; message: string }
  | { type: 'cancelled'; message: string };

export interface AgentRuntime {
  readonly id: 'hermes' | 'development-emulator';
  readonly supportsCancellation: boolean;
  /** True only when the runtime documents that the same Idempotency-Key will not start a second run. */
  readonly idempotentSubmit: boolean;
  submit(input: { commandId: string; command: string }): Promise<{ runId: string }>;
  read(runId: string): Promise<RuntimeEvent>;
  stop(runId: string): Promise<{ requested: boolean; confirmed: false }>;
}

export class RuntimeRequestError extends Error {
  readonly retryable: boolean;
  readonly status: number | null;
  constructor(message: string, retryable: boolean, status: number | null = null) {
    super(message);
    this.name = 'RuntimeRequestError';
    this.retryable = retryable;
    this.status = status;
  }
}

const EMULATOR_PREFIX = 'Development emulator';

function unavailableUsage(): RuntimeUsage {
  return {
    availability: 'unavailable',
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    provider: null,
    model: null,
  };
}

export function createEmulatorRuntime(): AgentRuntime {
  const runs = new Map<string, { reads: number; stopped: boolean; command: string }>();
  return {
    id: 'development-emulator',
    supportsCancellation: true,
    idempotentSubmit: false,
    async submit({ commandId, command }) {
      if (!runs.has(commandId)) runs.set(commandId, { reads: 0, stopped: false, command });
      return { runId: `emulator:${commandId}` };
    },
    async read(runId) {
      const run = runs.get(runId.replace(/^emulator:/, ''));
      if (!run) throw new RuntimeRequestError(`${EMULATOR_PREFIX} has no record of this run.`, false, 404);
      if (run.stopped) {
        return {
          type: 'cancelled',
          message: `${EMULATOR_PREFIX} stopped the run before a result. This is not a live Hermes agent.`,
        };
      }
      run.reads += 1;
      if (run.reads === 1) {
        return {
          type: 'still_running',
          message: `${EMULATOR_PREFIX} is holding the assignment. This is not a live Hermes agent.`,
        };
      }
      return {
        type: 'result',
        message: `${EMULATOR_PREFIX} completed the assignment. This is not a live Hermes result. Assignment length: ${run.command.length} characters.`,
        usage: unavailableUsage(),
      };
    },
    async stop(runId) {
      const run = runs.get(runId.replace(/^emulator:/, ''));
      if (run) run.stopped = true;
      return { requested: Boolean(run), confirmed: false };
    },
  };
}

interface HermesOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export interface HermesRuntime extends AgentRuntime {
  markDurableIdempotency(enabled: boolean): void;
  readCapabilities(): Promise<Record<string, unknown>>;
}

export function createHermesRuntime(options: HermesOptions): HermesRuntime {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = options.baseUrl.replace(/\/$/, '');
  let durableIdempotency = false;

  async function call(path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
      });
    } catch (err) {
      throw new RuntimeRequestError(err instanceof Error ? err.message : 'Hermes network error', true, null);
    }
    const text = await response.text();
    let body: Record<string, unknown> = {};
    if (text) {
      try { body = JSON.parse(text) as Record<string, unknown>; }
      catch { body = {}; }
    }
    if (!response.ok) {
      const raw = body.error ?? body.message ?? body.code;
      const reason = typeof raw === 'string' ? raw : `Hermes HTTP ${response.status}`;
      const retryable = response.status === 429 || response.status >= 500;
      throw new RuntimeRequestError(reason, retryable, response.status);
    }
    return body;
  }

  return {
    id: 'hermes',
    supportsCancellation: true,
    get idempotentSubmit() {
      return durableIdempotency;
    },
    markDurableIdempotency(enabled: boolean) {
      durableIdempotency = enabled;
    },
    readCapabilities() {
      return call('/v1/capabilities');
    },
    async submit({ commandId, command }) {
      const body = await call('/v1/runs', {
        method: 'POST',
        headers: { 'Idempotency-Key': commandId },
        body: JSON.stringify({ input: command, session_id: `agenthq-${commandId}` }),
      });
      if (typeof body.run_id !== 'string' || !body.run_id) {
        throw new RuntimeRequestError('Hermes did not return a run_id', false, null);
      }
      return { runId: body.run_id };
    },
    async read(runId) {
      const body = await call(`/v1/runs/${encodeURIComponent(runId)}`);
      const status = typeof body.status === 'string' ? body.status : '';
      const usage = readUsage(body);
      if (status === 'completed') {
        const output = typeof body.output === 'string' && body.output.trim()
          ? body.output
          : 'Hermes completed the run without an output string.';
        return { type: 'result', message: output.slice(0, 4000), usage };
      }
      if (status === 'failed') {
        return { type: 'error', failureClass: 'terminal', message: failureText(body, 'Hermes reported the run as failed.') };
      }
      if (status === 'cancelled') return { type: 'cancelled', message: 'Hermes reported this run as cancelled.' };
      if (status === 'interrupted') {
        return { type: 'error', failureClass: 'terminal', message: 'Hermes interrupted the run. This is not a confirmed cancellation.' };
      }
      if (status === 'unknown') {
        return {
          type: 'unknown',
          message: 'Hermes reported an unknown outcome after a restart. Agent HQ has not acknowledged or retried it.',
        };
      }
      if (status === 'stopping') {
        return { type: 'still_running', message: 'Hermes is stopping the run. Cancellation is not confirmed.' };
      }
      return { type: 'still_running', message: `Hermes run status: ${status || 'unreported'}.` };
    },
    async stop(runId) {
      await call(`/v1/runs/${encodeURIComponent(runId)}/stop`, { method: 'POST', body: '{}' });
      return { requested: true, confirmed: false };
    },
  };
}

export async function probeHermesIdempotency(runtime: HermesRuntime): Promise<string> {
  let body: Record<string, unknown>;
  try {
    body = await runtime.readCapabilities();
  } catch (err) {
    runtime.markDurableIdempotency(false);
    const reason = err instanceof Error ? err.message : 'capabilities request failed';
    return `Hermes capabilities could not be read (${reason}). A lost submit will not be sent again.`;
  }
  const features = body.features && typeof body.features === 'object'
    ? body.features as Record<string, unknown>
    : {};
  const idempotency = features.runs_idempotency && typeof features.runs_idempotency === 'object'
    ? features.runs_idempotency as Record<string, unknown>
    : null;
  const durable = Boolean(idempotency && idempotency.supported === true && idempotency.durable === true);
  runtime.markDurableIdempotency(durable);
  if (!durable) {
    return 'Hermes did not report a durable run idempotency store. A lost submit will not be sent again.';
  }
  const retention = typeof idempotency?.retention_seconds === 'number' ? idempotency.retention_seconds : null;
  return retention
    ? `Hermes reports durable run idempotency for ${retention} seconds. One same-key replay is allowed.`
    : 'Hermes reports durable run idempotency. One same-key replay is allowed.';
}

function readUsage(body: Record<string, unknown>): RuntimeUsage {
  const runtime = body.runtime && typeof body.runtime === 'object' ? body.runtime as Record<string, unknown> : {};
  const usage = body.usage && typeof body.usage === 'object' ? body.usage as Record<string, unknown> : null;
  const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null);
  const counts = {
    inputTokens: usage ? num(usage.input_tokens) : null,
    outputTokens: usage ? num(usage.output_tokens) : null,
    totalTokens: usage ? num(usage.total_tokens) : null,
    cacheReadTokens: usage ? num(usage.cache_read_tokens) : null,
    cacheWriteTokens: usage ? num(usage.cache_write_tokens) : null,
  };
  const measured = Object.values(counts).some(value => value !== null);
  return {
    availability: measured ? 'measured' : 'unavailable',
    ...counts,
    provider: typeof runtime.provider === 'string' ? runtime.provider : null,
    model: typeof runtime.model === 'string' ? runtime.model : null,
  };
}

function failureText(body: Record<string, unknown>, fallback: string): string {
  if (typeof body.error === 'string' && body.error.trim()) return body.error.slice(0, 4000);
  if (typeof body.output === 'string' && body.output.trim()) return body.output.slice(0, 4000);
  return fallback;
}
