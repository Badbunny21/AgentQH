'use server';

import { redirect } from 'next/navigation';
import { pickAgentStyle } from './ops';
import { createClient } from './supabase/server';

const OPEN = ['pending', 'claimed', 'acknowledged', 'in_progress'];

async function userClient() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function createAssignment(_prev: { error: string } | null, formData: FormData) {
  const agentId = String(formData.get('agentId') ?? '').trim();
  const command = String(formData.get('command') ?? '').trim();
  if (!agentId || !command) return { error: 'Choose an agent and describe the assignment.' };
  if (command.length > 4000) return { error: 'Assignments are limited to 4000 characters.' };
  const { supabase, user } = await userClient();
  if (!user) return { error: 'Sign in required.' };
  const { data, error } = await supabase.functions.invoke('agent-commands-create', {
    body: { agentId, command, clientKey: `web-${crypto.randomUUID()}` },
  });
  if (error) return { error: error.message };
  if (data?.error) return { error: String(data.error) };
  if (!data?.command?.id) return { error: 'The assignment was not created.' };
  redirect(`/app/tasks/${data.command.id}`);
}

export async function registerAgent(_prev: { error: string } | null, formData: FormData) {
  const name = String(formData.get('name') ?? '').trim();
  const role = String(formData.get('role') ?? '').trim();
  const origin = String(formData.get('origin') ?? '').trim() || 'Not reported';
  const bio = String(formData.get('bio') ?? '').trim();
  if (!name || !role) return { error: 'Name and specialization are required.' };
  if (name.length > 80 || role.length > 120 || bio.length > 2000) return { error: 'One of the fields is too long.' };
  const { supabase, user } = await userClient();
  if (!user) return { error: 'Sign in required.' };
  const style = pickAgentStyle(name);
  const { data, error } = await supabase.from('agents').insert({
    user_id: user.id,
    name,
    role,
    origin,
    bio,
    emblem: style.emblem,
    grad_key: style.gradKey,
    status: 'offline',
    activity: 'Not connected',
  }).select('id').single();
  if (error) return { error: error.message };
  redirect(`/app/workforce/${data.id}`);
}

export async function createWorkspace(_prev: { error: string } | null, formData: FormData) {
  const name = String(formData.get('name') ?? '').trim();
  const description = String(formData.get('description') ?? '').trim();
  if (!name) return { error: 'A workspace name is required.' };
  if (name.length > 80) return { error: 'Use a shorter workspace name.' };
  const { supabase, user } = await userClient();
  if (!user) return { error: 'Sign in required.' };
  const { error } = await supabase.from('workspaces').insert({
    user_id: user.id,
    name,
    description,
  });
  if (error) return { error: error.message };
  redirect('/app/clients');
}

export async function updateProfileName(_prev: { error: string } | null, formData: FormData) {
  const name = String(formData.get('name') ?? '').trim();
  if (!name || name.length > 80) return { error: 'Enter a name under 80 characters.' };
  const { supabase, user } = await userClient();
  if (!user) return { error: 'Sign in required.' };
  const { error } = await supabase.from('profiles').update({
    name,
    updated_at: new Date().toISOString(),
  }).eq('id', user.id);
  if (error) return { error: error.message };
  redirect('/app/settings');
}

export async function cancelAssignment(_prev: { error: string } | null, formData: FormData) {
  const id = String(formData.get('id') ?? '').trim();
  if (!id) return { error: 'Missing assignment.' };
  const { supabase, user } = await userClient();
  if (!user) return { error: 'Sign in required.' };
  const { data, error } = await supabase
    .from('agent_commands')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id)
    .in('status', OPEN)
    .select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'This assignment is no longer open, so it was not marked cancelled.' };
  redirect(`/app/tasks/${id}`);
}
