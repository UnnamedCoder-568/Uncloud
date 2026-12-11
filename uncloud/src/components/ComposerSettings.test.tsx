// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import ComposerSettings from './ComposerSettings';
import Panes from './Panes';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

it('escapes the composer, stays inside the workspace and repositions after resize', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  let left = 420;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { left: this.hasAttribute('data-chat-workspace') ? 260 : left,
      top: 680, right: 1000, bottom: 720, width: 32, height: 40 } as DOMRect;
  });
  const opened = vi.fn();
  await act(() => root.render(<div data-chat-workspace><div style={{ backdropFilter: 'blur(18px)' }}>
    <ComposerSettings onOpen={opened}><button>Inner control</button></ComposerSettings>
  </div></div>));
  const trigger = host.querySelector<HTMLButtonElement>('button')!;
  await act(() => trigger.click());
  const panel = document.querySelector<HTMLElement>('[role="region"]')!;
  expect(panel.parentElement).toBe(document.body);
  expect(panel.style.position).toBe('fixed');
  expect(Number.parseFloat(panel.style.left)).toBeGreaterThanOrEqual(268);
  expect(panel.style.maxHeight).toBe('520px');
  expect(opened).toHaveBeenCalledOnce();
  await act(() => panel.querySelector('button')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  expect(document.querySelector('[role="region"]')).toBe(panel);
  left = 990;
  await act(() => window.dispatchEvent(new Event('resize')));
  expect(Number.parseFloat(panel.style.left) + Number.parseFloat(panel.style.width)).toBeLessThanOrEqual(innerWidth - 8);
  await act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
  expect(document.querySelector('[role="region"]')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  await act(() => trigger.click());
  await act(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  await act(() => root.unmount());
});

it('closes the portalled settings when changing workspace', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const panes = [{ id: 'chat', render: () => <ComposerSettings onOpen={() => {}}>Settings</ComposerSettings> },
    { id: 'other', render: () => <p>Other workspace</p> }];
  await act(() => root.render(<Panes panes={panes} active="chat" />));
  await act(() => host.querySelector<HTMLButtonElement>('button')!.click());
  expect(document.querySelector('[role="region"]')).not.toBeNull();
  await act(() => root.render(<Panes panes={panes} active="other" />));
  expect(document.querySelector('[role="region"]')).toBeNull();
  await act(() => root.render(<Panes panes={panes} active="chat" />));
  expect(document.querySelector('[role="region"]')).toBeNull();
  await act(() => root.unmount());
});
