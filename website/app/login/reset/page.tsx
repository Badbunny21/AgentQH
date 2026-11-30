import { AuthForm } from '@/components/auth/AuthForm';
import { ConfigMissing } from '@/components/hq/ui';
import { supabaseEnv } from '@/lib/supabase/config';
import { checkAuthReachable } from '@/lib/supabase/health';

export default async function ResetPasswordPage() {
  if (!supabaseEnv()) return <ConfigMissing />;
  const reachability = await checkAuthReachable();
  return <AuthForm mode="reset" next="/app" notice={reachability.message ?? undefined} />;
}
