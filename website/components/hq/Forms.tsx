'use client';

import { useActionState, useState } from 'react';
import { cancelAssignment, createAssignment, createWorkspace, registerAgent, updateProfileName } from '@/lib/actions';
import { createClient } from '@/lib/supabase/client';
import type { AgentRecord } from '@/lib/types';

function FieldError({ error }: { error?: string }) {
  if (!error) return null;
  return <p className="form-error" role="alert">{error}</p>;
}

export function AssignmentForm({ agents }: { agents: Pick<AgentRecord, 'id' | 'name'>[] }) {
  const [state, action, pending] = useActionState(createAssignment, null);
  if (agents.length === 0) return <p className="muted">Register an agent before queueing an assignment.</p>;
  return (
    <form action={action} className="stack-form">
      <label>
        Agent
        <select name="agentId" defaultValue={agents[0].id}>
          {agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
        </select>
      </label>
      <label>
        Assignment
        <textarea name="command" rows={4} maxLength={4000} required placeholder="Describe the work the runtime should do" />
      </label>
      <FieldError error={state?.error} />
      <button className="btn-lime" type="submit" disabled={pending}>{pending ? 'Queuing' : 'Queue assignment'}</button>
    </form>
  );
}

export function RegisterAgentForm() {
  const [state, action, pending] = useActionState(registerAgent, null);
  return (
    <form action={action} className="stack-form">
      <p className="muted">This creates the roster record in your account. It does not connect a runtime.</p>
      <label>Name<input name="name" required maxLength={80} /></label>
      <label>Specialization<input name="role" required maxLength={120} placeholder="Research, inbox, operations" /></label>
      <label>Framework or origin<input name="origin" maxLength={120} placeholder="Hermes" /></label>
      <label>Description<textarea name="bio" rows={3} maxLength={2000} /></label>
      <FieldError error={state?.error} />
      <button className="btn-lime" type="submit" disabled={pending}>{pending ? 'Saving' : 'Register agent'}</button>
    </form>
  );
}

export function WorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspace, null);
  return (
    <form action={action} className="stack-form">
      <label>Workspace name<input name="name" required maxLength={80} /></label>
      <label>Description<textarea name="description" rows={3} maxLength={500} /></label>
      <FieldError error={state?.error} />
      <button className="btn-lime" type="submit" disabled={pending}>{pending ? 'Saving' : 'Create workspace'}</button>
    </form>
  );
}

export function ProfileForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState(updateProfileName, null);
  return (
    <form action={action} className="stack-form">
      <label>Display name<input name="name" defaultValue={name} required maxLength={80} /></label>
      <FieldError error={state?.error} />
      <button className="btn-lime" type="submit" disabled={pending}>{pending ? 'Saving' : 'Save name'}</button>
    </form>
  );
}

export function CancelForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(cancelAssignment, null);
  return (
    <form action={action} className="stack-form">
      <input type="hidden" name="id" value={id} />
      <p className="muted">This marks the assignment cancelled in Agent HQ. It does not prove the runtime has stopped.</p>
      <FieldError error={state?.error} />
      <button className="btn-quiet" type="submit" disabled={pending}>{pending ? 'Updating' : 'Stop in Agent HQ'}</button>
    </form>
  );
}

export function ConnectKey({ agentId, hasKey }: { agentId: string; hasKey: boolean }) {
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function issue() {
    setPending(true);
    setError(null);
    const supabase = createClient();
    const { data, error: invokeError } = await supabase.functions.invoke('agent-key-issue', { body: { agentId } });
    setPending(false);
    if (invokeError || data?.error || typeof data?.apiKey !== 'string') {
      setError(invokeError?.message || data?.error || 'Could not issue a key. The edge function may not be deployed.');
      return;
    }
    setApiKey(data.apiKey);
  }

  return (
    <div className="stack-form">
      <p className="muted">
        {hasKey
          ? 'A key hash is already stored. Issuing another replaces it. The previous connector will stop authenticating.'
          : 'No connection key is stored for this agent.'}
      </p>
      <button className="btn-lime" type="button" onClick={issue} disabled={pending}>
        {pending ? 'Issuing' : hasKey ? 'Rotate connection key' : 'Issue connection key'}
      </button>
      <FieldError error={error ?? undefined} />
      {apiKey ? (
        <div className="secret" role="status">
          <p>Copy this key now. Agent HQ stores only its hash.</p>
          <code>{apiKey}</code>
        </div>
      ) : null}
    </div>
  );
}
