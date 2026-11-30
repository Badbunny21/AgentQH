import { jsonResponse, optionsResponse } from '../_shared/cors.ts';
import { eqFilter, isUuid } from '../_shared/commandProtocol.ts';
import { ensureStoredReceipt } from '../_shared/receiptStore.ts';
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

  const command = await rest(`agent_commands?${eqFilter('id', commandId)}&${eqFilter('user_id', user.id)}&select=id,status&limit=1`);
  const row = Array.isArray(command.data) ? command.data[0] as { status?: string } | undefined : undefined;
  if (!row) return jsonResponse({ error: 'command_not_found' }, 404);

  // Completed work can regain a receipt from the accepted report if the
  // original insert failed. This does not run the assignment again.
  if (row.status === 'done') {
    const recovered = await ensureStoredReceipt(commandId, { userId: user.id });
    if (recovered?.stored && recovered.receipt) {
      return jsonResponse({ availability: 'recorded', receipt: recovered.receipt });
    }
  }

  const stored = await rest(`work_receipts?${eqFilter('command_id', commandId)}&${eqFilter('user_id', user.id)}&select=document&limit=1`);
  const document = Array.isArray(stored.data) ? (stored.data[0] as { document?: unknown } | undefined)?.document : null;
  if (!document) return jsonResponse({ availability: 'unavailable', receipt: null });
  return jsonResponse({ availability: 'recorded', receipt: document });
});