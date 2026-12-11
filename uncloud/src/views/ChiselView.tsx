import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Send, Square, AudioLines, ShieldAlert, NotebookPen } from 'lucide-react';
import { api, apiPost, agentSocket, cancelAgentRun, getLibrary, startEngine, engineStatus, saveNote, agentArtifactBlob } from '../lib/sidecar';
import type { LocalModel } from '../lib/sidecar';
import { readWorkSession, decodeWorkSession, workContext, WORK_SESSION_KEY } from '../lib/chisel';
import type { AgentGraph, WorkTurn, WorkSession } from '../lib/chisel';
import { useInference } from '../lib/inference';
import { useSettings } from '../lib/useSettings';
import { onLibraryChange } from '../lib/library-changed';
import { onHandoffSignal, takeHandoff } from '../lib/handoff';
import { describeTalk, useTalk } from '../lib/useTalk';
import { compactAvailable } from '../lib/context';
import { downloadBlob } from '../lib/platform';
import ImagePreview from '../components/ImagePreview';
import PdfPreview from '../components/PdfPreview';
import { formatToolOutput } from '../lib/tool-output';
import AutoGrowTextarea from '../components/AutoGrowTextarea';
import InferenceControls from '../components/InferenceControls';
import AgentLivePreview from '../components/AgentLivePreview';
import ActivityOrb from '../components/ActivityOrb';
import Markdown from '../components/Markdown';
import PendingInteractions from '../components/PendingInteractions';
import Dictate from '../components/Dictate';
import ReplyVoice from '../components/ReplyVoice';
import AddFromDisk from '../components/AddFromDisk';

function CopyMessage({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <button aria-label="Copy message" className="pill h-7 text-xs opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:opacity-100"
    onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>
    {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}
  </button>;
}

function FileResult({ runId, taskId, index, file }: {
  runId: string; taskId: string; index: number; file: { name: string; size: number };
}) {
  const [url, setUrl] = useState('');
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const image = /\.(png|jpe?g|webp|gif)$/i.test(file.name);
  const pdf = /\.pdf$/i.test(file.name);
  useEffect(() => {
    if (!preview) return;
    let dead = false;
    let objectUrl = '';
    void agentArtifactBlob(runId, taskId, index).then(blob => {
      if (dead) return;
      if (pdf) setPdfBlob(blob);
      else { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }
    }).catch(e => { if (!dead) setError(String(e)); });
    return () => { dead = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [preview, runId, taskId, index, pdf]);
  return <div className="card p-3 my-3 min-w-0">
    <p className="text-sm break-words">{file.name} <span className="text-xs faint">{(file.size / 1024).toFixed(1)} KB</span></p>
    <div className="flex gap-2 mt-2">
      {(image || pdf) && <button className="pill text-xs" onClick={() => setPreview(v => !v)}>{preview ? 'Hide preview' : 'Preview'}</button>}
      <button className="pill text-xs" disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        try { downloadBlob(await agentArtifactBlob(runId, taskId, index), file.name); }
        catch (e) { setError(String(e)); } finally { setBusy(false); }
      }}>{busy ? 'Preparing…' : 'Download'}</button>
    </div>
    {preview && url && image && <ImagePreview src={url} alt={file.name} name={file.name} className="max-h-80 object-contain" />}
    {preview && pdfBlob && pdf && <PdfPreview blob={pdfBlob} name={file.name} />}
    {error && <p role="alert" className="text-xs text-rose-400 mt-2">{error}</p>}
  </div>;
}

function WorkResult({ graph, complete, runId }: { graph?: AgentGraph | null; complete: boolean; runId: string }) {
  const [noteError, setNoteError] = useState('');
  if (!graph) return null;
  const tasks = Object.values(graph.tasks);
  return <>
    {tasks.length > 0 && <details className="my-3" open={tasks.some(t => t.status === 'in_progress' || t.status === 'failed')}>
      <summary className="cursor-pointer text-xs muted">Work details · {tasks.filter(t => t.status === 'completed').length}/{tasks.length} actions completed</summary>
      <div className="flex flex-col gap-3 mt-3">
        {tasks.map(task => <section key={task.id} className="rounded-xl border border-[var(--border-soft)] p-3 min-w-0">
          <p className="text-sm">{task.description || task.tool_id}</p>
          <span className="text-[10px] faint">{task.tool_id} · {task.status}</span>
          {task.output && <details className="mt-2"><summary className="text-xs cursor-pointer muted">Result</summary>
            <pre className="whitespace-pre-wrap break-words text-xs font-mono overflow-x-auto mt-2">{formatToolOutput(task.output)}</pre>
            <div className="group flex items-center gap-2"><CopyMessage text={task.output} />
              <button className="pill h-7 text-xs" onClick={async () => {
                try { await saveNote(task.description || task.tool_id, task.output!); setNoteError('Note saved.'); }
                catch (e) { setNoteError(String(e)); }
              }}><NotebookPen size={12} /> Note</button>
            </div>
          </details>}
          {task.error && <p className="text-xs text-rose-400 mt-2">{task.error}</p>}
          {!!task.recovered_by?.length && <p className="text-xs muted">Recovered in later steps.</p>}
        </section>)}
      </div>
    </details>}
    {tasks.flatMap(task => (task.artifacts ?? []).map((file, index) =>
      <FileResult key={`${task.id}-${index}`} runId={runId} taskId={task.id} index={index} file={file} />))}
    {graph.response && <Markdown>{graph.response}</Markdown>}
    {complete && tasks.length === 0 && <p className="text-[10px] faint mt-2">No tools used</p>}
    {noteError && <p className="text-xs muted" role="status">{noteError}</p>}
  </>;
}

export default function ChiselView() {
  const [session, setSession] = useState(readWorkSession);
  const [restored, setRestored] = useState(false);
  const persistable = useRef(false);
  const saves = useRef(Promise.resolve());
  const sessionRef = useRef(session); sessionRef.current = session;
  const [goal, setGoal] = useState('');
  const [models, setModels] = useState<LocalModel[]>([]);
  const [loaded, setLoaded] = useState('');
  const [selected, setSelected] = useState(() => {
    try { return localStorage.getItem('uncloud.chisel.model') || ''; } catch { return ''; }
  });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState('');
  const [runId, setRunId] = useState<string | null>(null);
  const runRef = useRef<string | null>(null);
  const epoch = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const settle = useRef<((text: string) => void) | null>(null);
  const inference = useInference(loaded);
  const settings = useSettings();
  const [voice, setVoice] = useState(() => {
    try { return localStorage.getItem('uncloud.chisel.voice') || 'bm_george'; } catch { return 'bm_george'; }
  });
  const [usage, setUsage] = useState<{ used: number | null; limit: number } | null>(null);
  const [compacting, setCompacting] = useState(false);

  useEffect(() => () => {
    epoch.current++;
    wsRef.current?.close();
    settle.current?.('Conversation closed. Work remains with the engine.');
    settle.current = null;
  }, []);

  const context = [...session.background, ...workContext(session.turns.slice(session.contextStart))];
  const contextRef = useRef(context); contextRef.current = context;
  function record(id: string, update: Partial<WorkTurn>) {
    setSession(previous => {
      let changed = false;
      const turns = previous.turns.map(turn => {
        if (turn.id !== id || Object.entries(update).every(([key, value]) =>
          JSON.stringify(turn[key as keyof WorkTurn]) === JSON.stringify(value))) return turn;
        changed = true;
        return { ...turn, ...update };
      });
      return changed ? { ...previous, turns } : previous;
    });
  }
  function finish(text: string) {
    busyRef.current = false; setBusy(false);
    settle.current?.(text); settle.current = null;
  }
  async function readState() {
    const [library, status] = await Promise.all([getLibrary(), engineStatus()]);
    setModels(library.filter(m => m.category === 'text' && m.ready));
    setLoaded(status.running ? status.model_path || '' : '');
    return status;
  }
  useEffect(() => {
    void readState().catch(e => setError(String(e)));
    return onLibraryChange(() => { void readState().catch(e => setError(String(e))); });
  }, []);
  useEffect(() => {
    let alive = true;
    void api<WorkSession>('/api/agent/conversation').then(value => {
      if (!alive) return;
      // Migrate an earlier local preview only when the encrypted shelf is empty.
      setSession(value.turns?.length ? decodeWorkSession(value) : readWorkSession());
      persistable.current = true; setRestored(true);
    }).catch(() => {
      if (!alive) return;
      setStorageError('Saved conversation could not be opened. New messages will stay in this window.');
      setRestored(true);
    });
    return () => { alive = false; };
  }, []);
  function persist(value: WorkSession) {
    saves.current = saves.current.then(async () => {
      try {
        await apiPost('/api/agent/conversation', value);
        localStorage.removeItem(WORK_SESSION_KEY);
        setStorageError('');
      } catch { setStorageError('Conversation could not be saved. Keep this window open.'); }
    });
  }
  useEffect(() => {
    if (!restored || !persistable.current) return;
    const timer = setTimeout(() => persist(session), 150);
    return () => clearTimeout(timer);
  }, [session, restored]);
  useEffect(() => () => {
    if (persistable.current) persist(sessionRef.current);
  }, []);
  useEffect(() => {
    try { localStorage.setItem('uncloud.chisel.model', selected); localStorage.setItem('uncloud.chisel.voice', voice); }
    catch { /* Optional preferences. */ }
  }, [selected, voice]);
  useEffect(() => {
    if (following.current) end.current?.scrollIntoView?.({ block: 'end' });
  }, [session, busy, error]);
  useEffect(() => {
    if (!loaded || busy || compacting) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void apiPost<{ used: number | null; limit: number }>('/api/agent/context', {
        goal, context: contextRef.current, inference: inference.values,
      }, controller.signal).then(setUsage).catch(() => { if (!controller.signal.aborted) setUsage(null); });
    }, 550);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [loaded, busy, compacting, goal, session, inference.values]);

  async function loadModel(model: LocalModel) {
    if (busyRef.current || loading) return;
    setSelected(model.path); setLoading(true); setError('');
    try { await startEngine(model.path, model.engine); await readState(); }
    catch (e) {
      setError(`Could not load ${model.name}: ${String(e)}`);
      await readState().catch(() => setLoaded(''));
    }
    finally { setLoading(false); }
  }

  async function run(override?: string, handedModel?: { path: string; engine: string }) {
    const target = (override ?? goal).trim();
    if (!target || !restored || busyRef.current || loading || compacting) return;
    following.current = true;
    busyRef.current = true; setBusy(true); setError(''); setGoal('');
    const currentEpoch = ++epoch.current;
    const id = crypto.randomUUID().replaceAll('-', '');
    runRef.current = id; setRunId(id);
    const previous = contextRef.current;
    setSession(s => ({ ...s, turns: [...s.turns, { id, goal: target, status: 'working' }] }));
    let terminal = false;
    let responseText = '';
    function fail(message: string) {
      if (currentEpoch !== epoch.current || terminal) return;
      terminal = true; record(id, { status: 'error', error: message }); finish(message);
    }
    try {
      const current = await engineStatus();
      const desired = handedModel || models.find(m => m.path === selected);
      if (selected && !desired && selected !== current.model_path)
        throw new Error('The selected model is unavailable. Choose another model.');
      if (desired && (!current.running || current.model_path !== desired.path)) {
        setLoading(true); await startEngine(desired.path, desired.engine);
      } else if (!current.running) throw new Error('Choose a model to continue.');
      const ready = await readState(); setLoading(false);
      if (!ready.running || (desired && ready.model_path !== desired.path))
        throw new Error('The selected model did not finish loading. Choose a model and try again.');
      if (currentEpoch !== epoch.current) return;
      const ws = await agentSocket();
      if (currentEpoch !== epoch.current) { ws.close(); return; }
      wsRef.current = ws;
      ws.onopen = () => ws.send(JSON.stringify({ run_id: id, goal: target, context: previous,
        inference: inference.values, inherit_defaults: false }));
      ws.onmessage = ev => {
        if (currentEpoch !== epoch.current || terminal) return;
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'approval' || msg.type === 'question') window.dispatchEvent(new Event('uncloud.interaction'));
          if (msg.type === 'assistant_text' && typeof msg.text === 'string') {
            responseText = msg.text === '' ? '' : responseText + msg.text;
            record(id, { graph: { goal: target, tasks: {}, start_node_ids: [], response: responseText } });
          }
          if (msg.type === 'graph') record(id, { graph: { ...msg.graph, response: msg.graph.response || responseText } });
          if (msg.type === 'done') {
            terminal = true;
            const graph: AgentGraph = { ...msg.graph, response: msg.graph.response || responseText };
            const failed = Object.values(graph.tasks).some(t => t.status === 'failed' && !t.recovered_by?.length);
            record(id, { graph, status: failed ? 'error' : 'done',
              error: failed ? 'Some actions need attention. Review the work details.' : null });
            finish(graph.response || (failed ? 'Some actions need attention.' : 'Work finished. Review the results.'));
          }
          if (msg.type === 'error') fail(msg.message);
          if (msg.type === 'cancelled') {
            terminal = true; record(id, { status: 'stopped', ...(msg.graph ? { graph: msg.graph } : {}) }); finish('Stopped.');
          }
        } catch { fail('Could not read the engine response. Recorded actions are preserved.'); }
      };
      ws.onerror = () => fail('Connection to the engine was interrupted. Review recorded actions before retrying.');
      ws.onclose = () => fail('Connection closed before completion. Recorded actions are preserved; check progress before retrying.');
    } catch (e) { setLoading(false); fail(String(e).replace(/^Error:\s*/, '')); }
  }
  const runLatest = useRef(run); runLatest.current = run;
  const talk = useTalk(voice, said => new Promise<string>(resolve => {
    settle.current = resolve; void runLatest.current(said);
  }));

  async function stop() {
    if (!runRef.current || loading) return;
    const id = runRef.current;
    try { await cancelAgentRun(id); }
    catch (e) { setError(`Could not confirm cancellation: ${String(e)}. The work may still be running.`); return; }
    epoch.current++; wsRef.current?.close();
    record(id, { status: 'stopped' }); finish('Stopped.');
  }
  useEffect(() => {
    const claim = () => {
      const handoff = takeHandoff();
      if (!handoff || busyRef.current) return;
      setSession(s => ({ ...s, background: handoff.context, contextStart: s.turns.length }));
      contextRef.current = handoff.context;
      if (handoff.model) setSelected(handoff.model.path);
      void runLatest.current(handoff.goal, handoff.model ?? undefined);
    };
    if (!restored) return;
    claim(); return onHandoffSignal(claim);
  }, [restored]);
  useEffect(() => {
    const progress = (event: Event) => {
      const runs = (event as CustomEvent<Array<{ id: string; status: string; graph?: AgentGraph }>>).detail;
      const current = runs?.find(r => r.id === runRef.current ||
        (!runRef.current && sessionRef.current.turns.at(-1)?.id === r.id));
      if (!current) return;
      runRef.current = current.id; setRunId(current.id);
      const working = ['planning', 'running', 'waiting'].includes(current.status);
      record(current.id, { ...(current.graph ? { graph: current.graph } : {}),
        status: working ? 'working' : current.status === 'done' ? 'done' : current.status === 'cancelled' ? 'stopped' : 'error',
        ...(working || current.status === 'done' ? { error: null } : {}) });
      if (working) { busyRef.current = true; setBusy(true); }
      else finish(current.graph?.response || 'Review the recorded results.');
    };
    window.addEventListener('uncloud.agent-progress', progress);
    return () => window.removeEventListener('uncloud.agent-progress', progress);
  }, []);

  async function compact() {
    setCompacting(true); setError('');
    try {
      const result = await apiPost<{ summary: string }>('/api/context/compact', { messages: contextRef.current, inference: inference.values });
      const background = [{ role: 'user', content: result.summary }];
      const after = await apiPost<{ used: number | null; limit: number }>('/api/agent/context', { goal, context: background, inference: inference.values });
      if (after.used == null || usage?.used == null || after.used >= usage.used) throw new Error('Compaction did not reduce context. The original conversation is preserved.');
      setSession(s => ({ ...s, background, contextStart: s.turns.length })); setUsage(after);
    } catch (e) { setError(String(e)); } finally { setCompacting(false); }
  }
  const active = session.turns.find(t => t.id === runId);
  return <div className="h-full flex flex-col chisel-workspace">
    <header className="px-6 pt-5 pb-4 border-b border-[var(--border-soft)] flex items-start justify-between gap-4">
      <div><h1 className="text-2xl mb-1">Chisel</h1><p className="text-xs faint">Talk through an idea or ask Chisel to get something done.</p></div>
      <button className="pill text-xs" disabled={!restored || busy || loading || compacting} onClick={() => {
        setSession({ turns: [], background: [], contextStart: 0 }); setGoal(''); setError(''); setRunId(null); runRef.current = null; setUsage(null);
      }}>New conversation</button>
    </header>
    <details className="mx-6 mt-3 text-xs"><summary className="cursor-pointer muted">Model controls</summary>
      <div className="my-3 max-w-2xl"><InferenceControls info={inference.info} values={inference.values}
        onChange={inference.setValues} onRefresh={inference.refresh} /></div>
    </details>
    {settings?.agent_device_access === false && <p className="flex gap-2 mx-6 mt-2 text-xs text-amber-400"><ShieldAlert size={14} /> File tools stay in the Uncloud workspace. Device access is restricted; approvals still apply.</p>}
    {busy && <details className="mx-6 mt-2 text-xs"><summary className="cursor-pointer muted">Live activity preview</summary>
      <AgentLivePreview runId={runId} active={busy} />
    </details>}
    <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5" onScroll={event => {
      const pane = event.currentTarget;
      following.current = pane.scrollHeight - pane.clientHeight - pane.scrollTop < 96;
    }}><div className="max-w-[768px] mx-auto flex flex-col gap-6">
      {!session.turns.length && <p className="text-sm muted py-12 text-center">What would you like to work on?</p>}
      {session.turns.map(turn => <section key={turn.id} className="flex flex-col gap-4">
        <div className="group flex flex-col items-end gap-1"><div className="rounded-2xl bg-[var(--bg-inset)] px-4 py-3 max-w-[85%] whitespace-pre-wrap break-words text-sm">{turn.goal}</div><CopyMessage text={turn.goal} /></div>
        <div className="group min-w-0"><WorkResult graph={turn.graph} complete={turn.status !== 'working'} runId={turn.id} />
          {turn.graph?.response && <CopyMessage text={turn.graph.response} />}
          {turn.error && <><p role="alert" className="text-sm text-rose-400 mt-2">{turn.error}</p>
            <button className="pill text-xs mt-2" disabled={busy || loading} onClick={() => {
              setGoal(turn.goal); inputRef.current?.focus();
            }}>Revise request</button></>}
          {turn.status === 'stopped' && <p className="text-xs muted mt-2">Stopped · recorded actions are preserved.</p>}
        </div>
      </section>)}
      <PendingInteractions />
      <div ref={end} />
    </div></div>
    <div className="p-4 border-t border-[var(--border-soft)]"><div className="max-w-[768px] mx-auto">
      {(error || storageError) && <p role="alert" className="text-xs text-rose-400 mb-3">{error || storageError}</p>}
      {busy && <div role="status" className="flex items-center gap-2 text-xs muted mb-3"><ActivityOrb state="working" size={20} label="Working" />{loading ? 'Loading model…' : Object.values(active?.graph?.tasks ?? {}).some(t => t.status === 'in_progress') ? 'Working…' : 'Thinking…'}</div>}
      <div className="flex flex-wrap items-center gap-2 text-xs muted mb-3">
        <span role="status">{!restored ? 'Opening conversation…' : loading ? 'Loading model…' : loaded && (!selected || selected === loaded) ? 'Ready' : selected ? 'Selected model is not loaded' : 'Choose a model'}</span>
        <select aria-label="Chisel model" className="input text-xs max-w-xs" value={selected || loaded || ''} disabled={busy || loading || compacting}
          onChange={e => { const model = models.find(m => m.path === e.target.value); if (model) void loadModel(model); }}>
          <option value="" disabled>Choose a model…</option>
          {loaded && !models.some(m => m.path === loaded) && <option value={loaded}>{loaded.split(/[/\\]/).pop()}</option>}
          {models.map(m => <option key={m.id} value={m.path}>{m.name}</option>)}
        </select>
        <AddFromDisk label="Add from disk…" className="text-xs muted" />
        {usage?.used != null && <span className="ml-auto text-[10px]">{usage.used.toLocaleString()} / {usage.limit.toLocaleString()} context tokens</span>}
        {compactAvailable(usage?.used ?? null, usage?.limit ?? null) && <button className="pill" disabled={busy || loading || compacting} onClick={() => void compact()}>{compacting ? 'Compacting…' : 'Compact context'}</button>}
        {!!session.background.length && <details className="w-full text-[10px]"><summary>Included conversation context</summary><pre className="whitespace-pre-wrap max-h-40 overflow-auto">{JSON.stringify(session.background, null, 2)}</pre></details>}
      </div>
      <div className="chisel-composer flex items-end gap-2 card px-3 py-2">
        <AutoGrowTextarea inputRef={inputRef} value={goal} onChange={e => setGoal(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void run(); }
        }} placeholder="Ask anything, or describe the work…" rows={1} className="flex-1 bg-transparent outline-none resize-none text-sm py-1.5 max-h-40" />
        <Dictate title="Dictate a message" onText={text => setGoal(v => v ? `${v.trimEnd()} ${text}` : text)} />
        {talk.ready && <><ReplyVoice value={voice} onChange={setVoice} className="max-w-24 text-xs bg-transparent" />
          <button className="pill" onClick={talk.toggle} disabled={loading} aria-label={talk.active ? 'Stop talking' : 'Talk'}><AudioLines size={14} />{talk.active ? describeTalk(talk.state) : 'Talk'}</button></>}
        <button className="w-8 h-8 max-md:w-11 max-md:h-11 rounded-full btn-accent flex items-center justify-center disabled:opacity-30 shrink-0"
          aria-label={busy ? 'Stop' : 'Send'} title={busy ? 'Stop' : 'Send'} onClick={() => { if (busy) void stop(); else void run(); }}
          disabled={!restored || loading || compacting || (!busy && (!goal.trim() || (!loaded && !selected)))}>
          {busy ? <Square size={11} fill="currentColor" /> : <Send size={14} />}
        </button>
      </div>
    </div></div>
  </div>;
}
