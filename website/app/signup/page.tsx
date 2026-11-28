import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/auth/AuthForm';
import { ConfigMissing } from '@/components/hq/ui';
import { supabaseEnv } from '@/lib/supabase/config';
import { checkAuthReachable } from '@/lib/supabase/health';
import { createClient } from '@/lib/supabase/server';

export default async function SignupPage() {
  if (!supabaseEnv()) return <ConfigMissing />;
  const reachability = await checkAuthReachable();
  let user = null;
  try {
    const supabase = await createClient();
    user = (await supabase.auth.getUser()).data.user;
  } catch {
    user = null;
  }
  if (user) redirect('/app');
  return <AuthForm mode="signup" next="/app" notice={reachability.message ?? undefined} />;
}
