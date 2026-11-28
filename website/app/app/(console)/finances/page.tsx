import { ErrorNote, Metric, PageHeader } from '@/components/hq/ui';
import { runtimeUsage } from '@/lib/ops';
import { currentUserId, loadCommands, loadMonthUsage, loadReports } from '@/lib/queries';

export default async function FinancesPage() {
  const userId = await currentUserId();
  const [usage, commands, reports] = await Promise.all([loadMonthUsage(userId), loadCommands(userId), loadReports(userId)]);
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const monthCommands = commands.ok ? commands.data.filter(command => Date.parse(command.updatedAt) >= start.getTime()) : [];
  let inputTokens = 0;
  let outputTokens = 0;
  let tokenReports = 0;
  if (reports.ok) {
    for (const report of reports.data) {
      const usageRow = runtimeUsage(report.step);
      if (!usageRow) continue;
      tokenReports += 1;
      inputTokens += usageRow.inputTokens ?? 0;
      outputTokens += usageRow.outputTokens ?? 0;
    }
  }

  return (
    <>
      <PageHeader eyebrow="Finances" title="Financial intelligence" description="Measured cost is shown only when a priced record exists. None of the figures below are a bill, a saving, or a return." />
      <section className="panel">
        <h2>Cost</h2>
        <p>Priced cost records: none. A report can include runtime token counts, and those counts are stored with cost left empty.</p>
        <p>The runtime has not supplied cost data that Agent HQ can total. Token counts are not converted into money.</p>
      </section>
      <section className="metric-grid">
        <Metric label="Agent replies this month" value={usage.messages.ok ? usage.messages.data.length : '—'} detail="Stored messages with role agent, since UTC month start" />
        <Metric label="Task runs this month" value={usage.tasks.ok ? usage.tasks.data.length : '—'} detail="Task-board rows with an execution time" />
        <Metric label="Assignments updated" value={commands.ok ? monthCommands.length : '—'} detail="Command rows updated since UTC month start" />
        <Metric label="Failed assignments" value={commands.ok ? monthCommands.filter(command => command.status === 'failed').length : '—'} detail="Status failed. Cost of those failures is unavailable." />
      </section>
      {!usage.messages.ok ? <ErrorNote message={usage.messages.error} /> : null}
      {!usage.tasks.ok ? <ErrorNote message={usage.tasks.error} /> : null}
      {!commands.ok ? <ErrorNote message={commands.error} /> : null}
      <section className="panel">
        <h2>Runtime-reported tokens</h2>
        {!reports.ok ? <ErrorNote message={reports.error} /> : tokenReports === 0 ? (
          <p>No loaded report included token counts.</p>
        ) : (
          <p>{tokenReports} reports included tokens. Input {inputTokens}. Output {outputTokens}. These totals are not a price, and they only cover the latest 200 reports.</p>
        )}
        <p className="muted">Estimated human time saved and operational value are not calculated.</p>
      </section>
    </>
  );
}
