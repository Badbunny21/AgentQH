// Runs the real connector process (connectors/hermes/run.ts) against the staging
// project, in development-emulator mode.
//
//   tests/staging/run.sh emulator
//
// What this proves: the connector's polling loop, claim, lease renewal, reports
// and receipt generation work over HTTPS against the deployed functions, and a
// connector that is stopped and started again does not submit an assignment twice.
//
// What it does not prove: anything about Hermes. No agent runtime runs. The
// emulator invents a fixed sentence. This check exists to confirm that such a
// result is labeled as emulator output everywhere it is stored, so it can never
// be presented as agent work.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { anonKey, asUser, check, createSyntheticUser, fn, http, registerAgent, run, sleep, url } from './lib.mjs';

const LABEL = 'Synthetic staging check for the connector in emulator mode.';

function startConnector(agentKey, statePath) {
  const child = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', 'connectors/hermes/run.ts'], {
    env: {
      PATH: process.env.PATH ?? '',
      AGENT_HQ_URL: `${url}/functions/v1`,
      AGENT_HQ_ANON_KEY: anonKey,
      AGENT_KEY: agentKey,
      CONNECTOR_STATE: statePath,
      // Explicitly empty: this run must not reach any agent runtime.
      AGENTHQ_RUNTIME_MODE: 'emulator',
      HERMES_BASE_URL: '',
      HERMES_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lines = [];
  const collect = chunk => { for (const line of String(chunk).split('\n')) if (line.trim()) lines.push(line.trim()); };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const exited = new Promise(resolve => child.on('exit', resolve));
  return {
    lines,
    async stop() {
      child.kill('SIGINT');
      await Promise.race([exited, sleep(5000)]);
      if (child.exitCode === null) child.kill('SIGKILL');
    },
  };
}

async function waitForStatus(user, commandId, wanted, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const row = await http('GET', `/rest/v1/agent_commands?id=eq.${commandId}&select=status,runtime,external_run_id,result,failure_class,submit_started_at`, { headers: asUser(user.jwt) });
    last = row.data?.[0] ?? null;
    if (last && wanted.includes(last.status)) return last;
    await sleep(1500);
  }
  return last;
}

/**
 * Waits until the connector has finished the tick that submitted this assignment
 * and written the run id to its state file. Stopping it earlier would test a
 * different case: a crash in the middle of a tick, which AgentHQ recovers only
 * after the five-minute lease expires.
 */
async function waitForSavedRun(statePath, commandId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(statePath)) {
      try {
        const flight = JSON.parse(readFileSync(statePath, 'utf8')).inFlight?.[commandId];
        if (flight?.runId) return flight.runId;
      } catch { /* the file is being written */ }
    }
    await sleep(100);
  }
  return null;
}

await run(async () => {
  const user = await createSyntheticUser('emu');
  const { agentId, agentKey } = await registerAgent(user, 'Synthetic emulator agent', LABEL);
  const stateDir = mkdtempSync(join(tmpdir(), 'agenthq-connector-'));
  const statePath = join(stateDir, 'state.json');

  try {
    // ── One assignment, start to receipt ───────────────────────────────────
    const created = await http('POST', fn('agent-commands-create'), {
      headers: asUser(user.jwt),
      body: { agentId, command: `${LABEL} Reply with the word ready.` },
    });
    const commandId = created.data?.command?.id;
    check('assignment created through the hosted function', created.status === 201 && Boolean(commandId), `HTTP ${created.status}`);

    const connector = startConnector(agentKey, statePath);
    const done = await waitForStatus(user, commandId, ['done', 'failed', 'needs_review'], 60_000);
    await connector.stop();

    check('connector announced emulator mode at startup', connector.lines.some(line => line.includes('Connector mode: development emulator (explicit AGENTHQ_RUNTIME_MODE=emulator). Results are not from a live Hermes agent.')));
    check('assignment reached done through the connector', done?.status === 'done', `status ${done?.status}`);
    check('assignment row records the emulator as its runtime', done?.runtime === 'development-emulator', `runtime ${done?.runtime}`);
    check('external run id is an emulator id, not a Hermes run id', typeof done?.external_run_id === 'string' && done.external_run_id.startsWith('emulator:'), String(done?.external_run_id));
    check('stored result text starts with "Development emulator"', typeof done?.result === 'string' && done.result.startsWith('Development emulator'), String(done?.result).slice(0, 60));

    const agentRow = await http('GET', `/rest/v1/agents?id=eq.${agentId}&select=last_heartbeat_at`, { headers: asUser(user.jwt) });
    const heartbeatAge = Date.now() - Date.parse(agentRow.data?.[0]?.last_heartbeat_at ?? '');
    check('connector polls recorded an authenticated heartbeat', heartbeatAge >= 0 && heartbeatAge < 120_000, `age ${Math.round(heartbeatAge / 1000)}s`);

    const receiptResponse = await http('POST', fn('agent-receipt'), { headers: asUser(user.jwt), body: { commandId } });
    const receipt = receiptResponse.data?.receipt ?? {};
    check('a receipt was stored for the completed assignment', receiptResponse.data?.availability === 'recorded', `HTTP ${receiptResponse.status}`);
    check('receipt: runtime.emulator is true', receipt.runtime?.emulator === true && receipt.runtime?.id === 'development-emulator');
    check('receipt: classification is development_emulator, not runtime_reported', receipt.provenance?.classification === 'development_emulator', String(receipt.provenance?.classification));
    check('receipt: note says no agent runtime ran', typeof receipt.provenance?.note === 'string' && receipt.provenance.note.includes('No agent runtime ran this assignment'));
    check('receipt: readable text carries the emulator label', typeof receipt.text === 'string' && receipt.text.includes('(development emulator, not a live agent)') && receipt.text.includes('Evidence: development emulator.'));
    check('receipt: does not claim verification or tamper evidence', receipt.provenance?.independentlyVerified === false && receipt.provenance?.tamperEvident === false);
    check('receipt: usage and cost are unavailable, not zero', receipt.usage?.availability === 'unavailable' && receipt.cost?.availability === 'unavailable' && receipt.cost?.amount === null);
    const eventTypes = (receipt.events ?? []).map(event => event.eventType);
    check('receipt: events include ack, progress and result in sequence', eventTypes[0] === 'lease' || eventTypes[0] === 'ack' ? eventTypes.includes('ack') && eventTypes.includes('progress') && eventTypes.at(-1) === 'result' : false, eventTypes.join(','));
    const sequences = (receipt.events ?? []).map(event => event.sequence);
    check('receipt: event sequence numbers are strictly increasing', sequences.length > 0 && sequences.every((value, index) => index === 0 || value > sequences[index - 1]), sequences.join(','));

    console.log('\n--- stored receipt text (emulator, synthetic user) ---');
    console.log(receipt.text ?? '(none)');
    console.log('--- end ---\n');

    // ── Connector stopped after submit, then started again ─────────────────
    // The emulator keeps runs in memory, so a restarted connector cannot read the
    // run it submitted. The safe outcome is needs_review. It must not submit again
    // and must not report a result it does not have.
    const second = await http('POST', fn('agent-commands-create'), {
      headers: asUser(user.jwt),
      body: { agentId, command: `${LABEL} Restart case.` },
    });
    const secondId = second.data?.command?.id;
    const first = startConnector(agentKey, statePath);
    const savedRunId = await waitForSavedRun(statePath, secondId, 45_000);
    await first.stop();
    const submitted = await waitForStatus(user, secondId, ['in_progress', 'done', 'failed', 'needs_review'], 5000);
    check('restart: connector was stopped after it submitted and before any result', submitted?.status === 'in_progress' && Boolean(savedRunId) && submitted?.external_run_id === savedRunId, `status ${submitted?.status}`);

    const restarted = startConnector(agentKey, statePath);
    const settled = await waitForStatus(user, secondId, ['done', 'failed', 'needs_review'], 45_000);
    await restarted.stop();
    check('restart: the assignment went to needs_review with unknown_outcome', settled?.status === 'needs_review' && settled?.failure_class === 'unknown_outcome', `status ${settled?.status}, class ${settled?.failure_class}`);
    check('restart: the run id recorded before the restart was kept', settled?.external_run_id === submitted?.external_run_id);
    const secondEvents = await http('GET', `/rest/v1/agent_reports?command_id=eq.${secondId}&select=kind,step,message&order=sequence.asc`, { headers: asUser(user.jwt) });
    const submits = (secondEvents.data ?? []).filter(event => event.step?.phase === 'submitted').length;
    const intents = (secondEvents.data ?? []).filter(event => event.step?.phase === 'submit_intent').length;
    check('restart: exactly one submit was recorded', submits === 1 && intents === 1, `submit_intent ${intents}, submitted ${submits}`);
    check('restart: no result was recorded for the lost run', !(secondEvents.data ?? []).some(event => event.kind === 'result'));
    const secondReceipt = await http('POST', fn('agent-receipt'), { headers: asUser(user.jwt), body: { commandId: secondId } });
    check('restart: no receipt exists for the assignment that needs review', secondReceipt.data?.receipt === null && secondReceipt.data?.availability === 'unavailable');

    // ── Revoked key ────────────────────────────────────────────────────────
    await http('POST', fn('agent-key-issue'), { headers: asUser(user.jwt), body: { agentId, revoke: true } });
    const third = await http('POST', fn('agent-commands-create'), { headers: asUser(user.jwt), body: { agentId, command: `${LABEL} Revoked key case.` } });
    const thirdId = third.data?.command?.id;
    const revoked = startConnector(agentKey, statePath);
    await sleep(9000);
    await revoked.stop();
    const untouched = await waitForStatus(user, thirdId, ['pending'], 3000);
    check('revoked key: the connector reports invalid_agent_key', revoked.lines.some(line => line.includes('invalid_agent_key')), revoked.lines.at(-1) ?? 'no output');
    check('revoked key: the assignment was not claimed', untouched?.status === 'pending', `status ${untouched?.status}`);
  } finally {
    rmSync(stateDir, { recursive: true, force: true });
  }
});
