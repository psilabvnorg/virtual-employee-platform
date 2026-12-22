// Khối giao diện chụp tài liệu dùng chung: luồng "Lưu tài liệu" (pages/Capture, pages/Review) và cửa sổ chụp khi nhập
// thu chi (CaptureWindow) — sửa một chỗ, hai nơi giống nhau.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { imagesToPdf } from 'docvault-core';
import { AppHeader } from './AppHeader';
import { LoadingOverlay } from './LoadingOverlay';
import { useBackInterceptor } from '../lib/back';
import { pickFromGallery, pickPdf, recropPage, takePages } from '../lib/capture';
import type { PageItem, PickedPdf } from '../lib/draft';

export function fmtSize(bytes: number) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function PageCountBadge({ count }: { count: number }) {
  const { t } = useTranslation();
  if (!count) return null;
  return <span className="mr-2 bg-accent text-on-accent text-xs font-bold px-2.5 py-1 rounded-full">{t('pages', { count })}</span>;
}

export function PickedPdfCard({ picked }: { picked: PickedPdf }) {
  const { t } = useTranslation();
  return (
    <div className="bg-surface rounded-3xl p-5 flex items-center gap-4 border border-fg/5">
      <div className="w-14 h-16 rounded-lg bg-red-600 text-white font-black flex items-center justify-center text-sm shrink-0">PDF</div>
      <div className="min-w-0">
        <p className="text-xs text-accent uppercase tracking-wider font-semibold">{t('pdf_selected')}</p>
        <p className="text-fg font-semibold truncate">{picked.name}</p>
        <p className="text-dim text-xs">{fmtSize(picked.blob.size)}</p>
      </div>
    </div>
  );
}

/** Ảnh một trang (object-contain) theo góc xoay: xoay ngang thì thu vừa khung, không bị cắt mép. */
export function PageImage({ page, alt, className }: { page: PageItem; alt: string; className: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [scale, setScale] = useState(1);
  const fit = () => {
    const el = ref.current;
    if (!el?.naturalWidth || !el.offsetWidth) return;
    if (page.rotate % 180 === 0) return setScale(1);
    const { offsetWidth: w, offsetHeight: h, naturalWidth: nw, naturalHeight: nh } = el;
    const shown = Math.min(w / nw, h / nh);
    setScale(Math.min(w / nh, h / nw) / shown);
  };
  useLayoutEffect(fit, [page.url, page.rotate, className]);
  return <img ref={ref} src={page.url} alt={alt} onLoad={fit} className={`object-contain ${className}`} style={{ rotate: `${page.rotate}deg`, scale: String(scale) }} />;
}

/** Xem nhanh một trang (mặc định trang vừa chụp) + dải ảnh nhỏ. Có `onSelect` thì bấm ảnh nhỏ để xem trang đó. */
export function CapturedPages({ pages, selected, onSelect, tools, previewClass = 'max-h-[40vh]' }: { previewClass?: string; pages: PageItem[]; selected?: number; onSelect?: (i: number) => void; tools?: React.ReactNode }) {
  const { t } = useTranslation();
  const cur = selected ?? pages.length - 1;
  const page = pages[cur];
  if (!page)
    return (
      <div className="flex flex-col items-center text-center gap-3 pt-4 px-2">
        <span className="text-6xl">📄</span>
        <p className="text-dim text-sm leading-relaxed">{t('capture_empty')}</p>
      </div>
    );
  return (
    <>
      <div className="relative rounded-3xl overflow-hidden bg-surface">
        <PageImage page={page} alt={t('page_n', { n: cur + 1 })} className={`w-full ${previewClass}`} />
        <span className="absolute top-3 left-3 bg-black/70 text-white text-xs font-semibold px-2.5 py-1 rounded-full">{t('page_n', { n: cur + 1 })}</span>
      </div>
      {tools}
      {pages.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar mt-3 pb-1">
          {pages.map((p, i) => (
            <button
              key={p.id}
              type="button"
              disabled={!onSelect}
              onClick={() => onSelect?.(i)}
              aria-label={t('page_n', { n: i + 1 })}
              aria-pressed={onSelect ? i === cur : undefined}
              className={`relative shrink-0 w-14 h-[72px] rounded-lg overflow-hidden bg-surface border ${onSelect && i === cur ? 'border-accent border-2' : 'border-fg/10'}`}
            >
              <img src={p.url} alt="" className="w-full h-full object-cover" style={{ rotate: `${p.rotate}deg` }} />
              <span className="absolute bottom-0 inset-x-0 text-center text-[10px] bg-black/60 text-white">{i + 1}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Nút chụp: chưa có trang → Chụp / Thư viện / PDF; đã có trang → Chụp trang tiếp / Đã chụp xong / Thư viện. */
export function CaptureButtons({ hasPages, onShoot, onGallery, onPdf, onDone }: { hasPages: boolean; onShoot: () => void; onGallery: () => void; onPdf: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  if (hasPages)
    return (
      <>
        <button type="button" onClick={onShoot} className="w-full min-h-[60px] bg-accent/15 text-accent font-bold rounded-2xl text-lg active:opacity-80 border-2 border-accent">
          📷 {t('take_next')}
        </button>
        <button type="button" onClick={onDone} className="w-full min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base active:opacity-80">
          ✓ {t('done_capturing')}
        </button>
        <button type="button" onClick={onGallery} className="w-full min-h-[48px] text-fg2 text-sm font-medium rounded-2xl active:bg-fg/5">
          🖼 {t('pick_gallery')}
        </button>
      </>
    );
  return (
    <>
      <button type="button" onClick={onShoot} className="w-full min-h-[60px] bg-accent text-on-accent font-bold rounded-2xl text-lg active:opacity-80">
        📷 {t('take_page')}
      </button>
      <button type="button" onClick={onGallery} className="w-full min-h-[52px] bg-surface text-fg font-semibold rounded-2xl text-base active:opacity-80 border border-muted">
        🖼 {t('pick_gallery')}
      </button>
      <button type="button" onClick={onPdf} className="w-full min-h-[52px] bg-surface text-fg font-semibold rounded-2xl text-base active:opacity-80 border border-muted">
        📎 {t('pick_pdf')}
      </button>
    </>
  );
}

function IconButton({ label, onClick, disabled, children, danger }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg active:bg-fg/10 disabled:opacity-25 ${danger ? 'text-red-400' : 'text-fg'}`}
    >
      {children}
    </button>
  );
}

/** Hàng nút của một trang: lên trước, xoay, xoá, xuống sau. */
export function PageTools({ index, count, onMove, onRotate, onRemove, onCrop }: { index: number; count: number; onMove: (delta: -1 | 1) => void; onRotate: () => void; onRemove: () => void; onCrop?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex justify-between px-1">
      <IconButton label={t('move_up')} onClick={() => onMove(-1)} disabled={index === 0}>←</IconButton>
      <IconButton label={t('rotate')} onClick={onRotate}>⟳</IconButton>
      {onCrop && <IconButton label={t('crop_frame')} onClick={onCrop}>▱</IconButton>}
      <IconButton label={t('remove')} onClick={onRemove} danger>✕</IconButton>
      <IconButton label={t('move_down')} onClick={() => onMove(1)} disabled={index === count - 1}>→</IconButton>
    </div>
  );
}

// ---------- cửa sổ chụp (nhập thu chi) ----------

/** Một giấy tờ đính kèm: các trang ảnh (và PDF đã ghép từ chúng), hoặc một PDF chọn sẵn. */
export interface AttachedDoc {
  pages: PageItem[];
  picked: PickedPdf | null;
  /** PDF ghép từ `pages`; null = chưa ghép / trang vừa đổi (ghép lúc lưu) */
  pdf: Blob | null;
}
export const EMPTY_DOC: AttachedDoc = { pages: [], picked: null, pdf: null };
export const hasDoc = (d: AttachedDoc) => d.pages.length > 0 || !!d.picked;
export const releaseDoc = (d: AttachedDoc) => d.pages.forEach((p) => URL.revokeObjectURL(p.url));

/** PDF của giấy tờ đính kèm (dùng bản đã ghép nếu có); null nếu chưa đính kèm gì. */
export async function docToPdf(d: AttachedDoc, pageName: (n: number) => string, onProgress: (done: number, total: number) => void): Promise<Blob | null> {
  if (d.picked) return d.picked.blob;
  if (d.pdf) return d.pdf;
  if (!d.pages.length) return null;
  return imagesToPdf(
    d.pages.map((p, i) => ({ blob: p.blob, rotate: p.rotate, name: pageName(i + 1) })),
    { onProgress },
  );
}

export type CaptureStart = 'camera' | 'gallery' | 'pdf';

/**
 * Cửa sổ chụp toàn màn hình, cùng giao diện với "Chụp tài liệu" của mục hồ sơ: chụp liên tiếp nhiều trang, xem / xoay /
 * xoá / đổi thứ tự, "Đã chụp xong" → ghép thành PDF rồi đóng. Nút back: đóng, giữ các trang đã chụp.
 * `start`: mở xong làm luôn việc đó (huỷ mà chưa có gì thì tự đóng). Cửa sổ tự hiện màn hình chờ, trang chứa không được
 * tháo nó ra khi đang xử lý.
 */
export function CaptureWindow({
  title,
  subtitle,
  doc,
  onChange,
  start,
  onClose,
}: {
  title: string;
  subtitle: string;
  doc: AttachedDoc;
  onChange: React.Dispatch<React.SetStateAction<AttachedDoc>>;
  start?: CaptureStart;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(start ? t('processing') : '');
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<number | null>(null); // null = trang mới nhất
  const { pages } = doc;
  const cur = Math.min(selected ?? pages.length - 1, pages.length - 1);

  useBackInterceptor(() => {
    if (!busy) onClose();
    return true;
  });

  const setPages = (fn: (list: PageItem[]) => PageItem[]) => onChange((d) => ({ pages: fn(d.pages), picked: null, pdf: null }));

  /** Trả về true nếu có lấy được trang / file. */
  async function run(kind: CaptureStart): Promise<boolean> {
    setError('');
    setBusy(t('processing'));
    try {
      if (kind === 'pdf') {
        const picked = await pickPdf();
        if (!picked) return false;
        onChange((d) => {
          releaseDoc(d);
          return { pages: [], picked, pdf: null };
        });
        onClose(); // file có sẵn: không còn gì để chụp
        return true;
      }
      const list = await (kind === 'camera' ? takePages() : pickFromGallery());
      if (!list.length) return false;
      setPages((x) => [...x, ...list]);
      setSelected(null);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg === 'not_pdf' ? t('not_pdf') : t('camera_failed', { msg }));
      return true; // giữ cửa sổ để thấy lỗi
    } finally {
      setBusy('');
    }
  }

  const started = useRef(false);
  useEffect(() => {
    if (!start || started.current) return;
    started.current = true;
    void run(start).then((got) => !got && !hasDoc(doc) && onClose());
  }, []);

  async function done() {
    setError('');
    setBusy(t('making_pdf', { done: 0, total: pages.length }));
    try {
      const pdf = await docToPdf(doc, (n) => t('page_n', { n }), (d, total) => setBusy(t('making_pdf', { done: d, total })));
      onChange((d) => (d.pages === pages ? { ...d, pdf } : d));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy('');
    }
  }

  const move = (delta: -1 | 1) => {
    const j = cur + delta;
    if (j < 0 || j >= pages.length) return;
    setPages((x) => {
      const y = [...x];
      [y[cur], y[j]] = [y[j], y[cur]];
      return y;
    });
    setSelected(j);
  };
  const removeCurrent = () => {
    const page = pages[cur];
    URL.revokeObjectURL(page.url);
    setPages((x) => x.filter((p) => p.id !== page.id));
    setSelected(pages.length > 1 ? Math.max(0, Math.min(cur, pages.length - 2)) : null);
  };
  const rotate = () => setPages((x) => x.map((p, i) => (i === cur ? { ...p, rotate: (p.rotate + 90) % 360 } : p)));
  const recrop = async () => {
    const old = pages[cur];
    const next = await recropPage(old);
    if (!next) return;
    URL.revokeObjectURL(old.url);
    setPages((x) => x.map((p) => (p.id === old.id ? next : p)));
  };

  return (
    <div className="fixed inset-0 z-40 bg-ink flex flex-col" role="dialog" aria-modal="true" aria-label={title}>
      {busy && <LoadingOverlay message={busy} />}
      <AppHeader subtitle={subtitle} title={title} onBack={onClose} right={<PageCountBadge count={pages.length} />} />
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-3 pb-2">
        {error && <p className="mb-3 text-red-400 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}
        <CapturedPages
          pages={pages}
          selected={cur}
          onSelect={setSelected}
          tools={<PageTools index={cur} count={pages.length} onMove={move} onRotate={rotate} onRemove={removeCurrent} onCrop={() => void recrop()} />}
        />
      </div>
      <div className="px-4 pt-3 space-y-3 bg-ink safe-bottom">
        <CaptureButtons hasPages={pages.length > 0} onShoot={() => void run('camera')} onGallery={() => void run('gallery')} onPdf={() => void run('pdf')} onDone={done} />
      </div>
    </div>
  );
}
