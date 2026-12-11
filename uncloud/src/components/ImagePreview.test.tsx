// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import ImagePreview from './ImagePreview';
import Panes from './Panes';

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

it('opens in-app, zooms, closes with Escape and restores keyboard focus', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  await act(() => root.render(<ImagePreview src="blob:private-image" alt="Sample output" name="sample.png" />));
  const trigger = host.querySelector<HTMLButtonElement>('button')!;
  trigger.focus();
  await act(() => trigger.click());
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.querySelector('img')!.src).toBe('blob:private-image');
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Close image');
  expect(dialog.querySelector('a')?.download).toBe('sample.png');
  await act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.click());
  expect(dialog.textContent).toContain('150%');
  await act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Fit image"]')!.click());
  expect(dialog.textContent).toContain('Fit');
  await act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  await act(() => root.unmount());
});

it('does not leave a modal over another workspace or reopen it on return', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const panes = [{ id: 'image', render: () => <ImagePreview src="blob:output" alt="Output" /> },
    { id: 'other', render: () => <p>Other workspace</p> }];
  await act(() => root.render(<Panes active="image" panes={panes} />));
  await act(() => host.querySelector<HTMLButtonElement>('button')!.click());
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  await act(() => root.render(<Panes active="other" panes={panes} />));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await act(() => root.render(<Panes active="image" panes={panes} />));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await act(() => root.unmount());
});

it('navigates an enlarged batch with buttons and arrows, and returns to all images', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const previous = vi.fn(), next = vi.fn(), all = vi.fn();
  const render = (index: number) => root.render(<ImagePreview src={`blob:image-${index}`} alt={`Image ${index + 1}`}
    name={`${index}.png`} navigation={{ index, total: 6, previous: index ? previous : undefined,
      next: index < 5 ? next : undefined, all }} />);
  await act(() => render(0));
  await act(() => host.querySelector<HTMLButtonElement>('button')!.click());
  let dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('1 / 6');
  expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Previous image"]')!.disabled).toBe(true);
  await act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Next image"]')!.click());
  expect(next).toHaveBeenCalledOnce();
  await act(() => render(1));
  dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.querySelector('img')!.src).toBe('blob:image-1');
  expect(dialog.querySelector('a')!.download).toBe('1.png');
  expect(dialog.textContent).toContain('2 / 6');
  await act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
  expect(previous).toHaveBeenCalledOnce();
  await act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.click());
  expect(dialog.textContent).toContain('150%');
  await act(() => render(5));
  dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('Fit');
  expect(dialog.querySelector<HTMLButtonElement>('[aria-label="Next image"]')!.disabled).toBe(true);
  await act(() => [...dialog.querySelectorAll('button')].find(button => button.textContent === 'All 6 images')!.click());
  expect(all).toHaveBeenCalledOnce();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  await act(() => root.unmount());
});
