export const EARLY_ACCESS_USE_CASES = [
  'AI automation agency',
  'Finance team',
  'Research team',
  'Business operations',
  'Other',
] as const;

export type EarlyAccessUseCase = (typeof EARLY_ACCESS_USE_CASES)[number];

export interface EarlyAccessValue {
  email: string;
  company: string | null;
  useCase: EarlyAccessUseCase | null;
}

export type EarlyAccessValidation =
  | { ok: true; value: EarlyAccessValue }
  | { ok: false; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEarlyAccess(input: {
  email?: string;
  company?: string;
  useCase?: string;
  honeypot?: string;
}): EarlyAccessValidation {
  if ((input.honeypot ?? '').trim()) {
    return { ok: false, message: 'Nothing was recorded.' };
  }

  const email = (input.email ?? '').trim().toLowerCase();
  if (!email) return { ok: false, message: 'Enter an email address. Nothing was recorded.' };
  if (email.length > 320 || !EMAIL.test(email)) {
    return { ok: false, message: 'Enter a valid email address. Nothing was recorded.' };
  }

  const company = (input.company ?? '').trim();
  if (company.length > 120) {
    return { ok: false, message: 'Company name must be 120 characters or fewer. Nothing was recorded.' };
  }

  const useCase = (input.useCase ?? '').trim();
  if (useCase && !EARLY_ACCESS_USE_CASES.includes(useCase as EarlyAccessUseCase)) {
    return { ok: false, message: 'Choose a listed use case or leave it blank. Nothing was recorded.' };
  }

  return {
    ok: true,
    value: {
      email,
      company: company || null,
      useCase: (useCase || null) as EarlyAccessUseCase | null,
    },
  };
}
