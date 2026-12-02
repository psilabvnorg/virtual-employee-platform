import React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DOC_TYPES, type DocTypeId, labelOf, slugify } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { StepProgress } from '../components/FlowSteps';
import { setDocType, useDraft } from '../lib/draft';
import { categoryLabel, useLang } from '../lib/labels';

/** Chỉ với Hợp đồng & Hoá đơn: chọn loại giấy tờ trước khi chụp. */
export default function DocType() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useLang();
  const draft = useDraft();
  if (!draft.category) return <Navigate to="/" replace />;

  function choose(id: DocTypeId) {
    setDocType(id);
    navigate('/capture');
  }

  return (
    <div className="min-h-dvh bg-ink flex flex-col">
      <AppHeader subtitle={categoryLabel(draft.category, lang)} title={t('doctype_title')} />
      <div className="px-4 pt-3 pb-8 safe-bottom space-y-3">
        <StepProgress current={1} />
        <p className="text-sm text-dim">{t('doctype_hint')}</p>
        {draft.carried && (
          <p className="text-sm text-accent bg-accent/10 rounded-2xl px-4 py-3">
            {t('same_set', { name: slugify(draft.name) || 'xxx', type: slugify(draft.type) || 'khac' })}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          {DOC_TYPES.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => choose(d.id)}
              className={`min-h-[88px] rounded-2xl p-4 text-left flex flex-col gap-1 border active:scale-[0.97] transition-transform ${
                draft.docType === d.id ? 'bg-accent/15 border-accent' : 'bg-surface border-fg/5'
              }`}
            >
              <span className="text-2xl">{d.icon}</span>
              <span className="text-fg font-semibold">{labelOf(d.label, lang)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
