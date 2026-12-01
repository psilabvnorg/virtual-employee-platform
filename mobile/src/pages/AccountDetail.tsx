import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type Account, type Transaction, formatVnd, tagsFor } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TabBar } from '../components/TabBar';
import { fmtYmd, openExternal, tagLabel, useLang } from '../lib/labels';
import { cachedConfig } from '../lib/tags';
import {
  type PendingTx,
  cachedAccounts,
  cachedTransactions,
  drainLedger,
  getSettings,
  online,
  pendingDelta,
  refreshAccounts,
  refreshTransactions,
  removePending,
  setLastAccount,
  usePending,
} from '../lib/ledger';
import { SheetButton } from './AccountList';

function Amount({ value, kind, className = '' }: { value: number | null; kind: 'thu' | 'chi' | null; className?: string }) {
  if (value === null) return <span className={`text-gray-500 ${className}`}>—</span>;
  const sign = kind === 'thu' ? '+' : kind === 'chi' ? '−' : '';
  const color = kind === 'thu' ? 'text-accent' : kind === 'chi' ? 'text-red-400' : 'text-white';
  return <span className={`tabular-nums font-semibold ${color} ${className}`}>{sign}{formatVnd(value)}</span>;
}

function TxRow({ tx }: { tx: Transaction }) {
  const { t } = useTranslation();
  const lang = useLang();
  return (
    <li className="flex items-center gap-3 py-3 border-b border-white/5 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="text-white text-sm font-medium break-words">{tx.reason || <span className="text-gray-500">—</span>}</p>
        <p className="text-xs text-gray-500 mt-0.5">
          {fmtYmd(tx.date)}
          {tx.category && ` · ${tagLabel(tx.category, tagsFor('hop_dong_va_hoa_don', cachedConfig()), lang)}`}
          {!tx.id && ` · ${t('manual_row')}`}
        </p>
      </div>
      {tx.receiptUrl && (
        <button type="button" onClick={() => openExternal(tx.receiptUrl!)} aria-label={t('view_receipt')} className="tap rounded-xl flex items-center justify-center text-lg active:bg-white/10">
          🧾
        </button>
      )}
      <Amount value={tx.amount} kind={tx.kind} className="text-sm shrink-0" />
    </li>
  );
}

function PendingRow({ p, onRemove }: { p: PendingTx; onRemove: () => void }) {
  const { t } = useTranslation();
  return (
    <li className="py-3 border-b border-amber-900/40 last:border-0">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-white text-sm font-medium break-words">{p.tx.reason}</p>
          <p className="text-xs text-gray-500 mt-0.5">
            {fmtYmd(p.tx.date)}
            {(p.pdf || p.receipt) && ' · 🧾'}
          </p>
        </div>
        <Amount value={p.tx.amount} kind={p.tx.kind} className="text-sm shrink-0" />
      </div>
      {p.lastError && (
        <div className="mt-2 flex items-start gap-2">
          <p className="flex-1 text-xs text-red-400 break-words">{t('pending_error', { msg: p.lastError })}</p>
          <button type="button" onClick={onRemove} className="shrink-0 min-h-[36px] px-3 rounded-xl bg-muted text-gray-200 text-xs font-semibold">
            {t('pending_remove')}
          </button>
        </div>
      )}
    </li>
  );
}

/** Trang TK: số dư đầu kỳ | tổng thu | tổng chi | số dư cuối kỳ, giao dịch gần nhất, nút thêm thu/chi. */
export default function AccountDetail() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();
  const [account, setAccount] = useState<Account | undefined>(() => cachedAccounts().find((a) => a.id === id));
  const [txs, setTxs] = useState<Transaction[]>(() => cachedTransactions(id));
  const [loading, setLoading] = useState(online);
  const [fresh, setFresh] = useState(false);
  const [error, setError] = useState('');
  const [gone, setGone] = useState(false);
  const [removing, setRemoving] = useState<PendingTx | null>(null);
  const pending = usePending(id);
  const flash = (location.state as { flash?: string } | null)?.flash;

  const load = useCallback(async () => {
    if (!online()) return setLoading(false);
    setLoading(true);
    setError('');
    try {
      const acc = (await refreshAccounts()).find((a) => a.id === id);
      if (!acc) {
        setLastAccount(null);
        setGone(true);
        return;
      }
      setAccount(acc);
      if (acc.tabTitle) setTxs(await refreshTransactions(acc));
      setFresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setLastAccount(id);
    load();
  }, [id, load]);

  // Hàng đợi vừa gửi xong (số mục chờ giảm) → đọc lại số dư từ Sheets.
  const prevPending = useRef(pending.length);
  useEffect(() => {
    if (pending.length < prevPending.current) load();
    prevPending.current = pending.length;
  }, [pending.length, load]);

  if (!getSettings()) return <Navigate to="/ledger/setup" replace />;
  if (gone || (!account && !loading)) return <Navigate to="/ledger?all=1" replace />;

  const delta = pendingDelta(pending);
  const balance = account?.balance == null ? null : account.balance + delta;
  const unsynced = pending.length > 0;
  const canAdd = !!account && !account.error;

  const switchBtn = (
    <div className="flex items-center">
      <SheetButton />
      <button type="button" onClick={() => navigate('/ledger?all=1', { replace: true })} className="min-h-[40px] px-3 rounded-full bg-surface text-accent text-sm font-semibold active:opacity-70 mr-1">
        {t('switch_account')}
      </button>
    </div>
  );

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader back={false} subtitle={t('ledger_title')} title={account?.name ?? '…'} right={switchBtn} />

      <div className="flex-1 px-4 pt-3 pb-36 space-y-4">
        {flash && <p className="text-accent text-sm bg-accent/10 rounded-xl px-3 py-2">{flash}</p>}
        {error && <p className="text-red-400 text-sm bg-red-950/40 rounded-xl px-3 py-2 break-words">{error}</p>}
        {!online() && <p className="text-amber-300 text-xs">{t('updated_offline')}</p>}

        {account && (
          <section className="bg-surface rounded-3xl p-5 border border-white/5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-gray-400 uppercase tracking-wider">{t('closing_balance')}</p>
              {unsynced && <span className="text-[11px] text-amber-300 bg-amber-950/50 rounded-full px-2 py-0.5">{t('not_synced')}</span>}
              {loading && !unsynced && <div className="w-4 h-4 border-2 border-accent border-t-transparent rounded-full animate-spin" />}
            </div>
            {balance === null ? (
              <p className="text-red-400 text-sm mt-1">{t(account.error === 'missing_tab' ? 'account_error_missing_tab' : 'account_error_formula')}</p>
            ) : (
              <p className={`text-3xl font-bold tabular-nums mt-1 ${balance < 0 ? 'text-red-400' : 'text-white'}`}>
                {formatVnd(balance)} <span className="text-base font-medium text-gray-400">đ</span>
              </p>
            )}
            <dl className="grid grid-cols-3 gap-2 mt-4 pt-4 border-t border-white/5 text-xs">
              <div>
                <dt className="text-gray-500">{t('opening_balance')}</dt>
                <dd className="text-white font-semibold tabular-nums mt-0.5">{formatVnd(account.opening)}</dd>
              </div>
              <div>
                <dt className="text-gray-500">{t('total_in')}</dt>
                <dd className="text-accent font-semibold tabular-nums mt-0.5">{account.totalIn === null ? '—' : formatVnd(account.totalIn)}</dd>
              </div>
              <div>
                <dt className="text-gray-500">{t('total_out')}</dt>
                <dd className="text-red-400 font-semibold tabular-nums mt-0.5">{account.totalOut === null ? '—' : formatVnd(account.totalOut)}</dd>
              </div>
            </dl>
            {account.startDate && <p className="text-[11px] text-gray-500 mt-3">{t('since_date', { date: fmtYmd(account.startDate) })}</p>}
          </section>
        )}

        {pending.length > 0 && (
          <section className="bg-amber-950/20 rounded-3xl px-4 py-2 border border-amber-900/40">
            <div className="flex items-center justify-between pt-2">
              <h2 className="text-amber-300 text-xs font-semibold uppercase tracking-wider">{t('pending_label')}</h2>
              {online() && (
                <button type="button" onClick={() => drainLedger()} className="min-h-[36px] px-3 rounded-xl text-accent text-xs font-semibold active:bg-white/5">
                  {t('retry_send')}
                </button>
              )}
            </div>
            <ul>
              {pending.map((p) => (
                <PendingRow key={p.id} p={p} onRemove={() => setRemoving(p)} />
              ))}
            </ul>
          </section>
        )}

        <section>
          <div className="flex items-center justify-between mb-1">
            <h2 className="text-gray-400 text-xs font-semibold uppercase tracking-wider">{t('recent_tx')}</h2>
            {online() && (
              <button type="button" onClick={load} disabled={loading} className="min-h-[36px] px-3 rounded-xl text-accent text-xs font-semibold active:bg-white/5 disabled:opacity-40">
                {t('refresh')}
              </button>
            )}
          </div>
          {txs.length === 0 ? (
            <p className="text-gray-500 text-sm py-4">{loading && !fresh ? t('processing') : t('tx_empty')}</p>
          ) : (
            <ul className="bg-surface rounded-3xl px-4 border border-white/5">
              {txs.map((tx) => (
                <TxRow key={`${tx.id ?? 'r'}-${tx.row}`} tx={tx} />
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Hai nút thêm thu/chi: luôn nằm ngay trên thanh tab */}
      <div className="fixed inset-x-0 z-10 px-4 pt-3 pb-3 bg-gradient-to-t from-ink via-ink to-transparent" style={{ bottom: 'calc(56px + max(var(--sab), 8px))' }}>
        <div className="flex gap-3">
          <button
            type="button"
            disabled={!canAdd}
            onClick={() => navigate(`/ledger/a/${id}/new/thu`)}
            className="flex-1 min-h-[56px] rounded-2xl bg-accent text-ink font-bold text-base active:opacity-80 disabled:opacity-40"
          >
            ＋ {t('income')}
          </button>
          <button
            type="button"
            disabled={!canAdd}
            onClick={() => navigate(`/ledger/a/${id}/new/chi`)}
            className="flex-1 min-h-[56px] rounded-2xl bg-red-600 text-white font-bold text-base active:opacity-80 disabled:opacity-40"
          >
            − {t('expense')}
          </button>
        </div>
      </div>

      <TabBar active="ledger" />
      <ConfirmDialog
        open={!!removing}
        title={t('pending_remove_title')}
        message={removing ? `${removing.tx.reason} · ${formatVnd(removing.tx.amount)} đ` : ''}
        confirmLabel={t('pending_remove')}
        danger
        onConfirm={() => {
          if (removing) removePending(removing.id);
          setRemoving(null);
        }}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
