export interface AgentRecord {
  id: string;
  name: string;
  role: string;
  gradKey: string;
  status: string;
  activity: string;
  origin: string;
  bio: string;
  avatarUrl: string | null;
  createdAt: string;
  lastHeartbeatAt: string | null;
  hasConnectionKey: boolean;
}

export interface CommandRecord {
  id: string;
  agentId: string;
  command: string;
  status: string;
  progress: number | null;
  result: string | null;
  createdAt: string;
  updatedAt: string;
  cancelConfirmedAt?: string | null;
}

export interface ReportRecord {
  id: string;
  commandId: string | null;
  agentId: string;
  kind: string;
  message: string | null;
  progress: number | null;
  step: unknown;
  createdAt: string;
}

export interface TaskRecord {
  id: string;
  agentId: string | null;
  title: string;
  status: string;
  done: boolean;
  result: string | null;
  executionError: string | null;
  executedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityRecord {
  id: string;
  agentId: string | null;
  taskId: string | null;
  type: string;
  summary: string;
  createdAt: string;
}

export interface WorkspaceRecord {
  id: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface MessageRecord {
  id: string;
  agentId: string;
  role: string;
  text: string;
  createdAt: string;
}

export interface WorkspaceLink {
  workspaceId: string;
  agentId: string;
}

export type QueryResult<T> = { ok: true; data: T } | { ok: false; error: string };
