// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ChiselView from './ChiselView';

const mocks = vi.hoisted(() => ({ status: vi.fn(), start: vi.fn(), socket: vi.fn(), cancel: vi.fn(), post: vi.fn(), api: vi.fn(), saved: { turns: [], background: [], contextStart: 0 } as Record<string, unknown> }));
vi.mock('../lib/sidecar', () => ({
  api: mocks.api, engineStatus: mocks.status, startEngine: mocks.start, agentSocket: mocks.socket,
  agentArtifactBlob: vi.fn(async () => new Blob(['verified'])),
  cancelAgentRun: mocks.cancel, apiPost: mocks.post, saveNote: vi.fn(),
  getLibrary: vi.fn(async () => [{ id: 'model', category: 'text', ready: true, path: '/model', engine: 'gguf', name: 'Test model' }]),
}));
vi.mock('../lib/inference', () => ({ useInference: () => ({ info: null, values: {}, setValues: vi.fn(), refresh: vi.fn() }) }));
vi.mock('../lib/useSettings', () => ({ useSettings: () => ({ agent_device_access: true }) }));
vi.mock('../lib/useTalk', () => ({ useTalk: () => ({ ready: false }), describeTalk: () => '' }));
vi.mock('../lib/handoff', () => ({ takeHandoff: () => null, onHandoffSignal: () => () => {} }));
vi.mock('../components/AgentLivePreview', () => ({ default: () => null }));
vi.mock('../components/InferenceControls', () => ({ default: () => null }));
vi.mock('../components/PendingInteractions', () => ({ default: () => <div aria-label="Pending task approvals and questions" /> }));
vi.mock('../components/Dictate', () => ({ default: () => null }));
vi.mock('../components/AddFromDisk', () => ({ default: () => null }));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let ws: { onopen?: () => void; onmessage?: (event: { data: string }) => void; onclose?: () => void; send: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
const button = (name: string) => [...host.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === name || b.textContent === name)!;
async function type(text: string) {
  const input = host.querySelector('textarea')!;
  await act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function send(text: string) {
  await type(text); await act(() => button('Send').click());
  await act(() => ws.onopen?.());
}
async function event(message: object) { await act(() => ws.onmessage?.({ data: JSON.stringify(message) })); }
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); localStorage.clear(); vi.clearAllMocks();
  mocks.status.mockResolvedValue({ running: true, model_path: '/model' });
  mocks.saved = { turns: [], background: [], contextStart: 0 };
  mocks.api.mockImplementation(async () => mocks.saved);
  mocks.post.mockImplementation(async (path: string, value: Record<string, unknown>) => {
    if (path === '/api/agent/conversation') { mocks.saved = JSON.parse(JSON.stringify(value)); return { saved: true }; }
    return { used: 20, limit: 10000 };
  }); mocks.start.mockResolvedValue({}); mocks.cancel.mockResolvedValue({ cancelled: true });
  ws = { send: vi.fn(), close: vi.fn() }; mocks.socket.mockResolvedValue(ws);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(() => root.render(<ChiselView />));
});
afterEach(async () => { await act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('shows a greeting as a reply, retains it across follow-ups and restores after remount', async () => {
  await send('Ready to work?');
  expect(JSON.parse(ws.send.mock.calls[0][0]).context).toEqual([]);
  await event({ type: 'done', graph: { goal: 'Ready to work?', tasks: {}, start_node_ids: [], response: 'Ready. What shall we do?' } });
  expect(host.textContent).toContain('Ready. What shall we do?');
  expect(host.textContent).not.toContain('No plan came back');
  expect(host.textContent).toContain('No tools used');
  await send('Write notes.txt');
  const context = JSON.parse(ws.send.mock.calls[1][0]).context;
  expect(context).toEqual([{ role: 'user', content: 'Ready to work?' }, { role: 'assistant', content: 'Ready. What shall we do?' }]);
  await event({ type: 'done', graph: { goal: 'Write notes.txt', tasks: { save: { id: 'save', description: 'Save notes', tool_id: 'fs_write', args: { path: 'notes.txt' }, dependencies: [], status: 'completed', output: 'Saved /workspace/notes.txt', error: null } }, start_node_ids: ['save'], response: 'Saved notes.' } });
  expect(host.textContent).toContain('/workspace/notes.txt');
  await act(() => root.unmount()); root = createRoot(host); await act(() => root.render(<ChiselView />));
  expect(host.textContent).toContain('Ready to work?'); expect(host.textContent).toContain('Saved notes.');
  expect(mocks.socket).toHaveBeenCalledTimes(2);
  await send('Edit that file');
  expect(JSON.parse(ws.send.mock.calls[2][0]).context.some((m: { role: string; content: string }) => m.role === 'tool' && m.content.includes('/workspace/notes.txt'))).toBe(true);
});

it('loads a selected model, blocks sending during loading, and reports load failures', async () => {
  mocks.status.mockResolvedValue({ running: false });
  let rejectLoad!: (reason: Error) => void;
  mocks.start.mockImplementation(() => new Promise((_resolve, reject) => { rejectLoad = reject; }));
  const select = host.querySelector('select[aria-label="Chisel model"]')!;
  await act(() => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, '/model'); select.dispatchEvent(new Event('change', { bubbles: true })); });
  await type('Hello'); expect(button('Send').disabled).toBe(true);
  await act(() => rejectLoad(new Error('Insufficient memory')));
  expect(host.textContent).toContain('Insufficient memory'); expect(mocks.socket).not.toHaveBeenCalled();
});

it('keeps denied actions visible and never labels their work successful', async () => {
  await send('Create notes');
  await event({ type: 'done', graph: { goal: 'Create notes', tasks: { save: { id: 'save', description: 'Create notes', tool_id: 'fs_write', args: {}, dependencies: [], status: 'failed', output: null, error: 'Permission denied' } }, start_node_ids: [] } });
  expect(host.textContent).toContain('Permission denied'); expect(host.textContent).toContain('0/1 actions completed');
  expect(host.textContent).toContain('Some actions need attention');
  expect(host.querySelector('[aria-label="Pending task approvals and questions"]')).not.toBeNull();
});

it('confirms stopping at the engine before allowing another message and ignores late replies', async () => {
  await send('Create notes'); await act(() => button('Stop').click());
  expect(mocks.cancel).toHaveBeenCalledTimes(1); expect(host.textContent).toContain('Stopped');
  await event({ type: 'done', graph: { tasks: {}, response: 'Late result' } });
  expect(host.textContent).not.toContain('Late result');
});

it('keeps work active when cancellation cannot be confirmed', async () => {
  await send('Create notes'); mocks.cancel.mockRejectedValue(new Error('Offline'));
  await act(() => button('Stop').click());
  expect(host.textContent).toContain('may still be running'); expect(button('Stop')).toBeDefined();
});

it('shows live text before completion and clears the working indicator afterward', async () => {
  await send('Hello');
  await event({ type: 'assistant_text', text: 'Ready' });
  expect(host.textContent).toContain('Ready');
  expect(host.textContent).not.toContain('No tools used');
  expect(button('Stop')).toBeDefined();
  await event({ type: 'done', graph: { goal: 'Hello', tasks: {}, start_node_ids: [], response: 'Ready.' } });
  expect(host.textContent).toContain('No tools used');
  expect(button('Send')).toBeDefined();
});

it('offers verified file results as downloadable artifacts in the conversation', async () => {
  await send('Make a PDF');
  await event({ type: 'done', graph: { goal: 'Make a PDF', start_node_ids: [], tasks: {
    create: { id: 'create', tool_id: 'document_write', description: 'Make a PDF', args: {},
      dependencies: [], status: 'completed', error: null, output: 'Saved',
      artifacts: [{ name: 'notes.pdf', path: '/test/notes.pdf', size: 2000, modified_ns: 1 }] },
  }, response: 'Saved.' } });
  expect(host.textContent).toContain('notes.pdf');
  expect(button('Download')).toBeDefined(); expect(button('Preview')).toBeDefined();
});

it('does not pull the conversation down when someone has scrolled up', async () => {
  const scroll = vi.fn();
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = scroll;
  try {
    await send('Hello');
    const pane = host.querySelector('.overflow-y-auto') as HTMLElement;
    Object.defineProperty(pane, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(pane, 'clientHeight', { configurable: true, value: 300 });
    pane.scrollTop = 0;
    await act(() => pane.dispatchEvent(new Event('scroll', { bubbles: true })));
    scroll.mockClear();
    await event({ type: 'assistant_text', text: 'More reply text' });
    expect(scroll).not.toHaveBeenCalled();
  } finally { HTMLElement.prototype.scrollIntoView = original; }
});
