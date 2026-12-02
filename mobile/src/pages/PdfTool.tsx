import React, { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { imagesToPdf } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { TabBar } from '../components/TabBar';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { pickFromGallery, takePage } from '../lib/capture';
import type { PageItem } from '../lib/draft';

/**
 * Ảnh → PDF: công cụ độc lập, không cần đăng nhập / Drive.
 * Chụp hoặc chọn nhiều ảnh → sắp xếp, xoay, xoá → ghép 1 PDF ngay trên máy → chia sẻ / lưu
 * (bảng chia sẻ của hệ điều hành: Lưu vào Tệp, Zalo, email…).
 * Dùng lại takePage / pickFromGallery (lib/capture) và imagesToPdf (docvault-core).
 */

// Giữ các trang khi chuyển tab qua lại (không lưu xuống máy).
let keptPages: PageItem[] = [];
let keptName = '';

function defaultName() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `Scan_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
function fmtSize(bytes: number) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Mở bảng chia sẻ cho file PDF (điện thoại); trên trình duyệt thì chia sẻ nếu được, không thì tải về. */
async function sharePdf(blob: Blob, fileName: string) {
  if (Capacitor.isNativePlatform()) {
    const { uri } = await Filesystem.writeFile({ path: fileName, data: await blobToBase64(blob), directory: Directory.Cache });
    await Share.share({ title: fileName, files: [uri], dialogTitle: fileName });
    return;
  }
  const file = new File([blob], fileName, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: fileName });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function IconButton({ label, onClick, disabled, children, danger }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg active:bg-black/10 disabled:opacity-25 ${danger ? 'text-red-500' : 'text-fg'}`}
    >
      {children}
    </button>
  );
}

export default function PdfTool() {
  const { t } = useTranslation();
  const [pages, setPagesState] = useState<PageItem[]>(keptPages);
  const [name, setNameState] = useState(keptName || defaultName());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ blob: Blob; url: string; pages: number } | null>(null);

  const setPages = (fn: (p: PageItem[]) => PageItem[]) =>
    setPagesState((prev) => {
      const next = fn(prev);
      keptPages = next;
      return next;
    });
  const setName = (v: string) => {
    keptName = v;
    setNameState(v);
  };
  // Đổi trang thì bản PDF đã ghép không còn đúng.
  useEffect(() => {
    setResult((r) => {
      if (r) URL.revokeObjectURL(r.url);
      return null;
    });
  }, [pages]);

  async function add(fn: () => Promise<PageItem[]>) {
    setError('');
    flushSync(() => setBusy(t('processing')));
    try {
      const more = await fn();
      if (more.length) setPages((p) => [...p, ...more]);
    } catch (err) {
      setError(t('camera_failed', { msg: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy('');
    }
  }
  const shoot = () => add(async () => {
    const p = await takePage();
    return p ? [p] : [];
  });
  const move = (i: number, d: -1 | 1) =>
    setPages((p) => {
      const n = [...p];
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  const rotate = (id: string) => setPages((p) => p.map((x) => (x.id === id ? { ...x, rotate: (x.rotate + 90) % 360 } : x)));
  const remove = (id: string) =>
    setPages((p) => {
      const x = p.find((q) => q.id === id);
      if (x) URL.revokeObjectURL(x.url);
      return p.filter((q) => q.id !== id);
    });

  const fileName = `${(name.trim() || defaultName()).replace(/[\\/:*?"<>|]+/g, '-').replace(/\.pdf$/i, '')}.pdf`;

  async function makePdf() {
    setError('');
    flushSync(() => setBusy(t('making_pdf', { done: 0, total: pages.length })));
    try {
      const blob = await imagesToPdf(
        pages.map((p, i) => ({ blob: p.blob, rotate: p.rotate, name: t('page_n', { n: i + 1 }) })),
        { onProgress: (done, total) => setBusy(t('making_pdf', { done, total })) },
      );
      setResult({ blob, url: URL.createObjectURL(blob), pages: pages.length });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  }
  async function share() {
    if (!result) return;
    try {
      await sharePdf(result.blob, fileName);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/cancel|abort/i.test(msg)) setError(msg);
    }
  }
  function startOver() {
    pages.forEach((p) => URL.revokeObjectURL(p.url));
    setPages(() => []);
    setName(defaultName());
  }

  if (busy) return <LoadingOverlay message={busy} />;
  const n = pages.length;

  return (
    <div className="min-h-dvh bg-app flex flex-col pb-tabbar">
      <AppHeader back={false} subtitle={t('app_name')} title={t('pdf_title')} />

      <div className="flex-1 px-4 pt-3 space-y-4">
        <p className="text-sm text-dim">{t('pdf_hint')}</p>
        {error && <p className="text-red-500 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}

        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={shoot} className="min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base active:opacity-80">
            📷 {n ? t('take_next') : t('take_page')}
          </button>
          <button type="button" onClick={() => add(pickFromGallery)} className="min-h-[56px] bg-card text-fg font-semibold rounded-2xl text-sm border border-line active:opacity-80">
            🖼 {t('add_from_gallery')}
          </button>
        </div>

        {n === 0 ? (
          <div className="flex flex-col items-center text-center gap-2 py-10 text-dim">
            <span className="text-5xl">📄</span>
            <p className="text-sm">{t('pdf_empty')}</p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <p className="text-xs text-dim">{t('review_hint')}</p>
              <button type="button" onClick={startOver} className="min-h-[40px] px-2 text-sm text-red-500 font-medium">
                {t('pdf_clear')}
              </button>
            </div>
            <ol className="grid grid-cols-2 gap-3">
              {pages.map((p, i) => (
                <li key={p.id} className="bg-card rounded-2xl overflow-hidden border border-line">
                  <div className="relative w-full aspect-[3/4] bg-black/5">
                    <img src={p.url} alt={t('page_n', { n: i + 1 })} className="w-full h-full object-contain" style={{ rotate: `${p.rotate}deg` }} />
                    <span className="absolute top-2 left-2 bg-black/70 text-white text-xs font-bold px-2 py-0.5 rounded-full">{i + 1}</span>
                  </div>
                  <div className="flex justify-between px-1">
                    <IconButton label={t('move_up')} onClick={() => move(i, -1)} disabled={i === 0}>←</IconButton>
                    <IconButton label={t('rotate')} onClick={() => rotate(p.id)}>⟳</IconButton>
                    <IconButton label={t('remove')} onClick={() => remove(p.id)} danger>✕</IconButton>
                    <IconButton label={t('move_down')} onClick={() => move(i, 1)} disabled={i === n - 1}>→</IconButton>
                  </div>
                </li>
              ))}
            </ol>

            <label className="block">
              <span className="text-xs text-dim uppercase tracking-widest font-mono">{t('pdf_name')}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                className="mt-1 w-full min-h-[48px] bg-card text-fg rounded-xl px-4 text-base border border-line focus:border-accent outline-none"
              />
            </label>

            {result ? (
              <div className="bg-card rounded-2xl p-4 border border-accent space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-14 rounded-lg bg-red-600 text-white font-black flex items-center justify-center text-xs shrink-0">PDF</div>
                  <div className="min-w-0">
                    <p className="text-fg font-semibold break-all">{fileName}</p>
                    <p className="text-dim text-xs">
                      {t('pages', { count: result.pages })} · {fmtSize(result.blob.size)}
                    </p>
                  </div>
                </div>
                <button type="button" onClick={share} className="w-full min-h-[52px] bg-accent text-on-accent font-bold rounded-2xl active:opacity-80">
                  📤 {t('pdf_share')}
                </button>
                {!Capacitor.isNativePlatform() && (
                  <a href={result.url} target="_blank" rel="noopener" className="block text-center text-accent text-sm underline underline-offset-2 min-h-[40px] leading-[40px]">
                    {t('pdf_open')}
                  </a>
                )}
              </div>
            ) : (
              <button type="button" onClick={makePdf} className="w-full min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base active:opacity-80">
                {t('make_pdf')} ({t('pages', { count: n })})
              </button>
            )}
          </>
        )}
      </div>

      <TabBar active="pdf" />
    </div>
  );
}
