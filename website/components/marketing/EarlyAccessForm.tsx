'use client';

import { useActionState } from 'react';
import { requestEarlyAccess, type EarlyAccessState } from '@/lib/earlyAccess';
import { EARLY_ACCESS_USE_CASES } from '@/lib/earlyAccessRequest';

const INITIAL: EarlyAccessState = { status: 'idle', message: '' };

export function EarlyAccessForm() {
  const [state, action, pending] = useActionState(requestEarlyAccess, INITIAL);

  if (state.status === 'success') {
    return (
      <div className="access-confirm" role="status">
        <p className="eyebrow">Recorded</p>
        <h3>Request received</h3>
        <p>{state.message}</p>
      </div>
    );
  }

  return (
    <form className="access-form" action={action} aria-busy={pending} key={`${state.status}:${state.message}`}>
      <div className="hp" aria-hidden="true">
        <label>
          Company website
          <input name="company_website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <label>
        Email address
        <input
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          maxLength={320}
          placeholder="you@company.com"
          defaultValue={state.email ?? ''}
          aria-invalid={state.status === 'error' && /email/i.test(state.message) ? true : undefined}
          disabled={pending}
        />
      </label>
      <label>
        Company name <span>optional</span>
        <input
          name="company"
          type="text"
          autoComplete="organization"
          maxLength={120}
          defaultValue={state.company ?? ''}
          disabled={pending}
        />
      </label>
      <label>
        Intended use case <span>optional</span>
        <select name="useCase" defaultValue={state.useCase ?? ''} disabled={pending}>
          <option value="">Leave blank</option>
          {EARLY_ACCESS_USE_CASES.map(useCase => (
            <option key={useCase} value={useCase}>{useCase}</option>
          ))}
        </select>
      </label>
      {state.status === 'error' ? (
        <p className="form-error" role="alert">{state.message}</p>
      ) : null}
      <button className="btn-primary" type="submit" disabled={pending}>
        {pending ? 'Recording…' : 'Request early access'}
      </button>
      <p className="form-note">We only save this after the database accepts it. A request is not an account.</p>
    </form>
  );
}
