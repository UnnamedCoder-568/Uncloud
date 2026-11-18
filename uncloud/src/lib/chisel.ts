export interface AgentTask {
  id: string; description: string; tool_id: string; args: Record<string, unknown>;
  dependencies: string[]; status: 'pending' | 'in_progress' | 'completed' | 'failed';
  output: string | null; error: string | null; recovered_by?: string[];
  executed_args?: Record<string, unknown> | null;
  artifacts?: { path: string; name: string; size: number; modified_ns: number }[];
}
export interface AgentGraph {
  goal: string; tasks: Record<string, AgentTask>; start_node_ids: string[]; response?: string | null;
}
export interface WorkTurn {
  id: string; goal: string; graph?: AgentGraph | null; error?: string | null;
  status: 'working' | 'done' | 'error' | 'stopped';
}
export interface WorkMessage {
  role: string; content: string; tool_call_id?: string;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
}
export interface WorkSession { turns: WorkTurn[]; background: WorkMessage[]; contextStart: number }
export const WORK_SESSION_KEY = 'uncloud.chisel.conversation.v1';

/** Recorded actions are evidence of work; prose remains an assistant reply. */
export function workContext(turns: WorkTurn[]): WorkMessage[] {
  return turns.flatMap(turn => {
    const messages: WorkMessage[] = [{ role: 'user', content: turn.goal }];
    const tasks = Object.values(turn.graph?.tasks ?? {});
    for (const task of tasks) {
      if (task.status !== 'completed' && task.status !== 'failed') continue;
      const id = `work_${turn.id}_${task.id}`;
      messages.push({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function',
        function: { name: task.tool_id, arguments: JSON.stringify(task.executed_args ?? task.args) } }] });
      messages.push({ role: 'tool', tool_call_id: id, content: task.status === 'completed'
        ? task.output || '' : JSON.stringify({ error: task.error || 'Action did not complete' }) });
    }
    if (turn.graph?.response) messages.push({ role: 'assistant', content: turn.graph.response });
    return messages;
  });
}

export function decodeWorkSession(saved: unknown): WorkSession {
  const empty = { turns: [], background: [], contextStart: 0 };
  try {
    if (!saved || typeof saved !== 'object') return empty;
    const value = saved as Partial<WorkSession>;
    if (!saved || !Array.isArray(value.turns)) return empty;
    const turns: WorkTurn[] = value.turns.filter((turn: WorkTurn) => turn && typeof turn.id === 'string'
      && typeof turn.goal === 'string' && (!turn.graph || (turn.graph.tasks
        && typeof turn.graph.tasks === 'object' && !Array.isArray(turn.graph.tasks))))
      .map((turn: WorkTurn) => turn.status === 'working' ? { ...turn, status: 'stopped',
        error: 'Connection interrupted. Review recorded actions before continuing.' } : turn);
    const background = Array.isArray(value.background) ? value.background.filter((m: WorkMessage) =>
      m && ['user', 'assistant', 'tool'].includes(m.role) && typeof m.content === 'string') : [];
    const contextStart = typeof value.contextStart === 'number' && Number.isInteger(value.contextStart) && value.contextStart >= 0
      && value.contextStart <= turns.length ? value.contextStart : 0;
    return { turns, background, contextStart };
  } catch { return empty; }
}

export function readWorkSession(): WorkSession {
  try { return decodeWorkSession(JSON.parse(localStorage.getItem(WORK_SESSION_KEY) || 'null')); }
  catch { return { turns: [], background: [], contextStart: 0 }; }
}
