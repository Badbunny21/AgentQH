import { jsonResponse, optionsResponse } from '../_shared/cors.ts';
import {
  PROTOCOL_VERSION, ProtocolInputError, clampProgress, eqFilter, isReportKind, isUuid,
  authorizeExecutionReport, parseEventSource, parseFailureClass, redactUntrustedText, sanitizeStep, sha256Hex, LEASE_MS,
} from '../_shared/commandProtocol.ts';
import { defaultSourceFor } from '../_shared/executionContract.ts';
import { ensureStoredReceipt } from '../_shared/receiptStore.ts';
import { agentFromKey, rest, touchHeartbeat } from '../_shared/restDb.ts';

interface CommandRow {
  id: string;
  status: string;
  user_id: string;
  lease_token_hash?: string | null;
  lease_expires_at?: string | null;
}

function firstRow<T>(data: unknown): T | null {
  return Array.isArray(data) && data.length > 0 ? data[0] as T : null;
}

interface SubmitResult {
  ok?: boolean;
  status?: number;
  error?: string;
  deduplicated?: boolean;
  commandId?: string;
  kind?: string;
  commandStatus?: string;
}

// Agent backend -> AgentHQ. Auth: x-agent-key.
// Body: { commandId?, kind, message?, progress?, step?, clientKey?, source?, occurredAt?, schemaVersion?, failureClass?, leaseToken? }
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse();
  if (req.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);

  const agent = await agentFromKey(req);
  if (!agent) return jsonResponse({ error: 'invalid_agent_key' }, 401);

  let body: {
    commandId?: string; kind?: string; message?: string; progress?: number; step?: unknown;
    clientKey?: string; source?: string; occurredAt?: string; schemaVersion?: number;
    failureClass?: string; leaseToken?: string;
  };
  try { body = await req.json(); } catch { return jsonResponse({ error: 'invalid_json' }, 400); }
  if (!isReportKind(body.kind)) return jsonResponse({ error: 'invalid_kind' }, 400);
  const kind = body.kind;
  if (body.schemaVersion !== undefined && body.schemaVersion !== PROTOCOL_VERSION) {
    return jsonResponse({ error: 'unsupported_schema' }, 400);
  }

  let failureClass;
  let source;
  try {
    failureClass = parseFailureClass(body.failureClass);
    source = parseEventSource(body.source, defaultSourceFor(kind));
  } catch (err) {
    if (err instanceof ProtocolInputError) return jsonResponse({ error: err.message }, 400);
    throw err;
  }
  if (kind === 'error' && failureClass === null) failureClass = 'terminal';

  let occurredAt: string | null = null;
  if (body.occurredAt !== undefined && body.occurredAt !== null) {
    const parsed = Date.parse(body.occurredAt);
    if (Number.isNaN(parsed)) return jsonResponse({ error: 'invalid_occurred_at' }, 400);
    occurredAt = new Date(parsed).toISOString();
  }

  const clientKey = body.clientKey?.trim() || null;
  await touchHeartbeat(agent.id);

  // Heartbeats are not command-scoped: they dedupe and record without a lease.
  if (kind === 'heartbeat') {
    if (clientKey) {
      const dup = await rest(`agent_reports?${eqFilter('agent_id', agent.id)}&${eqFilter('client_key', clientKey)}&select=id&limit=1`);
      if (firstRow(dup.data)) return jsonResponse({ ok: true, deduplicated: true });
    }
    const message = typeof body.message === 'string' ? redactUntrustedText(body.message).slice(0, 4000) : null;
    const ins = await rest('agent_reports', {
      method: 'POST',
      body: {
        command_id: null, agent_id: agent.id, user_id: agent.user_id, kind,
        message, client_key: clientKey, source, schema_version: PROTOCOL_VERSION,
        occurred_at: occurredAt, recorded_at: new Date().toISOString(),
      },
    });
    if (ins.status === 409) return jsonResponse({ ok: true, deduplicated: true });
    if (!ins.ok) return jsonResponse({ error: 'report_failed' }, 500);
    return jsonResponse({ ok: true, deduplicated: false });
  }

  const commandId = body.commandId?.trim() || '';
  if (!commandId || !isUuid(commandId)) return jsonResponse({ error: 'command_id_required' }, 400);
  const current = firstRow<CommandRow>(
    (await rest(
      `agent_commands?${eqFilter('id', commandId)}&${eqFilter('agent_id', agent.id)}&select=id,status,user_id,lease_token_hash,lease_expires_at&limit=1`,
    )).data,
  );
  if (!current) return jsonResponse({ error: 'command_not_found' }, 404);

  const offered = typeof body.leaseToken === 'string' ? body.leaseToken : '';
  const offeredLeaseHash = offered ? await sha256Hex(offered) : null;
  // Fast reject. The database function repeats this under a row lock; this
  // read cannot accept a report by itself.
  const authz = authorizeExecutionReport({
    kind,
    storedLeaseHash: current.lease_token_hash ?? null,
    leaseExpiresAt: current.lease_expires_at ?? null,
    offeredLeaseHash,
  });
  if (!authz.ok) return jsonResponse({ error: authz.error }, authz.status);

  const progress = clampProgress(body.progress);
  const message = typeof body.message === 'string' ? redactUntrustedText(body.message).slice(0, 4000) : null;
  const step = sanitizeStep(body.step);
  if (!step.ok) return jsonResponse({ error: step.error }, 400);
  const phase = step.value && typeof step.value === 'object' ? step.value as Record<string, unknown> : null;
  const phaseName = typeof phase?.phase === 'string' ? phase.phase : null;
  const runId = typeof phase?.runId === 'string' && /^[A-Za-z0-9_.:-]{1,200}$/.test(phase.runId) ? phase.runId : null;
  const runtime = typeof phase?.runtime === 'string' && phase.runtime.trim() ? phase.runtime.trim().slice(0, 80) : null;

  const rpc = await rest('rpc/submit_agent_report', {
    method: 'POST',
    body: {
      p_agent_id: agent.id,
      p_command_id: commandId,
      p_kind: kind,
      p_lease_hash: offeredLeaseHash,
      p_client_key: clientKey,
      p_message: message,
      p_progress: progress,
      p_step: step.value,
      p_source: source,
      p_failure_class: failureClass,
      p_occurred_at: occurredAt,
      p_lease_until: kind === 'lease' ? new Date(Date.now() + LEASE_MS).toISOString() : null,
      p_external_run_id: runId,
      p_runtime: runtime,
      p_phase: phaseName,
    },
  });
  const result = (rpc.data && typeof rpc.data === 'object' ? rpc.data : null) as SubmitResult | null;
  if (!rpc.ok || !result?.ok) {
    const error = typeof result?.error === 'string' ? result.error : 'report_failed';
    const status = typeof result?.status === 'number' ? result.status : 500;
    return jsonResponse({ error }, status);
  }
  if (result.commandId && result.commandId !== commandId) {
    return jsonResponse({ error: 'client_key_conflict' }, 409);
  }

  // A receipt is built only after the report transaction accepts the result.
  // If storing the document fails, the accepted report remains and a later
  // call can store the receipt without running the assignment again.
  let receipt: unknown = null;
  let receiptStored = false;
  if (kind === 'result' && result.commandStatus === 'done') {
    const stored = await ensureStoredReceipt(commandId, {
      userId: agent.user_id,
      agentId: agent.id,
      agentName: agent.name,
    });
    receiptStored = Boolean(stored?.stored);
    receipt = receiptStored ? stored?.receipt ?? null : null;
  }
  return jsonResponse({
    ok: true,
    deduplicated: Boolean(result.deduplicated),
    receipt,
    receiptStored,
  });
});
