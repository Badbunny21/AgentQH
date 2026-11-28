import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  AGENT_GRADIENTS,
  COMMAND_STATUS_LABEL,
  agentPresence,
  formatWhen,
  initials,
} from '@/lib/ops';
import type { AgentRecord, CommandRecord } from '@/lib/types';

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {description ? <p className="lede">{description}</p> : null}
      </div>
      {action}
    </header>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="banner error" role="alert">
      <strong>Could not load this data.</strong>
      <p>{message}</p>
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p>{body}</p>
      {action}
    </div>
  );
}

export function Metric({ label, value, detail }: { label: string; value: string | number; detail: string }) {
  return (
    <article className="metric">
      <p className="eyebrow">{label}</p>
      <p className="metric-value">{value}</p>
      <p className="muted">{detail}</p>
    </article>
  );
}

export function AgentMark({ agent }: { agent: Pick<AgentRecord, 'name' | 'gradKey' | 'avatarUrl'> }) {
  const colors = AGENT_GRADIENTS[agent.gradKey] ?? AGENT_GRADIENTS.aa;
  if (agent.avatarUrl) {
    return <img className="avatar" src={agent.avatarUrl} alt="" />;
  }
  return (
    <span className="avatar" style={{ background: `linear-gradient(135deg, ${colors[0]}, ${colors[1]})` }} aria-hidden>
      {initials(agent.name)}
    </span>
  );
}

export function Presence({ agent }: { agent: Pick<AgentRecord, 'status' | 'lastHeartbeatAt'> }) {
  const presence = agentPresence(agent);
  return <span className={`pill ${presence.key}`}>{presence.label}</span>;
}

export function CommandStatus({ status }: { status: string }) {
  const label = COMMAND_STATUS_LABEL[status] ?? status;
  const tone = status === 'failed' ? 'expired' : status === 'needs_review' ? 'review' : status === 'done' ? 'live' : status === 'cancelled' ? 'offline' : 'neutral';
  return <span className={`pill ${tone}`}>{label}</span>;
}

export function CommandTable({ commands, agents }: { commands: CommandRecord[]; agents: AgentRecord[] }) {
  const names = new Map(agents.map(agent => [agent.id, agent.name]));
  if (commands.length === 0) {
    return <EmptyState title="No assignments" body="Assignments appear here after you queue one. An empty list is not the same as a finished workforce." />;
  }
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            <th>Assignment</th>
            <th>Agent</th>
            <th>Status</th>
            <th>Updated</th>
          </tr>
        </thead>
        <tbody>
          {commands.map(command => (
            <tr key={command.id}>
              <td><Link href={`/app/tasks/${command.id}`}>{command.command}</Link></td>
              <td>{names.get(command.agentId) ?? 'Unknown agent'}</td>
              <td><CommandStatus status={command.status} /></td>
              <td>{formatWhen(command.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Planned({ title, body }: { title: string; body: string }) {
  return (
    <section className="panel">
      <PageHeader eyebrow="Planned" title={title} description={body} />
      <p className="muted">Nothing on this page is enforced. There is no control to configure yet.</p>
    </section>
  );
}

export function ConfigMissing() {
  return (
    <main className="auth-screen">
      <section className="auth-card">
        <p className="eyebrow">Configuration</p>
        <h1>Supabase is not configured for the desktop app</h1>
        <p>
          Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in <code>website/.env.local</code>,
          or keep the same public values in the repository <code>.env</code> as <code>EXPO_PUBLIC_SUPABASE_URL</code> and <code>EXPO_PUBLIC_SUPABASE_ANON_KEY</code>.
        </p>
        <p className="muted">Use the anon key. Do not put a service-role key in either variable.</p>
      </section>
    </main>
  );
}
