import React, { useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '../components/AppHeader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StepProgress } from '../components/FlowSteps';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { CaptureButtons, CapturedPages, PageCountBadge, PickedPdfCard } from '../components/PageCapture';
import { useBackInterceptor, goBack } from '../lib/back';
import { pickFromGallery, pickPdf, takePages } from '../lib/capture';
import { addPages, hasContent, resetDraft, setPickedPdf, useDraft } from '../lib/draft';
import { categoryLabel, docTypeLabel, useLang } from '../lib/labels';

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

  return (
    <div className="h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader
        subtitle={subtitle}
        title={t('capture_title')}
        onBack={hasContent(draft) ? () => setConfirmDiscard(true) : undefined}
        right={<PageCountBadge count={draft.pages.length} />}
      />

      <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-3 pb-2">
        <StepProgress current={2} done={{ 1: subtitle }} />
        {error && <p className="mb-3 text-red-400 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}

        {draft.picked ? <PickedPdfCard picked={draft.picked} /> : <CapturedPages pages={draft.pages} previewClass={draft.pages.length > 1 ? 'max-h-[30vh]' : 'max-h-[38vh]'} />}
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
        ) : (
          <CaptureButtons hasPages={draft.pages.length > 0} onShoot={shoot} onGallery={gallery} onPdf={pdf} onDone={() => navigate('/review')} />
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
