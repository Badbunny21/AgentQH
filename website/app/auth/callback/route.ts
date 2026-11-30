import { NextResponse } from 'next/server';
import { safeInternalPath } from '@/lib/authRedirect';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeInternalPath(url.searchParams.get('next'));
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  const fail = new URL('/login', url.origin);
  fail.searchParams.set('error', 'confirm');

  try {
    const supabase = await createClient();
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) return NextResponse.redirect(new URL(next, url.origin));
    } else if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: type as 'signup' | 'recovery' | 'invite' | 'email' | 'email_change',
      });
      if (!error) return NextResponse.redirect(new URL(next, url.origin));
    }
  } catch {
    return NextResponse.redirect(fail);
  }
  return NextResponse.redirect(fail);
}
