import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CATEGORIES, type CategoryId, isCategoryId, labelOf } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { TabBar } from '../components/TabBar';
import { startDraft } from '../lib/draft';
import { categoryLabel, useLang } from '../lib/labels';
import { useOfflineQueue } from '../hooks/useOfflineQueue';

const LAST_KEY = 'last-category';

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

      <div className="px-4 pt-3 flex flex-wrap gap-2 items-center">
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

      <div className="flex-1 px-4 py-4 grid grid-cols-2 gap-3 content-start">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => select(cat.id)}
            className="bg-surface rounded-3xl p-5 min-h-[140px] text-left active:scale-[0.97] transition-transform flex flex-col gap-1 border border-white/5"
          >
            <span className="text-4xl">{cat.icon}</span>
            <span className="text-base font-semibold text-white mt-2 leading-snug">{labelOf(cat.label, lang)}</span>
            <span className="text-xs text-gray-500 leading-snug">{labelOf(cat.hint, lang)}</span>
          </button>
        ))}
      </div>

      <TabBar active="capture" />
    </div>
  );
}
