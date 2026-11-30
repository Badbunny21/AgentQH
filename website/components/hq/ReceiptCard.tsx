import { ControlsPanel } from '@/components/hq/ControlsPanel';
import { formatCost, formatUsage } from '@/lib/receiptMetrics';
import type { ControlResult, ValidationStatus } from '@/lib/controls/duplicateInvoice';

type Doc = Record<string, unknown>;

function obj(value: unknown): Doc {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Doc) : {};
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function utc(iso: string | null): string {
  if (!iso) return 'Not reported';
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return 'Not reported';
  const d = new Date(time);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} UTC`;
}

function duration(start: string | null, end: string | null): string {
  if (!start || !end) return 'Not reported';
  const ms = Date.parse(end) - Date.parse(start);
  if (Number.isNaN(ms) || ms < 0) return 'Not reported';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} min ${rest} sec` : `${minutes} min`;
}

const EVENT_LABEL: Record<string, string> = {
  lease: 'Assignment claimed',
  ack: 'Assignment accepted',
  progress: 'Progress update',
  result: 'Result reported',
  error: 'Error reported',
  cancel_confirmed: 'Stop confirmed',
};

function eventLabel(type: string | null): string {
  if (!type) return 'Update';
  return EVENT_LABEL[type] ?? type.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
}


export function ReceiptCard({ document, recordedAt, currentUserId }: { document: Doc; recordedAt: string; currentUserId: string }) {
  const assignment = obj(document.assignment);
  const requester = obj(document.requester);
  const agent = obj(document.agent);
  const runtime = obj(document.runtime);
  const execution = obj(document.execution);
  const timing = obj(document.timing);
  const result = obj(document.result);
  const usage = obj(document.usage);
  const cost = obj(document.cost);
  const artifacts = obj(document.artifacts);
  const provenance = obj(document.provenance);
  const review = obj(document.humanReview);
  const controls = obj(document.controls);
  const controlResults = Array.isArray(controls.results) ? (controls.results as ControlResult[]) : [];
  const control = controlResults[0] ?? null;
  const validationStatus = (typeof controls.status === 'string' ? controls.status : control?.status ?? 'not_evaluated') as ValidationStatus;
  const events = Array.isArray(document.events) ? (document.events as unknown[]).map(obj) : [];

  const runtimeIds = Array.isArray(runtime.ids) ? runtime.ids.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
  const mixed = runtime.mixed === true || runtimeIds.length > 1;
  const includesEmulator = runtime.emulator === true || runtimeIds.includes('development-emulator') || provenance.classification === 'development_emulator';
  const simulated = includesEmulator || mixed;
  const receiptId = str(document.receiptId) ?? '';
  const shortId = receiptId ? `WR-${receiptId.replace(/^wr_/, '').slice(0, 8).toUpperCase()}` : 'Receipt';
  const assignmentText = str(assignment.text) ?? 'Assignment';
  const requesterId = str(requester.userId);
  const agentName = str(agent.name);
  const displayTitle = agentName ? `Assignment to ${agentName}` : 'Assignment receipt';
  const assignedBy = requesterId && requesterId === currentUserId ? 'You' : requesterId ? 'Another account member' : 'Not reported';
  const runtimeLabel = mixed && includesEmulator
    ? `Mixed evidence (${runtimeIds.join(', ') || 'development emulator and another runtime'}). Not exclusively a live runtime.`
    : mixed
      ? `Mixed evidence (${runtimeIds.join(', ')})`
      : includesEmulator
        ? 'Development emulator (simulated, no real agent)'
        : str(runtime.id) ?? 'Not reported';
  const started = str(timing.startedAt);
  const completed = str(timing.completedAt);
  const items = Array.isArray(artifacts.items) ? (artifacts.items as unknown[]).map(obj).map(item => str(item.name)).filter((n): n is string => !!n) : [];
  const reviewRequired = controls.reviewRequired === true || review.status === 'pending' || control?.reviewRequired === true;
  const reviewLabel = reviewRequired ? 'Required' : 'Not requested';
  const resultText = result.available === true ? str(result.text) : null;
  const validationLabel = validationStatus === 'passed'
    ? 'Passed'
    : validationStatus === 'failed'
      ? 'Failed'
      : validationStatus === 'unavailable'
        ? 'Unavailable'
        : 'Not evaluated';

  const rows: Array<[string, string]> = [
    ['Assigned by', assignedBy],
    ['Executing agent', str(agent.name) ?? 'Not reported'],
    ['Runtime', runtimeLabel],
    ['Execution status', 'Completed'],
    ['Validation status', validationLabel],
    ['Review', reviewLabel],
    ['Requested', utc(str(timing.requestedAt))],
    ['Started', utc(started)],
    ['Completed', utc(completed)],
    ['Execution duration', duration(started, completed)],
    ['Token usage', formatUsage(usage)],
    ['Operating expense', formatCost(cost)],
    ['Artifacts', items.length ? items.join(', ') : 'None reported'],
  ];

  return (
    <article className="receipt" aria-label="Work receipt">
      <header className="receipt-head">
        <span className="receipt-brand">Agent<span>HQ</span></span>
        <span className="receipt-label">Work receipt</span>
      </header>
      {mixed && includesEmulator ? (
        <p className="receipt-sim"><strong>Mixed evidence.</strong> This assignment includes development-emulator output. A later runtime label does not make it a live-only run.</p>
      ) : includesEmulator ? (
        <p className="receipt-sim"><strong>Simulated run.</strong> The connector's development emulator produced this result. No real agent ran this assignment.</p>
      ) : null}
      <h3 className="receipt-title">{displayTitle}</h3>
      <p className="receipt-id">{shortId}</p>
      <dl className="receipt-rows">
        {rows.map(([label, value]) => (
          <div key={label} className="receipt-row">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section className="receipt-section">
        <h4>Result</h4>
        <p>{resultText ?? 'No result recorded.'}</p>
      </section>
      {control ? (
        <section className="receipt-section">
          <ControlsPanel executionStatus="Completed" control={control} />
        </section>
      ) : null}
      <section className="receipt-section">
        <h4>Supporting records</h4>
        <ul className="receipt-list">
          <li><strong>Original assignment</strong><span>{assignmentText}</span></li>
          <li><strong>Activity log</strong><span>{events.length} recorded {events.length === 1 ? 'event' : 'events'}</span></li>
        </ul>
        {events.length ? (
          <ol className="receipt-events">
            {events.map((event, index) => {
              const payload = obj(event.payload);
              const message = str(payload.message);
              return (
                <li key={str(event.eventId) ?? index}>
                  <strong>{eventLabel(str(event.eventType))}</strong>
                  {message ? <span>{message}</span> : null}
                  <time>{utc(str(event.recordedAt))}</time>
                </li>
              );
            })}
          </ol>
        ) : null}
      </section>
      <p className="receipt-note">Not independently verified. Not tamper-proof. Usage and expense appear only when the runtime reports them.</p>
      <details className="receipt-tech">
        <summary>Technical details</summary>
        <dl className="receipt-rows">
          <div className="receipt-row"><dt>Receipt ID</dt><dd className="mono">{receiptId || 'Not reported'}</dd></div>
          <div className="receipt-row"><dt>Assignment ID</dt><dd className="mono">{str(execution.assignmentId) ?? str(assignment.id) ?? 'Not reported'}</dd></div>
          <div className="receipt-row"><dt>Agent ID</dt><dd className="mono">{str(agent.id) ?? 'Not reported'}</dd></div>
          <div className="receipt-row"><dt>Requester ID</dt><dd className="mono">{requesterId ?? 'Not reported'}</dd></div>
          <div className="receipt-row"><dt>External run</dt><dd className="mono">{str(execution.externalRunId) ?? 'Not reported'}</dd></div>
          <div className="receipt-row"><dt>Runtime ID</dt><dd className="mono">{str(runtime.id) ?? 'Not reported'}</dd></div>
          <div className="receipt-row"><dt>Receipt stored</dt><dd>{utc(recordedAt)}</dd></div>
          <div className="receipt-row"><dt>Evidence class</dt><dd className="mono">{str(provenance.classification) ?? 'Not reported'}</dd></div>
        </dl>
        {str(provenance.note) ? <p className="muted">{str(provenance.note)}</p> : null}
      </details>
    </article>
  );
}
