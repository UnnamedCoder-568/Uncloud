import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** Render PDF data ourselves: embedded PDF plugins are unavailable in some WebViews. */
export default function PdfPreview({ blob, name }: { blob: Blob; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [text, setText] = useState('');
  const [status, setStatus] = useState('Preparing PDF preview…');
  useEffect(() => {
    let alive = true;
    let loading: PDFDocumentLoadingTask | undefined;
    let rendering: RenderTask | undefined;
    void (async () => {
      setStatus('Preparing PDF preview…');
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      const data = new Uint8Array(await blob.arrayBuffer());
      if (!alive) return;
      loading = pdfjs.getDocument({ data, enableXfa: false, useSystemFonts: true });
      const document = await loading.promise;
      if (!alive) return;
      setPages(document.numPages);
      const sheet = await document.getPage(Math.min(page, document.numPages));
      if (!alive || !canvas.current) return;
      const target = canvas.current;
      const normal = sheet.getViewport({ scale: 1 });
      const width = target.parentElement?.clientWidth || 640;
      const viewport = sheet.getViewport({ scale: Math.min(1.5, width / normal.width) });
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      target.width = Math.ceil(viewport.width * ratio);
      target.height = Math.ceil(viewport.height * ratio);
      target.style.width = `${viewport.width}px`;
      const context = target.getContext('2d');
      if (!context) throw new Error('The PDF drawing surface is unavailable.');
      rendering = sheet.render({ canvas: target, canvasContext: context, viewport,
        transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] });
      await rendering.promise;
      const content = await sheet.getTextContent();
      if (!alive) return;
      setText(content.items.map(item => 'str' in item ? item.str : '').join(' '));
      setStatus('');
    })().catch(error => {
      if (alive) setStatus(`PDF preview unavailable: ${String(error)}`);
    });
    return () => { alive = false; rendering?.cancel(); void loading?.destroy(); };
  }, [blob, page]);
  return <figure className="mt-3 min-w-0" aria-label={`PDF preview: ${name}`}>
    <div className="flex items-center gap-2 text-xs mb-2">
      <button className="pill" disabled={page <= 1 || !!status} onClick={() => setPage(p => p - 1)}>Previous page</button>
      <span>Page {page}{pages ? ` of ${pages}` : ''}</span>
      <button className="pill" disabled={page >= pages || !!status} onClick={() => setPage(p => p + 1)}>Next page</button>
    </div>
    {status && <p role="status" className="text-xs muted mb-2">{status}</p>}
    <div className="max-h-[60vh] overflow-auto rounded-lg bg-white">
      <canvas ref={canvas} className="block max-w-full h-auto mx-auto" aria-label={`${name}, page ${page}`} />
    </div>
    {text && <details className="mt-2 text-xs"><summary className="cursor-pointer muted">Page text</summary><pre className="whitespace-pre-wrap break-words mt-2">{text}</pre></details>}
  </figure>;
}
