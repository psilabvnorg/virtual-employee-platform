import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type CashJournalRow, cashTotals, formatVnd } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { TabBar } from '../components/TabBar';
import { fmtYmd, openExternal } from '../lib/labels';
import { type CashCache, cachedBook, getSettings, online, refreshBook, removePending, sheetUrl, usePendingCash } from '../lib/cashbook';

function SheetIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 3h10l4 4v14H5zM5 10h14M5 15h14M10 10v11" />
    </svg>
  );
}

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Tab "Thu chi": nhật ký thu chi của sổ chung PSI_DOCS/So_thu_chi (cùng file với web) — tổng thu / chi tháng này,
 * các khoản mới nhất, khoản chưa đồng bộ, nút ＋ Thu / ＋ Chi.
 */
export default function CashBook() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const location = useLocation();
  const [data, setData] = useState<CashCache | null>(cachedBook);
  const [loading, setLoading] = useState(online);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const [flash, setFlash] = useState<string>((location.state as { flash?: string } | null)?.flash ?? '');
  const pending = usePendingCash();

  const load = () => {
    if (!online()) return;
    setLoading(true);
    setError('');
    refreshBook()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  };
  useEffect(load, [pending.length]);
  useEffect(() => {
    if (!flash) return;
    const h = setTimeout(() => setFlash(''), 3500);
    return () => clearTimeout(h);
  }, [flash]);

  const month = thisMonth();
  const rows = (data?.rows ?? []).filter((r) => all || r.date.startsWith(month));
  const { thu, chi } = cashTotals(rows);
  const url = sheetUrl();

  const Row = ({ r }: { r: CashJournalRow }) => (
    <button
      type="button"
      onClick={() => r.docUrl && openExternal(r.docUrl)}
      className="w-full flex items-start gap-3 py-3 text-left border-b border-fg/5 last:border-0 active:bg-fg/5"
    >
      <div className="min-w-0 flex-1">
        <p className="text-fg text-sm font-medium break-words">{r.memo || r.party || r.type}</p>
        <p className="text-xs text-dim mt-0.5 truncate">
          {fmtYmd(r.date)} · {r.type}
          {r.party ? ` · ${r.party}` : ''}
          {r.docUrl ? ' · 📎' : ''}
        </p>
        {r.open && <span className="inline-block mt-1 text-[11px] text-amber-300 bg-amber-950/50 rounded-full px-2 py-0.5">{r.open}</span>}
      </div>
      <span className={`shrink-0 tabular-nums font-semibold ${r.open ? 'text-dim' : r.flow === 'Thu' ? 'text-accent' : 'text-red-400'}`}>
        {r.flow === 'Thu' ? '+' : '−'}
        {formatVnd(r.amount)}
      </span>
    </button>
  );

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader
        back={false}
        subtitle={data?.company.name || t('ledger_title')}
        title={t('cash_title')}
        right={
          url ? (
            <button type="button" onClick={() => openExternal(url)} aria-label={t('open_sheet')} title={t('open_sheet')} className="tap rounded-xl flex items-center justify-center text-accent active:bg-fg/10">
              <SheetIcon />
            </button>
          ) : undefined
        }
      />
      <div className="flex-1 px-4 pt-3 pb-4 space-y-3">
        {flash && <p className="text-accent text-sm bg-accent/10 rounded-xl px-3 py-2">{flash}</p>}
        {error && <p className="text-red-400 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error === 'offline' ? t('cash_offline_first') : error}</p>}
        {!online() && <p className="text-amber-300 text-xs">{t('updated_offline')}</p>}

        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => navigate('/ledger/new/thu')} className="min-h-[64px] rounded-3xl bg-accent text-on-accent font-bold text-lg active:opacity-80">
            ＋ {t('cash_in')}
          </button>
          <button type="button" onClick={() => navigate('/ledger/new/chi')} className="min-h-[64px] rounded-3xl bg-red-600 text-white font-bold text-lg active:opacity-80">
            ＋ {t('cash_out')}
          </button>
        </div>

        <div className="bg-surface rounded-3xl p-4 border border-fg/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-dim">{all ? t('cash_all_time') : t('cash_this_month')}</span>
            <button type="button" onClick={() => setAll((x) => !x)} className="text-xs text-accent font-semibold min-h-[32px] px-2">
              {all ? t('cash_this_month') : t('cash_all_time')}
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-[11px] text-dim">{t('cash_total_in')}</p>
              <p className="text-accent font-bold tabular-nums text-sm">{formatVnd(thu)}</p>
            </div>
            <div>
              <p className="text-[11px] text-dim">{t('cash_total_out')}</p>
              <p className="text-red-400 font-bold tabular-nums text-sm">{formatVnd(chi)}</p>
            </div>
            <div>
              <p className="text-[11px] text-dim">{t('cash_diff')}</p>
              <p className={`font-bold tabular-nums text-sm ${thu - chi < 0 ? 'text-red-400' : 'text-fg'}`}>{formatVnd(thu - chi)}</p>
            </div>
          </div>
        </div>

        {pending.length > 0 && (
          <div className="bg-surface rounded-3xl px-4 py-2 border border-amber-500/30">
            {pending.map((p) => (
              <div key={p.id} className="flex items-start gap-3 py-3 border-b border-fg/5 last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="text-fg text-sm font-medium break-words">{p.input.memo}</p>
                  <p className="text-xs text-dim mt-0.5">
                    {fmtYmd(p.input.date)} · <span className="text-amber-300">{t('not_synced')}</span>
                    {p.lastError ? ` · ${p.lastError}` : ''}
                  </p>
                </div>
                <span className={`shrink-0 tabular-nums font-semibold ${p.input.flow === 'Thu' ? 'text-accent' : 'text-red-400'}`}>
                  {p.input.flow === 'Thu' ? '+' : '−'}
                  {formatVnd(p.input.amount)}
                </span>
                {p.attempts > 2 && (
                  <button type="button" onClick={() => removePending(p.id)} className="text-red-400 text-xs min-h-[32px] px-1" aria-label={t('remove')}>
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="bg-surface rounded-3xl px-4 py-1 border border-fg/5">
          {loading && !data && (
            <div className="flex justify-center py-10">
              <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          {data && !rows.length && <p className="text-dim text-sm py-6 text-center">{t('cash_empty')}</p>}
          {rows.slice(0, 150).map((r) => (
            <Row key={r.id} r={r} />
          ))}
        </div>
        {getSettings() && <p className="text-[11px] text-dim text-center">{t('cash_sync_note')}</p>}
      </div>
      <TabBar active="ledger" />
    </div>
  );
}
