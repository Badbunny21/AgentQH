import Link from 'next/link';
import { AutoRefresh } from '@/components/hq/AutoRefresh';
import { EmptyState, ErrorNote, PageHeader } from '@/components/hq/ui';
import { attentionItems } from '@/lib/ops';
import { currentUserId, loadCommands, loadRoster, loadTasks } from '@/lib/queries';
import { activeWorkspace, scopedAgents, scopedCommands, scopedTasks } from '@/lib/scope';

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  const userId = await currentUserId();
  const requested = (await searchParams).workspace;
  const [roster, commands, tasks] = await Promise.all([loadRoster(userId), loadCommands(userId), loadTasks(userId)]);
  const failed = !roster.agents.ok || !commands.ok || !tasks.ok;
  const workspaceId = roster.workspaces.ok ? activeWorkspace(roster.workspaces.data, requested) : null;
  const agents = roster.agents.ok ? scopedAgents(roster.agents.data, roster.links.ok ? roster.links.data : [], workspaceId) : [];
  const items = failed ? [] : attentionItems({
    agents,
    commands: scopedCommands(commands.ok ? commands.data : [], agents, workspaceId),
    tasks: scopedTasks(tasks.ok ? tasks.data : [], agents, workspaceId),
  });

  return (
    <>
      <PageHeader eyebrow="Needs you" title="Human attention" description="Failed assignments, review requests, expired heartbeats, and task-board errors. There is no approval policy the runtime is required to obey." />
      <AutoRefresh />
      {!roster.agents.ok ? <ErrorNote message={roster.agents.error} /> : null}
      {!commands.ok ? <ErrorNote message={commands.error} /> : null}
      {!tasks.ok ? <ErrorNote message={tasks.error} /> : null}
      {!failed && items.length === 0 ? <EmptyState title="Nothing needs you" body="No failed assignments, review requests, expired heartbeats, or recorded task errors are in this view." /> : null}
      <ul className="attention">
        {items.map(item => (
          <li key={item.id}>
            <Link href={item.href}>{item.title}</Link>
            <p>{item.detail}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
