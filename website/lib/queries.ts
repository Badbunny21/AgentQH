import { redirect } from 'next/navigation';
import { createClient } from './supabase/server';
import type {
  ActivityRecord,
  AgentRecord,
  CommandRecord,
  MessageRecord,
  QueryResult,
  ReportRecord,
  TaskRecord,
  WorkspaceLink,
  WorkspaceRecord,
} from './types';

type Row = Record<string, unknown>;

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function optionalText(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function toAgent(row: Row): AgentRecord {
  return {
    id: text(row.id),
    name: text(row.name, 'Unnamed agent'),
    role: text(row.role),
    gradKey: text(row.grad_key, 'aa'),
    status: text(row.status, 'offline'),
    activity: text(row.activity),
    origin: text(row.origin),
    bio: text(row.bio),
    avatarUrl: optionalText(row.avatar_url),
    createdAt: text(row.created_at),
    lastHeartbeatAt: optionalText(row.last_heartbeat_at),
    hasConnectionKey: typeof row.api_key_hash === 'string' && row.api_key_hash.length > 0,
  };
}

function toCommand(row: Row): CommandRecord {
  return {
    id: text(row.id),
    agentId: text(row.agent_id),
    command: text(row.command),
    status: text(row.status),
    progress: typeof row.progress === 'number' ? row.progress : null,
    result: optionalText(row.result),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at, text(row.created_at)),
  };
}

function toReport(row: Row): ReportRecord {
  return {
    id: text(row.id),
    commandId: optionalText(row.command_id),
    agentId: text(row.agent_id),
    kind: text(row.kind),
    message: optionalText(row.message),
    progress: typeof row.progress === 'number' ? row.progress : null,
    step: row.step ?? null,
    createdAt: text(row.created_at),
  };
}

function toTask(row: Row): TaskRecord {
  return {
    id: text(row.id),
    agentId: optionalText(row.agent_id),
    title: text(row.title),
    status: text(row.status, 'open'),
    done: Boolean(row.done),
    result: optionalText(row.result),
    executionError: optionalText(row.execution_error),
    executedAt: optionalText(row.executed_at),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at, text(row.created_at)),
  };
}

async function many(query: PromiseLike<{ data: Row[] | null; error: { message: string } | null }>): Promise<QueryResult<Row[]>> {
  const { data, error } = await query;
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: data ?? [] };
}

async function db() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function currentUserId() {
  const { user } = await db();
  if (!user) redirect('/login');
  return user.id;
}

export async function loadShell(): Promise<
  | { configured: true; user: null }
  | {
      configured: true;
      user: { id: string; email: string; name: string };
      workspaces: WorkspaceRecord[];
      attention: number | null;
    }
> {
  const { supabase, user } = await db();
  if (!user) return { configured: true, user: null };
  const [profile, workspaces, agents, commands, tasks] = await Promise.all([
    supabase.from('profiles').select('name,email').eq('id', user.id).maybeSingle(),
    many(supabase.from('workspaces').select('id,name,description,created_at').eq('user_id', user.id).order('created_at')),
    many(supabase.from('agents').select('id,status,last_heartbeat_at,name').eq('user_id', user.id)),
    many(supabase.from('agent_commands').select('id,status').eq('user_id', user.id).in('status', ['failed', 'needs_review']).limit(100)),
    many(supabase.from('tasks').select('id,done,execution_error').eq('user_id', user.id).limit(200)),
  ]);
  let attention: number | null = null;
  if (agents.ok && commands.ok && tasks.ok) {
    const expired = agents.data.filter(row => {
      const beat = optionalText(row.last_heartbeat_at);
      const time = beat ? Date.parse(beat) : Number.NaN;
      return Number.isFinite(time) && Date.now() - time > 10 * 60 * 1000;
    }).length;
    const taskErrors = tasks.data.filter(row => !row.done && text(row.execution_error).trim()).length;
    attention = commands.data.length + expired + taskErrors;
  }
  return {
    configured: true,
    user: {
      id: user.id,
      email: text(profile.data?.email, user.email ?? ''),
      name: text(profile.data?.name),
    },
    workspaces: workspaces.ok ? workspaces.data.map(row => ({
      id: text(row.id),
      name: text(row.name),
      description: text(row.description),
      createdAt: text(row.created_at),
    })) : [],
    attention,
  };
}

export async function loadRoster(userId: string) {
  const { supabase } = await db();
  const [agents, links, workspaces] = await Promise.all([
    many(supabase.from('agents').select('*').eq('user_id', userId).order('created_at')),
    many(supabase.from('workspace_agents').select('workspace_id,agent_id').eq('user_id', userId)),
    many(supabase.from('workspaces').select('id,name,description,created_at').eq('user_id', userId).order('created_at')),
  ]);
  return {
    agents: mapResult(agents, toAgent),
    links: mapResult(links, (row): WorkspaceLink => ({ workspaceId: text(row.workspace_id), agentId: text(row.agent_id) })),
    workspaces: mapResult(workspaces, (row): WorkspaceRecord => ({
      id: text(row.id), name: text(row.name), description: text(row.description), createdAt: text(row.created_at),
    })),
  };
}

export async function loadCommands(userId: string) {
  const { supabase } = await db();
  const result = await many(
    supabase.from('agent_commands').select('*').eq('user_id', userId).order('updated_at', { ascending: false }).limit(200),
  );
  return mapResult(result, toCommand);
}

export async function loadCommand(userId: string, id: string) {
  const { supabase } = await db();
  const { data, error } = await supabase.from('agent_commands').select('*').eq('user_id', userId).eq('id', id).maybeSingle();
  if (error) return { ok: false as const, error: error.message };
  if (!data) return { ok: true as const, data: null };
  return { ok: true as const, data: toCommand(data as Row) };
}

export async function loadReports(userId: string, commandId?: string) {
  const { supabase } = await db();
  let query = supabase.from('agent_reports').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(200);
  if (commandId) query = supabase.from('agent_reports').select('*').eq('user_id', userId).eq('command_id', commandId).order('created_at', { ascending: true }).limit(200);
  return mapResult(await many(query), toReport);
}

export async function loadReceipt(userId: string, commandId: string) {
  const { supabase } = await db();
  const { data, error } = await supabase.from('work_receipts').select('document,created_at').eq('user_id', userId).eq('command_id', commandId).maybeSingle();
  if (error) return { ok: false as const, error: error.message };
  if (!data) return { ok: true as const, data: null };
  const row = data as Row;
  const doc = (row.document && typeof row.document === 'object' ? row.document : {}) as Row;
  const provenance = (doc.provenance && typeof doc.provenance === 'object' ? doc.provenance : {}) as Row;
  return {
    ok: true as const,
    data: {
      text: text(doc.text),
      classification: text(provenance.classification),
      note: text(provenance.note),
      recordedAt: text(row.created_at),
    },
  };
}

export async function loadTasks(userId: string) {
  const { supabase } = await db();
  const result = await many(supabase.from('tasks').select('*').eq('user_id', userId).order('updated_at', { ascending: false }).limit(200));
  return mapResult(result, toTask);
}

export async function loadTask(userId: string, id: string) {
  const { supabase } = await db();
  const { data, error } = await supabase.from('tasks').select('*').eq('user_id', userId).eq('id', id).maybeSingle();
  if (error) return { ok: false as const, error: error.message };
  if (!data) return { ok: true as const, data: null };
  return { ok: true as const, data: toTask(data as Row) };
}

export async function loadActivities(userId: string) {
  const { supabase } = await db();
  const result = await many(supabase.from('activities').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(80));
  return mapResult(result, (row): ActivityRecord => ({
    id: text(row.id),
    agentId: optionalText(row.agent_id),
    taskId: optionalText(row.task_id),
    type: text(row.type),
    summary: text(row.summary),
    createdAt: text(row.created_at),
  }));
}

export async function loadMessages(userId: string, agentId: string) {
  const { supabase } = await db();
  const result = await many(
    supabase.from('messages').select('id,agent_id,role,text,created_at').eq('user_id', userId).eq('agent_id', agentId).order('created_at', { ascending: true }).limit(100),
  );
  return mapResult(result, (row): MessageRecord => ({
    id: text(row.id),
    agentId: text(row.agent_id),
    role: text(row.role),
    text: text(row.text),
    createdAt: text(row.created_at),
  }));
}

export async function loadMonthUsage(userId: string) {
  const { supabase } = await db();
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const iso = start.toISOString();
  const [messages, tasks] = await Promise.all([
    many(supabase.from('messages').select('id').eq('user_id', userId).eq('role', 'agent').gte('created_at', iso)),
    many(supabase.from('tasks').select('id').eq('user_id', userId).not('executed_at', 'is', null).gte('executed_at', iso)),
  ]);
  return { messages, tasks, since: iso };
}

function mapResult<T>(result: QueryResult<Row[]>, map: (row: Row) => T): QueryResult<T[]> {
  if (!result.ok) return result;
  return { ok: true, data: result.data.map(map) };
}
