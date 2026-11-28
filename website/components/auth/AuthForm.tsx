'use client';

import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authFailureMessage } from '@/lib/authErrors';
import { createClient } from '@/lib/supabase/client';
import { supabaseEnv } from '@/lib/supabase/config';

export function AuthForm({ mode, next, notice }: { mode: 'signin' | 'signup'; next: string; notice?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const signUp = mode === 'signup';

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const name = String(form.get('name') ?? '').trim();
    if (!email || !password) {
      setError('Email and password are required.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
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
      if (signUp) {
        const { data, error: signError } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { name } },
        });
        if (signError) {
          setError(authFailureMessage(signError, projectUrl));
          return;
        }
        if (!data.session) {
          setMessage('Check your email to confirm the account, then sign in.');
          return;
        }
      } else {
        const { error: signError } = await supabase.auth.signInWithPassword({ email, password });
        if (signError) {
          setError(authFailureMessage(signError, projectUrl));
          return;
        }
      }
      router.push(next);
      router.refresh();
    } catch (error) {
      setError(authFailureMessage(error, projectUrl));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="auth-screen">
      <form className="auth-card" onSubmit={onSubmit}>
        <Link href="/" className="side-logo">Agent<span>HQ</span></Link>
        <h1>{signUp ? 'Create your account' : 'Sign in'}</h1>
        <p className="muted">Same email and password as the mobile app. This is a personal account until organizations exist.</p>
        {notice ? <p className="form-error" role="alert">{notice}</p> : null}
        {signUp ? <label>Name<input name="name" autoComplete="name" required /></label> : null}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete={signUp ? 'new-password' : 'current-password'} required /></label>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {message ? <p role="status">{message}</p> : null}
        <button className="btn-lime" type="submit" disabled={pending}>{pending ? 'Please wait' : signUp ? 'Create account' : 'Sign in'}</button>
        {signUp ? <p className="muted">Already registered? <Link href="/login">Sign in</Link></p> : <p className="muted">No account? <Link href="/signup">Create one</Link></p>}
      </form>
    </main>
  );
}
