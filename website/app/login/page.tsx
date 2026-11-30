import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/auth/AuthForm';
import { ConfigMissing } from '@/components/hq/ui';
import { supabaseEnv } from '@/lib/supabase/config';
import { checkAuthReachable } from '@/lib/supabase/health';
import { createClient } from '@/lib/supabase/server';

function safeNext(value: string | undefined) {
  return value && value.startsWith('/app') && !value.startsWith('//') ? value : '/app';
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  if (!supabaseEnv()) return <ConfigMissing />;
  const [reachability, params] = await Promise.all([checkAuthReachable(), searchParams]);
  let user = null;
  try {
    const supabase = await createClient();
    user = (await supabase.auth.getUser()).data.user;
  } catch {
    user = null;
  }
  if (user) redirect(safeNext(params.next));
  const notice = reachability.message
    ?? (params.error === 'auth_unreachable'
      ? 'Your session could not be verified because the authentication service did not respond. Try signing in again.'
      : params.error === 'confirm'
        ? 'The email link could not be completed. It may have expired or already been used. Request a new confirmation or password reset, then open the new link.'
        : undefined);
  return (
    <AuthForm
      mode="signin"
      next={safeNext(params.next)}
      notice={notice}
    />
  );
}
