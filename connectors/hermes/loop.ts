import { RuntimeRequestError, type AgentRuntime, type RuntimeUsage } from './runtime.ts';

export interface HqCommand {
  id: string;
  command: string;
  created_at?: string;
  status?: string;
  lease_token?: string;
  external_run_id?: string | null;
  submit_started_at?: string | null;
}

export interface HqPoll {
  commands: HqCommand[];
  open: HqCommand[];
  resumed?: HqCommand[];
  replay?: HqCommand[];
  cancellations: { id: string; external_run_id?: string | null }[];
}

export interface ReportInput {
  commandId?: string;
  kind: 'ack' | 'progress' | 'result' | 'error' | 'stop' | 'heartbeat' | 'lease' | 'cancel_confirmed';
  message?: string;
  clientKey: string;
  step?: unknown;
  source?: 'runtime_reported' | 'connector_observed';
  failureClass?: 'retryable' | 'terminal' | 'unknown_outcome' | 'auth' | 'cancelled';
  leaseToken?: string;
}

export interface HqClient {
  poll(): Promise<HqPoll>;
  report(input: ReportInput): Promise<{ ok: boolean; deduplicated?: boolean; error?: string }>;
}

export interface PendingDelivery {
  kind: 'result' | 'error' | 'stop' | 'cancel_confirmed';
  clientKey: string;
  message: string;
  source: 'runtime_reported' | 'connector_observed';
  failureClass?: ReportInput['failureClass'];
  step: unknown;
  attempts: number;
  lastError: string | null;
}

export interface Flight {
  runId: string | null;
  leaseToken: string | null;
  failures: number;
  stopRequested: boolean;
  submitStarted: boolean;
  submitReplays: number;
  pendingDelivery: PendingDelivery | null;
}

export interface TickNote {
  commandId: string;
  event: string;
  detail: string;
}

const READ_FAILURES_BEFORE_STOP = 4;
const SUBMIT_REPLAYS = 1;

export function emptyFlight(leaseToken?: string | null): Flight {
  return {
    runId: null,
    leaseToken: leaseToken ?? null,
    failures: 0,
    stopRequested: false,
    submitStarted: false,
    submitReplays: 0,
    pendingDelivery: null,
  };
}

const DELIVERY_REVIEW_AFTER = 5;
const LOST_LEASE = new Set(['lease_held', 'lease_expired', 'lease_required', 'lease_token_required']);

function stageDelivery(flight: Flight, pending: Omit<PendingDelivery, 'attempts' | 'lastError'>): void {
  if (flight.pendingDelivery) return;
  flight.pendingDelivery = { ...pending, attempts: 0, lastError: null };
}

async function flushPending(
  hq: HqClient,
  flights: Record<string, Flight>,
  notes: TickNote[],
  commandId: string,
  flight: Flight,
): Promise<boolean> {
  const pending = flight.pendingDelivery;
  if (!pending) return false;
  let reported: { ok: boolean; deduplicated?: boolean; error?: string };
  try {
    reported = await hq.report({
      commandId,
      kind: pending.kind,
      clientKey: pending.clientKey,
      leaseToken: flight.leaseToken ?? undefined,
      message: pending.message,
      source: pending.source,
      failureClass: pending.failureClass,
      step: pending.step,
    });
  } catch (err) {
    pending.attempts += 1;
    pending.lastError = err instanceof Error ? err.message : 'delivery failed';
    const review = pending.attempts >= DELIVERY_REVIEW_AFTER;
    notes.push({
      commandId,
      event: review ? 'delivery_needs_review' : 'delivery_retry',
      detail: review
        ? `Agent HQ has not acknowledged this ${pending.kind} after ${pending.attempts} attempts (${pending.lastError}). The runtime was not run again. The result is still stored locally for review.`
        : `Agent HQ did not acknowledge this ${pending.kind} (${pending.lastError}). The runtime was not run again.`,
    });
    return true;
  }
  if (!reported.ok) {
    pending.attempts += 1;
    pending.lastError = reported.error ?? 'rejected';
    const lost = LOST_LEASE.has(pending.lastError);
    notes.push({
      commandId,
      event: lost || pending.attempts >= DELIVERY_REVIEW_AFTER ? 'delivery_needs_review' : 'result_not_accepted',
      detail: lost
        ? `Lost lease (${pending.lastError}). The completed ${pending.kind} is still stored locally and the runtime was not run again.`
        : `Agent HQ rejected this ${pending.kind} (${pending.lastError}). The in-flight record was kept and the runtime was not run again.`,
    });
    return true;
  }
  delete flights[commandId];
  const event = pending.kind === 'stop' ? 'runtime_cancelled' : pending.kind;
  const detail = pending.kind === 'result'
    ? (reported.deduplicated ? 'Agent HQ already accepted this result.' : 'Agent HQ accepted the result.')
    : pending.kind === 'cancel_confirmed'
      ? 'The runtime status is cancelled. Agent HQ accepted the confirmation. The stop response itself was not treated as confirmation.'
      : pending.kind === 'stop'
        ? 'Runtime reported cancellation before Agent HQ recorded a user cancellation. Agent HQ accepted the report. The assignment needs review.'
        : pending.message;
  notes.push({ commandId, event, detail });
  return true;
}

function ackMessage(runtime: AgentRuntime): string {
  return runtime.id === 'development-emulator'
    ? 'Development emulator accepted the assignment. This is not a live Hermes agent.'
    : 'Connector submitted the assignment to Hermes.';
}

function stepFor(runtime: AgentRuntime, runId: string | null, usage?: RuntimeUsage, phase?: string): Record<string, unknown> {
  const measured = usage?.availability === 'measured';
  return {
    phase: phase ?? null,
    runtime: runtime.id,
    runId,
    usage: measured ? {
      inputTokens: usage?.inputTokens ?? null,
      outputTokens: usage?.outputTokens ?? null,
      totalTokens: usage?.totalTokens ?? null,
      cacheReadTokens: usage?.cacheReadTokens ?? null,
      cacheWriteTokens: usage?.cacheWriteTokens ?? null,
      provider: usage?.provider ?? null,
      model: usage?.model ?? null,
    } : null,
    usageRecord: usage ?? null,
    cost: null,
    costRecord: null,
    note: runtime.id === 'development-emulator'
      ? 'Development emulator. Not a live agent result.'
      : 'Token counts are runtime-reported. Agent HQ has not priced them.',
  };
}

export async function tick(args: {
  hq: HqClient;
  runtime: AgentRuntime;
  inFlight: Record<string, Flight>;
  now?: number;
}): Promise<{ inFlight: Record<string, Flight>; notes: TickNote[] }> {
  const next: Record<string, Flight> = {};
  for (const [id, flight] of Object.entries(args.inFlight)) next[id] = { ...flight };
  const notes: TickNote[] = [];
  const poll = await args.hq.poll();
  const now = args.now ?? Date.now();
  await args.hq.report({
    kind: 'heartbeat',
    clientKey: `heartbeat:connector:${Math.floor(now / 60000)}`,
    message: 'Connector heartbeat.',
    source: 'connector_observed',
  });

  const handled = new Set<string>();
  for (const cancellation of poll.cancellations ?? []) {
    await requestStop(args, next, notes, cancellation.id, cancellation.external_run_id ?? null);
    handled.add(cancellation.id);
  }

  for (const command of poll.commands ?? []) {
    adopt(next, command, command.lease_token);
    await advance(args, next, notes, command);
    handled.add(command.id);
  }
  for (const command of poll.replay ?? []) {
    if (handled.has(command.id)) continue;
    const flight = adopt(next, command, command.lease_token);
    flight.submitStarted = true;
    await advance(args, next, notes, command);
    handled.add(command.id);
  }
  for (const command of poll.resumed ?? []) {
    if (handled.has(command.id)) continue;
    const flight = adopt(next, command, command.lease_token);
    if (command.external_run_id) flight.runId = flight.runId ?? command.external_run_id;
    flight.submitStarted = true;
    await advance(args, next, notes, command);
    handled.add(command.id);
  }
  for (const command of poll.open ?? []) {
    if (handled.has(command.id) || !next[command.id]) continue;
    if (command.external_run_id && !next[command.id].runId) next[command.id].runId = command.external_run_id;
    await advance(args, next, notes, command);
  }

  return { inFlight: next, notes };
}

function adopt(flights: Record<string, Flight>, command: HqCommand, leaseToken?: string | null): Flight {
  const flight = flights[command.id] ?? emptyFlight(leaseToken);
  if (leaseToken) flight.leaseToken = leaseToken;
  flights[command.id] = flight;
  return flight;
}

async function requestStop(
  args: { hq: HqClient; runtime: AgentRuntime },
  flights: Record<string, Flight>,
  notes: TickNote[],
  commandId: string,
  externalRunId: string | null,
) {
  const flight = flights[commandId] ?? emptyFlight();
  if (!flight.runId && externalRunId) flight.runId = externalRunId;
  flights[commandId] = flight;
  if (!flight.stopRequested) {
    if (flight.runId && args.runtime.supportsCancellation) {
      try {
        await args.runtime.stop(flight.runId);
        flight.stopRequested = true;
        notes.push({
          commandId,
          event: 'stop_requested',
          detail: 'Stop was requested. The runtime has not confirmed it.',
        });
      } catch (err) {
        notes.push({ commandId, event: 'stop_failed', detail: err instanceof Error ? err.message : 'Stop request failed.' });
        return;
      }
    } else {
      flight.stopRequested = true;
      notes.push({
        commandId,
        event: 'stop_untracked',
        detail: 'Assignment is cancelled in Agent HQ. This connector has no runtime id to stop.',
      });
      return;
    }
  }
  if (flight.pendingDelivery) {
    await flushPending(args.hq, flights, notes, commandId, flight);
    return;
  }
  if (!flight.runId) return;
  try {
    const event = await args.runtime.read(flight.runId);
    if (event.type !== 'cancelled') {
      notes.push({ commandId, event: 'awaiting_confirmation', detail: event.type === 'still_running' ? event.message : 'Cancellation is not confirmed.' });
      return;
    }
    stageDelivery(flight, {
      kind: 'cancel_confirmed',
      clientKey: `cancel-confirmed:${commandId}`,
      message: event.message,
      source: 'runtime_reported',
      failureClass: 'cancelled',
      step: { ...stepFor(args.runtime, flight.runId), runtimeStatus: 'cancelled' },
    });
    await flushPending(args.hq, flights, notes, commandId, flight);
  } catch (err) {
    notes.push({ commandId, event: 'awaiting_confirmation', detail: err instanceof Error ? err.message : 'Cancellation is not confirmed.' });
  }
}

async function advance(
  args: { hq: HqClient; runtime: AgentRuntime; now?: number },
  flights: Record<string, Flight>,
  notes: TickNote[],
  command: HqCommand,
) {
  const flight = flights[command.id] ?? emptyFlight();
  flights[command.id] = flight;
  if (flight.pendingDelivery) {
    if (!(await renewLease(args.hq, flights, notes, command.id, flight))) return;
    if (flights[command.id]) await flushPending(args.hq, flights, notes, command.id, flights[command.id]);
    return;
  }
  if (flight.stopRequested) return;
  if (!(await renewLease(args.hq, flights, notes, command.id, flight))) return;

  const ack = await args.hq.report({
    commandId: command.id,
    kind: 'ack',
    clientKey: `ack:${command.id}`,
    leaseToken: flight.leaseToken,
    message: ackMessage(args.runtime),
    source: 'connector_observed',
  });
  if (ack.error === 'command_already_closed') {
    delete flights[command.id];
    notes.push({ commandId: command.id, event: 'closed', detail: 'Agent HQ rejected a report because the assignment is already closed.' });
    return;
  }

  if (!flight.runId) {
    if (flight.submitStarted && !args.runtime.idempotentSubmit) {
      await reportUnknown(args, flights, notes, command.id, flight, 'A previous submit has no recorded run id. It was not submitted again.');
      return;
    }
    if (!flight.submitStarted) {
      await args.hq.report({
        commandId: command.id,
        kind: 'progress',
        clientKey: `submit-intent:${command.id}`,
        leaseToken: flight.leaseToken,
        message: 'Connector is submitting the assignment.',
        source: 'connector_observed',
        step: stepFor(args.runtime, null, undefined, 'submit_intent'),
      });
      flight.submitStarted = true;
    }
    try {
      const submitted = await args.runtime.submit({ commandId: command.id, command: command.command });
      flight.runId = submitted.runId;
      flight.failures = 0;
      await args.hq.report({
        commandId: command.id,
        kind: 'progress',
        clientKey: `submitted:${command.id}`,
        leaseToken: flight.leaseToken,
        message: 'Runtime accepted the assignment.',
        source: 'connector_observed',
        step: stepFor(args.runtime, flight.runId, undefined, 'submitted'),
      });
    } catch (err) {
      await onSubmitError(args, flights, notes, command.id, flight, err);
      return;
    }
  }

  let event;
  try {
    event = await args.runtime.read(flight.runId);
  } catch (err) {
    await onReadError(args, flights, notes, command.id, flight, err);
    return;
  }

  if (event.type === 'still_running') {
    const bucket = Math.floor((args.now ?? Date.now()) / 30000);
    await args.hq.report({
      commandId: command.id,
      kind: 'progress',
      clientKey: `progress:${command.id}:${bucket}`,
      leaseToken: flight.leaseToken,
      message: event.message,
      source: 'connector_observed',
      step: stepFor(args.runtime, flight.runId),
    });
    notes.push({ commandId: command.id, event: 'running', detail: event.message });
    return;
  }

  if (event.type === 'result') {
    stageDelivery(flight, {
      kind: 'result',
      clientKey: `result:${command.id}`,
      message: event.message,
      source: 'runtime_reported',
      step: stepFor(args.runtime, flight.runId, event.usage, 'result'),
    });
    await flushPending(args.hq, flights, notes, command.id, flight);
    return;
  }

  if (event.type === 'cancelled') {
    stageDelivery(flight, {
      kind: 'stop',
      clientKey: `stop:${command.id}`,
      message: event.message,
      source: 'runtime_reported',
      step: { ...stepFor(args.runtime, flight.runId), runtimeStatus: 'cancelled' },
    });
    await flushPending(args.hq, flights, notes, command.id, flight);
    return;
  }

  if (event.type === 'unknown') {
    await reportUnknown(args, flights, notes, command.id, flight, event.message);
    return;
  }

  stageDelivery(flight, {
    kind: 'error',
    clientKey: `error:${command.id}`,
    message: event.message,
    source: 'runtime_reported',
    failureClass: event.failureClass,
    step: stepFor(args.runtime, flight.runId),
  });
  await flushPending(args.hq, flights, notes, command.id, flight);
}

async function renewLease(
  hq: HqClient,
  flights: Record<string, Flight>,
  notes: TickNote[],
  commandId: string,
  flight: Flight,
): Promise<boolean> {
  if (!flight.leaseToken) return true;
  let renewed: { ok: boolean; error?: string };
  try {
    renewed = await hq.report({
      commandId,
      kind: 'lease',
      clientKey: `lease:${commandId}:${Math.floor(Date.now() / 30000)}`,
      leaseToken: flight.leaseToken,
      source: 'connector_observed',
      message: 'Lease renewed.',
    });
  } catch (err) {
    if (flight.pendingDelivery) {
      notes.push({
        commandId,
        event: 'delivery_retry',
        detail: `Lease renewal did not reach Agent HQ (${err instanceof Error ? err.message : 'network error'}). The stored result was not executed again.`,
      });
      return false;
    }
    throw err;
  }
  if (renewed.ok || renewed.error === 'invalid_kind') return true;
  if (renewed.error === 'lease_held' || renewed.error === 'lease_expired' || renewed.error === 'lease_required') {
    if (flight.pendingDelivery) {
      notes.push({
        commandId,
        event: 'delivery_needs_review',
        detail: `Lost lease (${renewed.error}) with a completed result still stored locally. The runtime was not run again.`,
      });
      return false;
    }
    delete flights[commandId];
    notes.push({ commandId, event: 'lost_lease', detail: 'Another connector holds the lease. This one stopped.' });
    return false;
  }
  return true;
}

async function onSubmitError(
  args: { hq: HqClient; runtime: AgentRuntime },
  flights: Record<string, Flight>,
  notes: TickNote[],
  commandId: string,
  flight: Flight,
  err: unknown,
) {
  const retryable = err instanceof RuntimeRequestError ? err.retryable : true;
  const message = err instanceof Error ? err.message : 'Runtime request failed';
  if (retryable && args.runtime.idempotentSubmit && flight.submitReplays < SUBMIT_REPLAYS) {
    flight.submitReplays += 1;
    notes.push({ commandId, event: 'retry', detail: `${message} The same idempotency key will be repeated once.` });
    return;
  }
  if (retryable) {
    await reportUnknown(args, flights, notes, commandId, flight, `${message} The assignment was not submitted again.`);
    return;
  }
  const failureClass = err instanceof RuntimeRequestError && (err.status === 401 || err.status === 403) ? 'auth' : 'terminal';
  stageDelivery(flight, {
    kind: 'error',
    clientKey: `error:${commandId}`,
    message,
    source: 'connector_observed',
    failureClass,
    step: stepFor(args.runtime, flight.runId),
  });
  await flushPending(args.hq, flights, notes, commandId, flight);
}

async function onReadError(
  args: { hq: HqClient; runtime: AgentRuntime },
  flights: Record<string, Flight>,
  notes: TickNote[],
  commandId: string,
  flight: Flight,
  err: unknown,
) {
  const retryable = err instanceof RuntimeRequestError ? err.retryable : true;
  const message = err instanceof Error ? err.message : 'Runtime read failed';
  if (retryable && flight.failures < READ_FAILURES_BEFORE_STOP) {
    flight.failures += 1;
    notes.push({ commandId, event: 'retry', detail: message });
    return;
  }
  await reportUnknown(args, flights, notes, commandId, flight, `${message} Polling stopped. The run was not submitted again.`);
}

async function reportUnknown(
  args: { hq: HqClient; runtime: AgentRuntime },
  flights: Record<string, Flight>,
  notes: TickNote[],
  commandId: string,
  flight: Flight,
  message: string,
) {
  stageDelivery(flight, {
    kind: 'error',
    clientKey: `unknown:${commandId}`,
    message,
    source: 'connector_observed',
    failureClass: 'unknown_outcome',
    step: stepFor(args.runtime, flight.runId),
  });
  const kept = await flushPending(args.hq, flights, notes, commandId, flight);
  if (!kept) notes.push({ commandId, event: 'unknown_outcome', detail: message });
}
