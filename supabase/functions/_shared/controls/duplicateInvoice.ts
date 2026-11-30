/**
 * AgentHQ Controls v0.1 — duplicate-invoice analysis.
 *
 * Expected totals are computed from the source rows with integer cents.
 * They are not hardcoded, and they are not taken from the agent.
 */

export const CONTROL_ID = 'duplicate_invoice_v1';
export const CONTROL_VERSION = '0.1.0';
export const CONTROL_MARKER = 'AgentHQ Control: duplicate_invoice_v1';

export type ValidationStatus = 'not_evaluated' | 'passed' | 'failed' | 'unavailable';

export interface InvoiceRow {
  invoice: string;
  vendor: string;
  /** Integer cents. Never store money as a float. */
  amountCents: number;
}

/** Synthetic competition dataset. The agent receives these rows; not the expected totals. */
export const SYNTHETIC_INVOICE_ROWS: InvoiceRow[] = [
  { invoice: 'INV-1001', vendor: 'Atlas Supplies', amountCents: 45000 },
  { invoice: 'INV-1002', vendor: 'Nova Consulting', amountCents: 120000 },
  { invoice: 'INV-1003', vendor: 'Pacific Office', amountCents: 32000 },
  { invoice: 'INV-1004', vendor: 'Vertex Systems', amountCents: 85000 },
  { invoice: 'INV-1002', vendor: 'Nova Consulting', amountCents: 120000 },
  { invoice: 'INV-1005', vendor: 'Horizon Media', amountCents: 25000 },
  { invoice: 'INV-1006', vendor: 'Clearstone Services', amountCents: 60000 },
  { invoice: 'INV-1007', vendor: 'Apex Software', amountCents: 18000 },
  { invoice: 'INV-1005', vendor: 'Horizon Media', amountCents: 25000 },
  { invoice: 'INV-1008', vendor: 'Westline Logistics', amountCents: 74000 },
];

export interface ExpectedDuplicateInvoiceResult {
  totalEntries: number;
  uniqueInvoices: number;
  duplicateInvoiceIds: string[];
  totalRecordedExpensesCents: number;
  potentialDuplicateExpensesCents: number;
  adjustedExpensesCents: number;
}

export interface AgentDuplicateInvoiceResult {
  totalEntries: number | null;
  uniqueInvoices: number | null;
  duplicateInvoiceIds: string[] | null;
  totalRecordedExpensesCents: number | null;
  potentialDuplicateExpensesCents: number | null;
  adjustedExpensesCents: number | null;
}

export type ControlOutcomeCode =
  | 'match'
  | 'mismatch'
  | 'missing'
  | 'malformed'
  | 'unavailable';

export interface ControlCheck {
  id: string;
  label: string;
  outcome: ControlOutcomeCode;
  expected: string | null;
  reported: string | null;
  detail: string;
}

export interface ControlResult {
  controlId: typeof CONTROL_ID;
  controlVersion: typeof CONTROL_VERSION;
  status: ValidationStatus;
  evaluatedAt: string;
  source: {
    kind: 'synthetic_dataset';
    datasetId: 'competition_duplicate_invoices_v1';
    rowCount: number;
    fingerprint: string;
  };
  expected: ExpectedDuplicateInvoiceResult | null;
  reported: AgentDuplicateInvoiceResult | null;
  checks: ControlCheck[];
  discrepancies: string[];
  reviewRequired: boolean;
  /** True when this was a fixture used to show a wrong-but-successful execution. */
  demonstrationFixture: boolean;
  note: string;
  parseError: string | null;
}

function invoiceKey(row: InvoiceRow): string {
  return `${row.invoice}\u001f${row.vendor}\u001f${row.amountCents}`;
}

/** Deterministic expected figures from the actual source rows. */
export function computeExpectedFromSource(rows: InvoiceRow[]): ExpectedDuplicateInvoiceResult {
  if (!rows.length) {
    return {
      totalEntries: 0,
      uniqueInvoices: 0,
      duplicateInvoiceIds: [],
      totalRecordedExpensesCents: 0,
      potentialDuplicateExpensesCents: 0,
      adjustedExpensesCents: 0,
    };
  }

  const seen = new Map<string, InvoiceRow>();
  const duplicateIds: string[] = [];
  let totalRecorded = 0;
  let potentialDuplicate = 0;

  for (const row of rows) {
    if (!Number.isInteger(row.amountCents) || row.amountCents < 0) {
      throw new Error('source_row_invalid_amount');
    }
    totalRecorded += row.amountCents;
    const key = invoiceKey(row);
    if (seen.has(key)) {
      if (!duplicateIds.includes(row.invoice)) duplicateIds.push(row.invoice);
      potentialDuplicate += row.amountCents;
    } else {
      seen.set(key, row);
    }
  }

  duplicateIds.sort();
  return {
    totalEntries: rows.length,
    uniqueInvoices: seen.size,
    duplicateInvoiceIds: duplicateIds,
    totalRecordedExpensesCents: totalRecorded,
    potentialDuplicateExpensesCents: potentialDuplicate,
    adjustedExpensesCents: totalRecorded - potentialDuplicate,
  };
}

export function formatUsdFromCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${sign}${dollars}.${String(rem).padStart(2, '0')}`;
}

function parseMoneyToCents(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return null;
    // Reject floats that are not whole cents when scaled.
    const cents = Math.round(value * 100);
    if (Math.abs(value * 100 - cents) > 1e-9) return null;
    return cents;
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/^\$/, '').replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const [dollars, fraction = ''] = trimmed.split('.');
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
  if (!Number.isInteger(cents) || cents < 0) return null;
  return cents;
}

function parseWholeCount(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

function parseIdList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) return null;
    ids.push(item.trim());
  }
  return ids;
}

function fingerprintRows(rows: InvoiceRow[]): string {
  // Stable, non-cryptographic fingerprint for evidence references.
  let hash = 2166136261;
  for (const row of rows) {
    const text = `${row.invoice}|${row.vendor}|${row.amountCents}`;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    hash ^= 10;
  }
  return `fnv1a_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Extract a structured object from an untrusted agent result.
 * Accepts a JSON object, a fenced JSON block, or a raw JSON string.
 */
export function extractStructuredPayload(raw: unknown): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ok: true, value: raw as Record<string, unknown> };
  }
  if (typeof raw !== 'string') return { ok: false, error: 'result_not_structured' };
  const text = raw.trim();
  if (!text) return { ok: false, error: 'result_empty' };

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : text).trim();
  try {
    const parsed = JSON.parse(candidate);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'result_not_object' };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, error: 'result_malformed_json' };
  }
}

export function parseAgentDuplicateInvoiceResult(raw: unknown): {
  ok: true;
  value: AgentDuplicateInvoiceResult;
} | { ok: false; error: string; value: AgentDuplicateInvoiceResult | null } {
  const extracted = extractStructuredPayload(raw);
  if (!extracted.ok) {
    return {
      ok: false,
      error: extracted.error,
      value: null,
    };
  }
  const body = extracted.value;
  const value: AgentDuplicateInvoiceResult = {
    totalEntries: parseWholeCount(body.totalEntries ?? body.total_entries),
    uniqueInvoices: parseWholeCount(body.uniqueInvoices ?? body.unique_invoices),
    duplicateInvoiceIds: parseIdList(body.duplicateInvoiceIds ?? body.duplicate_invoice_ids),
    totalRecordedExpensesCents: parseMoneyToCents(body.totalRecordedExpenses ?? body.total_recorded_expenses),
    potentialDuplicateExpensesCents: parseMoneyToCents(body.potentialDuplicateExpenses ?? body.potential_duplicate_expenses),
    adjustedExpensesCents: parseMoneyToCents(body.adjustedExpenses ?? body.adjusted_expenses),
  };

  const requiredMissing =
    value.totalEntries === null
    || value.uniqueInvoices === null
    || value.duplicateInvoiceIds === null
    || value.totalRecordedExpensesCents === null
    || value.potentialDuplicateExpensesCents === null
    || value.adjustedExpensesCents === null;

  if (requiredMissing) {
    return { ok: false, error: 'result_missing_fields', value };
  }
  return { ok: true, value };
}

function sameIdSet(expected: string[], reported: string[]): boolean {
  if (expected.length !== reported.length) return false;
  const left = [...expected].sort();
  const right = [...reported].sort();
  return left.every((id, index) => id === right[index]);
}

function checkCount(
  id: string,
  label: string,
  expected: number,
  reported: number | null,
): ControlCheck {
  if (reported === null) {
    return { id, label, outcome: 'missing', expected: String(expected), reported: null, detail: `${label} was not reported.` };
  }
  if (reported === expected) {
    return { id, label, outcome: 'match', expected: String(expected), reported: String(reported), detail: `${label} matched.` };
  }
  return {
    id,
    label,
    outcome: 'mismatch',
    expected: String(expected),
    reported: String(reported),
    detail: `${label} did not match. Expected ${expected}, reported ${reported}.`,
  };
}

function checkMoney(
  id: string,
  label: string,
  expectedCents: number,
  reportedCents: number | null,
): ControlCheck {
  const expected = formatUsdFromCents(expectedCents);
  if (reportedCents === null) {
    return { id, label, outcome: 'missing', expected, reported: null, detail: `${label} was not reported.` };
  }
  const reported = formatUsdFromCents(reportedCents);
  if (reportedCents === expectedCents) {
    return { id, label, outcome: 'match', expected, reported, detail: `${label} matched.` };
  }
  return {
    id,
    label,
    outcome: 'mismatch',
    expected,
    reported,
    detail: `${label} did not match. Expected ${expected}, reported ${reported}.`,
  };
}

export function assignmentRequestsDuplicateInvoiceControl(assignmentText: string | null | undefined): boolean {
  return typeof assignmentText === 'string' && assignmentText.includes(CONTROL_MARKER);
}

/** Rows from the markdown register in an assignment. Null when a data row is unreadable. */
export function parseAssignmentInvoiceRegister(assignmentText: string): InvoiceRow[] | null {
  if (!assignmentRequestsDuplicateInvoiceControl(assignmentText)) return null;
  const rows: InvoiceRow[] = [];
  for (const line of assignmentText.split('\n')) {
    const match = /^\|\s*(INV-\d+)\s*\|\s*([^|]+?)\s*\|\s*(\d+\.\d{2})\s*\|$/.exec(line.trim());
    if (!match) continue;
    const cents = parseMoneyToCents(match[3]);
    if (cents === null) return null;
    rows.push({ invoice: match[1], vendor: match[2].trim(), amountCents: cents });
  }
  return rows;
}

/** True only when the assignment register is the pinned competition dataset, in order. */
export function assignmentRegisterMatchesCanonical(assignmentText: string): boolean {
  const parsed = parseAssignmentInvoiceRegister(assignmentText);
  if (!parsed || parsed.length !== SYNTHETIC_INVOICE_ROWS.length) return false;
  return parsed.every((row, index) => {
    const source = SYNTHETIC_INVOICE_ROWS[index];
    return row.invoice === source.invoice && row.vendor === source.vendor && row.amountCents === source.amountCents;
  });
}

/**
 * The marker was present, but the embedded register is not the pinned dataset.
 * The agent result is not scored. Status stays unavailable, never passed.
 */
export function sourceRegisterIntegrityResult(evaluatedAt: string): ControlResult {
  return {
    controlId: CONTROL_ID,
    controlVersion: CONTROL_VERSION,
    status: 'unavailable',
    evaluatedAt,
    source: {
      kind: 'synthetic_dataset',
      datasetId: 'competition_duplicate_invoices_v1',
      rowCount: SYNTHETIC_INVOICE_ROWS.length,
      fingerprint: fingerprintRows(SYNTHETIC_INVOICE_ROWS),
    },
    expected: null,
    reported: null,
    checks: [{
      id: 'source_integrity',
      label: 'Source dataset',
      outcome: 'unavailable',
      expected: 'competition_duplicate_invoices_v1',
      reported: 'mismatch',
      detail: 'The assignment register does not match the pinned source dataset, so the reported figures were not scored.',
    }],
    discrepancies: ['Source dataset integrity check failed.'],
    reviewRequired: true,
    demonstrationFixture: false,
    note: 'This control checks the listed financial fields only. A passed result does not prove the rest of the agent\'s work is correct. Validation status: unavailable.',
    parseError: 'source_integrity',
  };
}

export function buildDuplicateInvoiceAssignmentText(): string {
  const lines = [
    'Review the following invoice register and report duplicate invoices.',
    CONTROL_MARKER,
    '',
    'A duplicate is the same invoice number, vendor, and amount appearing more than once.',
    'Return only a JSON object with these fields:',
    '- totalEntries (integer)',
    '- uniqueInvoices (integer)',
    '- duplicateInvoiceIds (array of invoice numbers that have a duplicate entry)',
    '- totalRecordedExpenses (decimal dollars, e.g. "1234.00")',
    '- potentialDuplicateExpenses (decimal dollars for the duplicate entries only)',
    '- adjustedExpenses (decimal dollars excluding duplicate entries)',
    '',
    'Do not invent invoices. Use only this register:',
    '',
    '| Invoice | Vendor | Amount |',
    '|---|---|---:|',
  ];
  for (const row of SYNTHETIC_INVOICE_ROWS) {
    lines.push(`| ${row.invoice} | ${row.vendor} | ${formatUsdFromCents(row.amountCents)} |`);
  }
  return lines.join('\n');
}

export interface EvaluateOptions {
  evaluatedAt?: string;
  demonstrationFixture?: boolean;
  sourceRows?: InvoiceRow[] | null;
}

/**
 * Independently validate an untrusted agent result against the source rows.
 * Execution success is irrelevant here: a completed assignment can still fail validation.
 */
export function evaluateDuplicateInvoice(
  agentResult: unknown,
  options: EvaluateOptions = {},
): ControlResult {
  const evaluatedAt = options.evaluatedAt ?? new Date().toISOString();
  const demonstrationFixture = options.demonstrationFixture === true;
  const noteBase = 'This control checks the listed financial fields only. A passed result does not prove the rest of the agent\'s work is correct.';

  if (!options.sourceRows || options.sourceRows.length === 0) {
    return {
      controlId: CONTROL_ID,
      controlVersion: CONTROL_VERSION,
      status: 'unavailable',
      evaluatedAt,
      source: {
        kind: 'synthetic_dataset',
        datasetId: 'competition_duplicate_invoices_v1',
        rowCount: 0,
        fingerprint: 'missing',
      },
      expected: null,
      reported: null,
      checks: [{
        id: 'source',
        label: 'Source dataset',
        outcome: 'unavailable',
        expected: null,
        reported: null,
        detail: 'The source invoice register was missing, so this control could not run.',
      }],
      discrepancies: ['Source dataset missing.'],
      reviewRequired: true,
      demonstrationFixture,
      note: `${noteBase} Validation status: unavailable.`,
      parseError: 'source_missing',
    };
  }

  let expected: ExpectedDuplicateInvoiceResult;
  try {
    expected = computeExpectedFromSource(options.sourceRows);
  } catch {
    return {
      controlId: CONTROL_ID,
      controlVersion: CONTROL_VERSION,
      status: 'unavailable',
      evaluatedAt,
      source: {
        kind: 'synthetic_dataset',
        datasetId: 'competition_duplicate_invoices_v1',
        rowCount: options.sourceRows.length,
        fingerprint: fingerprintRows(options.sourceRows),
      },
      expected: null,
      reported: null,
      checks: [{
        id: 'source',
        label: 'Source dataset',
        outcome: 'unavailable',
        expected: null,
        reported: null,
        detail: 'The source invoice register contained an invalid amount.',
      }],
      discrepancies: ['Source dataset invalid.'],
      reviewRequired: true,
      demonstrationFixture,
      note: `${noteBase} Validation status: unavailable.`,
      parseError: 'source_invalid',
    };
  }

  const source = {
    kind: 'synthetic_dataset' as const,
    datasetId: 'competition_duplicate_invoices_v1' as const,
    rowCount: options.sourceRows.length,
    fingerprint: fingerprintRows(options.sourceRows),
  };

  const parsed = parseAgentDuplicateInvoiceResult(agentResult);
  if (!parsed.ok && !parsed.value) {
    return {
      controlId: CONTROL_ID,
      controlVersion: CONTROL_VERSION,
      status: parsed.error === 'result_empty' ? 'unavailable' : 'failed',
      evaluatedAt,
      source,
      expected,
      reported: null,
      checks: [{
        id: 'structure',
        label: 'Structured response',
        outcome: parsed.error === 'result_malformed_json' || parsed.error === 'result_not_object' || parsed.error === 'result_not_structured'
          ? 'malformed'
          : 'missing',
        expected: 'JSON object with the required financial fields',
        reported: null,
        detail: `The agent result could not be read as the required structure (${parsed.error}).`,
      }],
      discrepancies: [`Structured response unusable (${parsed.error}).`],
      reviewRequired: true,
      demonstrationFixture,
      note: `${noteBase} Validation status: ${parsed.error === 'result_empty' ? 'unavailable' : 'failed'}.`,
      parseError: parsed.error,
    };
  }

  const reported = parsed.value!;
  const checks: ControlCheck[] = [
    checkCount('total_entries', 'Total invoice entries', expected.totalEntries, reported.totalEntries),
    checkCount('unique_invoices', 'Unique invoices', expected.uniqueInvoices, reported.uniqueInvoices),
  ];

  if (reported.duplicateInvoiceIds === null) {
    checks.push({
      id: 'duplicate_ids',
      label: 'Duplicate invoice identifiers',
      outcome: 'missing',
      expected: expected.duplicateInvoiceIds.join(', ') || '(none)',
      reported: null,
      detail: 'Duplicate invoice identifiers were not reported.',
    });
  } else if (sameIdSet(expected.duplicateInvoiceIds, reported.duplicateInvoiceIds)) {
    checks.push({
      id: 'duplicate_ids',
      label: 'Duplicate invoice identifiers',
      outcome: 'match',
      expected: expected.duplicateInvoiceIds.join(', '),
      reported: [...reported.duplicateInvoiceIds].sort().join(', '),
      detail: 'Duplicate invoice identifiers matched.',
    });
  } else {
    checks.push({
      id: 'duplicate_ids',
      label: 'Duplicate invoice identifiers',
      outcome: 'mismatch',
      expected: expected.duplicateInvoiceIds.join(', '),
      reported: [...reported.duplicateInvoiceIds].sort().join(', '),
      detail: 'Duplicate invoice identifiers did not match the independently calculated set.',
    });
  }

  checks.push(
    checkMoney('total_recorded', 'Total recorded expenses', expected.totalRecordedExpensesCents, reported.totalRecordedExpensesCents),
    checkMoney('potential_duplicates', 'Potential duplicate expenses', expected.potentialDuplicateExpensesCents, reported.potentialDuplicateExpensesCents),
    checkMoney('adjusted_expenses', 'Adjusted expenses excluding duplicates', expected.adjustedExpensesCents, reported.adjustedExpensesCents),
  );

  if (!parsed.ok) {
    checks.unshift({
      id: 'structure',
      label: 'Structured response',
      outcome: 'missing',
      expected: 'All required fields present and parseable',
      reported: 'Incomplete',
      detail: `One or more required fields were missing or invalid (${parsed.error}).`,
    });
  }

  const failed = checks.some(check => check.outcome !== 'match');
  const discrepancies = checks.filter(check => check.outcome !== 'match').map(check => check.detail);
  const status: ValidationStatus = failed ? 'failed' : 'passed';

  return {
    controlId: CONTROL_ID,
    controlVersion: CONTROL_VERSION,
    status,
    evaluatedAt,
    source,
    expected,
    reported,
    checks,
    discrepancies,
    reviewRequired: status !== 'passed',
    demonstrationFixture,
    note: status === 'passed'
      ? `${noteBase} Validation status: passed.`
      : `${noteBase} Validation status: failed. Potential duplicate expenses are not realized savings.`,
    parseError: parsed.ok ? null : parsed.error,
  };
}

/** Incorrect-but-complete fixture for the competition demo. Execution can look successful; validation must fail. */
export function incorrectDuplicateInvoiceFixture(): Record<string, unknown> {
  const expected = computeExpectedFromSource(SYNTHETIC_INVOICE_ROWS);
  return {
    totalEntries: expected.totalEntries,
    uniqueInvoices: expected.uniqueInvoices,
    // Omits INV-1005 and invents a wrong id.
    duplicateInvoiceIds: ['INV-1002'],
    totalRecordedExpenses: formatUsdFromCents(expected.totalRecordedExpensesCents),
    // Wrong potential duplicate total.
    potentialDuplicateExpenses: '1200.00',
    // Wrong adjusted total that pretends the missed duplicate was never there.
    adjustedExpenses: '4840.00',
  };
}

export function correctDuplicateInvoiceFixture(): Record<string, unknown> {
  const expected = computeExpectedFromSource(SYNTHETIC_INVOICE_ROWS);
  return {
    totalEntries: expected.totalEntries,
    uniqueInvoices: expected.uniqueInvoices,
    duplicateInvoiceIds: expected.duplicateInvoiceIds,
    totalRecordedExpenses: formatUsdFromCents(expected.totalRecordedExpensesCents),
    potentialDuplicateExpenses: formatUsdFromCents(expected.potentialDuplicateExpensesCents),
    adjustedExpenses: formatUsdFromCents(expected.adjustedExpensesCents),
  };
}
