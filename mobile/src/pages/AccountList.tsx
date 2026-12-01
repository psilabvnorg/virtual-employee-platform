import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type Account, formatVnd } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { TabBar } from '../components/TabBar';
import { openExternal } from '../lib/labels';
import {
  cachedAccounts,
  getLastAccount,
  getSettings,
  online,
  pendingDelta,
  refreshAccounts,
  resolveSettings,
  setLastAccount,
  sheetUrl,
  usePending,
} from '../lib/ledger';

export function SheetIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 3h10l4 4v14H5zM5 10h14M5 15h14M10 10v11" />
    </svg>
  );
}

export function SheetButton() {
  const { t } = useTranslation();
  const url = sheetUrl();
  if (!url) return null;
  return (
    <button type="button" onClick={() => openExternal(url)} aria-label={t('open_sheet')} title={t('open_sheet')} className="tap rounded-xl flex items-center justify-center text-accent active:bg-white/10">
      <SheetIcon />
    </button>
  );
}

/** Tab "Thu chi": danh sách TK. Lần sau mở tab thì vào thẳng TK dùng gần nhất (trừ khi bấm "Đổi TK"). */
export default function AccountList() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const showAll = params.has('all');
  const [settings, setSettings] = useState(getSettings);
  const [accounts, setAccounts] = useState<Account[]>(cachedAccounts);
  const [loading, setLoading] = useState(online);
  const [error, setError] = useState('');
  const pending = usePending();

  useEffect(() => {
    if (!online()) return;
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const s = await resolveSettings();
        if (!alive) return;
        setSettings(s);
        if (s) {
          const list = await refreshAccounts();
          if (alive) setAccounts(list);
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!settings && !loading) return <Navigate to="/ledger/setup" replace />;
  const last = getLastAccount();
  if (!showAll && last && accounts.some((a) => a.id === last)) return <Navigate to={`/ledger/a/${last}`} replace />;

  function open(a: Account) {
    setLastAccount(a.id);
    navigate(`/ledger/a/${a.id}`, { replace: true });
  }

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader back={false} subtitle={t('ledger_title')} title={t('accounts_title')} right={<SheetButton />} />
      <div className="flex-1 px-4 pt-3 pb-4 space-y-3">
        {error && <p className="text-red-400 text-sm bg-red-950/40 rounded-xl px-3 py-2 break-words">{error}</p>}
        {!online() && <p className="text-amber-300 text-xs">{t('updated_offline')}</p>}
        {loading && !accounts.length && (
          <div className="flex justify-center py-10">
            <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        {!loading && settings && !accounts.length && <p className="text-gray-400 text-sm leading-relaxed py-4">{t('accounts_empty')}</p>}

        {accounts.map((a) => {
          const mine = pending.filter((p) => p.accountId === a.id);
          const bal = a.balance === null ? null : a.balance + pendingDelta(mine);
          return (
            <button key={a.id} type="button" onClick={() => open(a)} className="w-full bg-surface rounded-3xl p-5 text-left border border-white/5 active:scale-[0.98] transition-transform">
              <div className="flex items-start justify-between gap-3">
                <span className="text-white font-semibold text-base leading-snug break-words min-w-0">{a.name}</span>
                {mine.length > 0 && <span className="shrink-0 text-[11px] text-amber-300 bg-amber-950/50 rounded-full px-2 py-0.5">{t('not_synced')}</span>}
              </div>
              <p className="text-xs text-gray-500 mt-2">{t('closing_balance')}</p>
              {bal === null ? (
                <p className="text-red-400 text-sm mt-0.5">{t(a.error === 'missing_tab' ? 'account_error_missing_tab' : 'account_error_formula')}</p>
              ) : (
                <p className={`text-2xl font-bold tabular-nums ${bal < 0 ? 'text-red-400' : 'text-white'}`}>
                  {formatVnd(bal)} <span className="text-sm font-medium text-gray-400">đ</span>
                </p>
              )}
            </button>
          );
        })}

        {settings && (
          <button
            type="button"
            onClick={() => navigate('/ledger/new')}
            disabled={!online()}
            className="w-full min-h-[60px] rounded-3xl border-2 border-dashed border-muted text-accent font-semibold active:bg-white/5 disabled:opacity-40"
          >
            ＋ {t('account_add')}
          </button>
        )}
      </div>
      <TabBar active="ledger" />
    </div>
  );
}
