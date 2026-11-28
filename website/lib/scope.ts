import type { AgentRecord, CommandRecord, TaskRecord, WorkspaceLink, WorkspaceRecord } from './types';

export function activeWorkspace(workspaces: WorkspaceRecord[], requested?: string) {
  if (!requested) return null;
  return workspaces.some(workspace => workspace.id === requested) ? requested : null;
}

export function scopedAgents(agents: AgentRecord[], links: WorkspaceLink[], workspaceId: string | null) {
  if (!workspaceId) return agents;
  const ids = new Set(links.filter(link => link.workspaceId === workspaceId).map(link => link.agentId));
  return agents.filter(agent => ids.has(agent.id));
}

export function scopedCommands(commands: CommandRecord[], agents: AgentRecord[], workspaceId: string | null) {
  if (!workspaceId) return commands;
  const ids = new Set(agents.map(agent => agent.id));
  return commands.filter(command => ids.has(command.agentId));
}

export function scopedTasks(tasks: TaskRecord[], agents: AgentRecord[], workspaceId: string | null) {
  if (!workspaceId) return tasks;
  const ids = new Set(agents.map(agent => agent.id));
  return tasks.filter(task => task.agentId !== null && ids.has(task.agentId));
}
