import React, { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { imagesToPdf, uniqueName } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { CameraIcon, GalleryIcon, IconTile, PdfHeroArt } from '../components/PdfHeroArt';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { PdfPreview } from '../components/PdfPreview';
import { useBackInterceptor } from '../lib/back';
import { type Crumb, DriveFolderPicker } from '../components/DriveFolderPicker';
import { getDrive } from '../lib/drive';
import { openExternal } from '../lib/labels';
import { pickFromGallery, takePages } from '../lib/capture';
import type { PageItem } from '../lib/draft';
import { saveFiles, savedNoticeKey, shareFiles } from '../lib/share';
import { setCompressInput } from './Compress';

/**
 * Ảnh → PDF: công cụ độc lập, không cần đăng nhập / Drive.
 * Chụp hoặc chọn nhiều ảnh → sắp xếp, xoay, xoá → ghép 1 PDF ngay trên máy → chia sẻ / lưu
 * (bảng chia sẻ của hệ điều hành: Lưu vào Tệp, Zalo, email…).
 * Dùng lại takePages / pickFromGallery (lib/capture) và imagesToPdf (docvault-core).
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
  const navigate = useNavigate();
  const [pages, setPagesState] = useState<PageItem[]>(keptPages);
  const [name, setNameState] = useState(keptName || defaultName());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [picking, setPicking] = useState(false);
  const [driveLink, setDriveLink] = useState('');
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
  const shoot = () => add(takePages);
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
    setError('');
    setNotice('');
    setDriveLink('');
    try {
      if ((await shareFiles([{ blob: result.blob, name: fileName }])) === 'saved') setNotice(t(savedNoticeKey()));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/cancel|abort/i.test(msg)) setError(msg);
    }
  }
  async function save() {
    if (!result) return;
    setError('');
    setNotice('');
    setDriveLink('');
    try {
      await saveFiles([{ blob: result.blob, name: fileName }]);
      setNotice(t(savedNoticeKey()));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function saveToDrive(path: Crumb[]) {
    if (!result) return;
    const folder = path[path.length - 1];
    setPicking(false);
    setError('');
    setNotice('');
    setDriveLink('');
    flushSync(() => setBusy(t('drive_uploading')));
    try {
      const drive = getDrive();
      const name = uniqueName(fileName, await drive.namesIn(folder.id));
      const file = await drive.uploadFile({ name, parentId: folder.id, data: result.blob, mimeType: 'application/pdf', description: 'Doc Vault' });
      setNotice(t('drive_saved', { path: [...path.map((c) => c.name), file.name || name].join(' / ') }));
      setDriveLink(file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  }

  function startOver() {
    pages.forEach((p) => URL.revokeObjectURL(p.url));
    setPages(() => []);
    setName(defaultName());
  }

  const editPages = () => {
    setError('');
    setNotice('');
    setDriveLink('');
    setResult((r) => {
      if (r) URL.revokeObjectURL(r.url);
      return null;
    });
  };
  // Back (Android) ở màn hình xem trước: quay lại sửa trang.
  useBackInterceptor(() => {
    editPages();
    return true;
  }, Boolean(result) && !picking);

  if (busy) return <LoadingOverlay message={busy} />;
  const n = pages.length;
  const messages = (
    <>
      {error && <p className="shrink-0 text-red-500 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}
      {notice && (
        <p className="shrink-0 text-green-700 text-sm bg-green-500/10 rounded-xl px-3 py-2 break-words">
          ✓ {notice}
          {driveLink && (
            <button type="button" onClick={() => openExternal(driveLink)} className="ml-1 font-semibold underline underline-offset-2">
              {t('open_drive')} ↗
            </button>
          )}
        </p>
      )}
    </>
  );

  // Đã ghép xong: xem trước PDF + các nút lưu / chia sẻ, vừa một màn hình (không cuộn trang).
  if (result) {
    const action = 'min-h-[64px] rounded-2xl flex flex-col items-center justify-center gap-0.5 text-[13px] font-bold active:scale-[0.97] transition-transform';
    return (
      <div className="h-dvh bg-app flex flex-col pb-tabbar overflow-hidden">
        <AppHeader subtitle={t('app_name')} title={t('pdf_ready_title')} />

        <div className="flex-1 min-h-0 flex flex-col gap-3 px-4 pt-2 pb-3">
          {messages}

          <div className="shrink-0 flex items-center gap-3">
            <div className="w-10 h-12 rounded-lg bg-red-600 text-white font-black grid place-items-center text-[11px] shrink-0">PDF</div>
            <div className="flex-1 min-w-0">
              <label className="flex items-center gap-1.5 border-b border-dashed border-line focus-within:border-accent">
                <input
                  aria-label={t('pdf_name')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={100}
                  className="flex-1 min-w-0 bg-transparent text-fg font-semibold text-[15px] py-1 outline-none"
                />
                <span className="text-dim text-sm shrink-0">.pdf ✎</span>
              </label>
              <p className="text-dim text-xs mt-0.5">
                {t('pages', { count: result.pages })} · {fmtSize(result.blob.size)}
              </p>
            </div>
          </div>

          <PdfPreview blob={result.blob} className="flex-1 min-h-[160px]" />

          <div className="shrink-0 grid grid-cols-3 gap-2">
            <button type="button" onClick={save} className={`${action} bg-accent text-on-accent shadow-[0_10px_22px_-12px_rgb(var(--c-accent)/0.9)]`}>
              <span className="text-xl" aria-hidden="true">💾</span>
              {t('save_short')}
            </button>
            <button type="button" onClick={share} className={`${action} bg-card text-accent border border-accent`}>
              <span className="text-xl" aria-hidden="true">📤</span>
              {t('share_action')}
            </button>
            <button
              type="button"
              onClick={() => {
                setError('');
                setPicking(true);
              }}
              className={`${action} bg-card text-accent border border-accent`}
            >
              <span className="text-xl" aria-hidden="true">☁️</span>
              {t('drive_short')}
            </button>
          </div>
          <div className="shrink-0 grid grid-cols-2 gap-2 -mt-1">
            <button type="button" onClick={editPages} className="min-h-[44px] rounded-xl text-fg2 text-sm font-semibold active:bg-fg/5">
              ← {t('pdf_edit_pages')}
            </button>
            <button
              type="button"
              onClick={() => {
                setCompressInput([{ blob: result.blob, name: fileName }]);
                navigate('/compress');
              }}
              className="min-h-[44px] rounded-xl text-fg2 text-sm font-semibold active:bg-fg/5"
            >
              🗜️ {t('compress_short')} · {fmtSize(result.blob.size)}
            </button>
          </div>
        </div>

        <DriveFolderPicker open={picking} onCancel={() => setPicking(false)} onPick={saveToDrive} />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-app flex flex-col pb-tabbar">
      <AppHeader subtitle={t('app_name')} title={t('pdf_title')} />

      <div className="flex-1 px-4 pt-3 space-y-4">
        {messages}

        {n === 0 ? (
          <>
            {/* Màn hình trống: minh hoạ 3D + 2 nút lớn */}
            <section className="relative overflow-hidden rounded-[28px] bg-card border border-line px-5 pt-4 pb-5 text-center shadow-[0_18px_40px_-24px_rgb(var(--c-accent)/0.55)]">
              <div className="absolute -top-16 -right-14 w-44 h-44 rounded-full bg-accent/10" aria-hidden="true" />
              <div className="absolute -bottom-20 -left-16 w-48 h-48 rounded-full bg-accent/5" aria-hidden="true" />
              <PdfHeroArt className="relative w-full max-w-[300px] mx-auto h-auto" />
              <h2 className="relative mt-1 text-[22px] leading-tight font-extrabold text-fg">{t('pdf_hero_title')}</h2>
              <p className="relative mt-1.5 text-sm text-dim leading-relaxed">{t('pdf_hero_sub')}</p>
              <div className="relative mt-3 flex flex-wrap justify-center gap-1.5">
                {(['pdf_feat_order', 'pdf_feat_rotate', 'pdf_feat_share', 'pdf_feat_private'] as const).map((k) => (
                  <span key={k} className="px-2.5 py-1 rounded-full bg-accent/10 text-accent text-xs font-semibold">✓ {t(k)}</span>
                ))}
              </div>
            </section>

            <button
              type="button"
              onClick={shoot}
              className="w-full min-h-[92px] rounded-3xl px-4 flex items-center gap-4 text-left bg-gradient-to-br from-accent to-accent/80 text-on-accent shadow-[0_14px_28px_-14px_rgb(var(--c-accent)/0.9),inset_0_1px_0_rgba(255,255,255,.3)] active:scale-[0.98] transition-transform"
            >
              <IconTile inverted>
                <CameraIcon />
              </IconTile>
              <span className="flex-1 min-w-0">
                <span className="block text-lg font-bold">{t('take_page')}</span>
                <span className="block text-sm opacity-85">{t('pdf_take_sub')}</span>
              </span>
              <span className="text-2xl opacity-80" aria-hidden="true">›</span>
            </button>
            <button
              type="button"
              onClick={() => add(pickFromGallery)}
              className="w-full min-h-[92px] rounded-3xl px-4 flex items-center gap-4 text-left bg-card text-fg border border-line shadow-[0_10px_24px_-16px_rgba(59,13,34,.35)] active:scale-[0.98] transition-transform"
            >
              <IconTile>
                <GalleryIcon />
              </IconTile>
              <span className="flex-1 min-w-0">
                <span className="block text-lg font-bold">{t('pdf_lib_title')}</span>
                <span className="block text-sm text-dim">{t('pdf_lib_sub')}</span>
              </span>
              <span className="text-2xl text-faint" aria-hidden="true">›</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/compress')}
              className="w-full min-h-[68px] rounded-3xl px-4 flex items-center gap-3 text-left bg-card/70 text-fg border border-dashed border-accent/40 active:scale-[0.98] transition-transform"
            >
              <span className="w-11 h-11 shrink-0 rounded-xl grid place-items-center bg-accent/10 text-accent text-xl" aria-hidden="true">🗜️</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-bold">{t('compress_entry')}</span>
                <span className="block text-xs text-dim">{t('compress_entry_sub')}</span>
              </span>
              <span className="text-2xl text-faint" aria-hidden="true">›</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/ocr')}
              className="w-full min-h-[68px] rounded-3xl px-4 flex items-center gap-3 text-left bg-card/70 text-fg border border-dashed border-accent/40 active:scale-[0.98] transition-transform"
            >
              <span className="w-11 h-11 shrink-0 rounded-xl grid place-items-center bg-accent/10 text-accent text-xl" aria-hidden="true">🔍</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-bold">{t('ocr_entry')}</span>
                <span className="block text-xs text-dim">{t('ocr_entry_sub')}</span>
              </span>
              <span className="text-2xl text-faint" aria-hidden="true">›</span>
            </button>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={shoot} className="min-h-[60px] rounded-2xl flex items-center justify-center gap-2 font-bold text-[15px] bg-gradient-to-br from-accent to-accent/80 text-on-accent shadow-[0_10px_22px_-12px_rgb(var(--c-accent)/0.9)] active:scale-[0.97] transition-transform">
                <CameraIcon /> {t('take_next')}
              </button>
              <button type="button" onClick={() => add(pickFromGallery)} className="min-h-[60px] rounded-2xl flex items-center justify-center gap-2 font-semibold text-[15px] bg-card text-fg border border-line active:scale-[0.97] transition-transform">
                <span className="text-accent"><GalleryIcon /></span> {t('add_from_gallery')}
              </button>
            </div>
          </>
        )}

        {n > 0 && (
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

            <button
              type="button"
              onClick={() => navigate('/ocr', { state: { pages: pages.map((p) => ({ blob: p.blob, rotate: p.rotate })) } })}
              className="w-full min-h-[48px] rounded-2xl bg-card text-accent border border-accent/40 text-sm font-semibold active:scale-[0.98] transition-transform"
            >
              🔍 {t('ocr_from_pages', { count: n })}
            </button>

            <label className="block">
              <span className="text-xs text-dim uppercase tracking-wider font-semibold">{t('pdf_name')}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                className="mt-1 w-full min-h-[48px] bg-card text-fg rounded-xl px-4 text-base border border-line focus:border-accent outline-none"
              />
            </label>

            {/* Nút ghép luôn nằm ngay trên thanh tab, không phải cuộn xuống mới thấy. */}
            <div className="kb-stick sticky z-10 -mx-4 px-4 pt-3 pb-3 bg-gradient-to-t from-app via-app to-app/0" style={{ bottom: 'calc(4.5rem + var(--sab))' }}>
              <button type="button" onClick={makePdf} className="w-full min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base shadow-[0_12px_24px_-12px_rgb(var(--c-accent)/0.9)] active:opacity-80">
                📄 {t('make_pdf')} ({t('pages', { count: n })})
              </button>
            </div>
          </>
        )}
      </div>

      <DriveFolderPicker open={picking} onCancel={() => setPicking(false)} onPick={saveToDrive} />
    </div>
  );
}
