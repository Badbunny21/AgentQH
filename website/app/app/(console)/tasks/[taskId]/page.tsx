import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AutoRefresh } from '@/components/hq/AutoRefresh';
import { CancelForm } from '@/components/hq/Forms';
import { CommandStatus, ErrorNote, PageHeader } from '@/components/hq/ui';
import { OPEN_COMMAND_STATUSES, formatWhen, runtimeUsage, taskBoardLabel } from '@/lib/ops';
import { currentUserId, loadCommand, loadReceipt, loadReports, loadRoster, loadTask } from '@/lib/queries';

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
        <PageHeader eyebrow="Assignment" title={command.data.command} description={agent ? agent.name : 'Agent record unavailable'} action={<CommandStatus status={command.data.status} />} />
        <AutoRefresh />
        <section className="panel">
          <p className="muted">Created {formatWhen(command.data.createdAt)} · Updated {formatWhen(command.data.updatedAt)}</p>
          {command.data.status === 'cancelled' ? <p>Stopped in Agent HQ. The runtime has not confirmed that it stopped.</p> : null}
          {command.data.progress !== null ? <p>Reported progress: {command.data.progress}. This number came from a report, not from an estimate.</p> : <p className="muted">No progress percentage has been reported.</p>}
          <h2>Result</h2>
          <p>{command.data.result || 'No result recorded.'}</p>
        </section>
        <section className="panel">
          <h2>Work receipt</h2>
          {!receipt.ok ? <ErrorNote message={receipt.error} /> : !receipt.data || !receipt.data.text ? <p className="muted">No receipt recorded yet. A receipt is stored only when a result is reported.</p> : (
            <>
              {receipt.data.classification === 'development_emulator' ? <p><strong>Development emulator.</strong> No agent runtime ran this assignment.</p> : null}
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: 0, font: 'inherit' }}>{receipt.data.text}</pre>
              {receipt.data.note ? <p className="muted">{receipt.data.note}</p> : null}
              <p className="muted">Receipt stored {formatWhen(receipt.data.recordedAt)}.</p>
            </>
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
