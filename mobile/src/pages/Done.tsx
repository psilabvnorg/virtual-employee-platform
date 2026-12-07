import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getCategory } from 'docvault-core';
import { resetDraft, startDraft } from '../lib/draft';
import { openExternal } from '../lib/labels';
import { useBackInterceptor } from '../lib/back';
import { AppHeader } from '../components/AppHeader';
import type { DoneState } from './Tags';

export default function Done() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const state = useLocation().state as DoneState | null;

  // Back ở màn hình "Xong" về trang chủ (không quay lại màn hình tag của tài liệu đã tải).
  useBackInterceptor(() => {
    resetDraft();
    navigate('/', { replace: true });
    return true;
  });

  if (!state) return <Navigate to="/" replace />;
  const { meta } = state;
  const queued = state.status === 'queued';
  const contractSet = getCategory(meta.category).hasDocType;
  const carry = { name: meta.name ?? '', type: meta.type ?? '' };

  function newDoc() {
    resetDraft();
    navigate('/', { replace: true });
  }
  /** Giữ name + type để hoá đơn và hợp đồng của cùng một khoản chi có tên khớp nhau. */
  function sameSetInvoice() {
    startDraft(meta.category, 'hoa_don', carry);
    navigate('/capture', { replace: true });
  }
  function sameSetOther() {
    startDraft(meta.category, null, carry);
    navigate('/doctype', { replace: true });
  }

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader title={t(queued ? 'queued_title' : 'uploaded')} onBack={newDoc} />
      <div className="flex-1 flex flex-col items-center justify-center px-6 gap-4 text-center">
        <span className="text-6xl">{queued ? '📦' : '✅'}</span>
        <h1 className="text-2xl font-bold text-fg">{queued ? t('queued_title') : t('uploaded')}</h1>
        <p className="text-sm text-dim">{queued ? t('queued_desc') : t('uploaded_desc')}</p>
        <p className="text-accent font-mono text-sm break-all bg-surface rounded-xl px-3 py-2">{state.fileName}</p>
        {state.link && (
          <button type="button" onClick={() => openExternal(state.link!)} className="min-h-[44px] px-4 text-accent underline underline-offset-2 text-sm">
            {t('open_drive')} ↗
          </button>
        )}
      </div>

      <div className="px-4 pb-4 pt-3 space-y-3">
        {contractSet && meta.docType !== 'hoa_don' && (
          <button type="button" onClick={sameSetInvoice} className="w-full min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base active:opacity-80">
            🧾 {t('continue_invoice')}
          </button>
        )}
        {contractSet && (
          <button type="button" onClick={sameSetOther} className="w-full min-h-[52px] bg-surface text-fg font-semibold rounded-2xl text-sm border border-muted active:opacity-80">
            📎 {t('continue_other')}
          </button>
        )}
        <button
          type="button"
          onClick={newDoc}
          className={`w-full min-h-[52px] font-semibold rounded-2xl text-sm active:opacity-80 ${contractSet ? 'bg-surface text-fg border border-muted' : 'bg-accent text-on-accent font-bold'}`}
        >
          ＋ {t('new_document')}
        </button>
      </div>
    </div>
  );
}
