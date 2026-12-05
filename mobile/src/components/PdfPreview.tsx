import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { loadPdfJs } from '../lib/compress';

/**
 * Xem trước PDF thật (không phải ảnh gốc): pdf.js vẽ từng trang thành ảnh, cuộn dọc trong khung.
 * Dùng pdf.js vì WebView Android không tự hiển thị PDF. Có chỉ số "trang hiện tại / tổng số".
 */
export function PdfPreview({ blob, className = '' }: { blob: Blob; className?: string }) {
  const { t } = useTranslation();
  const [pages, setPages] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [current, setCurrent] = useState(1);
  const [error, setError] = useState('');
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    const urls: string[] = [];
    setPages([]);
    setTotal(0);
    setError('');
    setCurrent(1);
    (async () => {
      try {
        const pdfjs = await loadPdfJs();
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, useSystemFonts: true }).promise;
        if (!alive) return void doc.destroy();
        setTotal(doc.numPages);
        // Độ nét vừa đủ cho màn hình điện thoại (≈ chiều rộng khung × mật độ điểm ảnh), không tốn RAM.
        const targetW = Math.min(1400, Math.round((scroller.current?.clientWidth || 360) * Math.min(window.devicePixelRatio || 2, 3)));
        try {
          for (let n = 1; n <= doc.numPages && alive; n++) {
            const page = await doc.getPage(n);
            const base = page.getViewport({ scale: 1 });
            const viewport = page.getViewport({ scale: targetW / base.width });
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D unavailable');
            await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
            page.cleanup();
            const img = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
            canvas.width = canvas.height = 0;
            if (!img || !alive) continue;
            const url = URL.createObjectURL(img);
            urls.push(url);
            setPages((p) => [...p, url]);
          }
        } finally {
          await doc.destroy();
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      alive = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [blob]);

  // Trang đang xem = trang có tâm gần tâm khung nhất.
  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    const mid = el.scrollTop + el.clientHeight / 2;
    const kids = Array.from(el.querySelectorAll<HTMLElement>('[data-page]'));
    let best = 1;
    for (const k of kids) if (k.offsetTop <= mid) best = Number(k.dataset.page);
    setCurrent(best);
  }

  return (
    <div className={`relative rounded-3xl bg-fg/[0.06] border border-line overflow-hidden ${className}`}>
      <div ref={scroller} onScroll={onScroll} className="absolute inset-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4">
        {pages.map((u, i) => (
          <img key={u} src={u} data-page={i + 1} alt={t('page_n', { n: i + 1 })} className="block w-full h-auto bg-white rounded-md shadow-[0_6px_18px_-8px_rgba(0,0,0,.45)]" />
        ))}
        {!error && pages.length < Math.max(total, 1) && (
          <div className="w-full aspect-[1/1.414] rounded-md bg-white/70 grid place-items-center">
            <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        {error && <p className="text-sm text-dim text-center py-10 break-words">{error}</p>}
      </div>
      {total > 0 && (
        <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/65 text-white text-xs font-bold tabular-nums pointer-events-none">
          {current} / {total}
        </span>
      )}
    </div>
  );
}
