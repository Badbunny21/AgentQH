import { jsonResponse, optionsResponse } from '../_shared/cors.ts';
import {
  PROTOCOL_VERSION, ProtocolInputError, checkReport, clampProgress, eqFilter, isReportKind, isUuid,
  parseEventSource, parseFailureClass, redactUntrustedText, sameToken, sanitizeStep, sha256Hex, LEASE_MS,
} from '../_shared/commandProtocol.ts';
import { buildWorkReceipt, defaultSourceFor } from '../_shared/executionContract.ts';
import { agentFromKey, rest, touchHeartbeat } from '../_shared/restDb.ts';

interface CommandRow {
  id: string;
  status: string;
  command: string;
  user_id: string;
  agent_id: string;
  created_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  external_run_id?: string | null;
  submit_started_at?: string | null;
  lease_token_hash?: string | null;
  result?: string | null;
  organization_id?: string | null;
}

function firstRow<T>(data: unknown): T | null {
  return Array.isArray(data) && data.length > 0 ? data[0] as T : null;
}

async function loadCommand(agentId: string, commandId: string): Promise<CommandRow | null> {
  const cmd = await rest(
    `agent_commands?${eqFilter('id', commandId)}&${eqFilter('agent_id', agentId)}&select=id,status,command,user_id,agent_id,created_at,started_at,completed_at,external_run_id,submit_started_at,lease_token_hash,result,organization_id&limit=1`,
  );
  return firstRow<CommandRow>(cmd.data);
}

async function ensureReceipt(agent: { id: string; user_id: string; name: string }, commandId: string) {
  const existing = await rest(`work_receipts?${eqFilter('command_id', commandId)}&select=document&limit=1`);
  const stored = firstRow<{ document: unknown }>(existing.data);
  if (stored?.document) return { receipt: stored.document, stored: true };
  const command = await loadCommand(agent.id, commandId);
  if (!command) return null;
  const reports = await rest(
    `agent_reports?${eqFilter('command_id', commandId)}&select=id,command_id,agent_id,kind,message,progress,step,source,failure_class,sequence,occurred_at,recorded_at,created_at&order=created_at.asc&limit=200`,
  );
  const built = buildWorkReceipt({
    command,
    agent,
    reports: Array.isArray(reports.data) ? reports.data : [],
    recordedAt: new Date().toISOString(),
  });
  if (!built.ok) return null;
  const saved = await rest('work_receipts', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      command_id: commandId,
      user_id: agent.user_id,
      agent_id: agent.id,
      organization_id: command.organization_id ?? null,
      schema_version: PROTOCOL_VERSION,
      document: built.receipt,
    },
  });
  const usage = built.receipt.usage;
  await rest('assignment_usage', {
    method: 'POST',
    body: {
      command_id: commandId,
      user_id: agent.user_id,
      agent_id: agent.id,
      organization_id: command.organization_id ?? null,
      schema_version: usage.schemaVersion,
      availability: usage.availability,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      total_tokens: usage.totalTokens,
      cache_read_tokens: usage.cacheReadTokens,
      cache_write_tokens: usage.cacheWriteTokens,
      provider: usage.provider,
      model: usage.model,
      recorded_at: usage.recordedAt,
    },
  });
  const cost = built.receipt.cost;
  await rest('assignment_costs', {
    method: 'POST',
    body: {
      command_id: commandId,
      user_id: agent.user_id,
      agent_id: agent.id,
      organization_id: command.organization_id ?? null,
      schema_version: cost.schemaVersion,
      availability: cost.availability,
      amount: cost.amount,
      currency: cost.currency,
      resource_unit: cost.resourceUnit,
      resource_quantity: cost.resourceQuantity,
      provider: cost.provider,
      pricing_source: cost.pricingSource,
      recorded_at: cost.recordedAt,
    },
  });
  return { receipt: built.receipt, stored: saved.ok || saved.status === 409 };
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

  if (clientKey) {
    const dup = await rest(`agent_reports?${eqFilter('agent_id', agent.id)}&${eqFilter('client_key', clientKey)}&select=id,kind,command_id&limit=1`);
    const existing = firstRow<{ kind?: string; command_id?: string | null }>(dup.data);
    if (existing) {
      const receipt = existing.kind === 'result' && existing.command_id ? await ensureReceipt(agent, existing.command_id) : null;
      return jsonResponse({ ok: true, deduplicated: true, receipt: receipt?.receipt ?? null });
    }
  }

  let commandId: string | null = null;
  let current: CommandRow | null = null;
  if (kind !== 'heartbeat') {
    commandId = body.commandId?.trim() || null;
    if (!commandId || !isUuid(commandId)) return jsonResponse({ error: 'command_id_required' }, 400);
    current = await loadCommand(agent.id, commandId);
    if (!current) return jsonResponse({ error: 'command_not_found' }, 404);
  }

  const check = checkReport(kind, current?.status ?? null, { failureClass });
  if (!check.ok) return jsonResponse({ error: check.error }, check.status);

  // Only the SHA-256 of a lease token is stored. Compare and renew by hash.
  let offeredLeaseHash: string | null = null;
  if (kind === 'lease') {
    const offered = typeof body.leaseToken === 'string' ? body.leaseToken : '';
    if (!offered) return jsonResponse({ error: 'lease_token_required' }, 400);
    offeredLeaseHash = await sha256Hex(offered);
    if (current?.lease_token_hash && !sameToken(offeredLeaseHash, current.lease_token_hash)) {
      return jsonResponse({ error: 'lease_held' }, 409);
    }
  }

  const progress = clampProgress(body.progress);
  const message = typeof body.message === 'string' ? redactUntrustedText(body.message).slice(0, 4000) : null;
  const step = sanitizeStep(body.step);
  if (!step.ok) return jsonResponse({ error: step.error }, 400);
  const phase = step.value && typeof step.value === 'object' ? step.value as Record<string, unknown> : null;
  const phaseName = typeof phase?.phase === 'string' ? phase.phase : null;
  const runId = typeof phase?.runId === 'string' && /^[A-Za-z0-9_.:-]{1,200}$/.test(phase.runId) ? phase.runId : null;
  const runtime = typeof phase?.runtime === 'string' && phase.runtime.trim() ? phase.runtime.trim().slice(0, 80) : null;

  const recordedAt = new Date().toISOString();
  const ins = await rest('agent_reports', {
    method: 'POST',
    body: {
      command_id: commandId, agent_id: agent.id, user_id: agent.user_id, kind,
      message, progress, step: step.value, client_key: clientKey, source, failure_class: failureClass,
      schema_version: PROTOCOL_VERSION, occurred_at: occurredAt, recorded_at: recordedAt,
      organization_id: current?.organization_id ?? null,
    },
  });
  if (ins.status === 409 && clientKey) return jsonResponse({ ok: true, deduplicated: true });
  if (!ins.ok) return jsonResponse({ error: 'report_failed' }, 500);

  if (current && commandId) {
    const patch: Record<string, unknown> = { updated_at: recordedAt };
    let write = false;
    if (check.nextStatus) {
      patch.status = check.nextStatus;
      write = true;
      if (progress !== null) patch.progress = progress;
      if (kind === 'ack' && !current.started_at) patch.started_at = recordedAt;
      if (kind === 'result') {
        patch.result = message;
        patch.progress = 100;
        patch.completed_at = recordedAt;
      }
      if (kind === 'error' && failureClass) patch.failure_class = failureClass;
    }
    if (kind === 'lease' && offeredLeaseHash) {
      patch.lease_token_hash = offeredLeaseHash;
      patch.lease_expires_at = new Date(Date.now() + LEASE_MS).toISOString();
      write = true;
    }
    if (kind === 'cancel_confirmed') {
      patch.cancel_confirmed_at = recordedAt;
      if (failureClass === null) patch.failure_class = 'cancelled';
      write = true;
    }
    if (phaseName === 'submit_intent' && !current.submit_started_at) {
      patch.submit_started_at = recordedAt;
      write = true;
    }
    if (phaseName === 'submitted' && runId && !current.external_run_id) {
      patch.external_run_id = runId;
      write = true;
    }
    if (runtime) {
      patch.runtime = runtime;
      write = true;
    }
    if (write) {
      const guard = check.nextStatus
        ? `&status=not.in.(done,failed,needs_review,cancelled)`
        : kind === 'cancel_confirmed'
          ? `&status=eq.cancelled`
          : `&status=in.(claimed,acknowledged,in_progress)`;
      await rest(`agent_commands?${eqFilter('id', commandId)}${guard}`, { method: 'PATCH', body: patch });
    }
  }

  const receipt = kind === 'result' && commandId ? await ensureReceipt(agent, commandId) : null;
  return jsonResponse({ ok: true, deduplicated: false, receipt: receipt?.receipt ?? null });
});
