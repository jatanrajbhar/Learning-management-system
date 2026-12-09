'use client';

import { Alert, Button } from '@codeforge/ui';
import { Minus, Plus } from 'lucide-react';
import Link from 'next/link';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useRef, useState } from 'react';

/**
 * In-app study PDF viewer (SPEC §2.4). The file comes from the API already stamped with the
 * student's name, email and date on every page (plan decision D8). There is no download or print
 * control and no text layer; a determined student can still keep the bytes, which is why the
 * stamp — not the viewer — is the real protection.
 */
export function PdfViewer({
  resourceId,
  title,
  backHref,
}: {
  resourceId: string;
  title: string;
  backHref: string;
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const pagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let task: { destroy(): Promise<void> } | null = null;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerPort = new Worker(
          new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url),
          { type: 'module' },
        );
        const res = await fetch(`/api/learn/resources/${resourceId}/file`, {
          credentials: 'same-origin',
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { message?: string } | null;
          throw new Error(body?.message ?? 'This PDF could not be opened.');
        }
        const loading = pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) });
        task = loading;
        const loaded = await loading.promise;
        if (!cancelled) setDoc(loaded);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'This PDF could not be opened.');
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [resourceId]);

  // Render every page to a canvas, fitted to the column width × zoom.
  useEffect(() => {
    const host = pagesRef.current;
    if (!doc || !host) return;
    let cancelled = false;
    host.replaceChildren();
    (async () => {
      const width = host.clientWidth;
      for (let n = 1; n <= doc.numPages && !cancelled; n++) {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const scale = (width / base.width) * zoom;
        const viewport = page.getViewport({ scale: scale * window.devicePixelRatio });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.width = `${base.width * scale}px`;
        canvas.style.height = `${base.height * scale}px`;
        canvas.className = 'mx-auto block border border-rule bg-white';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `Page ${n} of ${doc.numPages}`);
        host.appendChild(canvas);
        await page.render({ canvas, viewport }).promise;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc, zoom]);

  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-canvas py-3">
        <div className="flex min-w-0 flex-col">
          <Link href={backHref} className="eyebrow hover:text-ink">
            ← Back to the lecture
          </Link>
          <h1 className="truncate text-lg">{title}</h1>
        </div>
        <div className="flex items-center gap-2 text-sm">
          {doc ? <span className="figures text-ink-subtle">{doc.numPages} pages</span> : null}
          <Button
            size="sm"
            variant="secondary"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.6, z - 0.2))}
          >
            <Minus size={14} strokeWidth={1.5} />
          </Button>
          <span className="figures w-12 text-center">{Math.round(zoom * 100)}%</span>
          <Button
            size="sm"
            variant="secondary"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(2.4, z + 0.2))}
          >
            <Plus size={14} strokeWidth={1.5} />
          </Button>
        </div>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {!doc && !error ? <p className="text-sm text-ink-subtle">Opening the PDF…</p> : null}
      <div
        ref={pagesRef}
        className="flex flex-col gap-4 overflow-x-auto select-none"
        onContextMenu={(e) => e.preventDefault()}
      />
      <p className="text-xs text-ink-subtle">
        Every page carries your name, email and today&apos;s date. The notes are for your personal
        study only.
      </p>
    </div>
  );
}
