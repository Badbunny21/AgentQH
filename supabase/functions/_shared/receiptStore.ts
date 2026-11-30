import { PROTOCOL_VERSION, eqFilter } from './commandProtocol.ts';
import { buildWorkReceipt } from './executionContract.ts';
import { rest } from './restDb.ts';

function firstRow<T>(data: unknown): T | null {
  return Array.isArray(data) && data.length > 0 ? data[0] as T : null;
}

/**
 * Store a work receipt for a command that already has an accepted result.
 * Rebuilding uses the stored reports and does not run the assignment again.
 * A second call returns the stored document.
 */
export async function ensureStoredReceipt(
  commandId: string,
  owner: { userId: string; agentId?: string; agentName?: string | null },
): Promise<{ receipt: unknown; stored: boolean } | null> {
  const existing = await rest(`work_receipts?${eqFilter('command_id', commandId)}&select=document&limit=1`);
  const stored = firstRow<{ document: unknown }>(existing.data);
  if (stored?.document) return { receipt: stored.document, stored: true };

  const command = firstRow<Record<string, unknown>>(
    (await rest(
      `agent_commands?${eqFilter('id', commandId)}&select=id,status,command,user_id,agent_id,created_at,started_at,completed_at,external_run_id,result,organization_id&limit=1`,
    )).data,
  );
  if (!command) return null;
  if (command.user_id !== owner.userId) return null;
  if (owner.agentId && command.agent_id !== owner.agentId) return null;
  if (command.status !== 'done') return null;

  const reports = await rest(
    `agent_reports?${eqFilter('command_id', commandId)}&select=id,command_id,agent_id,kind,message,progress,step,source,failure_class,sequence,occurred_at,recorded_at,created_at&order=created_at.asc&limit=200`,
  );
  const built = buildWorkReceipt({
    command: command as {
      id: string; command: string; status: string; user_id: string; agent_id: string;
      result?: string | null; created_at?: string | null; started_at?: string | null;
      completed_at?: string | null; external_run_id?: string | null;
    },
    agent: { id: String(command.agent_id), name: owner.agentName ?? null },
    reports: Array.isArray(reports.data) ? reports.data : [],
    recordedAt: new Date().toISOString(),
  });
  if (!built.ok) return null;

  const saved = await rest('work_receipts', {
    method: 'POST',
    prefer: 'return=representation',
    body: {
      command_id: commandId,
      user_id: command.user_id,
      agent_id: command.agent_id,
      organization_id: command.organization_id ?? null,
      schema_version: PROTOCOL_VERSION,
      document: built.receipt,
    },
  });
  if (saved.status === 409) {
    const again = firstRow<{ document: unknown }>(
      (await rest(`work_receipts?${eqFilter('command_id', commandId)}&select=document&limit=1`)).data,
    );
    if (again?.document) return { receipt: again.document, stored: true };
    return { receipt: null, stored: false };
  }
  if (!saved.ok) return { receipt: null, stored: false };

  const usage = built.receipt.usage;
  await rest('assignment_usage', {
    method: 'POST',
    body: {
      command_id: commandId,
      user_id: command.user_id,
      agent_id: command.agent_id,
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
      user_id: command.user_id,
      agent_id: command.agent_id,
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

  for (const control of built.receipt.controls.results) {
    await rest('assignment_controls', {
      method: 'POST',
      prefer: 'resolution=ignore-duplicates,return=minimal',
      body: {
        command_id: commandId,
        user_id: command.user_id,
        agent_id: command.agent_id,
        organization_id: command.organization_id ?? null,
        control_id: control.controlId,
        control_version: control.controlVersion,
        status: control.status,
        review_required: control.reviewRequired,
        document: control,
      },
    });
  }

  return { receipt: built.receipt, stored: true };
}
