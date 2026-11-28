import { jsonResponse, optionsResponse } from '../_shared/cors.ts';
import {
  LEASE_MS, PROTOCOL_VERSION, cmpFilter, eqFilter, generateLeaseToken, isCommandExpired, leaseRecoveryAction, sha256Hex,
} from '../_shared/commandProtocol.ts';
import { agentFromKey, rest, touchHeartbeat } from '../_shared/restDb.ts';

const CANCEL_WINDOW_MS = 30 * 60 * 1000;
const OPEN_FIELDS = 'id,command,status,created_at,external_run_id,submit_started_at,lease_expires_at,replay_offered_at,expires_at';

interface CommandRow {
  id: string;
  command: string;
  status: string;
  created_at: string;
  external_run_id?: string | null;
  submit_started_at?: string | null;
  lease_expires_at?: string | null;
  replay_offered_at?: string | null;
  expires_at?: string | null;
  /** Present only on rows returned by claim_pending_commands. Never read from the table. */
  lease_token?: string | null;
}

function rowsOf(data: unknown): CommandRow[] {
  return Array.isArray(data) ? data as CommandRow[] : [];
}

function publicCommand(row: CommandRow, leaseToken?: string) {
  const command: Record<string, unknown> = {
    id: row.id,
    command: row.command,
    status: row.status,
    created_at: row.created_at,
    external_run_id: row.external_run_id ?? null,
    submit_started_at: row.submit_started_at ?? null,
  };
  if (leaseToken) command.lease_token = leaseToken;
  return command;
}

// Agent backend -> AgentHQ. Auth: x-agent-key.
// commands: pending rows this request claimed, with a lease token.
// The lease token is returned once and only its SHA-256 is stored (lease_token_hash).
// open: leased rows, without the lease token.
// resumed: expired leases whose external run id is already known. Read them; do not submit again.
// replay: one chance to repeat an idempotent submit after the outcome was lost.
// cancellations: user-cancelled rows. Not runtime confirmation.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse();
  if (req.method !== 'POST' && req.method !== 'GET') return jsonResponse({ error: 'method_not_allowed' }, 405);

  const agent = await agentFromKey(req);
  if (!agent) return jsonResponse({ error: 'invalid_agent_key' }, 401);
  await touchHeartbeat(agent.id);

  const now = new Date();
  const nowIso = now.toISOString();
  const leaseUntil = new Date(now.getTime() + LEASE_MS).toISOString();
  const minute = Math.floor(now.getTime() / 60_000);
  await rest('agent_reports', {
    method: 'POST',
    body: {
      command_id: null,
      agent_id: agent.id,
      user_id: agent.user_id,
      kind: 'heartbeat',
      message: 'Authenticated poll.',
      source: 'platform_observed',
      schema_version: PROTOCOL_VERSION,
      client_key: `heartbeat:${agent.id}:${minute}`,
      recorded_at: nowIso,
    },
  });

  const pending = rowsOf((await rest(
    `agent_commands?${eqFilter('agent_id', agent.id)}&status=eq.pending&select=${OPEN_FIELDS}&order=created_at.asc&limit=20`,
  )).data);
  for (const row of pending) {
    if (!isCommandExpired(row.expires_at, now.getTime()) || !row.expires_at) continue;
    const expired = await rest(
      `agent_commands?${eqFilter('id', row.id)}&status=eq.pending&${cmpFilter('expires_at', 'lt', nowIso)}`,
      {
        method: 'PATCH',
        prefer: 'return=representation',
        body: { status: 'failed', failure_class: 'expired', updated_at: nowIso },
      },
    );
    if (rowsOf(expired.data).length === 0) continue;
    await rest('agent_reports', {
      method: 'POST',
      body: {
        command_id: row.id, agent_id: agent.id, user_id: agent.user_id, kind: 'error',
        message: 'Assignment expired before it was claimed.',
        source: 'platform_observed', failure_class: 'expired', schema_version: PROTOCOL_VERSION,
        client_key: `platform:expired:${row.id}`, recorded_at: nowIso,
      },
    });
  }

  const leased = rowsOf((await rest(
    `agent_commands?${eqFilter('agent_id', agent.id)}&status=in.(claimed,acknowledged,in_progress)&select=${OPEN_FIELDS}&order=created_at.asc&limit=20`,
  )).data);
  const resumed: Record<string, unknown>[] = [];
  const replay: Record<string, unknown>[] = [];
  for (const row of leased) {
    const action = leaseRecoveryAction(row, now.getTime());
    if (action === 'active' || action === 'wait') continue;
    const leaseFilter = row.lease_expires_at ? cmpFilter('lease_expires_at', 'lt', nowIso) : 'lease_expires_at=is.null';
    const base = `agent_commands?${eqFilter('id', row.id)}&status=in.(claimed,acknowledged,in_progress)&${leaseFilter}`;
    if (action === 'quarantine') {
      const quarantined = await rest(`${base}&external_run_id=is.null&replay_offered_at=not.is.null`, {
        method: 'PATCH', prefer: 'return=representation',
        body: { status: 'needs_review', failure_class: 'unknown_outcome', updated_at: nowIso },
      });
      if (rowsOf(quarantined.data).length === 0) continue;
      await rest('agent_reports', {
        method: 'POST',
        body: {
          command_id: row.id, agent_id: agent.id, user_id: agent.user_id, kind: 'error',
          message: 'Submit outcome is unknown. The assignment was not queued again.',
          source: 'platform_observed', failure_class: 'unknown_outcome', schema_version: PROTOCOL_VERSION,
          client_key: `platform:unknown:${row.id}`, recorded_at: nowIso,
        },
      });
    } else if (action === 'offer_replay') {
      const token = generateLeaseToken();
      const offered = await rest(`${base}&external_run_id=is.null&replay_offered_at=is.null`, {
        method: 'PATCH', prefer: 'return=representation',
        body: { replay_offered_at: nowIso, lease_token_hash: await sha256Hex(token), lease_expires_at: leaseUntil, updated_at: nowIso },
      });
      if (rowsOf(offered.data).length === 0) continue;
      replay.push(publicCommand(row, token));
    } else if (action === 'resume') {
      if (!row.external_run_id) continue;
      const token = generateLeaseToken();
      const resumedRow = await rest(`${base}&${eqFilter('external_run_id', row.external_run_id)}`, {
        method: 'PATCH', prefer: 'return=representation',
        body: { lease_token_hash: await sha256Hex(token), lease_expires_at: leaseUntil, updated_at: nowIso },
      });
      if (rowsOf(resumedRow.data).length === 0) continue;
      resumed.push(publicCommand({ ...row, external_run_id: row.external_run_id }, token));
    } else if (action === 'release') {
      await rest(`${base}&submit_started_at=is.null&external_run_id=is.null`, {
        method: 'PATCH',
        body: { status: 'pending', lease_token_hash: null, lease_expires_at: null, updated_at: nowIso },
      });
    }
  }

  const claimed = rowsOf((await rest('rpc/claim_pending_commands', {
    method: 'POST',
    body: { p_agent_id: agent.id, p_limit: 10, p_lease_until: leaseUntil },
  })).data);

  const openRows = rowsOf((await rest(
    `agent_commands?${eqFilter('agent_id', agent.id)}&status=in.(claimed,acknowledged,in_progress)&select=${OPEN_FIELDS}&order=created_at.asc&limit=20`,
  )).data);
  const cancelRes = await rest(
    `agent_commands?${eqFilter('agent_id', agent.id)}&status=eq.cancelled&select=id,updated_at,external_run_id&limit=20`,
  );
  const cutoff = now.getTime() - CANCEL_WINDOW_MS;
  const cancellations = rowsOf(cancelRes.data)
    .filter(row => {
      const updated = Date.parse((row as { updated_at?: string }).updated_at ?? '');
      return !Number.isNaN(updated) && updated >= cutoff;
    })
    .map(row => ({ id: row.id, external_run_id: row.external_run_id ?? null }));

  return jsonResponse({
    protocolVersion: PROTOCOL_VERSION,
    commands: claimed.map(row => publicCommand(row, row.lease_token ?? undefined)),
    open: openRows.map(row => publicCommand(row)),
    resumed,
    replay,
    cancellations,
  });
});
