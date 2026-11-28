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
    const [op, ...rest] = expr.split('.'); const val = rest.join('.');
    if (op === 'eq') {
      let v = val;
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      return String(row[col]) === v;
    }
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
  assert.equal((await call('agent-report', { commandId: id, kind: 'ack', clientKey: 'r1' }, key)).status, 200);
  assert.equal(db.agent_commands[0].status, 'acknowledged');
  await call('agent-report', { commandId: id, kind: 'progress', progress: 50, message: 'Reading', clientKey: 'r2' }, key);
  assert.equal(db.agent_commands[0].status, 'in_progress');
  assert.equal(db.agent_commands[0].progress, 50);

  // duplicate report changes nothing
  const rd = await json(await call('agent-report', { commandId: id, kind: 'progress', progress: 50, clientKey: 'r2' }, key));
  assert.equal(rd.deduplicated, true);
  assert.equal(db.agent_reports.filter(r => r.kind === 'progress').length, 1);

  await call('agent-report', { commandId: id, kind: 'result', message: '12 emails, 2 need you', clientKey: 'r3' }, key);
  assert.equal(db.agent_commands[0].status, 'done');
  assert.equal(db.agent_commands[0].result, '12 emails, 2 need you');

  // closed command rejects further reports
  const late = await json(await call('agent-report', { commandId: id, kind: 'progress', clientKey: 'r4' }, key));
  assert.equal(late.status, 409);
  assert.equal(late.error, 'command_already_closed');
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
  await call('agent-commands-poll', {}, key);
  await call('agent-report', { commandId: c.command.id, kind: 'stop', message: 'Destructive action needs approval' }, key);
  assert.equal(db.agent_commands.find(x => x.id === c.command.id).status, 'needs_review');

  const c2 = await json(await call('agent-commands-create', { agentId, command: 'Do a thing' }, user));
  await call('agent-commands-poll', {}, key);
  await call('agent-report', { commandId: c2.command.id, kind: 'error', message: 'API down' }, key);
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
  const early = await json(await call('agent-report', { commandId: row.id, kind: 'cancel_confirmed', clientKey: 'cancel-1' }, key));
  assert.equal(early.status, 200);
  assert.equal(row.status, 'cancelled');
  assert.ok(row.cancel_confirmed_at);
  const again = await json(await call('agent-report', { commandId: row.id, kind: 'progress', clientKey: 'late' }, key));
  assert.equal(again.status, 409);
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
  await call('agent-commands-poll', {}, key);
  await call('agent-report', { commandId: created.command.id, kind: 'result', message: 'Note written', clientKey: 'same-result' }, key);
  const duplicate = await json(await call('agent-report', { commandId: created.command.id, kind: 'result', message: 'Note written', clientKey: 'same-result' }, key));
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
