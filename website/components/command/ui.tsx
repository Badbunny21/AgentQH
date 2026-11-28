import { AGENT_GRADIENTS, initials } from '@/lib/ops';
import { connectionLabel, type Connection } from '@/lib/commandCenter/model';

export function Mark({ name, gradKey }: { name: string; gradKey: string }) {
  const colors = AGENT_GRADIENTS[gradKey] ?? AGENT_GRADIENTS.aa;
  return (
    <span className="cc-mark" style={{ background: `linear-gradient(135deg, ${colors[0]}, ${colors[1]})` }} aria-hidden>
      {initials(name)}
    </span>
  );
}

export function HumanMark({ name }: { name: string }) {
  return <span className="cc-human-mark" aria-hidden>{initials(name)}</span>;
}

export function ConnectionText({ connection }: { connection: Connection }) {
  return <span className={`cc-conn cc-conn-${connection}`}>{connectionLabel(connection)}</span>;
}
