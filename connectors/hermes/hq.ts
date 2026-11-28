import { RuntimeRequestError } from './runtime.ts';
import type { HqClient, HqPoll, ReportInput } from './loop.ts';

export function createHqClient(options: {
  baseUrl: string;
  agentKey: string;
  anonKey?: string;
  fetchImpl?: typeof fetch;
}): HqClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = options.baseUrl.replace(/\/$/, '');

  async function post(path: string, body: unknown): Promise<{ status: number; payload: Record<string, unknown> }> {
    let response: Response;
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-agent-key': options.agentKey,
      };
      if (options.anonKey) {
        headers.apikey = options.anonKey;
        headers.Authorization = `Bearer ${options.anonKey}`;
      }
      response = await fetchImpl(`${base}/${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (err) {
      throw new RuntimeRequestError(err instanceof Error ? err.message : 'Agent HQ network error', true);
    }
    const text = await response.text();
    let payload: Record<string, unknown> = {};
    if (text) {
      try { payload = JSON.parse(text) as Record<string, unknown>; } catch { payload = {}; }
    }
    return { status: response.status, payload };
  }

  return {
    async poll(): Promise<HqPoll> {
      const { status, payload } = await post('agent-commands-poll', {});
      if (status === 401) throw new RuntimeRequestError('invalid_agent_key', false);
      if (status >= 500 || status === 429) throw new RuntimeRequestError(`Agent HQ HTTP ${status}`, true);
      if (status >= 400) throw new RuntimeRequestError(`Agent HQ HTTP ${status}`, false);
      return {
        commands: Array.isArray(payload.commands) ? payload.commands as HqPoll['commands'] : [],
        open: Array.isArray(payload.open) ? payload.open as HqPoll['open'] : [],
        resumed: Array.isArray(payload.resumed) ? payload.resumed as HqPoll['resumed'] : [],
        replay: Array.isArray(payload.replay) ? payload.replay as HqPoll['replay'] : [],
        cancellations: Array.isArray(payload.cancellations) ? payload.cancellations as HqPoll['cancellations'] : [],
      };
    },
    async report(input: ReportInput) {
      const { status, payload } = await post('agent-report', {
        commandId: input.commandId,
        kind: input.kind,
        message: input.message,
        clientKey: input.clientKey,
        step: input.step,
        source: input.source,
        failureClass: input.failureClass,
        leaseToken: input.leaseToken,
        schemaVersion: 1,
      });
      if (status === 409 || (status >= 400 && status < 500)) {
        return { ok: false, error: String(payload.error ?? `http_${status}`) };
      }
      if (status >= 500) throw new RuntimeRequestError(`Agent HQ HTTP ${status}`, true, status);
      return { ok: true, deduplicated: Boolean(payload.deduplicated) };
    },
  };
}
