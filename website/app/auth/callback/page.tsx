'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { callbackSession } from '@/lib/authRedirect';
import { createClient } from '@/lib/supabase/client';

export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const session = callbackSession(window.location.href);
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      try {
        if (session.code) {
          const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(session.code);
          if (exchangeError) throw exchangeError;
        } else if (session.tokenHash && session.type) {
          const { error: verifyError } = await supabase.auth.verifyOtp({
            token_hash: session.tokenHash,
            type: session.type as 'signup' | 'recovery' | 'invite' | 'email' | 'email_change',
          });
          if (verifyError) throw verifyError;
        } else if (session.accessToken && session.refreshToken) {
          const { error: setError } = await supabase.auth.setSession({
            access_token: session.accessToken,
            refresh_token: session.refreshToken,
          });
          if (setError) throw setError;
        } else {
          throw new Error('The email link did not include a session.');
        }
        if (cancelled) return;
        window.history.replaceState(null, '', session.next);
        router.replace(session.next);
      } catch {
        if (!cancelled) {
          setError('The email link could not be completed. It may have expired or already been used. Request a new confirmation or password reset, then open the new link.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [router]);

  return (
    <main className="auth-screen">
      <section className="auth-card">
        <h1>Finishing sign-in</h1>
        {error ? <p className="form-error" role="alert">{error}</p> : <p className="muted" role="status">Checking the email link.</p>}
      </section>
    </main>
  );
}
