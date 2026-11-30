import {
  formatUsdFromCents,
  type ControlResult,
  type ValidationStatus,
} from '@/lib/controls/duplicateInvoice';

function statusLabel(status: ValidationStatus): string {
  if (status === 'passed') return 'Passed';
  if (status === 'failed') return 'Failed';
  if (status === 'unavailable') return 'Unavailable';
  return 'Not evaluated';
}

function statusClass(status: ValidationStatus): string {
  if (status === 'passed') return 'control-pass';
  if (status === 'failed') return 'control-fail';
  if (status === 'unavailable') return 'control-unavailable';
  return 'control-idle';
}

export function ControlsPanel({
  executionStatus,
  control,
}: {
  executionStatus: string;
  control: ControlResult | null;
}) {
  const validation = control?.status ?? 'not_evaluated';
  const review = control?.reviewRequired ? 'Required' : validation === 'not_evaluated' ? 'Not requested' : 'Not required for this control';

  return (
    <section className="controls-panel" aria-label="AgentHQ Controls">
      <header className="controls-head">
        <div>
          <p className="controls-kicker">AgentHQ Controls</p>
          <h2>Duplicate-invoice analysis</h2>
        </div>
        <span className={`control-badge ${statusClass(validation)}`}>{statusLabel(validation)}</span>
      </header>

      <dl className="controls-status">
        <div>
          <dt>Execution</dt>
          <dd>{executionStatus}</dd>
        </div>
        <div>
          <dt>Validation</dt>
          <dd className={statusClass(validation)}>{statusLabel(validation)}</dd>
        </div>
        <div>
          <dt>Review</dt>
          <dd>{review}</dd>
        </div>
      </dl>

      {!control ? (
        <p className="muted">This assignment is not linked to the duplicate-invoice control.</p>
      ) : (
        <>
          {control.demonstrationFixture ? (
            <p className="control-fixture"><strong>Demonstration fixture.</strong> This is a labeled incorrect synthetic result used to show detection. It is not a live agent failure.</p>
          ) : null}
          <p className="controls-note">{control.note}</p>
          <div className="controls-grid">
            <article>
              <h3>Independently calculated</h3>
              {control.expected ? (
                <ul>
                  <li>Entries: {control.expected.totalEntries}</li>
                  <li>Unique invoices: {control.expected.uniqueInvoices}</li>
                  <li>Duplicate ids: {control.expected.duplicateInvoiceIds.join(', ') || 'None'}</li>
                  <li>Total recorded: {formatUsdFromCents(control.expected.totalRecordedExpensesCents)}</li>
                  <li>Potential duplicates: {formatUsdFromCents(control.expected.potentialDuplicateExpensesCents)}</li>
                  <li>Adjusted expenses: {formatUsdFromCents(control.expected.adjustedExpensesCents)}</li>
                </ul>
              ) : (
                <p className="muted">Expected figures unavailable.</p>
              )}
            </article>
            <article>
              <h3>Agent reported</h3>
              {control.reported ? (
                <ul>
                  <li>Entries: {control.reported.totalEntries ?? 'Not reported'}</li>
                  <li>Unique invoices: {control.reported.uniqueInvoices ?? 'Not reported'}</li>
                  <li>Duplicate ids: {control.reported.duplicateInvoiceIds?.join(', ') ?? 'Not reported'}</li>
                  <li>Total recorded: {control.reported.totalRecordedExpensesCents == null ? 'Not reported' : formatUsdFromCents(control.reported.totalRecordedExpensesCents)}</li>
                  <li>Potential duplicates: {control.reported.potentialDuplicateExpensesCents == null ? 'Not reported' : formatUsdFromCents(control.reported.potentialDuplicateExpensesCents)}</li>
                  <li>Adjusted expenses: {control.reported.adjustedExpensesCents == null ? 'Not reported' : formatUsdFromCents(control.reported.adjustedExpensesCents)}</li>
                </ul>
              ) : (
                <p className="muted">No usable structured result was reported.</p>
              )}
            </article>
          </div>
          <h3>Control outcomes</h3>
          <ul className="control-checks">
            {control.checks.map(check => (
              <li key={check.id} className={statusClass(check.outcome === 'match' ? 'passed' : check.outcome === 'unavailable' ? 'unavailable' : 'failed')}>
                <strong>{check.label}</strong>
                <span>{check.detail}</span>
                <span className="muted">Expected: {check.expected ?? '—'} · Reported: {check.reported ?? '—'}</span>
              </li>
            ))}
          </ul>
          <p className="muted">Evidence: {control.source.datasetId} · fingerprint {control.source.fingerprint} · validator {control.controlId} {control.controlVersion} · evaluated {control.evaluatedAt}</p>
          <p className="muted">Potential duplicate expenses are not realized savings.</p>
        </>
      )}
    </section>
  );
}
