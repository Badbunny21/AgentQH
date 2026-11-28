import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/hq/AppShell';
import { ConfigMissing } from '@/components/hq/ui';
import { loadShell } from '@/lib/queries';
import { supabaseEnv } from '@/lib/supabase/config';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Agent HQ',
  description: 'Desktop headquarters for the agents in your account.',
};

export default async function AppLayout({ children }: { children: ReactNode }) {
  if (!supabaseEnv()) return <ConfigMissing />;
  const shell = await loadShell();
  if (!shell.user) redirect('/login');
  return (
    <Suspense fallback={<p className="muted">Loading headquarters</p>}>
      <AppShell email={shell.user.email} name={shell.user.name} workspaces={shell.workspaces} attention={shell.attention}>
        {children}
      </AppShell>
    </Suspense>
  );
}
