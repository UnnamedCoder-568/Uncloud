import { createRoot } from 'react-dom/client';
import ChiselView from '../src/views/ChiselView';
import { InteractionProvider } from '../src/lib/interactions';
import '../src/index.css';

// Local visual test entry. The test browser supplies an isolated fake engine.
createRoot(document.getElementById('root')!).render(
  <div style={{ height: '100dvh', background: 'var(--bg)', color: 'var(--text)' }}>
    <InteractionProvider><ChiselView /></InteractionProvider>
  </div>,
);
