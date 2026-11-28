import { AutoRefresh } from '@/components/hq/AutoRefresh';
import { AssignmentForm } from '@/components/hq/Forms';
import { CommandTable, ErrorNote, PageHeader } from '@/components/hq/ui';
import { commandMatches, taskBoardLabel } from '@/lib/ops';
import { currentUserId, loadCommands, loadRoster, loadTasks } from '@/lib/queries';
import { activeWorkspace, scopedAgents, scopedCommands, scopedTasks } from '@/lib/scope';
import Link from 'next/link';

const FILTERS = ['', 'pending', 'claimed', 'acknowledged', 'in_progress', 'needs_review', 'done', 'failed', 'cancelled'];

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ workspace?: string; q?: string; status?: string }> }) {
  const params = await searchParams;
  const userId = await currentUserId();
  const [roster, commands, tasks] = await Promise.all([loadRoster(userId), loadCommands(userId), loadTasks(userId)]);
  const workspaceId = roster.workspaces.ok ? activeWorkspace(roster.workspaces.data, params.workspace) : null;
  const agents = roster.agents.ok ? scopedAgents(roster.agents.data, roster.links.ok ? roster.links.data : [], workspaceId) : [];
  const status = FILTERS.includes(params.status ?? '') ? (params.status ?? '') : '';
  const visible = commands.ok
    ? scopedCommands(commands.data, agents, workspaceId).filter(command => commandMatches(command, params.q ?? '', status || null))
    : [];
  const board = tasks.ok ? scopedTasks(tasks.data, agents, workspaceId) : [];

  return (
    <>
      <PageHeader eyebrow="Tasks" title="Assignments" description="The table is the command queue. The section below is the separate mobile task board and is not runtime telemetry." />
      <AutoRefresh />
      <form className="filters" action="/app/tasks">
        {params.workspace ? <input type="hidden" name="workspace" value={params.workspace} /> : null}
        <input name="q" defaultValue={params.q ?? ''} placeholder="Search assignment text" aria-label="Search assignment text" />
        <select name="status" defaultValue={status} aria-label="Assignment status">
          <option value="">All statuses</option>
          {FILTERS.filter(Boolean).map(item => <option key={item} value={item}>{item}</option>)}
        </select>
        <button className="btn-quiet" type="submit">Filter</button>
      </form>
      {!commands.ok ? <ErrorNote message={commands.error} /> : <CommandTable commands={visible} agents={agents} />}
      {commands.ok && commands.data.length === 200 ? <p className="muted">Showing the latest 200 assignments.</p> : null}
      <section className="panel">
        <h2>Queue an assignment</h2>
        <AssignmentForm agents={agents} />
      </section>
      <section className="panel">
        <h2>Mobile task board</h2>
        <p className="muted">These rows use open, doing, review, and done. They are not the agent command statuses.</p>
        {!tasks.ok ? <ErrorNote message={tasks.error} /> : board.length === 0 ? <p className="muted">No task-board rows in this view.</p> : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Title</th><th>Board state</th></tr></thead>
              <tbody>
                {board.map(task => (
                  <tr key={task.id}>
                    <td><Link href={`/app/tasks/${task.id}`}>{task.title}</Link></td>
                    <td>{taskBoardLabel(task)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
