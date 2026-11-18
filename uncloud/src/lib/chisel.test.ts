// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { readWorkSession, workContext, WORK_SESSION_KEY } from './chisel';
import type { WorkTurn } from './chisel';
afterEach(() => localStorage.clear());
it('preserves real file outputs and failures in follow-up context', () => {
  const turns: WorkTurn[] = [{ id: '1', goal: 'Save notes', status: 'done', graph: { goal: 'Save notes',
    start_node_ids: [], tasks: { write: { id: 'write', description: 'Save', tool_id: 'fs_write',
      args: { path: 'notes.txt', content: 'beta' }, dependencies: [], status: 'completed', output: 'Saved /workspace/notes.txt', error: null } },
    response: 'Saved.' } }];
  const context = workContext(turns);
  expect(context[0]).toEqual({ role: 'user', content: 'Save notes' });
  expect(context[1].tool_calls?.[0].function.name).toBe('fs_write');
  expect(context[2]).toMatchObject({ role: 'tool', content: 'Saved /workspace/notes.txt', tool_call_id: context[1].tool_calls?.[0].id });
  expect(context[3].content).toBe('Saved.');
  expect(workContext([{ id: '2', goal: 'Another', status: 'error', error: 'Denied' }])).toHaveLength(1);
});
it('restores interrupted work without presenting it as completed or rerunning it', () => {
  localStorage.setItem(WORK_SESSION_KEY, JSON.stringify({ turns: [{ id: '1', goal: 'Work', status: 'working' }], background: [], contextStart: 0 }));
  expect(readWorkSession().turns[0]).toMatchObject({ status: 'stopped', error: expect.stringContaining('interrupted') });
});
it('keeps the original transcript when context has been compacted', () => {
  localStorage.setItem(WORK_SESSION_KEY, JSON.stringify({ turns: [{ id: '1', goal: 'Work', status: 'done' }], background: [{ role: 'user', content: 'Summary' }], contextStart: 1 }));
  expect(readWorkSession().turns).toHaveLength(1);
  expect(readWorkSession().contextStart).toBe(1);
});
it('recovers from corrupt storage', () => {
  localStorage.setItem(WORK_SESSION_KEY, '{');
  expect(readWorkSession()).toEqual({ turns: [], background: [], contextStart: 0 });
});
