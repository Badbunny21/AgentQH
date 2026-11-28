import Link from 'next/link';
import { CommandStatus, PageHeader } from '@/components/hq/ui';
import { currentUserId, loadCommands, loadRoster } from '@/lib/queries';

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const query = ((await searchParams).q ?? '').trim();
  const userId = await currentUserId();
  const [roster, commands] = await Promise.all([loadRoster(userId), loadCommands(userId)]);
  const needle = query.toLowerCase();
  const agents = roster.agents.ok ? roster.agents.data.filter(agent => !needle || `${agent.name} ${agent.role} ${agent.origin}`.toLowerCase().includes(needle)) : [];
  const matches = commands.ok ? commands.data.filter(command => !needle || command.command.toLowerCase().includes(needle)) : [];

  return (
    <>
      <PageHeader eyebrow="Search" title={query ? `Results for “${query}”` : 'Search'} description="Search looks at agent name, role, origin, and assignment text in your account." />
      {!query ? <p className="muted">Type in the top search field.</p> : null}
      <section className="panel">
        <h2>Agents</h2>
        {!roster.agents.ok ? <p>{roster.agents.error}</p> : agents.length === 0 ? <p className="muted">No matching agents.</p> : (
          <ul className="feed">{agents.map(agent => <li key={agent.id}><Link href={`/app/workforce/${agent.id}`}>{agent.name}</Link><p className="muted">{agent.role}</p></li>)}</ul>
        )}
      </section>
      <section className="panel">
        <h2>Assignments</h2>
        {!commands.ok ? <p>{commands.error}</p> : matches.length === 0 ? <p className="muted">No matching assignments.</p> : (
          <ul className="feed">{matches.slice(0, 40).map(command => <li key={command.id}><Link href={`/app/tasks/${command.id}`}>{command.command}</Link><CommandStatus status={command.status} /></li>)}</ul>
        )}
      </section>
    </>
  );
}
