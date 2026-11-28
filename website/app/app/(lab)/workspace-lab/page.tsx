import { notFound } from 'next/navigation';
import { LivingHQ } from '@/components/living/LivingHQ';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Living Headquarters — AgentHQ',
  robots: { index: false, follow: false },
};

export default function WorkspaceLabPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <LivingHQ />;
}
