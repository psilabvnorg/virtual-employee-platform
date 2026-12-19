import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '../components/AppHeader';
import { pickFromGallery, pickPdf, takePages } from '../lib/capture';
import { type OcrImage, type OcrProgress, ocrImages, ocrPdf } from '../lib/ocr';
import { saveFiles, savedNoticeKey, shareFiles } from '../lib/share';

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
};

/**
 * Ảnh → chữ (OCR): chụp / chọn ảnh / chọn PDF → văn bản thuần (sửa được), sao chép, chia sẻ, lưu .txt.
 * Mở từ trang Ảnh → PDF kèm các trang đang có (location.state.pages) thì đọc luôn.
 */
export default function Ocr() {
  const { t } = useTranslation();
  const location = useLocation();
  const [text, setText] = useState<string | null>(null);
  const [progress, setProgress] = useState<OcrProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const started = useRef(false);

  async function run(fn: (p: (x: OcrProgress) => void) => Promise<string>) {
    setError('');
    setNotice('');
    setBusy(true);
    setProgress(null);
    try {
      const out = await fn(setProgress);
      setText(out);
      if (!out.trim()) setNotice(t('ocr_empty'));
    } catch (err) {
      setError(t('ocr_failed', { msg: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }
  const fromImages = (images: OcrImage[]) => images.length && run((p) => ocrImages(images, p));
  const shoot = async () => fromImages(await takePages().catch(() => []));
  const gallery = async () => fromImages(await pickFromGallery().catch(() => []));
  const pdf = async () => {
    const f = await pickPdf().catch(() => null);
    if (f) await run((p) => ocrPdf(f.blob, p));
  };

  // Mở từ Ảnh → PDF: đọc ngay các trang được gửi sang
  useEffect(() => {
    const pages = (location.state as { pages?: OcrImage[] } | null)?.pages;
    if (started.current || !pages?.length) return;
    started.current = true;
    void fromImages(pages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const file = () => ({ blob: new Blob([text ?? ''], { type: 'text/plain;charset=utf-8' }), name: `OCR_${stamp()}.txt` });
  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setError('');
    try {
      await fn();
      if (done) setNotice(done);
    } catch (err) {
      if (!/cancel/i.test(String(err))) setError(err instanceof Error ? err.message : String(err));
    }
  };

  const btn = 'min-h-[52px] rounded-2xl text-sm font-semibold flex items-center justify-center gap-1.5 active:scale-[0.97] transition-transform disabled:opacity-50';
  return (
    <div className="min-h-dvh bg-app flex flex-col pb-tabbar">
      <AppHeader subtitle={t('app_name')} title={t('ocr_title')} />
      <div className="flex-1 px-4 pt-3 pb-4 space-y-4">
        {text === null && !busy && <p className="text-sm text-dim leading-relaxed">{t('ocr_intro')}</p>}

        <div className="grid grid-cols-3 gap-2">
          <button type="button" disabled={busy} onClick={shoot} className={`${btn} bg-accent text-on-accent`}>
            📷 {t('receipt_take')}
          </button>
          <button type="button" disabled={busy} onClick={gallery} className={`${btn} bg-card text-fg border border-line`}>
            🖼 {t('receipt_gallery')}
          </button>
          <button type="button" disabled={busy} onClick={pdf} className={`${btn} bg-card text-fg border border-line`}>
            📎 PDF
          </button>
        </div>

        {busy && (
          <div className="bg-card rounded-2xl border border-line p-4 flex items-center gap-3" role="status">
            <div className="w-6 h-6 border-[3px] border-accent border-t-transparent rounded-full animate-spin shrink-0" />
            <span className="text-sm text-fg2">{progress && progress.total > 1 ? t('ocr_reading_page', { page: progress.page, total: progress.total }) : t('extracting')}</span>
          </div>
        )}
        {error && <p className="text-red-400 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}
        {notice && <p className="text-accent text-sm bg-accent/10 rounded-xl px-3 py-2">{notice}</p>}

        {text !== null && !busy && (
          <>
            <label className="block">
              <span className="flex items-center justify-between text-xs text-dim uppercase tracking-wider font-semibold mb-1.5">
                {t('extracted_text')}
                <span className="normal-case tracking-normal font-normal">{t('ocr_chars', { n: text.length })}</span>
              </span>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                spellCheck={false}
                className="w-full min-h-[45dvh] bg-card text-fg rounded-2xl p-4 text-[15px] leading-relaxed border border-line focus:border-accent outline-none select-text"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" disabled={!text} onClick={() => act(() => copyText(text), t('ocr_copied'))} className={`${btn} bg-accent text-on-accent`}>
                📋 {t('ocr_copy')}
              </button>
              <button type="button" disabled={!text} onClick={() => act(() => shareFiles([file()]))} className={`${btn} bg-card text-accent border border-accent`}>
                ↗ {t('ocr_share')}
              </button>
              <button type="button" disabled={!text} onClick={() => act(() => saveFiles([file()]), t(savedNoticeKey()))} className={`${btn} bg-card text-fg border border-line`}>
                💾 .txt
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
