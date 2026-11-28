import { AGENT_GRADIENTS } from '@/lib/ops';
import type { Connection } from '@/lib/living/model';

export function monogram(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function Mark({ name, gradKey, size }: { name: string; gradKey: string; size: number }) {
  const pair = AGENT_GRADIENTS[gradKey] ?? AGENT_GRADIENTS.ab;
  return (
    <span
      className="lv-mark"
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${pair[0]}, ${pair[1]})`, fontSize: size < 34 ? 11 : 13 }}
      aria-hidden="true"
    >
      {monogram(name)}
    </span>
  );
}

export function Pip({ connection }: { connection: Connection }) {
  return <i className={`lv-pip lv-pip-${connection}`} aria-hidden="true" />;
}

export const PRESENCE_LABEL: Record<Connection, string> = {
  connected: 'Connected',
  expired: 'Heartbeat expired',
  offline: 'No heartbeat',
  unverified: 'Not verified',
};
