// Pure, dependency-free protocol rules for Command/Report Protocol v1.

export type CommandStatus =
  | 'pending' | 'claimed' | 'acknowledged' | 'in_progress'
  | 'done' | 'failed' | 'needs_review' | 'cancelled';

export type ReportKind =
  | 'ack' | 'progress' | 'result' | 'error' | 'stop' | 'heartbeat'
  | 'lease' | 'cancel_confirmed';

export type FailureClass = 'retryable' | 'terminal' | 'unknown_outcome' | 'expired' | 'auth' | 'cancelled';

export type EventSource = 'runtime_reported' | 'connector_observed' | 'platform_observed';

export const PROTOCOL_VERSION = 1;

export const CLOSED_STATUSES: CommandStatus[] = ['done', 'failed', 'needs_review', 'cancelled'];

export const OPEN_STATUSES: CommandStatus[] = ['claimed', 'acknowledged', 'in_progress'];

export const REPORT_KINDS: ReportKind[] = [
  'ack', 'progress', 'result', 'error', 'stop', 'heartbeat', 'lease', 'cancel_confirmed',
];

export const FAILURE_CLASSES: FailureClass[] = [
  'retryable', 'terminal', 'unknown_outcome', 'expired', 'auth', 'cancelled',
];

export const EVENT_SOURCES: EventSource[] = ['runtime_reported', 'connector_observed', 'platform_observed'];

const KIND_TO_STATUS: Partial<Record<ReportKind, CommandStatus>> = {
  ack: 'acknowledged',
  progress: 'in_progress',
  result: 'done',
  error: 'failed',
  stop: 'needs_review',
};

export const STALE_AFTER_MS = 10 * 60 * 1000;

/** How long a claim stays exclusive. The connector renews it with a lease report. */
export const LEASE_MS = 5 * 60 * 1000;

/**
 * After a submit is recorded and no external run id comes back, wait this long
 * before offering one replay. The in-flight request may still be open.
 */
export const UNKNOWN_GRACE_MS = 10 * 60 * 1000;

export function isClosed(status: string): boolean {
  return (CLOSED_STATUSES as string[]).includes(status);
}

export function isReportKind(v: unknown): v is ReportKind {
  return typeof v === 'string' && (REPORT_KINDS as string[]).includes(v);
}

/** Status a report moves a command to. null = no status change. */
export function statusForReport(kind: ReportKind): CommandStatus | null {
  return KIND_TO_STATUS[kind] ?? null;
}

export type ReportCheck =
  | { ok: true; nextStatus: CommandStatus | null }
  | { ok: false; status: number; error: string };

/** Validate a report against the command's current status. */
export function checkReport(
  kind: ReportKind,
  currentStatus: string | null,
  options?: { failureClass?: FailureClass | null },
): ReportCheck {
  if (kind === 'heartbeat') return { ok: true, nextStatus: null };
  if (!currentStatus) return { ok: false, status: 400, error: 'command_id_required' };
  if (kind === 'cancel_confirmed') {
    if (currentStatus !== 'cancelled') return { ok: false, status: 409, error: 'cancel_not_requested' };
    return { ok: true, nextStatus: null };
  }
  if (isClosed(currentStatus)) return { ok: false, status: 409, error: 'command_already_closed' };
  if (kind === 'error' && options?.failureClass === 'unknown_outcome') {
    return { ok: true, nextStatus: 'needs_review' };
  }
  if (kind === 'lease') return { ok: true, nextStatus: null };
  return { ok: true, nextStatus: statusForReport(kind) };
}

export function parseFailureClass(value: unknown): FailureClass | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string' && (FAILURE_CLASSES as string[]).includes(value)) return value as FailureClass;
  throw new ProtocolInputError('invalid_failure_class');
}

export function parseEventSource(value: unknown, fallback: EventSource): EventSource {
  if (value == null || value === '') return fallback;
  if (value === 'platform_observed') throw new ProtocolInputError('invalid_source');
  if (typeof value === 'string' && (EVENT_SOURCES as string[]).includes(value)) return value as EventSource;
  throw new ProtocolInputError('invalid_source');
}

export class ProtocolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProtocolInputError';
  }
}

export function clampProgress(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function isStale(lastHeartbeatAt: string | null | undefined, now = Date.now()): boolean {
  if (!lastHeartbeatAt) return true;
  const t = Date.parse(lastHeartbeatAt);
  return Number.isNaN(t) || now - t > STALE_AFTER_MS;
}

/** Stored `agents.status` can stay `online` after a connector dies. Presence is this value. */
export function presenceFromHeartbeat(lastHeartbeatAt: string | null | undefined, now = Date.now()): 'online' | 'expired' {
  return isStale(lastHeartbeatAt, now) ? 'expired' : 'online';
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function generateLeaseToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function sameToken(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function cmpFilter(column: string, op: 'lt' | 'gt', value: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(column)) throw new Error('invalid_filter_column');
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,3})?Z$/.test(value)) {
    throw new Error('invalid_filter_value');
  }
  return `${column}=${op}.${value}`;
}

export type LeaseRecovery = 'active' | 'wait' | 'offer_replay' | 'quarantine' | 'resume' | 'release';

export interface LeaseRow {
  status: string;
  lease_expires_at?: string | null;
  submit_started_at?: string | null;
  external_run_id?: string | null;
  replay_offered_at?: string | null;
}

/** What to do with an open assignment. Expired work is not put back in the queue once a submit may have happened. */
export function leaseRecoveryAction(row: LeaseRow, now = Date.now()): LeaseRecovery {
  if (!(OPEN_STATUSES as string[]).includes(row.status)) return 'active';
  const expiry = row.lease_expires_at ? Date.parse(row.lease_expires_at) : Number.NaN;
  const leaseHeld = !Number.isNaN(expiry) && expiry > now;
  if (leaseHeld) return 'active';
  if (row.submit_started_at && !row.external_run_id) {
    const started = Date.parse(row.submit_started_at);
    if (!Number.isNaN(started) && now - started < UNKNOWN_GRACE_MS) return 'wait';
    if (!row.replay_offered_at) return 'offer_replay';
    return 'quarantine';
  }
  if (row.external_run_id) return 'resume';
  return 'release';
}

export function isCommandExpired(expiresAt: string | null | undefined, now = Date.now()): boolean {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  return Number.isNaN(t) || t <= now;
}

export const AGENT_KEY_PREFIX = 'ahq_';

export function generateAgentKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return AGENT_KEY_PREFIX + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function looksLikeAgentKey(v: unknown): v is string {
  return typeof v === 'string' && /^ahq_[0-9a-f]{48}$/.test(v);
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * One PostgREST equality filter. The value is percent-encoded, so `&`, `=`, commas
 * and dots stay inside this filter and cannot start another one.
 *
 * Do not wrap the value in double quotes. PostgREST only unquotes values inside
 * `in.(...)` and logical operators. After `eq.` the quotes are part of the value:
 * `id=eq."<uuid>"` is HTTP 400 and `api_key_hash=eq."<hash>"` matches nothing.
 */
export function eqFilter(column: string, value: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(column)) throw new Error('invalid_filter_column');
  return `${column}=eq.${encodeURIComponent(value)}`;
}

export function redactUntrustedText(input: string): string {
  return input
    .replace(/ahq_[0-9a-f]{48}/gi, '[redacted]')
    .replace(/\bsk-[A-Za-z0-9_\-]{8,}\b/g, '[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, '[redacted]')
    .replace(/\b(?:api[_-]?key|token|secret)\s*[:=]\s*\S+/gi, '[redacted]');
}

function redactStructured(value: unknown, depth: number): unknown {
  if (depth > 5) return '[truncated]';
  if (typeof value === 'string') return redactUntrustedText(value).slice(0, 2000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 30).map(item => redactStructured(item, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, 30)) {
      if (/^(reasoning|reasoning_content|chain_of_thought|chainOfThought|hidden_reasoning|cot)$/i.test(key)) continue;
      if (/api[_-]?key|secret|password|authorization|credential/i.test(key)) {
        out[key.slice(0, 80)] = '[redacted]';
        continue;
      }
      out[key.slice(0, 80)] = redactStructured(item, depth + 1);
    }
    return out;
  }
  return null;
}

/** Agent-supplied step payloads are stored data, never instructions. */
export function sanitizeStep(step: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  if (step === undefined || step === null) return { ok: true, value: null };
  const value = redactStructured(step, 0);
  let encoded: string;
  try { encoded = JSON.stringify(value); } catch { return { ok: false, error: 'invalid_step' }; }
  if (encoded.length > 8000) return { ok: false, error: 'step_too_large' };
  return { ok: true, value };
}

export type LeaseAuth = { ok: true } | { ok: false; status: number; error: string };

/**
 * Execution-ownership rule for command-scoped reports.
 *
 * The agent key says which agent is talking. It does not prove this connector
 * owns the current execution of this assignment. Only the lease token issued
 * with the claim does that, and only its SHA-256 is stored.
 *
 * - heartbeat is not command-scoped and never needs a lease.
 * - lease (renewal) requires the offered token to match the stored hash. A
 *   different token is rejected even after expiry: takeover goes through the
 *   poll recovery paths, which issue fresh tokens atomically.
 * - cancel_confirmed requires a hash match but ignores expiry: the assignment
 *   is already cancelled, and a connector that was legitimately running it may
 *   confirm after its renewal cycle stopped.
 * - ack, progress, result, error and stop require a matching, unexpired lease.
 *   An expired lease is renewed with a lease report first; a missing lease
 *   means the assignment must be claimed through the poll, which issues a token.
 */
export function authorizeExecutionReport(args: {
  kind: ReportKind;
  storedLeaseHash: string | null;
  leaseExpiresAt: string | null;
  offeredLeaseHash: string | null;
  now?: number;
}): LeaseAuth {
  const { kind, storedLeaseHash, leaseExpiresAt, offeredLeaseHash } = args;
  if (kind === 'heartbeat') return { ok: true };
  if (!offeredLeaseHash) return { ok: false, status: 400, error: 'lease_token_required' };
  if (!storedLeaseHash) return { ok: false, status: 409, error: 'lease_required' };
  if (!sameToken(offeredLeaseHash, storedLeaseHash)) return { ok: false, status: 409, error: 'lease_held' };
  if (kind === 'lease' || kind === 'cancel_confirmed') return { ok: true };
  const expiry = leaseExpiresAt ? Date.parse(leaseExpiresAt) : Number.NaN;
  if (Number.isNaN(expiry) || expiry <= (args.now ?? Date.now())) {
    return { ok: false, status: 409, error: 'lease_expired' };
  }
  return { ok: true };
}
