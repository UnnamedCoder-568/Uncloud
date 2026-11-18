// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PdfPreview from './PdfPreview';
const mocks = vi.hoisted(() => ({ load: vi.fn(), page: vi.fn(), render: vi.fn(), destroy: vi.fn(), cancel: vi.fn() }));
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument: mocks.load }));
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.clearAllMocks();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
  mocks.render.mockReturnValue({ promise: Promise.resolve(), cancel: mocks.cancel });
  mocks.page.mockResolvedValue({ getViewport: () => ({ width: 612, height: 792 }), render: mocks.render,
    getTextContent: async () => ({ items: [{ str: 'beta' }] }) });
  mocks.load.mockReturnValue({ promise: Promise.resolve({ numPages: 2, getPage: mocks.page }), destroy: mocks.destroy });
  host = document.createElement('div'); root = createRoot(host);
});
afterEach(async () => { await act(() => root.unmount()); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('draws actual PDF pages on canvas and exposes extracted text instead of relying on a WebView plugin', async () => {
  const blob = new Blob(['fixture']);
  await act(async () => { root.render(<PdfPreview blob={blob} name="notes.pdf" />); await new Promise(r => setTimeout(r, 20)); });
  expect(mocks.render).toHaveBeenCalled();
  expect(host.textContent).toContain('beta'); expect(host.textContent).toContain('Page 1 of 2');
  expect(host.querySelector('iframe')).toBeNull();
  expect(host.querySelector('canvas')?.width).toBeGreaterThan(0);
  await act(async () => { [...host.querySelectorAll('button')].find(b => b.textContent === 'Next page')!.click(); await new Promise(r => setTimeout(r, 20)); });
  expect(mocks.page).toHaveBeenLastCalledWith(2); expect(mocks.destroy).toHaveBeenCalled();
});
it('shows a useful error if the PDF cannot be opened', async () => {
  mocks.load.mockImplementation(() => ({ promise: Promise.reject(new Error('Invalid PDF')), destroy: mocks.destroy }));
  await act(async () => { root.render(<PdfPreview blob={new Blob(['invalid'])} name="bad.pdf" />); await new Promise(r => setTimeout(r, 20)); });
  expect(host.textContent).toContain('PDF preview unavailable');
});
