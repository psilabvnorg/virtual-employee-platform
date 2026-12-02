import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { DocCard } from './DocCard';
import { useBackInterceptor } from '../lib/back';
import { getDrive, isSignedIn } from '../lib/drive';
import { useLang } from '../lib/labels';
import { cachedConfig, refreshTags } from '../lib/tags';

const selectCls = 'min-h-[44px] bg-surface text-fg rounded-xl px-3 text-sm border border-muted focus:border-accent outline-none';
const EMPTY: SearchFilters = { category: '', year: '', quarter: '', docType: '', type: '', text: '' };

/**
 * Tìm tài liệu (trong trang Thư mục): ô tìm theo tên + bộ lọc category / năm / quý / loại giấy tờ / type.
 * Đang tìm (có chữ hoặc bộ lọc) thì `onActiveChange(true)` và hiện kết quả ngay bên dưới, thay cho danh sách thư mục.
 * Chỉ dùng Drive API (appProperties + tên file), không cần backend.
 */
export function DocSearch({ onActiveChange }: { onActiveChange: (active: boolean) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [filters, setFilters] = useState<SearchFilters>(EMPTY);
  const [applied, setApplied] = useState<SearchFilters | null>(null); // lần tìm gần nhất; null = không tìm
  const [showFilters, setShowFilters] = useState(false);
  const [results, setResults] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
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
  const filterCount = (['category', 'year', 'quarter', 'docType', 'type'] as const).filter((k) => filters[k]).length;
  const isEmpty = (f: SearchFilters) => !String(f.text || '').trim() && !f.category && !f.year && !f.quarter && !f.docType && !f.type;

  const active = applied !== null;
  useEffect(() => onActiveChange(active), [active, onActiveChange]);

  const run = useCallback(
    async (f: SearchFilters) => {
      if (isEmpty(f)) {
        setApplied(null);
        setResults([]);
        return;
      }
      setApplied(f);
      setError('');
      if (!isSignedIn()) return setError(t('sign_in_first'));
      if (!navigator.onLine) return setError(t('search_offline'));
      setLoading(true);
      try {
        setResults(await searchDocs(getDrive(), f));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [t],
  );

  function update(patch: Partial<SearchFilters>) {
    const next = { ...filters, ...patch };
    // Quý và loại giấy tờ chỉ có nghĩa với Hợp đồng & Hoá đơn
    if (patch.category !== undefined && !(patch.category && getCategory(patch.category as CategoryId).hasDocType)) {
      next.docType = '';
      next.quarter = '';
    }
    if (patch.category !== undefined) next.type = '';
    setFilters(next);
    run(next);
  }

  function clear() {
    setFilters(EMPTY);
    setShowFilters(false);
    run(EMPTY);
  }
  // Back (header / Android) khi đang xem kết quả tìm: thoát tìm kiếm, quay lại thư mục.
  useBackInterceptor(() => {
    clear();
    return true;
  }, active);

  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 8 }, (_, i) => String(currentYear - i));

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(filters);
        }}
        className="px-4 pt-3 space-y-3"
      >
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              type="search"
              enterKeyHint="search"
              placeholder={t('search_placeholder')}
              value={filters.text}
              onChange={(e) => setFilters({ ...filters, text: e.target.value })}
              className="w-full min-h-[48px] bg-surface text-fg rounded-xl pl-4 pr-10 text-base border border-muted focus:border-accent outline-none placeholder-faint"
            />
            {active && (
              <button type="button" onClick={clear} aria-label={t('clear_search')} className="absolute right-0 top-0 h-full w-11 text-dim text-lg">
                ✕
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`min-h-[48px] px-3 rounded-xl text-sm font-semibold border ${showFilters || filterCount ? 'border-accent text-accent' : 'border-muted text-fg2'}`}
          >
            {t('filters')}
            {filterCount ? ` (${filterCount})` : ''}
          </button>
        </div>

        {showFilters && (
          <>
            <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 no-scrollbar">
              {[{ id: '' as const, label: t('all') }, ...CATEGORIES.map((c) => ({ id: c.id, label: labelOf(c.label, lang) }))].map((c) => (
                <button
                  key={c.id || 'all'}
                  type="button"
                  onClick={() => update({ category: c.id })}
                  className={`flex-none min-h-[40px] px-4 rounded-full text-sm font-medium transition-colors ${
                    filters.category === c.id ? 'bg-accent text-on-accent' : 'bg-surface text-fg2'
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
          </>
        )}
      </form>

      {active && (
        <div className="flex-1 px-4 mt-3 space-y-3">
          {error && <p className="text-center text-sm text-dim py-6">{error}</p>}
          {loading && (
            <div className="flex justify-center py-12">
              <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          {!loading && !error && <p className="text-xs text-dim">{results.length ? t('results', { count: results.length }) : t('no_results')}</p>}
          {!loading && results.map((doc) => <DocCard key={doc.id} doc={doc} tags={allTags} />)}
        </div>
      )}
    </>
  );
}
