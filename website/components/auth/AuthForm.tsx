'use client';

import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authFailureMessage, signupConfirmationMessage } from '@/lib/authErrors';
import { authCallbackUrl } from '@/lib/authRedirect';
import { createClient } from '@/lib/supabase/client';
import { supabaseEnv } from '@/lib/supabase/config';

export function AuthForm({
  mode,
  next,
  notice,
}: {
  mode: 'signin' | 'signup' | 'forgot' | 'reset';
  next: string;
  notice?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const signUp = mode === 'signup';
  const forgot = mode === 'forgot';
  const reset = mode === 'reset';

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const confirmation = String(form.get('confirmation') ?? '');
    const name = String(form.get('name') ?? '').trim();
    if (!forgot && !reset && (!email || !password)) {
      setError('Email and password are required.');
      return;
    }
    if (forgot && !email) {
      setError('Email is required.');
      return;
    }
    if ((signUp || reset) && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (!forgot && !reset && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (reset && password !== confirmation) {
      setError('The two passwords do not match. Nothing was changed.');
      return;
    }
    if (signUp && !name) {
      setError('Please enter your name.');
      return;
    }
    setPending(true);
    const projectUrl = supabaseEnv()?.url;
    try {
      const supabase = createClient();
      const redirectTo = authCallbackUrl(window.location.origin, forgot ? '/login/reset' : next);
      if (signUp) {
        const { data, error: signError } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { name }, emailRedirectTo: authCallbackUrl(window.location.origin, next) },
        });
        if (signError) {
          setError(authFailureMessage(signError, projectUrl));
          return;
        }
        if (!data.session) {
          const existingAccount = Array.isArray(data.user?.identities) && data.user.identities.length === 0;
          setMessage(signupConfirmationMessage(existingAccount));
          return;
        }
      } else if (forgot) {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
        if (resetError) {
          setError(authFailureMessage(resetError, projectUrl));
          return;
        }
        setMessage('If this email has an account on staging, a reset link is on its way. Open it on this site, then choose a new password. The link expires in about an hour.');
        return;
      } else if (reset) {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError || !userData.user) {
          setError('Open the reset link from your email first. This page cannot change a password without that link.');
          return;
        }
        const { error: updateError } = await supabase.auth.updateUser({ password });
        if (updateError) {
          setError(authFailureMessage(updateError, projectUrl));
          return;
        }
        setMessage('Password updated. You are signed in.');
      } else {
        const { error: signError } = await supabase.auth.signInWithPassword({ email, password });
        if (signError) {
          setError(authFailureMessage(signError, projectUrl));
          return;
        }
      }
      router.push(next);
      router.refresh();
    } catch (caught) {
      setError(authFailureMessage(caught, projectUrl));
    } finally {
      setPending(false);
    }
  }

  const title = signUp ? 'Create your account' : forgot ? 'Reset your password' : reset ? 'Choose a new password' : 'Sign in';
  const button = pending
    ? (signUp ? 'Creating account' : forgot ? 'Sending reset link' : reset ? 'Updating password' : 'Signing in')
    : (signUp ? 'Create account' : forgot ? 'Send reset link' : reset ? 'Update password' : 'Sign in');

  return (
    <main className="auth-screen">
      <form className="auth-card" onSubmit={onSubmit}>
        <Link href="/" className="side-logo">Agent<span>HQ</span></Link>
        <h1>{title}</h1>
        <p className="muted">This website uses the staging project. An account from the production mobile app is not available here.</p>
        {notice ? <p className="form-error" role="alert">{notice}</p> : null}
        {signUp ? <label>Name<input name="name" autoComplete="name" required /></label> : null}
        {reset ? null : <label>Email<input name="email" type="email" autoComplete="email" required /></label>}
        {forgot ? null : (
          <label>
            {reset ? 'New password' : 'Password'}
            <input name="password" type="password" autoComplete={signUp || reset ? 'new-password' : 'current-password'} required minLength={6} />
          </label>
        )}
        {reset ? (
          <label>
            Confirm new password
            <input name="confirmation" type="password" autoComplete="new-password" required minLength={6} />
          </label>
        ) : null}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {message ? <p className="form-note" role="status">{message}</p> : null}
        <button className="btn-lime" type="submit" disabled={pending}>{button}</button>
        {signUp ? <p className="muted">Already registered? <Link href="/login">Sign in</Link></p> : null}
        {mode === 'signin' ? (
          <p className="muted">
            No account? <Link href="/signup">Create one</Link>
            {' · '}
            <Link href="/login/forgot">Reset password</Link>
          </p>
        ) : null}
        {forgot || reset ? <p className="muted"><Link href="/login">Back to sign in</Link></p> : null}
      </form>
    </main>
  );
}
