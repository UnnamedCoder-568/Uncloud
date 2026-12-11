import { createRoot } from 'react-dom/client';
import ChatView from '../src/views/ChatView';
import ImageGenerate from '../src/views/ImageGenerate';
import { InteractionProvider } from '../src/lib/interactions';
import '../src/index.css';
import './ui-regressions.css';

// Isolated UI fixture. No real engine requests, model loads or file writes.
const params = new URLSearchParams(location.search);
const view = params.get('view') || 'image';
if (params.has('phone')) {
  createRoot(document.getElementById('root')!).render(<iframe title="Mobile Uncloud" src={`/dev/ui-regressions.html?view=${view}`}
    style={{ display: 'block', width: 390, height: 844, border: 0 }} />);
} else {
  document.documentElement.dataset.material = params.get('material') || 'glass';
  document.documentElement.dataset.theme = 'dark';
  document.documentElement.dataset.surface = 'web';
  const jobs = Array.from({ length: 6 }, (_, i) => ({ id: `fixture-${i}`, done: true, status: 'done',
    label: `Image ${i + 1}`, output_path: `/test/image-${i + 1}.png`, seed: 42 + i }));
  if (params.has('running')) {
    jobs.slice(1).forEach((job, i) => Object.assign(job, { done: false, status: i === 0 ? 'running' : 'pending' }));
  }
  localStorage.setItem('uncloud.image.jobs', JSON.stringify(jobs.map(j => j.id)));
  const model = { id: 'test-model', path: '/test/model', name: 'Fixture model', engine: view === 'chat' ? 'mlx' : 'mflux',
    category: view === 'chat' ? 'text' : 'image', ready: true, capabilities: ['text2img'], defaults: { steps: 8 } };
  const originalFetch = window.fetch;
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
    if (!url.pathname.startsWith('/api/')) return originalFetch(input, init);
    const p = url.pathname;
    if (p.startsWith('/api/image/output/')) {
      const index = Number(p.split('-').at(-1));
      return new Response(`<svg xmlns="http://www.w3.org/2000/svg" width="576" height="1024"><rect width="576" height="1024" fill="hsl(${index * 50} 45% 25%)"/><text x="288" y="512" fill="white" text-anchor="middle" font-size="64">Image ${index + 1}</text></svg>`, { headers: { 'Content-Type': 'image/svg+xml' } });
    }
    let body: unknown = [];
    if (p === '/api/library') body = [model];
    if (p.startsWith('/api/image/jobs/')) body = jobs.find(j => p.endsWith(j.id));
    if (p === '/api/image/stop') {
      const job = jobs.find(j => j.id === url.searchParams.get('job_id') && !j.done);
      if (job) Object.assign(job, { done: true, status: 'cancelled' });
      body = { stopped: job ? [job.id] : [] };
    }
    if (p === '/api/engine/status') body = { running: true, model_path: model.path, engine: model.engine, context_limit: 8192 };
    if (p === '/api/permissions') body = { policy: { network: 'ask_category' } };
    if (p === '/api/inference') body = { saved: { version: 1, defaults: {}, presets: {} }, active: { model_path: model.path,
      engine: model.engine, context_limit: 8192, profile: { parameters: {}, sources: {}, capabilities: { fields: [],
        reasoning: { levels: ['auto', 'off', 'on'], explanation: 'Fixture', mechanism: 'template' } } } } };
    if (p === '/api/chat/context') body = { used: 495, limit: 8192, exact: true };
    if (p === '/api/conversations') body = { conversations: [], unreadable: 0, secure: true };
    return Response.json(body ?? {});
  };
  createRoot(document.getElementById('root')!).render(<div className="app-shell flex">
    <aside className="rail" style={{ zIndex: 20 }}><div className="titlebar">Uncloud</div><div className="rail-body">
      <p className="rail-label">Mock engine · UI check</p><a className="rail-row" href="?view=chat">Chat</a>
      <a className="rail-row" href="?view=image">Image</a></div></aside>
    <main className="flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col"><div className="titlebar">{view === 'chat' ? 'Chat' : 'Image'}</div>
      <div className="flex-1 min-h-0"><InteractionProvider>{view === 'chat' ? <ChatView /> : <ImageGenerate />}</InteractionProvider></div>
    </main></div>);
}
