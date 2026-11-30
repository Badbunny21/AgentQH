// Versioned execution events, usage, cost, and work receipts.
// Missing measurements stay unavailable. They are never stored as zero.

import { redactUntrustedText, type EventSource, type FailureClass, type ReportKind } from './commandProtocol.ts';
import {
  assignmentRegisterMatchesCanonical,
  assignmentRequestsDuplicateInvoiceControl,
  evaluateDuplicateInvoice,
  sourceRegisterIntegrityResult,
  SYNTHETIC_INVOICE_ROWS,
  type ControlResult,
  type ValidationStatus,
} from './controls/duplicateInvoice.ts';

export const EVENT_SCHEMA_VERSION = 1;
export const RECEIPT_SCHEMA_VERSION = 1;
export const TELEMETRY_SCHEMA_VERSION = 1;
export type { ControlResult, ValidationStatus };

export interface ExecutionEvent {
  schemaVersion: 1;
  eventId: string | null;
  eventType: string;
  source: EventSource;
  occurredAt: string | null;
  recordedAt: string | null;
  agentId: string;
  assignmentId: string | null;
  sequence: number | null;
  payload: {
    message: string | null;
    progress: number | null;
    failureClass: FailureClass | null;
    step: unknown;
  };
  otel: Record<string, string | number>;
}

export interface UsageRecord {
  schemaVersion: 1;
  availability: 'measured' | 'unavailable';
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  provider: string | null;
  model: string | null;
  recordedAt: string | null;
}

export interface CostRecord {
  schemaVersion: 1;
  availability: 'measured' | 'estimated' | 'unavailable';
  amount: string | null;
  currency: string | null;
  resourceUnit: string | null;
  resourceQuantity: string | null;
  provider: string | null;
  pricingSource: string | null;
  recordedAt: string | null;
}

export interface WorkReceipt {
  schemaVersion: 1;
  receiptId: string;
  text: string;
  assignment: { id: string; text: string; status: string; requestedAt: string | null };
  requester: { userId: string; displayName: { available: false } };
  agent: { id: string; name: string | null };
  /**
   * `emulator` is true when any recorded step used the development emulator.
   * `mixed` is true when more than one runtime id was recorded. A later id
   * does not replace an earlier one.
   */
  runtime: { available: boolean; id: string | null; emulator: boolean; mixed: boolean; ids: string[] };
  execution: { assignmentId: string; externalRunId: string | null };
  timing: {
    requestedAt: string | null;
    startedAt: string | null;
    completedAt: string | null;
    recordedAt: string;
  };
  events: ExecutionEvent[];
  result: { available: boolean; text: string | null };
  artifacts: { available: boolean; items: { name: string }[] };
  usage: UsageRecord;
  cost: CostRecord;
  provenance: {
    /** Who the result came from, as declared by the authenticated connector. AgentHQ cannot check it. */
    classification: ReceiptClassification;
    independentlyVerified: false;
    tamperEvident: false;
    note: string;
  };
  humanReview: { status: 'not_requested' | 'pending' };
  /**
   * Business validation is separate from execution status.
   * A completed assignment does not become a passed control by itself.
   */
  controls: {
    status: ValidationStatus;
    reviewRequired: boolean;
    results: ControlResult[];
  };
}

/** Runtime id the connector reports when no agent runtime is configured. */
export const EMULATOR_RUNTIME_ID = 'development-emulator';

export type ReceiptClassification = 'runtime_reported' | 'connector_observed' | 'development_emulator';

const EMULATOR_NOTE = 'The connector produced this result with its development emulator. No agent runtime ran this assignment.';

const EVIDENCE_LINE: Record<ReceiptClassification, string> = {
  runtime_reported: 'Evidence: runtime-reported. Not independently verified. Not tamper-proof.',
  connector_observed: 'Evidence: connector-observed. Not independently verified. Not tamper-proof.',
  development_emulator: 'Evidence: development emulator. No agent runtime ran this assignment. Not independently verified. Not tamper-proof.',
};

const PROVENANCE_NOTE = 'Events were accepted from an authenticated connector or written by AgentHQ. AgentHQ did not observe the runtime directly. This record is not independently verified and it is not tamper-proof.';

export function unavailableUsage(): UsageRecord {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    availability: 'unavailable',
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
    cacheReadTokens: null,
    cacheWriteTokens: null,
    provider: null,
    model: null,
    recordedAt: null,
  };
}

export function unavailableCost(): CostRecord {
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    availability: 'unavailable',
    amount: null,
    currency: null,
    resourceUnit: null,
    resourceQuantity: null,
    provider: null,
    pricingSource: null,
    recordedAt: null,
  };
}

function finiteCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return null;
  return value;
}

function textOrNull(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function timeOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

/** Token counts are recorded only when the runtime sent a number. Totals are not derived. */
export function normalizeUsage(input: unknown): UsageRecord {
  if (!input || typeof input !== 'object') return unavailableUsage();
  const row = input as Record<string, unknown>;
  const usage = {
    ...unavailableUsage(),
    inputTokens: finiteCount(row.inputTokens ?? row.input_tokens),
    outputTokens: finiteCount(row.outputTokens ?? row.output_tokens),
    totalTokens: finiteCount(row.totalTokens ?? row.total_tokens),
    cacheReadTokens: finiteCount(row.cacheReadTokens ?? row.cache_read_tokens),
    cacheWriteTokens: finiteCount(row.cacheWriteTokens ?? row.cache_write_tokens),
    provider: textOrNull(row.provider, 80),
    model: textOrNull(row.model, 120),
    recordedAt: timeOrNull(row.recordedAt),
  };
  const measured = [usage.inputTokens, usage.outputTokens, usage.totalTokens, usage.cacheReadTokens, usage.cacheWriteTokens]
    .some(count => count !== null);
  return measured ? { ...usage, availability: 'measured' } : unavailableUsage();
}

/**
 * A cost is recorded only with an explicit amount, currency, provider, pricing source, and time.
 * A bare number, or a missing field, stays unavailable.
 */
export function normalizeCost(input: unknown): CostRecord {
  if (!input || typeof input !== 'object') return unavailableCost();
  const row = input as Record<string, unknown>;
  if (row.availability !== 'measured' && row.availability !== 'estimated') return unavailableCost();
  let amount: string | null = null;
  if (typeof row.amount === 'number' && Number.isFinite(row.amount) && row.amount >= 0) amount = String(row.amount);
  if (typeof row.amount === 'string' && /^\d+(\.\d+)?$/.test(row.amount)) amount = row.amount;
  const currency = typeof row.currency === 'string' && /^[A-Z]{3}$/.test(row.currency) ? row.currency : null;
  const provider = textOrNull(row.provider, 80);
  const pricingSource = textOrNull(row.pricingSource, 200);
  const recordedAt = timeOrNull(row.recordedAt);
  if (amount === null || !currency || !provider || !pricingSource || !recordedAt) return unavailableCost();
  let resourceQuantity: string | null = null;
  if (typeof row.resourceQuantity === 'number' && Number.isFinite(row.resourceQuantity) && row.resourceQuantity >= 0) resourceQuantity = String(row.resourceQuantity);
  if (typeof row.resourceQuantity === 'string' && /^\d+(\.\d+)?$/.test(row.resourceQuantity)) resourceQuantity = row.resourceQuantity;
  return {
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
    availability: row.availability,
    amount,
    currency,
    resourceUnit: textOrNull(row.resourceUnit, 40),
    resourceQuantity,
    provider,
    pricingSource,
    recordedAt,
  };
}

export function otelAttributes(input: {
  agentId: string;
  provider?: string | null;
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
}): Record<string, string | number> {
  const attributes: Record<string, string | number> = {
    'gen_ai.operation.name': 'invoke_agent',
    'gen_ai.agent.id': input.agentId,
  };
  if (input.provider) attributes['gen_ai.provider.name'] = input.provider;
  if (input.model) attributes['gen_ai.request.model'] = input.model;
  if (typeof input.inputTokens === 'number') attributes['gen_ai.usage.input_tokens'] = input.inputTokens;
  if (typeof input.outputTokens === 'number') attributes['gen_ai.usage.output_tokens'] = input.outputTokens;
  return attributes;
}

export interface StoredReport {
  id?: string;
  command_id?: string | null;
  agent_id: string;
  kind: string;
  message?: string | null;
  progress?: number | null;
  step?: unknown;
  source?: string | null;
  failure_class?: string | null;
  sequence?: number | null;
  occurred_at?: string | null;
  recorded_at?: string | null;
  created_at?: string | null;
}

function asSource(value: string | null | undefined): EventSource {
  if (value === 'runtime_reported' || value === 'connector_observed' || value === 'platform_observed') return value;
  return 'connector_observed';
}

function asFailure(value: string | null | undefined): FailureClass | null {
  if (value === 'retryable' || value === 'terminal' || value === 'unknown_outcome' || value === 'expired' || value === 'auth' || value === 'cancelled') {
    return value;
  }
  return null;
}

export function eventFromReport(report: StoredReport): ExecutionEvent {
  const step = report.step && typeof report.step === 'object' ? report.step as Record<string, unknown> : null;
  const usage = normalizeUsage(step?.usageRecord ?? step?.usage);
  return {
    schemaVersion: EVENT_SCHEMA_VERSION,
    eventId: report.id ?? null,
    eventType: report.kind,
    source: asSource(report.source),
    occurredAt: report.occurred_at ?? null,
    recordedAt: report.recorded_at ?? report.created_at ?? null,
    agentId: report.agent_id,
    assignmentId: report.command_id ?? null,
    sequence: typeof report.sequence === 'number' ? report.sequence : null,
    payload: {
      message: report.message ?? null,
      progress: typeof report.progress === 'number' ? report.progress : null,
      failureClass: asFailure(report.failure_class),
      step: report.step ?? null,
    },
    otel: otelAttributes({
      agentId: report.agent_id,
      provider: usage.provider,
      model: usage.model,
      inputTokens: usage.availability === 'measured' ? usage.inputTokens : null,
      outputTokens: usage.availability === 'measured' ? usage.outputTokens : null,
    }),
  };
}

function eventSort(a: ExecutionEvent, b: ExecutionEvent): number {
  if (a.sequence !== null && b.sequence !== null && a.sequence !== b.sequence) return a.sequence - b.sequence;
  return String(a.recordedAt ?? '').localeCompare(String(b.recordedAt ?? ''));
}

function runtimeIdFrom(step: unknown): string | null {
  if (!step || typeof step !== 'object' || typeof (step as { runtime?: unknown }).runtime !== 'string') return null;
  const runtime = (step as { runtime: string }).runtime.trim();
  return runtime ? runtime.slice(0, 80) : null;
}

function runtimeEvidence(reports: StoredReport[]): { ids: string[]; emulator: boolean; mixed: boolean; label: string | null } {
  const ids: string[] = [];
  for (const report of reports) {
    const runtime = runtimeIdFrom(report.step);
    if (runtime && !ids.includes(runtime)) ids.push(runtime);
  }
  return {
    ids,
    emulator: ids.includes(EMULATOR_RUNTIME_ID),
    mixed: ids.length > 1,
    label: ids.length === 0 ? null : ids.join(', '),
  };
}

function acceptedResultReport(reports: StoredReport[]): StoredReport | undefined {
  const results = reports.filter(report => report.kind === 'result');
  if (!results.length) return undefined;
  return [...results].sort((a, b) => {
    const aSequence = typeof a.sequence === 'number' ? a.sequence : Number.MAX_SAFE_INTEGER;
    const bSequence = typeof b.sequence === 'number' ? b.sequence : Number.MAX_SAFE_INTEGER;
    if (aSequence !== bSequence) return aSequence - bSequence;
    return String(a.recorded_at ?? a.created_at ?? '').localeCompare(String(b.recorded_at ?? b.created_at ?? ''));
  })[0];
}

function artifactsFrom(reports: StoredReport[]): { name: string }[] {
  const items: { name: string }[] = [];
  for (const report of reports) {
    const step = report.step;
    if (!step || typeof step !== 'object' || !Array.isArray((step as { artifacts?: unknown }).artifacts)) continue;
    for (const item of (step as { artifacts: unknown[] }).artifacts) {
      if (typeof item === 'string' && item.trim()) items.push({ name: item.trim().slice(0, 200) });
      else if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
        const name = (item as { name: string }).name.trim();
        if (name) items.push({ name: name.slice(0, 200) });
      }
    }
  }
  return items.slice(0, 20);
}

function evidenceReports(reports: StoredReport[]): StoredReport[] {
  const accepted = acceptedResultReport(reports);
  if (!accepted) return reports;
  const index = reports.indexOf(accepted);
  return index < 0 ? reports : reports.slice(0, index + 1);
}

function usageFrom(reports: StoredReport[]): UsageRecord {
  const source = evidenceReports(reports);
  for (let i = source.length - 1; i >= 0; i--) {
    const step = source[i].step;
    if (!step || typeof step !== 'object') continue;
    const record = (step as { usageRecord?: unknown; usage?: unknown }).usageRecord ?? (step as { usage?: unknown }).usage;
    const usage = normalizeUsage(record);
    if (usage.availability === 'measured') return usage;
  }
  return unavailableUsage();
}

function costFrom(reports: StoredReport[]): CostRecord {
  const source = evidenceReports(reports);
  for (let i = source.length - 1; i >= 0; i--) {
    const step = source[i].step;
    if (!step || typeof step !== 'object') continue;
    const cost = normalizeCost((step as { costRecord?: unknown }).costRecord);
    if (cost.availability !== 'unavailable') return cost;
  }
  return unavailableCost();
}

export interface ReceiptInput {
  command: {
    id: string;
    command: string;
    status: string;
    user_id: string;
    agent_id: string;
    result?: string | null;
    created_at?: string | null;
    started_at?: string | null;
    completed_at?: string | null;
    external_run_id?: string | null;
  };
  agent: { id: string; name?: string | null };
  reports: StoredReport[];
  recordedAt: string;
  /** Optional override used by demonstration fixtures. Production paths leave this unset. */
  controlOptions?: {
    demonstrationFixture?: boolean;
    agentResultOverride?: unknown;
  };
}

function controlsForReceipt(input: ReceiptInput, resultText: string | null): WorkReceipt['controls'] {
  if (!assignmentRequestsDuplicateInvoiceControl(input.command.command)) {
    return { status: 'not_evaluated', reviewRequired: false, results: [] };
  }
  if (!assignmentRegisterMatchesCanonical(input.command.command)) {
    const integrity = sourceRegisterIntegrityResult(input.recordedAt);
    return { status: integrity.status, reviewRequired: integrity.reviewRequired, results: [integrity] };
  }
  const agentResult = input.controlOptions?.agentResultOverride ?? resultText;
  const result = evaluateDuplicateInvoice(agentResult, {
    evaluatedAt: input.recordedAt,
    sourceRows: SYNTHETIC_INVOICE_ROWS,
    demonstrationFixture: input.controlOptions?.demonstrationFixture === true,
  });
  return {
    status: result.status,
    reviewRequired: result.reviewRequired,
    results: [result],
  };
}

export function buildWorkReceipt(input: ReceiptInput): { ok: true; receipt: WorkReceipt } | { ok: false; error: string } {
  if (input.command.status !== 'done') return { ok: false, error: 'assignment_not_complete' };
  const resultReport = acceptedResultReport(input.reports);
  if (!resultReport) return { ok: false, error: 'result_not_recorded' };
  const events = input.reports.map(eventFromReport).sort(eventSort);
  const resultText = textOrNull(input.command.result ?? resultReport.message ?? null, 4000);
  const agentName = textOrNull(input.agent.name ?? null, 200);
  const evidence = runtimeEvidence(input.reports);
  const emulator = evidence.emulator;
  const resultSource = asSource(resultReport.source);
  const classification: ReceiptClassification = emulator
    ? 'development_emulator'
    : resultSource === 'runtime_reported' ? 'runtime_reported' : 'connector_observed';
  const runtimeLine = evidence.mixed && emulator
    ? `Runtime: mixed evidence (${evidence.ids.join(', ')}). Includes the development emulator. Not exclusively a live runtime.`
    : evidence.mixed
      ? `Runtime: mixed evidence (${evidence.ids.join(', ')}).`
      : `Runtime: ${evidence.label ?? 'unavailable'}${emulator ? ' (development emulator, not a live agent)' : ''}`;
  const artifacts = artifactsFrom(input.reports);
  const usage = usageFrom(input.reports);
  const cost = costFrom(input.reports);
  const requestedAt = timeOrNull(input.command.created_at ?? null);
  const startedAt = timeOrNull(input.command.started_at ?? null)
    ?? events.find(event => event.eventType === 'ack')?.recordedAt
    ?? null;
  const completedAt = timeOrNull(input.command.completed_at ?? null) ?? eventFromReport(resultReport).recordedAt;
  const externalRunId = textOrNull(input.command.external_run_id ?? null, 200);
  const assignmentText = redactUntrustedText(input.command.command).slice(0, 4000);
  const humanReview = input.reports.some(report => report.kind === 'stop') ? 'pending' : 'not_requested';
  const controls = controlsForReceipt(input, resultText);
  const receiptId = `wr_${input.command.id}`;
  const controlLine = controls.results.length
    ? `Business validation: ${controls.status}. Review required: ${controls.reviewRequired ? 'yes' : 'no'}.`
    : 'Business validation: not evaluated.';
  const lines = [
    `AgentHQ work receipt ${receiptId}`,
    'Schema version: 1',
    `Assignment: ${input.command.id}`,
    `Assignment text: ${assignmentText}`,
    `Requester: ${input.command.user_id}`,
    `Executing agent: ${agentName ?? 'unavailable'} (${input.agent.id})`,
    runtimeLine,
    `External run: ${externalRunId ?? 'unavailable'}`,
    `Requested: ${requestedAt ?? 'unavailable'}`,
    `Started: ${startedAt ?? 'unavailable'}`,
    `Completed: ${completedAt ?? 'unavailable'}`,
    `Execution status: completed`,
    controlLine,
    `Result: ${resultText ?? 'unavailable'}`,
    usage.availability === 'measured'
      ? `Usage: measured input ${usage.inputTokens ?? 'unavailable'}, output ${usage.outputTokens ?? 'unavailable'}`
      : 'Usage: unavailable',
    cost.availability === 'unavailable'
      ? 'Cost: unavailable'
      : `Cost: ${cost.availability} ${cost.amount} ${cost.currency}`,
    artifacts.length ? `Artifacts: ${artifacts.map(item => item.name).join(', ')}` : 'Artifacts: unavailable',
    `Events recorded: ${events.length}`,
    EVIDENCE_LINE[classification],
    `Human review: ${humanReview === 'pending' || controls.reviewRequired ? 'required' : 'not requested'}`,
  ];
  return {
    ok: true,
    receipt: {
      schemaVersion: RECEIPT_SCHEMA_VERSION,
      receiptId,
      text: lines.join('\n'),
      assignment: { id: input.command.id, text: assignmentText, status: 'done', requestedAt },
      requester: { userId: input.command.user_id, displayName: { available: false } },
      agent: { id: input.agent.id, name: agentName },
      runtime: {
        available: evidence.ids.length > 0,
        id: evidence.mixed ? null : evidence.label,
        emulator,
        mixed: evidence.mixed,
        ids: evidence.ids,
      },
      execution: { assignmentId: input.command.id, externalRunId },
      timing: { requestedAt, startedAt, completedAt, recordedAt: input.recordedAt },
      events,
      result: { available: Boolean(resultText), text: resultText },
      artifacts: { available: artifacts.length > 0, items: artifacts },
      usage,
      cost,
      provenance: {
        classification,
        independentlyVerified: false,
        tamperEvident: false,
        note: evidence.mixed && emulator
          ? `This assignment contains development-emulator evidence and other runtime evidence. It is not exclusively a live runtime execution. ${EMULATOR_NOTE} ${PROVENANCE_NOTE}`
          : emulator ? `${EMULATOR_NOTE} ${PROVENANCE_NOTE}` : PROVENANCE_NOTE,
      },
      humanReview: { status: humanReview === 'pending' || controls.reviewRequired ? 'pending' : 'not_requested' },
      controls,
    },
  };
}

export function defaultSourceFor(kind: ReportKind): EventSource {
  if (kind === 'result' || kind === 'error' || kind === 'stop' || kind === 'cancel_confirmed') return 'runtime_reported';
  return 'connector_observed';
}
