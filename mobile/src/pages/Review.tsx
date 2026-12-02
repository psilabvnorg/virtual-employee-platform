import React, { useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { imagesToPdf } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { StepProgress } from '../components/FlowSteps';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { useBackInterceptor } from '../lib/back';
import { pickFromGallery, takePage } from '../lib/capture';
import { type PageItem, addPages, movePage, removePage, rotatePage, setPdf, useDraft } from '../lib/draft';
import { categoryLabel, docTypeLabel, useLang } from '../lib/labels';
import { useOcr } from '../hooks/useOcr';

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

function PagePreview({ page, index, onClose }: { page: PageItem; index: number; onClose: () => void }) {
  const { t } = useTranslation();
  const { scan, text, progress, scanning, error } = useOcr();
  useBackInterceptor(() => {
    onClose();
    return true;
  });
  return (
    <div className="fixed inset-0 z-40 bg-ink flex flex-col">
      <AppHeader title={t('page_n', { n: index + 1 })} onBack={onClose} />
      <div className="flex-1 overflow-y-auto px-4 pb-6 safe-bottom">
        <img src={page.url} alt="" className="w-full rounded-2xl object-contain max-h-[60vh] bg-surface" style={{ rotate: `${page.rotate}deg` }} />
        <button
          type="button"
          onClick={() => scan(page.blob)}
          disabled={scanning}
          className="mt-4 w-full min-h-[52px] bg-blue-600 text-white font-bold rounded-2xl active:opacity-80 disabled:opacity-50 flex items-center justify-center gap-2"
        >
          {scanning ? `${t('extracting')} ${progress > 0 ? `${progress}%` : ''}` : `🔍 ${t('extract_text')}`}
        </button>
        {error && <p className="mt-3 text-red-400 text-sm">{error}</p>}
        {text && (
          <div className="mt-3 bg-surface rounded-2xl p-4">
            <p className="text-xs text-blue-400 uppercase tracking-widest font-mono mb-2">{t('extracted_text')}</p>
            <pre className="text-fg text-sm whitespace-pre-wrap font-mono leading-relaxed select-text">{text}</pre>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Review() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useLang();
  const draft = useDraft();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<number | null>(null);

  if (!draft.category) return <Navigate to="/" replace />;
  if (!draft.pages.length) return <Navigate to="/capture" replace />;

  async function add(fn: () => Promise<PageItem[]>) {
    setError('');
    flushSync(() => setBusy(t('processing')));
    try {
      addPages(await fn());
    } catch (err) {
      setError(t('camera_failed', { msg: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy('');
    }
  }

  async function merge() {
    setError('');
    flushSync(() => setBusy(t('making_pdf', { done: 0, total: draft.pages.length })));
    try {
      const pdf = await imagesToPdf(
        draft.pages.map((p, i) => ({ blob: p.blob, rotate: p.rotate, name: t('page_n', { n: i + 1 }) })),
        { onProgress: (done, total) => setBusy(t('making_pdf', { done, total })) },
      );
      setPdf(pdf, draft.pages.length);
      navigate('/tags');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  }

  if (busy) return <LoadingOverlay message={busy} />;
  const n = draft.pages.length;
  const subtitle = [categoryLabel(draft.category, lang), docTypeLabel(draft.docType, lang)].filter(Boolean).join(' · ');

  return (
    <div className="min-h-dvh bg-ink flex flex-col">
      <AppHeader subtitle={subtitle} title={t('review_title')} right={<span className="mr-2 text-sm text-dim">{t('pages', { count: n })}</span>} />

      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-4">
        <StepProgress current={3} done={{ 1: subtitle, 2: t('pages', { count: n }) }} />
        <p className="text-xs text-dim mb-3">{t('review_hint')}</p>
        {error && <p className="mb-3 text-red-400 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}
        <ol className="grid grid-cols-2 gap-3">
          {draft.pages.map((p, i) => (
            <li key={p.id} className="bg-surface rounded-2xl overflow-hidden border border-fg/5">
              <button type="button" onClick={() => setPreview(i)} className="relative block w-full aspect-[3/4] bg-black">
                <img src={p.url} alt={t('page_n', { n: i + 1 })} className="w-full h-full object-contain" style={{ rotate: `${p.rotate}deg` }} />
                <span className="absolute top-2 left-2 bg-black/70 text-white text-xs font-bold px-2 py-0.5 rounded-full">{i + 1}</span>
              </button>
              <div className="flex justify-between px-1">
                <IconButton label={t('move_up')} onClick={() => movePage(p.id, -1)} disabled={i === 0}>←</IconButton>
                <IconButton label={t('rotate')} onClick={() => rotatePage(p.id)}>⟳</IconButton>
                <IconButton label={t('remove')} onClick={() => removePage(p.id)} danger>✕</IconButton>
                <IconButton label={t('move_down')} onClick={() => movePage(p.id, 1)} disabled={i === n - 1}>→</IconButton>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="px-4 pt-3 pb-4 safe-bottom space-y-3 border-t border-fg/5">
        <div className="flex gap-3">
          <button type="button" onClick={() => add(async () => { const p = await takePage(); return p ? [p] : []; })} className="flex-1 min-h-[52px] bg-surface text-fg font-semibold rounded-2xl text-sm border border-muted active:opacity-80">
            📷 {t('add_page')}
          </button>
          <button type="button" onClick={() => add(pickFromGallery)} className="flex-1 min-h-[52px] bg-surface text-fg font-semibold rounded-2xl text-sm border border-muted active:opacity-80">
            🖼 {t('add_from_gallery')}
          </button>
        </div>
        <button type="button" onClick={merge} className="w-full min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base active:opacity-80">
          {t('make_pdf')} ({t('pages', { count: n })})
        </button>
      </div>

      {preview !== null && draft.pages[preview] && <PagePreview page={draft.pages[preview]} index={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}
