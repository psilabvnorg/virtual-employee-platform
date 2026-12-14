import React, { useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '../components/AppHeader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StepProgress } from '../components/FlowSteps';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { useBackInterceptor, goBack } from '../lib/back';
import { pickFromGallery, pickPdf, takePages } from '../lib/capture';
import { addPages, hasContent, resetDraft, setPickedPdf, useDraft } from '../lib/draft';
import { categoryLabel, docTypeLabel, useLang } from '../lib/labels';

function fmtSize(bytes: number) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function Capture() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useLang();
  const draft = useDraft();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Back khi đã có trang: hỏi trước khi bỏ.
  useBackInterceptor(() => {
    setConfirmDiscard(true);
    return true;
  }, hasContent(draft) && !confirmDiscard, true);

  if (!draft.category) return <Navigate to="/" replace />;

  async function run(fn: () => Promise<void>) {
    setError('');
    // Hiện màn hình chờ trước khi camera/thư viện mở (iOS có độ trễ khi quay lại app).
    flushSync(() => setBusy(true));
    try {
      await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg === 'not_pdf' ? t('not_pdf') : t('camera_failed', { msg }));
    } finally {
      setBusy(false);
    }
  }

  const shoot = () => run(async () => {
    const pages = await takePages();
    if (pages.length) addPages(pages);
  });
  const gallery = () => run(async () => addPages(await pickFromGallery()));
  const pdf = () => run(async () => {
    const picked = await pickPdf();
    if (picked) setPickedPdf(picked);
  });

  function discard() {
    setConfirmDiscard(false);
    resetDraft();
    goBack(navigate);
  }

  if (busy) return <LoadingOverlay />;

  const subtitle = [categoryLabel(draft.category, lang), docTypeLabel(draft.docType, lang)].filter(Boolean).join(' · ');
  const last = draft.pages[draft.pages.length - 1];

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader
        subtitle={subtitle}
        title={t('capture_title')}
        onBack={hasContent(draft) ? () => setConfirmDiscard(true) : undefined}
        right={
          draft.pages.length > 0 && (
            <span className="mr-2 bg-accent text-on-accent text-xs font-bold px-2.5 py-1 rounded-full">{t('pages', { count: draft.pages.length })}</span>
          )
        }
      />

      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-2">
        <StepProgress current={2} done={{ 1: subtitle }} />
        {error && <p className="mb-3 text-red-400 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}

        {draft.picked ? (
          <div className="bg-surface rounded-3xl p-5 flex items-center gap-4 border border-fg/5">
            <div className="w-14 h-16 rounded-lg bg-red-600 text-white font-black flex items-center justify-center text-sm shrink-0">PDF</div>
            <div className="min-w-0">
              <p className="text-xs text-accent uppercase tracking-wider font-semibold">{t('pdf_selected')}</p>
              <p className="text-fg font-semibold truncate">{draft.picked.name}</p>
              <p className="text-dim text-xs">{fmtSize(draft.picked.blob.size)}</p>
            </div>
          </div>
        ) : last ? (
          <>
            {/* Xem nhanh trang vừa chụp */}
            <div className="relative rounded-3xl overflow-hidden bg-surface">
              <img src={last.url} alt={t('page_n', { n: draft.pages.length })} className="w-full max-h-[48vh] object-contain" style={{ rotate: `${last.rotate}deg` }} />
              <span className="absolute top-3 left-3 bg-black/70 text-white text-xs font-semibold px-2.5 py-1 rounded-full">{t('page_n', { n: draft.pages.length })}</span>
            </div>
            {draft.pages.length > 1 && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar mt-3 pb-1">
                {draft.pages.map((p, i) => (
                  <div key={p.id} className="relative shrink-0 w-14 h-[72px] rounded-lg overflow-hidden bg-surface border border-fg/10">
                    <img src={p.url} alt="" className="w-full h-full object-cover" style={{ rotate: `${p.rotate}deg` }} />
                    <span className="absolute bottom-0 inset-x-0 text-center text-[10px] bg-black/60 text-white">{i + 1}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center text-center gap-3 pt-4 px-2">
            <span className="text-6xl">📄</span>
            <p className="text-dim text-sm leading-relaxed">{t('capture_empty')}</p>
          </div>
        )}
      </div>

      <div className="px-4 pt-3 pb-4 space-y-3 bg-ink">
        {draft.picked ? (
          <>
            <button type="button" onClick={() => navigate('/tags')} className="w-full min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base active:opacity-80">
              ✓ {t('onboard_next')}
            </button>
            <button type="button" onClick={() => setPickedPdf(null)} className="w-full min-h-[48px] bg-surface text-fg font-semibold rounded-2xl text-sm active:opacity-80">
              {t('remove_pdf')}
            </button>
          </>
        ) : draft.pages.length > 0 ? (
          <>
            <div className="flex gap-3">
              <button type="button" onClick={shoot} className="flex-1 min-h-[56px] bg-surface text-fg font-semibold rounded-2xl text-sm active:opacity-80 border border-muted">
                📷 {t('take_next')}
              </button>
              <button type="button" onClick={() => navigate('/review')} className="flex-1 min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-sm active:opacity-80">
                ✓ {t('done_capturing')}
              </button>
            </div>
            <button type="button" onClick={gallery} className="w-full min-h-[48px] text-fg2 text-sm font-medium rounded-2xl active:bg-fg/5">
              🖼 {t('pick_gallery')}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={shoot} className="w-full min-h-[60px] bg-accent text-on-accent font-bold rounded-2xl text-lg active:opacity-80">
              📷 {t('take_page')}
            </button>
            <button type="button" onClick={gallery} className="w-full min-h-[52px] bg-surface text-fg font-semibold rounded-2xl text-base active:opacity-80 border border-muted">
              🖼 {t('pick_gallery')}
            </button>
            <button type="button" onClick={pdf} className="w-full min-h-[52px] bg-surface text-fg font-semibold rounded-2xl text-base active:opacity-80 border border-muted">
              📎 {t('pick_pdf')}
            </button>
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmDiscard}
        title={t('discard_title')}
        message={t('discard_desc')}
        confirmLabel={t('discard_confirm')}
        danger
        onConfirm={discard}
        onCancel={() => setConfirmDiscard(false)}
      />
    </div>
  );
}
