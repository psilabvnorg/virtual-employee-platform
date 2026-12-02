import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CATEGORIES, type CategoryId, isCategoryId, labelOf } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { TabBar } from '../components/TabBar';
import { FolderBrowser } from '../components/FolderBrowser';
import { StepProgress } from '../components/FlowSteps';
import { startDraft } from '../lib/draft';
import { categoryLabel, useLang } from '../lib/labels';
import { useOfflineQueue } from '../hooks/useOfflineQueue';

const LAST_KEY = 'last-category';

/**
 * Trang chủ = Thư mục.
 *  - Nửa trên: tải tài liệu mới (chọn loại → chụp / chọn ảnh / PDF).
 *  - Nửa dưới: tìm kiếm + duyệt thư mục trên Drive.
 */
export default function Home() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useLang();
  const { queueCount } = useOfflineQueue();
  const lastRaw = localStorage.getItem(LAST_KEY);
  const last = isCategoryId(lastRaw) ? lastRaw : null;

  function select(id: CategoryId) {
    localStorage.setItem(LAST_KEY, id);
    startDraft(id);
    const cat = CATEGORIES.find((c) => c.id === id)!;
    navigate(cat.hasDocType ? '/doctype' : '/capture');
  }

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader back={false} subtitle={t('app_name')} title={t('home_title')} />

      <section className="px-4 pt-3">
        <h2 className="text-lg font-bold text-fg mb-3">⬆️ {t('upload_to_drive')}</h2>
        <StepProgress current={1} />
        {(last || queueCount > 0) && (
          <div className="flex flex-wrap gap-2 items-center mb-3">
            {last && (
              <button type="button" onClick={() => select(last)} className="min-h-[40px] px-3 rounded-full bg-surface text-accent text-sm active:opacity-70">
                {t('quick_repeat')} {categoryLabel(last, lang)}
              </button>
            )}
            {queueCount > 0 && (
              <button type="button" onClick={() => navigate('/settings')} className="min-h-[40px] px-3 rounded-full bg-accent/15 text-accent text-sm font-semibold">
                {t('queued_count', { count: queueCount })}
              </button>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => select(cat.id)}
              className="bg-surface rounded-2xl p-3.5 min-h-[92px] text-left active:scale-[0.97] transition-transform flex flex-col gap-0.5 border border-fg/5"
            >
              <span className="flex items-center gap-2">
                <span className="text-2xl">{cat.icon}</span>
                <span className="text-[15px] font-semibold text-fg leading-snug">{labelOf(cat.label, lang)}</span>
              </span>
              <span className="text-xs text-dim leading-snug mt-1">{labelOf(cat.hint, lang)}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="mt-5 border-t border-fg/5" />
      <FolderBrowser />

      <TabBar active="folder" />
    </div>
  );
}
