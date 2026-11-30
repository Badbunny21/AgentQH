// Work Receipt metric display. These rules are load-bearing:
// missing usage or cost stays unavailable, valid zero stays zero, and a
// measured expense is never shown as unreported or an estimate as measured.

export interface UsageMetric {
  availability?: unknown;
  totalTokens?: unknown;
  inputTokens?: unknown;
  outputTokens?: unknown;
}

export interface CostMetric {
  availability?: unknown;
  amount?: unknown;
  currency?: unknown;
}

const NOT_REPORTED = 'Not reported';

function wholeCount(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

function amountText(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return String(value);
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())) return value.trim();
  return null;
}

/**
 * Token usage is shown only from whole measured counts.
 * A reported total is shown as a total. Input and output are labeled on
 * their own and are not added together when the total was not reported.
 */
export function formatUsage(usage: UsageMetric): string {
  if (!usage || usage.availability !== 'measured') return NOT_REPORTED;
  const total = wholeCount(usage.totalTokens);
  if (total !== null) return `${total} token${total === 1 ? '' : 's'}`;
  const input = wholeCount(usage.inputTokens);
  const output = wholeCount(usage.outputTokens);
  if (input !== null && output !== null) return `in ${input}, out ${output}`;
  if (input !== null) return `${input} input tokens`;
  if (output !== null) return `${output} output tokens`;
  return NOT_REPORTED;
}

/** Operating expense: a negative amount or a missing currency stays unreported. */
export function formatCost(cost: CostMetric): string {
  if (!cost || (cost.availability !== 'measured' && cost.availability !== 'estimated')) return NOT_REPORTED;
  const amount = amountText(cost.amount);
  const currency = typeof cost.currency === 'string' && /^[A-Z]{3}$/.test(cost.currency) ? cost.currency : '';
  if (amount === null || !currency) return NOT_REPORTED;
  const suffix = cost.availability === 'estimated' ? ' (estimated)' : '';
  return `${amount} ${currency}${suffix}`;
}
