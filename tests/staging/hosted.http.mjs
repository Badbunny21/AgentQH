// Hosted HTTP checks for the AgentHQ staging project.
//
// These are real HTTPS requests to a deployed Supabase project. They are not
// part of `npm test` (which never leaves this machine). Run them with:
//
//   tests/staging/run.sh http
//
// What this proves: the deployed functions, hosted auth, PostgREST and row
// level security agree with the protocol. What it does not prove: anything
// about a live agent runtime. No Hermes process is contacted. Every record
// this script writes is labeled synthetic and belongs to a synthetic user,
// and the users (with everything they own) are deleted when it finishes.
//
// Environment:
//   STAGING_SUPABASE_URL        https://<staging-ref>.supabase.co
//   STAGING_ANON_KEY            public anon key of the staging project
//   STAGING_SERVICE_ROLE_KEY    used only to create and delete the synthetic users
//   STAGING_KEEP=1              optional, keep the synthetic records for inspection
//
// Nothing secret is printed. Keys, JWTs, agent keys and lease tokens are
// reported by shape only.

import { randomUUID } from 'node:crypto';
import {
  CONTROL_MARKER,
  buildDuplicateInvoiceAssignmentText,
  computeExpectedFromSource,
  correctDuplicateInvoiceFixture,
  incorrectDuplicateInvoiceFixture,
  SYNTHETIC_INVOICE_ROWS,
} from '../../supabase/functions/_shared/controls/duplicateInvoice.ts';
import { anonKey, asAgent, asAnon, asUser, check, createSyntheticUser, fn, http, run, sha256Hex } from './lib.mjs';

const SYNTHETIC_LABEL = 'Synthetic staging HTTP check. No agent runtime was contacted.';

await run(async () => {
  // ── Hosted authentication ────────────────────────────────────────────────
  const userA = await createSyntheticUser('a');
  const userB = await createSyntheticUser('b');
  check('auth: two synthetic users signed in through hosted auth', Boolean(userA.jwt && userB.jwt));

  const profile = await http('GET', `/rest/v1/profiles?id=eq.${userA.id}&select=id`, { headers: asUser(userA.jwt) });
  check('auth: profile row was created by the auth trigger', profile.status === 200 && profile.data?.length === 1, `HTTP ${profile.status}`);

  const agentInsert = await http('POST', '/rest/v1/agents', {
    headers: { ...asUser(userA.jwt), Prefer: 'return=representation' },
    body: { user_id: userA.id, name: 'Synthetic HTTP check agent', role: 'Synthetic', status: 'offline', activity: 'Not connected', bio: SYNTHETIC_LABEL },
  });
  const agentId = agentInsert.data?.[0]?.id;
  check('rls: owner registers an agent', agentInsert.status === 201 && Boolean(agentId), `HTTP ${agentInsert.status}`);
  if (!agentId) throw new Error('no agent, cannot continue');

  const foreignAgentInsert = await http('POST', '/rest/v1/agents', {
    headers: asUser(userB.jwt),
    body: { user_id: userA.id, name: 'Planted by another user' },
  });
  check('rls: a user cannot register an agent under another user', foreignAgentInsert.status === 403 || foreignAgentInsert.status === 401, `HTTP ${foreignAgentInsert.status}`);

  // ── agent-key-issue ──────────────────────────────────────────────────────
  const noAuth = await http('POST', fn('agent-key-issue'), { body: { agentId } });
  check('key-issue: no credentials is rejected', noAuth.status === 401, `HTTP ${noAuth.status}`);
  const anonOnly = await http('POST', fn('agent-key-issue'), { headers: asAnon(), body: { agentId } });
  check('key-issue: anon key without a signed-in user is rejected', anonOnly.status === 401, `HTTP ${anonOnly.status}`);
  const forged = await http('POST', fn('agent-key-issue'), { headers: { apikey: anonKey, Authorization: `Bearer ${userA.jwt.slice(0, -6)}AAAAAA` }, body: { agentId } });
  check('key-issue: a JWT with a tampered signature is rejected', forged.status === 401, `HTTP ${forged.status}`);
  const foreignIssue = await http('POST', fn('agent-key-issue'), { headers: asUser(userB.jwt), body: { agentId } });
  check('key-issue: another user cannot issue a key for this agent', foreignIssue.status === 404, `HTTP ${foreignIssue.status}`);
  const issued = await http('POST', fn('agent-key-issue'), { headers: asUser(userA.jwt), body: { agentId } });
  const agentKey = issued.data?.apiKey ?? '';
  check('key-issue: owner receives a key', issued.status === 200 && /^ahq_[0-9a-f]{48}$/.test(agentKey), `HTTP ${issued.status}`);
  const storedAgent = await http('GET', `/rest/v1/agents?id=eq.${agentId}&select=api_key_hash,last_heartbeat_at`, { headers: asUser(userA.jwt) });
  check('key-issue: only the SHA-256 of the key is stored', storedAgent.data?.[0]?.api_key_hash === sha256Hex(agentKey));
  check('heartbeat: none recorded before the first authenticated poll', storedAgent.data?.[0]?.last_heartbeat_at === null);

  // ── agent-commands-poll: authentication and heartbeat ────────────────────
  const pollNoKey = await http('POST', fn('agent-commands-poll'), { headers: asAnon(), body: {} });
  check('poll: no agent key is rejected', pollNoKey.status === 401, `HTTP ${pollNoKey.status}`);
  const pollBadKey = await http('POST', fn('agent-commands-poll'), { headers: asAgent(`ahq_${'0'.repeat(48)}`), body: {} });
  check('poll: an unknown agent key is rejected', pollBadKey.status === 401, `HTTP ${pollBadKey.status}`);
  const pollUserJwt = await http('POST', fn('agent-commands-poll'), { headers: asUser(userA.jwt), body: {} });
  check('poll: a user JWT is not an agent credential', pollUserJwt.status === 401, `HTTP ${pollUserJwt.status}`);

  const firstPoll = await http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} });
  check('poll: valid key is accepted with protocol version 1', firstPoll.status === 200 && firstPoll.data?.protocolVersion === 1, `HTTP ${firstPoll.status}`);
  check('poll: empty queue returns no commands', Array.isArray(firstPoll.data?.commands) && firstPoll.data.commands.length === 0);
  const afterHeartbeat = await http('GET', `/rest/v1/agents?id=eq.${agentId}&select=last_heartbeat_at,status`, { headers: asUser(userA.jwt) });
  const heartbeatAt = Date.parse(afterHeartbeat.data?.[0]?.last_heartbeat_at ?? '');
  check('heartbeat: authenticated poll recorded last_heartbeat_at', !Number.isNaN(heartbeatAt) && Math.abs(Date.now() - heartbeatAt) < 120_000, `age ${Math.round((Date.now() - heartbeatAt) / 1000)}s`);
  const heartbeatRows = await http('GET', `/rest/v1/agent_reports?agent_id=eq.${agentId}&kind=eq.heartbeat&select=source,message`, { headers: asUser(userA.jwt) });
  check('heartbeat: stored as a platform_observed event', heartbeatRows.data?.length >= 1 && heartbeatRows.data.every(row => row.source === 'platform_observed'));

  // ── agent-commands-create ────────────────────────────────────────────────
  const commandText = `${SYNTHETIC_LABEL} Assignment one.`;
  const createNoAuth = await http('POST', fn('agent-commands-create'), { headers: asAnon(), body: { agentId, command: commandText } });
  check('create: anon key without a signed-in user is rejected', createNoAuth.status === 401, `HTTP ${createNoAuth.status}`);
  const createForeign = await http('POST', fn('agent-commands-create'), { headers: asUser(userB.jwt), body: { agentId, command: commandText } });
  check('create: another user cannot assign work to this agent', createForeign.status === 404, `HTTP ${createForeign.status}`);
  const clientKey = `http-check-${randomUUID()}`;
  const created = await http('POST', fn('agent-commands-create'), { headers: asUser(userA.jwt), body: { agentId, command: commandText, clientKey } });
  const commandId = created.data?.command?.id;
  check('create: owner creates a pending assignment', created.status === 201 && created.data?.command?.status === 'pending', `HTTP ${created.status}`);
  const replayed = await http('POST', fn('agent-commands-create'), { headers: asUser(userA.jwt), body: { agentId, command: commandText, clientKey } });
  check('create: same client key returns the original assignment', replayed.status === 200 && replayed.data?.deduplicated === true && replayed.data?.command?.id === commandId, `HTTP ${replayed.status}`);
  const conflict = await http('POST', fn('agent-commands-create'), { headers: asUser(userA.jwt), body: { agentId, command: 'different text', clientKey } });
  check('create: same client key with different text is a conflict', conflict.status === 409 && conflict.data?.error === 'idempotency_conflict', `HTTP ${conflict.status}`);

  // ── Direct table access, bypassing the functions ─────────────────────────
  const foreignRead = await http('GET', `/rest/v1/agent_commands?id=eq.${commandId}&select=id`, { headers: asUser(userB.jwt) });
  check('rls: another user reads no rows for this assignment', foreignRead.status === 200 && foreignRead.data?.length === 0, `HTTP ${foreignRead.status}`);
  const anonRead = await http('GET', `/rest/v1/agent_commands?id=eq.${commandId}&select=id`, { headers: asAnon() });
  check('rls: anonymous reads no rows for this assignment', anonRead.status === 200 ? anonRead.data?.length === 0 : anonRead.status === 401, `HTTP ${anonRead.status}`);
  const foreignInsert = await http('POST', '/rest/v1/agent_commands', { headers: asUser(userB.jwt), body: { user_id: userB.id, agent_id: agentId, command: 'planted directly' } });
  check('rls: another user cannot insert a command for this agent directly', foreignInsert.status === 403, `HTTP ${foreignInsert.status}`);
  const ownerTamper = await http('PATCH', `/rest/v1/agent_commands?id=eq.${commandId}`, { headers: asUser(userA.jwt), body: { result: 'forged result', status: 'done' } });
  check('guard: the owner cannot write a result or mark an assignment done', ownerTamper.status >= 400, `HTTP ${ownerTamper.status}`);
  const anonClaim = await http('POST', '/rest/v1/rpc/claim_pending_commands', { headers: asAnon(), body: { p_agent_id: agentId, p_limit: 1, p_lease_until: new Date(Date.now() + 60_000).toISOString() } });
  check('rpc: anonymous cannot call claim_pending_commands', anonClaim.status >= 400, `HTTP ${anonClaim.status}`);
  const userClaim = await http('POST', '/rest/v1/rpc/claim_pending_commands', { headers: asUser(userA.jwt), body: { p_agent_id: agentId, p_limit: 1, p_lease_until: new Date(Date.now() + 60_000).toISOString() } });
  check('rpc: a signed-in user cannot call claim_pending_commands', userClaim.status >= 400, `HTTP ${userClaim.status}`);
  const stillPending = await http('GET', `/rest/v1/agent_commands?id=eq.${commandId}&select=status,result`, { headers: asUser(userA.jwt) });
  check('guard: the assignment is still pending and has no result', stillPending.data?.[0]?.status === 'pending' && stillPending.data?.[0]?.result === null);

  // ── Durable claim and duplicate polling ──────────────────────────────────
  const claimPoll = await http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} });
  const claimed = claimPoll.data?.commands?.[0];
  const leaseToken = claimed?.lease_token ?? '';
  check('claim: the poll claims the assignment and returns a lease token', claimPoll.status === 200 && claimed?.id === commandId && /^[0-9a-f]{64}$/.test(leaseToken), `HTTP ${claimPoll.status}`);
  const secondPoll = await http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} });
  check('claim: a duplicate poll does not hand the assignment out again', secondPoll.data?.commands?.length === 0 && secondPoll.data?.open?.some(row => row.id === commandId));
  check('lease: the open list does not carry a lease token', secondPoll.data?.open?.every(row => !('lease_token' in row)) === true);

  const ownerRow = await http('GET', `/rest/v1/agent_commands?id=eq.${commandId}&select=*`, { headers: asUser(userA.jwt) });
  const row = ownerRow.data?.[0] ?? {};
  check('lease: the stored row holds the SHA-256 of the token', row.lease_token_hash === sha256Hex(leaseToken));
  check('lease: the row has no plaintext lease column and does not contain the token', !('lease_token' in row) && !JSON.stringify(row).includes(leaseToken));
  const replayAfterClaim = await http('POST', fn('agent-commands-create'), { headers: asUser(userA.jwt), body: { agentId, command: commandText, clientKey } });
  check('lease: the create replay returns neither the token nor its hash', replayAfterClaim.status === 200 && !('lease_token' in (replayAfterClaim.data?.command ?? {})) && !('lease_token_hash' in (replayAfterClaim.data?.command ?? { lease_token_hash: 1 })));

  // Two overlapping polls, one pending row.
  const raceCreate = await http('POST', fn('agent-commands-create'), { headers: asUser(userA.jwt), body: { agentId, command: `${SYNTHETIC_LABEL} Assignment two (claim race).` } });
  const raceId = raceCreate.data?.command?.id;
  const race = await Promise.all([1, 2, 3, 4].map(() => http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} })));
  const raceClaims = race.reduce((count, response) => count + (response.data?.commands ?? []).filter(item => item.id === raceId).length, 0);
  const raceLease = race.flatMap(response => response.data?.commands ?? []).find(item => item.id === raceId)?.lease_token ?? '';
  check('claim: four overlapping polls produce exactly one claim', raceClaims === 1, `claims ${raceClaims}, statuses ${race.map(r => r.status).join(',')}`);
  check('claim: the single race winner receives a lease token', /^[0-9a-f]{64}$/.test(raceLease));

  // ── agent-report ─────────────────────────────────────────────────────────
  const reportNoKey = await http('POST', fn('agent-report'), { headers: asAnon(), body: { commandId, kind: 'ack' } });
  check('report: no agent key is rejected', reportNoKey.status === 401, `HTTP ${reportNoKey.status}`);
  const spoofedSource = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId, kind: 'ack', source: 'platform_observed' } });
  check('report: a connector cannot label an event platform_observed', spoofedSource.status === 400, `HTTP ${spoofedSource.status}`);
  const missingLease = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId, kind: 'ack', clientKey: `ack-nolease:${commandId}`, source: 'connector_observed' } });
  check('lease: a command report without the lease token is refused', missingLease.status === 400 && missingLease.data?.error === 'lease_token_required', `HTTP ${missingLease.status} ${missingLease.data?.error ?? ''}`);
  const ack = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId, kind: 'ack', leaseToken, clientKey: `ack:${commandId}`, source: 'connector_observed', message: SYNTHETIC_LABEL, schemaVersion: 1 } });
  check('report: ack is accepted', ack.status === 200 && ack.data?.ok === true, `HTTP ${ack.status}`);
  const wrongLease = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId, kind: 'lease', leaseToken: 'f'.repeat(64), clientKey: `lease-wrong:${commandId}` } });
  check('lease: renewal with a wrong token is refused', wrongLease.status === 409 && wrongLease.data?.error === 'lease_held', `HTTP ${wrongLease.status}`);
  const rightLease = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId, kind: 'lease', leaseToken, clientKey: `lease-ok:${commandId}` } });
  check('lease: renewal with the issued token is accepted', rightLease.status === 200, `HTTP ${rightLease.status}`);
  const progress = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId, kind: 'progress', leaseToken, progress: 50, clientKey: `progress:${commandId}`, source: 'connector_observed', message: SYNTHETIC_LABEL, step: { runtime: 'synthetic-http-check', api_key: 'sk-shouldberedacted1234567890', reasoning: 'must be dropped' } } });
  check('report: progress is accepted', progress.status === 200, `HTTP ${progress.status}`);
  const resultBody = { commandId, kind: 'result', leaseToken, clientKey: `result:${commandId}`, source: 'connector_observed', message: `${SYNTHETIC_LABEL} This text is not agent output.` };
  const result = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: resultBody });
  check('report: result is accepted and a receipt comes back', result.status === 200 && result.data?.receipt != null, `HTTP ${result.status}`);
  const duplicateResult = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: resultBody });
  check('report: a duplicate result is deduplicated', duplicateResult.status === 200 && duplicateResult.data?.deduplicated === true, `HTTP ${duplicateResult.status}`);
  const lateReport = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId, kind: 'progress', leaseToken, clientKey: `late:${commandId}` } });
  check('report: a closed assignment rejects later reports', lateReport.status === 409 && lateReport.data?.error === 'command_already_closed', `HTTP ${lateReport.status}`);

  const events = await http('GET', `/rest/v1/agent_reports?command_id=eq.${commandId}&select=kind,sequence,source,step,message&order=sequence.asc`, { headers: asUser(userA.jwt) });
  const kinds = (events.data ?? []).map(event => event.kind);
  const sequences = (events.data ?? []).map(event => event.sequence);
  check('events: stored in order with database-assigned sequence numbers', kinds.join(',') === 'ack,lease,progress,result' && sequences.join(',') === '1,2,3,4', `${kinds.join(',')} / ${sequences.join(',')}`);
  const progressStep = (events.data ?? []).find(event => event.kind === 'progress')?.step ?? {};
  check('events: secret-shaped step values are redacted and reasoning is dropped', progressStep.api_key === '[redacted]' && !('reasoning' in progressStep));
  const receiptRows = await http('GET', `/rest/v1/work_receipts?command_id=eq.${commandId}&select=id`, { headers: asUser(userA.jwt) });
  check('receipt: exactly one receipt row after a duplicate result', receiptRows.data?.length === 1, `rows ${receiptRows.data?.length}`);
  const ownerEventInsert = await http('POST', '/rest/v1/agent_reports', { headers: asUser(userA.jwt), body: { command_id: commandId, agent_id: agentId, user_id: userA.id, kind: 'result', message: 'forged event' } });
  check('events: a signed-in user cannot append to the event history', ownerEventInsert.status >= 400, `HTTP ${ownerEventInsert.status}`);

  // ── agent-receipt ────────────────────────────────────────────────────────
  const receiptNoAuth = await http('POST', fn('agent-receipt'), { headers: asAnon(), body: { commandId } });
  check('receipt: anon key without a signed-in user is rejected', receiptNoAuth.status === 401, `HTTP ${receiptNoAuth.status}`);
  const receiptForeign = await http('POST', fn('agent-receipt'), { headers: asUser(userB.jwt), body: { commandId } });
  check('receipt: another user cannot read this receipt', receiptForeign.status === 404, `HTTP ${receiptForeign.status}`);
  const receiptForeignDirect = await http('GET', `/rest/v1/work_receipts?command_id=eq.${commandId}&select=id`, { headers: asUser(userB.jwt) });
  check('rls: another user reads no receipt rows directly', receiptForeignDirect.status === 200 && receiptForeignDirect.data?.length === 0, `HTTP ${receiptForeignDirect.status}`);
  const receipt = await http('POST', fn('agent-receipt'), { headers: asUser(userA.jwt), body: { commandId } });
  const document = receipt.data?.receipt ?? {};
  check('receipt: owner reads the stored receipt', receipt.status === 200 && receipt.data?.availability === 'recorded', `HTTP ${receipt.status}`);
  check('receipt: provenance does not claim verification or tamper evidence', document.provenance?.independentlyVerified === false && document.provenance?.tamperEvident === false);
  check('receipt: cost is unavailable, not zero', document.cost?.availability === 'unavailable' && document.cost?.amount === null);
  check('receipt: usage is unavailable when nothing was measured', document.usage?.availability === 'unavailable' && document.usage?.totalTokens === null);
  check('receipt: the stored result is the labeled synthetic text', typeof document.result?.text === 'string' && document.result.text.startsWith('Synthetic staging HTTP check'));
  const receiptPending = await http('POST', fn('agent-receipt'), { headers: asUser(userA.jwt), body: { commandId: raceId } });
  check('receipt: an unfinished assignment has no receipt, and none is invented', receiptPending.status === 200 && receiptPending.data?.availability === 'unavailable' && receiptPending.data?.receipt === null, `HTTP ${receiptPending.status}`);

  // ── Failure, unknown outcome, and cancellation ───────────────────────────
  const failure = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId: raceId, kind: 'error', leaseToken: raceLease, failureClass: 'terminal', clientKey: `error:${raceId}`, source: 'connector_observed', message: `${SYNTHETIC_LABEL} Simulated execution failure.` } });
  const failedRow = await http('GET', `/rest/v1/agent_commands?id=eq.${raceId}&select=status,failure_class`, { headers: asUser(userA.jwt) });
  check('failure: a terminal error closes the assignment as failed', failure.status === 200 && failedRow.data?.[0]?.status === 'failed' && failedRow.data?.[0]?.failure_class === 'terminal', `HTTP ${failure.status}`);
  const failedReceipt = await http('POST', fn('agent-receipt'), { headers: asUser(userA.jwt), body: { commandId: raceId } });
  check('failure: a failed assignment does not get a receipt', failedReceipt.data?.receipt === null);

  const unknownCreate = await http('POST', fn('agent-commands-create'), { headers: asUser(userA.jwt), body: { agentId, command: `${SYNTHETIC_LABEL} Assignment three (unknown outcome).` } });
  const unknownId = unknownCreate.data?.command?.id;
  const unknownPoll = await http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} });
  const unknownLease = (unknownPoll.data?.commands ?? []).find(item => item.id === unknownId)?.lease_token ?? '';
  const unknown = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId: unknownId, kind: 'error', leaseToken: unknownLease, failureClass: 'unknown_outcome', clientKey: `unknown:${unknownId}`, source: 'connector_observed', message: `${SYNTHETIC_LABEL} Simulated lost submit.` } });
  const unknownRow = await http('GET', `/rest/v1/agent_commands?id=eq.${unknownId}&select=status,failure_class`, { headers: asUser(userA.jwt) });
  check('unknown outcome: goes to needs_review, not failed and not back to pending', unknown.status === 200 && unknownRow.data?.[0]?.status === 'needs_review' && unknownRow.data?.[0]?.failure_class === 'unknown_outcome', `status ${unknownRow.data?.[0]?.status}`);
  const afterUnknown = await http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} });
  check('unknown outcome: the assignment is not handed out again', !(afterUnknown.data?.commands ?? []).some(item => item.id === unknownId));

  const cancelCreate = await http('POST', fn('agent-commands-create'), { headers: asUser(userA.jwt), body: { agentId, command: `${SYNTHETIC_LABEL} Assignment four (cancellation).` } });
  const cancelId = cancelCreate.data?.command?.id;
  const cancelPoll = await http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} });
  const cancelLease = (cancelPoll.data?.commands ?? []).find(item => item.id === cancelId)?.lease_token ?? '';
  const earlyConfirm = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId: cancelId, kind: 'cancel_confirmed', leaseToken: cancelLease, clientKey: `cancel-early:${cancelId}` } });
  check('cancel: a connector cannot confirm a cancellation nobody requested', earlyConfirm.status === 409 && earlyConfirm.data?.error === 'cancel_not_requested', `HTTP ${earlyConfirm.status}`);
  const foreignCancel = await http('PATCH', `/rest/v1/agent_commands?id=eq.${cancelId}`, { headers: { ...asUser(userB.jwt), Prefer: 'return=representation' }, body: { status: 'cancelled' } });
  check('cancel: another user cannot cancel this assignment', foreignCancel.status >= 400 || (Array.isArray(foreignCancel.data) && foreignCancel.data.length === 0), `HTTP ${foreignCancel.status}`);
  const ownerCancel = await http('PATCH', `/rest/v1/agent_commands?id=eq.${cancelId}`, { headers: { ...asUser(userA.jwt), Prefer: 'return=representation' }, body: { status: 'cancelled' } });
  check('cancel: the owner cancels an open assignment', ownerCancel.status === 200 && ownerCancel.data?.[0]?.status === 'cancelled', `HTTP ${ownerCancel.status}`);
  const cancelNotice = await http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} });
  check('cancel: the next poll lists the cancellation for the connector', (cancelNotice.data?.cancellations ?? []).some(item => item.id === cancelId));
  const beforeConfirm = await http('GET', `/rest/v1/agent_commands?id=eq.${cancelId}&select=cancel_confirmed_at`, { headers: asUser(userA.jwt) });
  check('cancel: a user cancel alone is not recorded as runtime confirmation', beforeConfirm.data?.[0]?.cancel_confirmed_at === null);
  const confirm = await http('POST', fn('agent-report'), { headers: asAgent(agentKey), body: { commandId: cancelId, kind: 'cancel_confirmed', leaseToken: cancelLease, clientKey: `cancel:${cancelId}`, source: 'connector_observed', message: `${SYNTHETIC_LABEL} Simulated runtime cancel confirmation.` } });
  const afterConfirm = await http('GET', `/rest/v1/agent_commands?id=eq.${cancelId}&select=status,cancel_confirmed_at`, { headers: asUser(userA.jwt) });
  check('cancel: confirmation is recorded once the connector reports it', confirm.status === 200 && afterConfirm.data?.[0]?.status === 'cancelled' && afterConfirm.data?.[0]?.cancel_confirmed_at !== null, `HTTP ${confirm.status}`);

  // ── Financial validation. Synthetic results, not a Hermes run. ───────────
  const fixedExpected = computeExpectedFromSource(SYNTHETIC_INVOICE_ROWS);
  async function finishControl(label, command, message) {
    const created = await http('POST', fn('agent-commands-create'), { headers: asUser(userA.jwt), body: { agentId, command } });
    const id = created.data?.command?.id;
    const poll = await http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} });
    const lease = (poll.data?.commands ?? []).find(item => item.id === id)?.lease_token ?? '';
    const reported = await http('POST', fn('agent-report'), {
      headers: asAgent(agentKey),
      body: { commandId: id, kind: 'result', leaseToken: lease, clientKey: `control:${label}:${id}`, source: 'connector_observed', message },
    });
    const stored = await http('POST', fn('agent-receipt'), { headers: asUser(userA.jwt), body: { commandId: id } });
    return { id, reported, stored, control: stored.data?.receipt?.controls ?? null, execution: stored.data?.receipt?.execution ?? null };
  }
  const passed = await finishControl('correct', buildDuplicateInvoiceAssignmentText(), JSON.stringify(correctDuplicateInvoiceFixture()));
  const passedControl = passed.control?.results?.[0] ?? {};
  check('validation: a correct synthetic result passes from the fixed register', passed.reported.status === 200 && passed.control?.status === 'passed' && passedControl.demonstrationFixture === false, `HTTP ${passed.reported.status} ${passed.control?.status}`);
  check('validation: execution completed stays separate from the passed control', passed.stored.data?.receipt?.assignment?.status === 'done' && passed.control?.status === 'passed');
  check('validation: expected totals are the independent fixed-register calculation', passedControl.expected?.totalRecordedExpensesCents === fixedExpected.totalRecordedExpensesCents && passedControl.source?.datasetId === 'competition_duplicate_invoices_v1' && passedControl.source?.rowCount === SYNTHETIC_INVOICE_ROWS.length);
  const failed = await finishControl('incorrect', buildDuplicateInvoiceAssignmentText(), JSON.stringify(incorrectDuplicateInvoiceFixture()));
  check('validation: the labeled incorrect fixture fails while execution is accepted', failed.reported.status === 200 && failed.control?.status === 'failed' && failed.control?.results?.[0]?.demonstrationFixture === false, `HTTP ${failed.reported.status} ${failed.control?.status}`);
  const malformed = await finishControl('malformed', buildDuplicateInvoiceAssignmentText(), 'not json');
  check('validation: malformed output cannot pass', malformed.reported.status === 200 && malformed.control?.status !== 'passed' && ['failed', 'unavailable'].includes(malformed.control?.status), malformed.control?.status);
  const missing = await finishControl('missing', buildDuplicateInvoiceAssignmentText(), JSON.stringify({ totalEntries: fixedExpected.totalEntries }));
  check('validation: missing financial fields cannot pass', missing.control?.status === 'failed');
  const modifiedRows = [
    CONTROL_MARKER,
    'Unrelated register. Do not use the competition dataset.',
    '| Invoice | Vendor | Amount |',
    '| INV-9 | Other Vendor | 1.00 |',
  ].join('\n');
  const modifiedAnswer = { totalEntries: 1, uniqueInvoices: 1, duplicateInvoiceIds: [], totalRecordedExpenses: '1.00', potentialDuplicateExpenses: '0.00', adjustedExpenses: '1.00' };
  const modified = await finishControl('modified', modifiedRows, JSON.stringify(modifiedAnswer));
  check('validation: a marker plus unrelated invoice rows does not validate those rows', modified.control?.status === 'unavailable' && modified.control?.results?.[0]?.parseError === 'source_integrity' && modified.control?.results?.[0]?.expected == null && modified.stored.data?.receipt?.assignment?.status === 'done', modified.control?.status);
  const substituted = await finishControl('substituted-canonical-answer', modifiedRows, JSON.stringify(correctDuplicateInvoiceFixture()));
  check('validation: the canonical answer cannot pass against a different register', substituted.control?.status === 'unavailable' && substituted.control?.results?.[0]?.parseError === 'source_integrity', substituted.control?.status);
  const unmarked = await finishControl('unmarked', 'Summarize this note. No financial control is requested.', JSON.stringify(correctDuplicateInvoiceFixture()));
  check('validation: without the control marker the result is not evaluated', unmarked.control?.status === 'not_evaluated' && (unmarked.control?.results ?? []).length === 0, unmarked.control?.status);
  const forgedControl = await http('POST', '/rest/v1/assignment_controls', {
    headers: asUser(userA.jwt),
    body: { command_id: passed.id, user_id: userA.id, agent_id: agentId, control_id: 'duplicate_invoice_v1', control_version: '0.1.0', status: 'passed', review_required: false, document: { status: 'passed' } },
  });
  check('validation: the owner cannot write a control result', forgedControl.status >= 400, `HTTP ${forgedControl.status}`);
  const foreignControl = await http('GET', `/rest/v1/assignment_controls?command_id=eq.${passed.id}&select=id`, { headers: asUser(userB.jwt) });
  check('validation: another account cannot read the control row', foreignControl.status === 200 && foreignControl.data?.length === 0, `HTTP ${foreignControl.status}`);

  const orgA = await http('POST', '/rest/v1/organizations', { headers: { ...asUser(userA.jwt), Prefer: 'return=representation' }, body: { name: 'Synthetic staging org A' } });
  const orgB = await http('POST', '/rest/v1/organizations', { headers: { ...asUser(userB.jwt), Prefer: 'return=representation' }, body: { name: 'Synthetic staging org B' } });
  check('org: a signed-in account cannot create an organization from the client', orgA.status === 403 && orgB.status === 403, `HTTP ${orgA.status}/${orgB.status}`);

  // ── Credential rotation and revocation ───────────────────────────────────
  const rotated = await http('POST', fn('agent-key-issue'), { headers: asUser(userA.jwt), body: { agentId } });
  const newKey = rotated.data?.apiKey ?? '';
  const oldKeyPoll = await http('POST', fn('agent-commands-poll'), { headers: asAgent(agentKey), body: {} });
  check('rotation: the previous key stops working when a new key is issued', rotated.status === 200 && newKey !== agentKey && oldKeyPoll.status === 401, `HTTP ${oldKeyPoll.status}`);
  const newKeyPoll = await http('POST', fn('agent-commands-poll'), { headers: asAgent(newKey), body: {} });
  check('rotation: the new key works', newKeyPoll.status === 200, `HTTP ${newKeyPoll.status}`);
  const foreignRevoke = await http('POST', fn('agent-key-issue'), { headers: asUser(userB.jwt), body: { agentId, revoke: true } });
  check('revocation: another user cannot revoke this key', foreignRevoke.status === 404, `HTTP ${foreignRevoke.status}`);
  const revoke = await http('POST', fn('agent-key-issue'), { headers: asUser(userA.jwt), body: { agentId, revoke: true } });
  const revokedPoll = await http('POST', fn('agent-commands-poll'), { headers: asAgent(newKey), body: {} });
  const revokedReport = await http('POST', fn('agent-report'), { headers: asAgent(newKey), body: { kind: 'heartbeat' } });
  check('revocation: a revoked key can neither poll nor report', revoke.data?.revoked === true && revokedPoll.status === 401 && revokedReport.status === 401, `poll ${revokedPoll.status}, report ${revokedReport.status}`);
});
