'use server';

import { validateEarlyAccess } from './earlyAccessRequest';
import { supabaseEnv } from './supabase/config';
import { createClient } from './supabase/server';

export interface EarlyAccessState {
  status: 'idle' | 'success' | 'error';
  message: string;
  email?: string;
  company?: string;
  useCase?: string;
}

function failureMessage(error: { code?: string; message?: string; details?: string } | null): string {
  const code = error?.code ?? '';
  const message = `${error?.message ?? ''} ${error?.details ?? ''}`;
  if (code === '23505' || /already_recorded|duplicate key/i.test(message)) {
    return 'That email is already recorded. No second request was added.';
  }
  if (/fetch failed|failed to fetch|network|ECONN|ENOTFOUND/i.test(message)) {
    return 'We could not reach the database. Nothing was recorded.';
  }
  if (
    code === 'PGRST202'
    || code === 'PGRST205'
    || code === '42883'
    || /request_early_access|schema cache|function/i.test(message)
  ) {
    return 'The early-access list is not available in this database yet. Nothing was recorded.';
  }
  return 'We could not record your request. Nothing was saved.';
}

export async function requestEarlyAccess(
  _prev: EarlyAccessState,
  formData: FormData,
): Promise<EarlyAccessState> {
  const parsed = validateEarlyAccess({
    email: String(formData.get('email') ?? ''),
    company: String(formData.get('company') ?? ''),
    useCase: String(formData.get('useCase') ?? ''),
    honeypot: String(formData.get('company_website') ?? ''),
  });
  const fields = {
    email: parsed.ok ? parsed.value.email : String(formData.get('email') ?? ''),
    company: parsed.ok ? parsed.value.company ?? '' : String(formData.get('company') ?? ''),
    useCase: parsed.ok ? parsed.value.useCase ?? '' : String(formData.get('useCase') ?? ''),
  };
  if (!parsed.ok) return { status: 'error', message: parsed.message, ...fields };

  if (!supabaseEnv()) {
    return { status: 'error', message: 'This environment has no database connection. Nothing was recorded.', ...fields };
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('request_early_access', {
      p_email: parsed.value.email,
      p_company: parsed.value.company,
      p_use_case: parsed.value.useCase,
    });
    const id = typeof data === 'string' ? data : '';
    if (error || !/^[0-9a-f-]{36}$/i.test(id)) {
      return { status: 'error', message: failureMessage(error), ...fields };
    }
    return {
      status: 'success',
      message: `Your early-access request was recorded for ${parsed.value.email}. This does not create an account.`,
    };
  } catch {
    return { status: 'error', message: 'We could not reach the database. Nothing was recorded.', ...fields };
  }
}
