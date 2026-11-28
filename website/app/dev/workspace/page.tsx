import { notFound } from 'next/navigation';
import { CommandCenter } from '@/components/command/CommandCenter';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Workspace prototype — AgentHQ',
  robots: { index: false, follow: false },
};

export default function WorkspacePrototypePage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <CommandCenter />;
}
