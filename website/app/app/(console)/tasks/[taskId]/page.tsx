import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AutoRefresh } from '@/components/hq/AutoRefresh';
import { CancelStatus } from '@/components/hq/CancelStatus';
import { ControlsPanel } from '@/components/hq/ControlsPanel';
import { CancelForm } from '@/components/hq/Forms';
import { ReceiptCard } from '@/components/hq/ReceiptCard';
import { CommandStatus, ErrorNote, PageHeader } from '@/components/hq/ui';
import { OPEN_COMMAND_STATUSES, formatWhen, runtimeUsage, taskBoardLabel } from '@/lib/ops';
import { currentUserId, loadCommand, loadReceipt, loadReports, loadRoster, loadTask } from '@/lib/queries';
import type { ControlResult } from '@/lib/controls/duplicateInvoice';

export default async function TaskDetailPage({ params }: { params: Promise<{ taskId: string }> }) {
  const { taskId } = await params;
  const userId = await currentUserId();
  const [command, roster] = await Promise.all([loadCommand(userId, taskId), loadRoster(userId)]);
  if (!command.ok) return <ErrorNote message={command.error} />;
  if (command.data) {
    const [reports, receipt] = await Promise.all([loadReports(userId, command.data.id), loadReceipt(userId, command.data.id)]);
    const agent = roster.agents.ok ? roster.agents.data.find(item => item.id === command.data?.agentId) : undefined;
    const open = OPEN_COMMAND_STATUSES.includes(command.data.status as typeof OPEN_COMMAND_STATUSES[number]);
    return (
      <>
        <PageHeader eyebrow="Assignment" title={command.data.command.length > 70 ? (agent ? `Assignment to ${agent.name}` : 'Assignment') : command.data.command} description={agent ? agent.name : 'Agent record unavailable'} action={<CommandStatus status={command.data.status} />} />
        <AutoRefresh />
        <section className="panel">
          <details className="assignment-full"><summary>Full assignment text</summary><p>{command.data.command}</p></details>
          <p className="muted">Created {formatWhen(command.data.createdAt)} · Updated {formatWhen(command.data.updatedAt)}</p>
          <CancelStatus status={command.data.status} cancelConfirmedAt={command.data.cancelConfirmedAt} />
          {command.data.progress !== null ? <p>Reported progress: {command.data.progress}. This number came from a report, not from an estimate.</p> : <p className="muted">No progress percentage has been reported.</p>}
          <h2>Result</h2>
          <p>{command.data.result || 'No result recorded.'}</p>
        </section>
        {(() => {
          const document = receipt.ok && receipt.data ? receipt.data.document as Record<string, unknown> : null;
          const controls = document && typeof document.controls === 'object' && document.controls ? document.controls as Record<string, unknown> : null;
          const results = controls && Array.isArray(controls.results) ? controls.results as ControlResult[] : [];
          if (!results[0]) return null;
          return (
            <section className="panel">
              <ControlsPanel
                executionStatus={command.data.status === 'done' ? 'Completed' : command.data.status}
                control={results[0]}
              />
            </section>
          );
        })()}
        <section className="panel">
          {!receipt.ok ? <ErrorNote message={receipt.error} /> : !receipt.data ? <><h2>Work receipt</h2><p className="muted">No receipt recorded yet. A receipt is stored only when a result is reported.</p></> : (
            <ReceiptCard document={receipt.data.document} recordedAt={receipt.data.recordedAt} currentUserId={userId} />
          )}
        </section>
        <section className="panel">
          <h2>Execution reports</h2>
          {!reports.ok ? <ErrorNote message={reports.error} /> : reports.data.length === 0 ? <p className="muted">No reports yet.</p> : (
            <ul className="feed">
              {reports.data.map(report => {
                const usage = runtimeUsage(report.step);
                return (
                  <li key={report.id}>
                    <span className="pill neutral">{report.kind}</span>
                    <p>{report.message || 'No message'}</p>
                    {usage ? <p className="muted">Runtime-reported tokens: in {usage.inputTokens ?? '—'}, out {usage.outputTokens ?? '—'}. Cost: unavailable.</p> : null}
                    <time>{formatWhen(report.createdAt)}</time>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        {open ? (
          <section className="panel">
            <h2>Stop</h2>
            <CancelForm id={command.data.id} />
          </section>
        ) : null}
        {agent ? <p><Link href={`/app/workforce/${agent.id}`}>Back to {agent.name}</Link></p> : null}
      </>
    );
  }

  const task = await loadTask(userId, taskId);
  if (!task.ok) return <ErrorNote message={task.error} />;
  if (!task.data) notFound();
  return (
    <>
      <PageHeader eyebrow="Task board" title={task.data.title} description="This is a mobile task-board row, not a runtime assignment." />
      <section className="panel">
        <p>Board state: {taskBoardLabel(task.data)}</p>
        <p>Result: {task.data.result || 'No result recorded.'}</p>
        <p>Error: {task.data.executionError || 'None recorded.'}</p>
        <p className="muted">Updated {formatWhen(task.data.updatedAt)}</p>
      </section>
    </>
  );
}
