import { jsonResponse, optionsResponse } from '../_shared/cors.ts';
import { eqFilter, isUuid } from '../_shared/commandProtocol.ts';
import { rest, userFromRequest } from '../_shared/restDb.ts';

// App -> AgentHQ. Auth: user JWT. Body: { commandId }
// Returns a stored receipt. It does not build one when the result was not recorded.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return optionsResponse();
  if (req.method !== 'POST') return jsonResponse({ error: 'method_not_allowed' }, 405);

  const user = await userFromRequest(req);
  if (!user) return jsonResponse({ error: 'unauthorized' }, 401);

  let body: { commandId?: string };
  try { body = await req.json(); } catch { return jsonResponse({ error: 'invalid_json' }, 400); }
  const commandId = body.commandId?.trim();
  if (!commandId || !isUuid(commandId)) return jsonResponse({ error: 'command_id_required' }, 400);

  const command = await rest(`agent_commands?${eqFilter('id', commandId)}&${eqFilter('user_id', user.id)}&select=id&limit=1`);
  if (!Array.isArray(command.data) || command.data.length === 0) return jsonResponse({ error: 'command_not_found' }, 404);

  const stored = await rest(`work_receipts?${eqFilter('command_id', commandId)}&${eqFilter('user_id', user.id)}&select=document&limit=1`);
  const document = Array.isArray(stored.data) ? (stored.data[0] as { document?: unknown } | undefined)?.document : null;
  if (!document) return jsonResponse({ availability: 'unavailable', receipt: null });
  return jsonResponse({ availability: 'recorded', receipt: document });
});