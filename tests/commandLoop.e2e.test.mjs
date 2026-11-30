// End-to-end loop test: runs the REAL edge function handlers against an in-memory
// PostgREST/Auth emulator. send command -> agent polls -> ack -> progress -> result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sha256Hex, generateAgentKey } from '../supabase/functions/_shared/commandProtocol.ts';

const USER = 'user-1';
const USER2 = 'user-2';
const db = {
  agents: [],
  agent_commands: [],
  agent_reports: [],
  work_receipts: [],
  assignment_usage: [],
  assignment_costs: [],
};
const handlers = {};

globalThis.Deno = {
  env: { get: k => ({ SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'svc' })[k] },
  serve: fn => { globalThis.__last = fn; },
};

function match(row, filters) {
  return filters.every(([col, expr]) => {
    if (col === 'or') {
      return expr.replace(/^\(|\)$/g, '').split(',').some(cond => {
        const dot = cond.indexOf('.');
        return match(row, [[cond.slice(0, dot), cond.slice(dot + 1)]]);
      });
    }
    const [op, ...rest] = expr.split('.'); const val = rest.join('.');
    // Like hosted PostgREST: the value after `eq.` is literal. Quotes are not stripped.
    if (op === 'eq') return String(row[col]) === val;
    if (op === 'in') return val.slice(1, -1).split(',').includes(String(row[col]));
    if (op === 'not') {
      if (val === 'is.null') return row[col] != null;
      const m = val.match(/^in\.\((.*)\)$/);
      return !m[1].split(',').includes(String(row[col]));
    }
    if (op === 'is') return val === 'null' ? row[col] == null : String(row[col]) === val;
    if (op === 'lt') return row[col] != null && String(row[col]) < val;
    if (op === 'gt') return row[col] != null && String(row[col]) > val;
    throw new Error('op ' + op);
  });
}

function applySubmit(body) {
  const fail = (status, error) => ({ ok: false, status, error });
  const agent = db.agents.find(row => row.id === body.p_agent_id);
  const cmd = db.agent_commands.find(row => row.id === body.p_command_id);
  if (!agent || !cmd || cmd.agent_id !== body.p_agent_id) return fail(404, 'command_not_found');
  if (cmd.user_id !== agent.user_id) return fail(403, 'account_mismatch');
  if (cmd.organization_id && agent.organization_id && cmd.organization_id !== agent.organization_id) {
    return fail(403, 'organization_mismatch');
  }
  if (!body.p_lease_hash || !/^[0-9a-f]{64}$/.test(body.p_lease_hash)) return fail(400, 'lease_token_required');
  if (!cmd.lease_token_hash) return fail(409, 'lease_required');
  if (cmd.lease_token_hash !== body.p_lease_hash) return fail(409, 'lease_held');
  const now = new Date().toISOString();
  const expired = !cmd.lease_expires_at || cmd.lease_expires_at <= now;
  if (body.p_client_key) {
    const existing = db.agent_reports.find(row => row.agent_id === body.p_agent_id && row.client_key === body.p_client_key);
    if (existing) {
      if (existing.command_id !== body.p_command_id || existing.kind !== body.p_kind) return fail(409, 'client_key_conflict');
      if (!['lease', 'cancel_confirmed'].includes(body.p_kind) && expired) return fail(409, 'lease_expired');
      return { ok: true, deduplicated: true, commandId: existing.command_id, kind: existing.kind, commandStatus: cmd.status };
    }
  }
  if (!['lease', 'cancel_confirmed'].includes(body.p_kind) && expired) return fail(409, 'lease_expired');
  const closed = ['done', 'failed', 'needs_review', 'cancelled'].includes(cmd.status);
  let next = null;
  if (body.p_kind === 'cancel_confirmed') {
    if (cmd.status !== 'cancelled') return fail(409, 'cancel_not_requested');
  } else if (closed) {
    return fail(409, 'command_already_closed');
  } else if (body.p_kind === 'error' && body.p_failure_class === 'unknown_outcome') next = 'needs_review';
  else if (body.p_kind === 'ack') next = 'acknowledged';
  else if (body.p_kind === 'progress') next = 'in_progress';
  else if (body.p_kind === 'result') next = 'done';
  else if (body.p_kind === 'error') next = 'failed';
  else if (body.p_kind === 'stop') next = 'needs_review';
  const report = {
    id: randomUUID(),
    created_at: now,
    recorded_at: now,
    command_id: body.p_command_id,
    agent_id: body.p_agent_id,
    user_id: cmd.user_id,
    organization_id: cmd.organization_id ?? null,
    kind: body.p_kind,
    message: body.p_message,
    progress: body.p_progress,
    step: body.p_step,
    client_key: body.p_client_key,
    source: body.p_source,
    failure_class: body.p_failure_class,
    sequence: db.agent_reports.filter(row => row.command_id === body.p_command_id).length + 1,
  };
  if (body.p_client_key && db.agent_reports.some(row => row.agent_id === body.p_agent_id && row.client_key === body.p_client_key)) {
    return fail(409, 'client_key_conflict');
  }
  db.agent_reports.push(report);
  if (next) cmd.status = next;
  if (body.p_kind === 'result') {
    cmd.result = body.p_message;
    cmd.progress = 100;
    cmd.completed_at = now;
  } else if (next && body.p_progress != null) cmd.progress = body.p_progress;
  if (body.p_kind === 'ack' && !cmd.started_at) cmd.started_at = now;
  if (body.p_kind === 'error' && body.p_failure_class) cmd.failure_class = body.p_failure_class;
  if (body.p_kind === 'lease') {
    cmd.lease_token_hash = body.p_lease_hash;
    cmd.lease_expires_at = body.p_lease_until;
  }
  if (body.p_kind === 'cancel_confirmed') {
    cmd.cancel_confirmed_at = now;
    if (!body.p_failure_class) cmd.failure_class = 'cancelled';
  }
  if (body.p_phase === 'submit_intent' && !cmd.submit_started_at) cmd.submit_started_at = now;
  if (body.p_phase === 'submitted' && body.p_external_run_id && !cmd.external_run_id) cmd.external_run_id = body.p_external_run_id;
  if (body.p_runtime) cmd.runtime = body.p_runtime;
  cmd.updated_at = now;
  return { ok: true, deduplicated: false, commandId: body.p_command_id, kind: body.p_kind, commandStatus: cmd.status };
}

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  if (u.pathname === '/auth/v1/user') {
    if (init.headers.Authorization === 'Bearer user-jwt') return new Response(JSON.stringify({ id: USER }));
    if (init.headers.Authorization === 'Bearer user-2') return new Response(JSON.stringify({ id: USER2 }));
    if (init.headers.Authorization === 'Bearer user2-jwt') return new Response(JSON.stringify({ id: USER2 }));
    return new Response('{}', { status: 401 });
  }
  if (u.pathname === '/rest/v1/rpc/claim_pending_commands') {
    const claim = JSON.parse(init.body);
    const nowIso = new Date().toISOString();
    const picked = db.agent_commands
      .filter(row => row.agent_id === claim.p_agent_id && row.status === 'pending' && (!row.expires_at || row.expires_at > nowIso))
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .slice(0, claim.p_limit);
    // Mirrors claim_pending_commands: the row keeps only the hash, the caller gets the token once.
    const returned = [];
    for (const row of picked) {
      const token = `${randomUUID().replaceAll('-', '')}${randomUUID().replaceAll('-', '')}`;
      row.status = 'claimed';
      row.claimed_at = row.claimed_at ?? nowIso;
      row.lease_token_hash = await sha256Hex(token);
      row.lease_expires_at = claim.p_lease_until;
      row.updated_at = nowIso;
      returned.push({
        id: row.id, command: row.command, status: row.status, created_at: row.created_at,
        external_run_id: row.external_run_id ?? null, submit_started_at: row.submit_started_at ?? null,
        lease_token: token,
      });
    }
    return new Response(JSON.stringify(returned));
  }
  if (u.pathname === '/rest/v1/rpc/submit_agent_report') {
    return new Response(JSON.stringify(applySubmit(JSON.parse(init.body))));
  }
  const table = u.pathname.replace('/rest/v1/', '');
  if (!db[table]) db[table] = [];
  const filters = [...u.searchParams].filter(([k]) => !['select', 'order', 'limit'].includes(k));
  const method = init.method ?? 'GET';
  const body = init.body ? JSON.parse(init.body) : null;
  const ret = init.headers.Prefer === 'return=representation';
  const now = new Date().toISOString();
  if (method === 'GET') {
    let rows = db[table].filter(r => match(r, filters));
    if (u.searchParams.get('order')?.startsWith('created_at')) rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
    const lim = u.searchParams.get('limit'); if (lim) rows = rows.slice(0, +lim);
    return new Response(JSON.stringify(rows));
  }
  if (method === 'POST') {
    const row = { id: randomUUID(), created_at: now, status: 'pending', progress: null, result: null, ...body };
    if (body.client_key && db[table].some(r => r.agent_id === body.agent_id && r.client_key === body.client_key)) {
      return new Response('{}', { status: 409 });
    }
    if (body.command_id && ['work_receipts', 'assignment_usage', 'assignment_costs'].includes(table)
      && db[table].some(r => r.command_id === body.command_id)) {
      return new Response(JSON.stringify({ code: '23505' }), { status: 409 });
    }
    db[table].push(row);
    return new Response(JSON.stringify(ret ? [row] : null), { status: 201 });
  }
  if (method === 'PATCH') {
    const rows = db[table].filter(r => match(r, filters));
    rows.forEach(r => Object.assign(r, body));
    return new Response(JSON.stringify(ret ? rows : null));
  }
};

for (const name of ['agent-commands-create', 'agent-commands-poll', 'agent-report', 'agent-key-issue', 'agent-receipt']) {
  await import(`../supabase/functions/${name}/index.ts?${name}`);
  handlers[name] = globalThis.__last;
}

const call = (name, body, headers = {}) =>
  handlers[name](new Request('http://f.test/' + name, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));
const json = async r => ({ status: r.status, ...(await r.json()) });
const user = { Authorization: 'Bearer user-jwt' };

let tail = Promise.resolve();
function serial(name, fn) {
  test(name, () => {
    const run = tail.then(fn, fn);
    tail = run.then(() => {}, () => {});
    return run;
  });
}

serial('full demo loop: command -> claimed -> ack -> progress -> done, with audit trail', async () => {
  const agentId = randomUUID();
  db.agents.push({ id: agentId, user_id: USER, name: 'Hermes', api_key_hash: null, last_heartbeat_at: null });

  const issued = await json(await call('agent-key-issue', { agentId }, user));
  assert.match(issued.apiKey, /^ahq_[0-9a-f]{48}$/);
  assert.equal(db.agents[0].api_key_hash, await sha256Hex(issued.apiKey));
  const key = { 'x-agent-key': issued.apiKey };

  const created = await json(await call('agent-commands-create', { agentId, command: 'Summarize my inbox', clientKey: 'k1' }, user));
  assert.equal(created.status, 201);
  assert.equal(created.command.status, 'pending');

  // duplicate protection
  const dup = await json(await call('agent-commands-create', { agentId, command: 'Summarize my inbox', clientKey: 'k1' }, user));
  assert.equal(dup.deduplicated, true);
  assert.equal(db.agent_commands.length, 1);

  // bad key
  assert.equal((await call('agent-commands-poll', {}, { 'x-agent-key': 'ahq_' + '0'.repeat(48) })).status, 401);

  const poll = await json(await call('agent-commands-poll', {}, key));
  assert.equal(poll.commands.length, 1);
  assert.equal(poll.commands[0].command, 'Summarize my inbox');
  assert.equal(typeof poll.commands[0].lease_token, 'string');
  assert.equal(db.agent_commands[0].status, 'claimed');
  // The row keeps a hash of the lease token, never the token.
  assert.equal(db.agent_commands[0].lease_token_hash, await sha256Hex(poll.commands[0].lease_token));
  assert.equal('lease_token' in db.agent_commands[0], false);
  assert.equal(JSON.stringify(db.agent_commands[0]).includes(poll.commands[0].lease_token), false);
  // The requesting user gets neither the token nor its hash, even on the replayed create.
  const replayed = await json(await call('agent-commands-create', { agentId, command: 'Summarize my inbox', clientKey: 'k1' }, user));
  assert.equal(replayed.deduplicated, true);
  assert.equal(replayed.command.status, 'claimed');
  assert.equal('lease_token_hash' in replayed.command, false);
  assert.equal('lease_token' in replayed.command, false);
  const again = await json(await call('agent-commands-poll', {}, key));
  assert.equal(again.commands.length, 0);
  assert.equal(again.open.length, 1);
  assert.equal(again.open[0].id, created.command.id);
  assert.equal(again.open[0].lease_token, undefined);
  assert.ok(Array.isArray(again.cancellations));
  assert.equal(db.agents[0].status, 'online');
  assert.ok(db.agents[0].last_heartbeat_at);

  const id = created.command.id;
  const lease = poll.commands[0].lease_token;
  // A report without the execution lease is refused, even with a valid agent key.
  const noLease = await json(await call('agent-report', { commandId: id, kind: 'ack', clientKey: 'r0' }, key));
  assert.equal(noLease.status, 400);
  assert.equal(noLease.error, 'lease_token_required');
  // So is a report with a foreign lease token.
  const wrongLease = await json(await call('agent-report', { commandId: id, kind: 'ack', leaseToken: 'foreign-token', clientKey: 'r0b' }, key));
  assert.equal(wrongLease.status, 409);
  assert.equal(wrongLease.error, 'lease_held');
  assert.equal(db.agent_commands[0].status, 'claimed');

  assert.equal((await call('agent-report', { commandId: id, kind: 'ack', leaseToken: lease, clientKey: 'r1' }, key)).status, 200);
  assert.equal(db.agent_commands[0].status, 'acknowledged');
  await call('agent-report', { commandId: id, kind: 'progress', progress: 50, message: 'Reading', leaseToken: lease, clientKey: 'r2' }, key);
  assert.equal(db.agent_commands[0].status, 'in_progress');
  assert.equal(db.agent_commands[0].progress, 50);

  // duplicate report changes nothing
  const rd = await json(await call('agent-report', { commandId: id, kind: 'progress', progress: 50, leaseToken: lease, clientKey: 'r2' }, key));
  assert.equal(rd.deduplicated, true);
  assert.equal(db.agent_reports.filter(r => r.kind === 'progress').length, 1);

  await call('agent-report', { commandId: id, kind: 'result', message: '12 emails, 2 need you', leaseToken: lease, clientKey: 'r3' }, key);
  assert.equal(db.agent_commands[0].status, 'done');
  assert.equal(db.agent_commands[0].result, '12 emails, 2 need you');

  // closed command rejects further reports: a foreign caller gets the ownership
  // rejection, the lease owner gets the closed rejection. Neither changes state.
  const late = await json(await call('agent-report', { commandId: id, kind: 'progress', clientKey: 'r4' }, key));
  assert.equal(late.status, 400);
  assert.equal(late.error, 'lease_token_required');
  const lateOwned = await json(await call('agent-report', { commandId: id, kind: 'progress', leaseToken: lease, clientKey: 'r4b' }, key));
  assert.equal(lateOwned.status, 409);
  assert.equal(lateOwned.error, 'command_already_closed');
  assert.deepEqual(db.agent_reports.map(r => r.kind).filter(kind => kind !== 'heartbeat'), ['ack', 'progress', 'result']);
  assert.ok(db.agent_reports.some(r => r.kind === 'heartbeat' && r.source === 'platform_observed'));
  const receipt = db.work_receipts.find(item => item.command_id === id);
  assert.equal(receipt.document.provenance.independentlyVerified, false);
  assert.equal(receipt.document.provenance.tamperEvident, false);
  assert.equal(receipt.document.result.text, '12 emails, 2 need you');
  assert.equal(receipt.document.cost.availability, 'unavailable');
  assert.equal(receipt.document.cost.amount, null);
  assert.equal(db.assignment_costs.find(item => item.command_id === id).amount, null);
  const fetched = await json(await call('agent-receipt', { commandId: id }, user));
  assert.equal(fetched.availability, 'recorded');
  assert.equal(fetched.receipt.receiptId, `wr_${id}`);
});

serial('stop signal and failure surface visibly; other users cannot command an agent', async () => {
  const agentId = randomUUID();
  db.agents.push({ id: agentId, user_id: USER, name: 'A2', api_key_hash: null });
  const { apiKey } = await json(await call('agent-key-issue', { agentId }, user));
  const key = { 'x-agent-key': apiKey };
  const c = await json(await call('agent-commands-create', { agentId, command: 'Delete everything' }, user));
  const stopPoll = await json(await call('agent-commands-poll', {}, key));
  await call('agent-report', { commandId: c.command.id, kind: 'stop', message: 'Destructive action needs approval', leaseToken: stopPoll.commands[0].lease_token }, key);
  assert.equal(db.agent_commands.find(x => x.id === c.command.id).status, 'needs_review');

  const c2 = await json(await call('agent-commands-create', { agentId, command: 'Do a thing' }, user));
  const errPoll = await json(await call('agent-commands-poll', {}, key));
  await call('agent-report', { commandId: c2.command.id, kind: 'error', message: 'API down', leaseToken: errPoll.commands[0].lease_token }, key);
  assert.equal(db.agent_commands.find(x => x.id === c2.command.id).status, 'failed');

  const intruder = await json(await call('agent-commands-create', { agentId, command: 'x' }, { Authorization: 'Bearer nope' }));
  assert.equal(intruder.status, 401);
});

serial('keys are revocable and one agent cannot see another agent queue', async () => {
  const agentA = randomUUID();
  const agentB = randomUUID();
  db.agents.push({ id: agentA, user_id: USER, name: 'A', api_key_hash: null });
  db.agents.push({ id: agentB, user_id: USER, name: 'B', api_key_hash: null });
  const keyA = (await json(await call('agent-key-issue', { agentId: agentA }, user))).apiKey;
  const keyB = (await json(await call('agent-key-issue', { agentId: agentB }, user))).apiKey;
  const created = await json(await call('agent-commands-create', { agentId: agentA, command: 'Only A' }, user));
  const seenByB = await json(await call('agent-commands-poll', {}, { 'x-agent-key': keyB }));
  assert.equal(seenByB.commands.length, 0);
  const foreign = await json(await call('agent-report', { commandId: created.command.id, kind: 'ack' }, { 'x-agent-key': keyB }));
  assert.equal(foreign.status, 404);

  const revoked = await json(await call('agent-key-issue', { agentId: agentA, revoke: true }, user));
  assert.equal(revoked.revoked, true);
  assert.equal((await call('agent-commands-poll', {}, { 'x-agent-key': keyA })).status, 401);
  const otherUser = await json(await call('agent-commands-create', { agentId: agentA, command: 'nope' }, { Authorization: 'Bearer user-2' }));
  assert.equal(otherUser.status, 404);
});

serial('expired assignments are not claimed and an unknown submit is not queued again', async () => {
  const agentId = randomUUID();
  db.agents.push({ id: agentId, user_id: USER, name: 'Expiry', api_key_hash: null });
  const { apiKey } = await json(await call('agent-key-issue', { agentId }, user));
  const key = { 'x-agent-key': apiKey };
  const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const created = await json(await call('agent-commands-create', { agentId, command: 'Do it soon', expiresAt: expires }, user));
  assert.equal(created.status, 201);
  const row = db.agent_commands.find(item => item.id === created.command.id);
  row.expires_at = new Date(Date.now() - 1000).toISOString();
  const poll = await json(await call('agent-commands-poll', {}, key));
  assert.equal(poll.commands.some(item => item.id === row.id), false);
  assert.equal(row.status, 'failed');
  assert.equal(row.failure_class, 'expired');

  const open = await json(await call('agent-commands-create', { agentId, command: 'Maybe sent' }, user));
  const openRow = db.agent_commands.find(item => item.id === open.command.id);
  openRow.status = 'claimed';
  openRow.submit_started_at = new Date(Date.now() - 11 * 60 * 1000).toISOString();
  openRow.replay_offered_at = new Date(Date.now() - 60 * 1000).toISOString();
  openRow.lease_expires_at = new Date(Date.now() - 1000).toISOString();
  openRow.external_run_id = null;
  await call('agent-commands-poll', {}, key);
  assert.equal(openRow.status, 'needs_review');
  assert.equal(openRow.failure_class, 'unknown_outcome');
  assert.equal(db.agent_reports.some(item => item.command_id === openRow.id && item.failure_class === 'unknown_outcome' && item.source === 'platform_observed'), true);
});

serial('cancellation can be confirmed after the assignment is closed, and a lease token is required', async () => {
  const agentId = randomUUID();
  db.agents.push({ id: agentId, user_id: USER, name: 'Cancel', api_key_hash: null });
  const { apiKey } = await json(await call('agent-key-issue', { agentId }, user));
  const key = { 'x-agent-key': apiKey };
  const created = await json(await call('agent-commands-create', { agentId, command: 'Stop this' }, user));
  const claimed = await json(await call('agent-commands-poll', {}, key));
  const token = claimed.commands[0].lease_token;
  const row = db.agent_commands.find(item => item.id === created.command.id);
  const wrong = await json(await call('agent-report', { commandId: row.id, kind: 'lease', leaseToken: 'nope', clientKey: 'lease-wrong' }, key));
  assert.equal(wrong.status, 409);
  assert.equal(wrong.error, 'lease_held');
  const renewed = await json(await call('agent-report', { commandId: row.id, kind: 'lease', leaseToken: token, clientKey: 'lease-ok' }, key));
  assert.equal(renewed.status, 200);
  assert.equal(row.lease_token_hash, await sha256Hex(token));
  assert.equal('lease_token' in row, false);
  row.status = 'cancelled';
  row.updated_at = new Date().toISOString();
  // An unconfirmed stop request stays unconfirmed without the execution lease.
  const noLease = await json(await call('agent-report', { commandId: row.id, kind: 'cancel_confirmed', clientKey: 'cancel-0' }, key));
  assert.equal(noLease.status, 400);
  assert.equal(noLease.error, 'lease_token_required');
  const foreignLease = await json(await call('agent-report', { commandId: row.id, kind: 'cancel_confirmed', leaseToken: 'foreign-token', clientKey: 'cancel-0b' }, key));
  assert.equal(foreignLease.status, 409);
  assert.equal(foreignLease.error, 'lease_held');
  assert.equal(row.cancel_confirmed_at ?? null, null);
  const early = await json(await call('agent-report', { commandId: row.id, kind: 'cancel_confirmed', leaseToken: token, clientKey: 'cancel-1' }, key));
  assert.equal(early.status, 200);
  assert.equal(row.status, 'cancelled');
  assert.ok(row.cancel_confirmed_at);
  // After confirmation, new reports are rejected: foreign caller hits the
  // ownership gate, the lease owner hits the closed gate.
  const again = await json(await call('agent-report', { commandId: row.id, kind: 'progress', clientKey: 'late' }, key));
  assert.equal(again.status, 400);
  const againOwned = await json(await call('agent-report', { commandId: row.id, kind: 'progress', leaseToken: token, clientKey: 'late-2' }, key));
  assert.equal(againOwned.status, 409);
  assert.equal(againOwned.error, 'command_already_closed');
});

serial('expired lease rejects reports, the owner recovers by renewal, and cancel confirmation survives expiry', async () => {
  const agentId = randomUUID();
  db.agents.push({ id: agentId, user_id: USER, name: 'Recovery', api_key_hash: null });
  const { apiKey } = await json(await call('agent-key-issue', { agentId }, user));
  const key = { 'x-agent-key': apiKey };
  const created = await json(await call('agent-commands-create', { agentId, command: 'Run then stop' }, user));
  const claimed = await json(await call('agent-commands-poll', {}, key));
  const token = claimed.commands[0].lease_token;
  const row = db.agent_commands.find(item => item.id === created.command.id);

  // Expired lease: the owner holding the right token is still rejected.
  row.lease_expires_at = new Date(Date.now() - 60 * 1000).toISOString();
  const stale = await json(await call('agent-report', { commandId: row.id, kind: 'progress', leaseToken: token, clientKey: 'rec-1' }, key));
  assert.equal(stale.status, 409);
  assert.equal(stale.error, 'lease_expired');
  assert.equal(row.status, 'claimed');
  assert.equal(db.agent_reports.some(item => item.client_key === 'rec-1'), false);

  // Recovery: a hash-matching lease report renews the expired lease, then the
  // owner can report again. No new claim, no token change.
  const renewed = await json(await call('agent-report', { commandId: row.id, kind: 'lease', leaseToken: token, clientKey: 'rec-2' }, key));
  assert.equal(renewed.status, 200);
  assert.equal(row.lease_token_hash, await sha256Hex(token));
  assert.ok(Date.parse(row.lease_expires_at) > Date.now());
  const recovered = await json(await call('agent-report', { commandId: row.id, kind: 'progress', leaseToken: token, clientKey: 'rec-3', progress: 40 }, key));
  assert.equal(recovered.status, 200);
  assert.equal(row.progress, 40);

  // Cancel confirmation after expiry: the user stops the command, the lease
  // expires before the connector notices, and the owner's confirmation still
  // lands. Stale-owner protection is the hash match, not the clock.
  row.lease_expires_at = new Date(Date.now() - 60 * 1000).toISOString();
  row.status = 'cancelled';
  row.updated_at = new Date().toISOString();
  const confirmed = await json(await call('agent-report', { commandId: row.id, kind: 'cancel_confirmed', leaseToken: token, clientKey: 'rec-4' }, key));
  assert.equal(confirmed.status, 200);
  assert.ok(row.cancel_confirmed_at);
  // Terminal overwrite: the row is closed and the lease is expired, so every
  // further report is rejected (the ownership gate answers first here) and the
  // confirmed terminal state cannot change. The demo-loop scenario covers the
  // command_already_closed answer for an owner whose lease is still valid.
  const lateExpired = await json(await call('agent-report', { commandId: row.id, kind: 'result', leaseToken: token, clientKey: 'rec-5' }, key));
  assert.equal(lateExpired.status, 409);
  assert.equal(lateExpired.error, 'lease_expired');
  const lateNoToken = await json(await call('agent-report', { commandId: row.id, kind: 'result', clientKey: 'rec-6' }, key));
  assert.equal(lateNoToken.status, 400);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.result ?? null, null);
  assert.ok(row.cancel_confirmed_at);
});

serial('two polls cannot both claim one pending assignment', async () => {
  const agentId = randomUUID();
  db.agents.push({ id: agentId, user_id: USER, name: 'Race', api_key_hash: null });
  const { apiKey } = await json(await call('agent-key-issue', { agentId }, user));
  const key = { 'x-agent-key': apiKey };
  await call('agent-commands-create', { agentId, command: 'Once' }, user);
  const [first, second] = await Promise.all([
    json(await call('agent-commands-poll', {}, key)),
    json(await call('agent-commands-poll', {}, key)),
  ]);
  const claimed = first.commands.length + second.commands.length;
  assert.equal(claimed, 1);
});

serial('a repeated result client key does not create a second receipt', async () => {
  const agentId = randomUUID();
  db.agents.push({ id: agentId, user_id: USER, name: 'Receipt', api_key_hash: null });
  const { apiKey } = await json(await call('agent-key-issue', { agentId }, user));
  const key = { 'x-agent-key': apiKey };
  const created = await json(await call('agent-commands-create', { agentId, command: 'Write the note' }, user));
  const receiptPoll = await json(await call('agent-commands-poll', {}, key));
  const receiptLease = receiptPoll.commands[0].lease_token;
  // A foreign key-holder cannot mint a receipt by replaying a known client key.
  const forged = await json(await call('agent-report', { commandId: created.command.id, kind: 'result', message: 'forged', clientKey: 'forged-key' }, key));
  assert.equal(forged.status, 400);
  assert.equal(db.work_receipts.filter(item => item.command_id === created.command.id).length, 0);
  await call('agent-report', { commandId: created.command.id, kind: 'result', message: 'Note written', leaseToken: receiptLease, clientKey: 'same-result' }, key);
  const duplicate = await json(await call('agent-report', { commandId: created.command.id, kind: 'result', message: 'Note written', leaseToken: receiptLease, clientKey: 'same-result' }, key));
  assert.equal(duplicate.deduplicated, true);
  assert.equal(db.work_receipts.filter(item => item.command_id === created.command.id).length, 1);
  assert.equal(duplicate.receipt.result.text, 'Note written');
});

serial('two-owner isolation: a different owner cannot command your agent', async () => {
  const agentId = randomUUID();
  db.agents.push({ id: agentId, user_id: USER, name: 'Mine', api_key_hash: null });
  const before = db.agent_commands.length;
  const user2 = { Authorization: 'Bearer user2-jwt' };

  // user-2 is signed in but does not own the agent: create must refuse.
  const intruder = await json(await call('agent-commands-create', { agentId, command: 'Run this' }, user2));
  assert.equal(intruder.status, 404);
  assert.equal(db.agent_commands.length, before);

  // user-2 also cannot issue a key for it.
  const keyAttempt = await json(await call('agent-key-issue', { agentId }, user2));
  assert.equal(keyAttempt.status, 404);

  // Positive control: user-2 commands their own agent end to end.
  const ownAgent = randomUUID();
  db.agents.push({ id: ownAgent, user_id: USER2, name: 'Theirs', api_key_hash: null });
  const issued = await json(await call('agent-key-issue', { agentId: ownAgent }, user2));
  assert.match(issued.apiKey, /^ahq_[0-9a-f]{48}$/);
  const created = await json(await call('agent-commands-create', { agentId: ownAgent, command: 'Own job' }, user2));
  assert.equal(created.status, 201);
  const poll = await json(await call('agent-commands-poll', {}, { 'x-agent-key': issued.apiKey }));
  assert.equal(poll.commands.length, 1);
  assert.equal(poll.commands[0].command, 'Own job');
});
