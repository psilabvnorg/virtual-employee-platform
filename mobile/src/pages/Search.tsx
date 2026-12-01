import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  CATEGORIES,
  type CategoryId,
  DEFAULT_TAGS,
  DOC_TYPES,
  type DocTypeId,
  type SearchFilters,
  type SearchHit,
  type Tag,
  getCategory,
  labelOf,
  searchDocs,
  tagsFor,
} from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { TabBar } from '../components/TabBar';
import { DocCard } from '../components/DocCard';
import { getDrive, isSignedIn } from '../lib/drive';
import { useLang } from '../lib/labels';
import { cachedConfig, refreshTags } from '../lib/tags';

const selectCls = 'min-h-[44px] bg-surface text-white rounded-xl px-3 text-sm border border-muted focus:border-accent outline-none';

export default function Search() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useLang();
  const [filters, setFilters] = useState<SearchFilters>({ category: '', year: '', quarter: '', docType: '', type: '', text: '' });
  const [results, setResults] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [config, setConfig] = useState(cachedConfig);

  useEffect(() => {
    refreshTags().then(setConfig).catch(() => {});
  }, []);

  const cat = filters.category ? getCategory(filters.category as CategoryId) : null;
  const typeOptions: Tag[] = useMemo(() => {
    if (filters.category) return tagsFor(filters.category as CategoryId, config);
    const all = CATEGORIES.flatMap((c) => tagsFor(c.id, config));
    return all.filter((tag, i) => all.findIndex((x) => x.id === tag.id) === i);
  }, [filters.category, config]);
  const allTags = useMemo(() => CATEGORIES.flatMap((c) => tagsFor(c.id, config)).concat(Object.values(DEFAULT_TAGS).flat()), [config]);

  const run = useCallback(async (f: SearchFilters) => {
    setError('');
    if (!isSignedIn()) return setError(t('sign_in_first'));
    if (!navigator.onLine) return setError(t('search_offline'));
    setLoading(true);
    setSearched(true);
    try {
      setResults(await searchDocs(getDrive(), f));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [t]);

  // Mở trang: hiện ngay các tài liệu mới nhất.
  useEffect(() => {
    run(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function update(patch: Partial<SearchFilters>) {
    const next = { ...filters, ...patch };
    // Quý và loại giấy tờ chỉ có nghĩa với Hợp đồng & Hoá đơn
    if (patch.category !== undefined && !(patch.category && getCategory(patch.category as CategoryId).hasDocType)) {
      next.docType = '';
      next.quarter = '';
    }
    if (patch.category !== undefined) next.type = '';
    setFilters(next);
    if (searched) run(next);
  }

  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 8 }, (_, i) => String(currentYear - i));

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader subtitle={t('app_name')} title={t('search_title')} onBack={() => navigate('/', { replace: true })} />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(filters);
        }}
        className="px-4 pt-3 space-y-3"
      >
        <div className="flex gap-2">
          <input
            type="search"
            placeholder={t('search_placeholder')}
            value={filters.text}
            onChange={(e) => setFilters({ ...filters, text: e.target.value })}
            className="flex-1 min-h-[48px] bg-surface text-white rounded-xl px-4 text-base border border-muted focus:border-accent outline-none placeholder-gray-600"
          />
          <button type="submit" className="min-h-[48px] px-5 bg-accent text-ink font-bold rounded-xl text-sm active:opacity-80">
            {t('search_btn')}
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 no-scrollbar">
          {[{ id: '' as const, label: t('all') }, ...CATEGORIES.map((c) => ({ id: c.id, label: labelOf(c.label, lang) }))].map((c) => (
            <button
              key={c.id || 'all'}
              type="button"
              onClick={() => update({ category: c.id })}
              className={`flex-none min-h-[40px] px-4 rounded-full text-sm font-medium transition-colors ${
                filters.category === c.id ? 'bg-accent text-ink' : 'bg-surface text-gray-300'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <select aria-label={t('any_year')} value={String(filters.year ?? '')} onChange={(e) => update({ year: e.target.value })} className={selectCls}>
            <option value="">{t('any_year')}</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <select aria-label={t('any_type')} value={filters.type ?? ''} onChange={(e) => update({ type: e.target.value })} className={selectCls}>
            <option value="">{t('any_type')}</option>
            {typeOptions.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {labelOf(tag.label, lang)}
              </option>
            ))}
          </select>
          {cat?.hasDocType && (
            <>
              <select aria-label={t('any_doctype')} value={filters.docType ?? ''} onChange={(e) => update({ docType: e.target.value as DocTypeId | '' })} className={selectCls}>
                <option value="">{t('any_doctype')}</option>
                {DOC_TYPES.map((d) => (
                  <option key={d.id} value={d.id}>
                    {labelOf(d.label, lang)}
                  </option>
                ))}
              </select>
              <select aria-label={t('any_quarter')} value={String(filters.quarter ?? '')} onChange={(e) => update({ quarter: e.target.value })} className={selectCls}>
                <option value="">{t('any_quarter')}</option>
                {[1, 2, 3, 4].map((q) => (
                  <option key={q} value={q}>
                    Q{q}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </form>

      <div className="flex-1 px-4 mt-4 space-y-3">
        {error && <p className="text-center text-sm text-gray-400 py-6">{error}</p>}
        {loading && (
          <div className="flex justify-center py-12">
            <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        {!loading && !error && searched && (
          <p className="text-xs text-gray-500">{results.length ? t('results', { count: results.length }) : t('no_results')}</p>
        )}
        {!loading && results.map((doc) => <DocCard key={doc.id} doc={doc} tags={allTags} />)}
      </div>

      <TabBar active="search" />
    </div>
  );
}
