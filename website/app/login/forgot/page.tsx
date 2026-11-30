import { AuthForm } from '@/components/auth/AuthForm';
import { ConfigMissing } from '@/components/hq/ui';
import { supabaseEnv } from '@/lib/supabase/config';
import { checkAuthReachable } from '@/lib/supabase/health';

export default async function ForgotPasswordPage() {
  if (!supabaseEnv()) return <ConfigMissing />;
  const reachability = await checkAuthReachable();
  return <AuthForm mode="forgot" next="/login" notice={reachability.message ?? undefined} />;
}
