import { jsonResponse, optionsResponse } from '../_shared/cors.ts';
import { eqFilter } from '../_shared/commandProtocol.ts';
import { rest, userFromRequest } from '../_shared/restDb.ts';

// The lease belongs to the connector that claimed the row. The requesting user
// never needs it, so it is not part of what this function returns.
function forRequester(row: unknown) {
  if (!row || typeof row !== 'object') return row;
  const { lease_token_hash: _leaseHash, ...rest } = row as Record<string, unknown>;
  return rest;
}

// App -> AgentHQ. Auth: user JWT. Body: { agentId, command, clientKey?, expiresAt? }
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse();
  if (req.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);

  const user = await userFromRequest(req);
  if (!user) return jsonResponse({ error: 'unauthorized' }, 401);

  let body: { agentId?: string; command?: string; clientKey?: string; expiresAt?: string };
  try { body = await req.json(); } catch { return jsonResponse({ error: 'invalid_json' }, 400); }

  const agentId = body.agentId?.trim();
  const command = body.command?.trim();
  const clientKey = body.clientKey?.trim() || null;
  if (!agentId) return jsonResponse({ error: 'agent_id_required' }, 400);
  if (!command) return jsonResponse({ error: 'command_required' }, 400);
  if (command.length > 4000) return jsonResponse({ error: 'command_too_long' }, 400);

  let expiresAt: string | null = null;
  if (body.expiresAt != null) {
    const expires = Date.parse(body.expiresAt);
    if (Number.isNaN(expires) || expires <= Date.now()) return jsonResponse({ error: 'invalid_expires_at' }, 400);
    if (expires - Date.now() > 30 * 24 * 60 * 60 * 1000) return jsonResponse({ error: 'expires_too_far' }, 400);
    expiresAt = new Date(expires).toISOString();
  }

  const agent = await rest(`agents?${eqFilter('id', agentId)}&${eqFilter('user_id', user.id)}&select=id&limit=1`);
  if (!Array.isArray(agent.data) || agent.data.length === 0) return jsonResponse({ error: 'agent_not_found' }, 404);

  if (clientKey) {
    const existing = await rest(
      `agent_commands?${eqFilter('agent_id', agentId)}&${eqFilter('client_key', clientKey)}&select=*&limit=1`
    );
    const existingRow = Array.isArray(existing.data) ? existing.data[0] as { command?: string } | undefined : undefined;
    if (existingRow) {
      if (existingRow.command !== command) return jsonResponse({ error: 'idempotency_conflict' }, 409);
      return jsonResponse({ command: forRequester(existingRow), deduplicated: true });
    }
  }

  const ins = await rest('agent_commands', {
    method: 'POST',
    prefer: 'return=representation',
    body: { user_id: user.id, agent_id: agentId, command, client_key: clientKey, expires_at: expiresAt },
  });
  if (!ins.ok || !Array.isArray(ins.data)) return jsonResponse({ error: 'create_failed' }, 500);
  return jsonResponse({ command: forRequester(ins.data[0]), deduplicated: false }, 201);
});
