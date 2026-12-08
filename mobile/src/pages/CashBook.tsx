import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type CashJournalRow, type SyncStatus, cashJournal, cashTotals, formatVnd } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { fmtYmd, openExternal } from '../lib/labels';
import { exportExcel, keepDemo, online, removeDemo, removePendingDoc, syncNow, useBook, usePendingDocs } from '../lib/cashbook';
import { shareFiles } from '../lib/share';

function ExcelIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 3h10l4 4v14H5zM5 10h14M5 15h14M10 10v11" />
    </svg>
  );
}

/** Chấm trạng thái đồng bộ: bấm để đồng bộ ngay. */
export function SyncChip({ status, onSync }: { status: SyncStatus | null; onSync: () => void }) {
  const { t } = useTranslation();
  if (!status) return null;
  const cls =
    status.phase === 'error' ? 'bg-red-500/15 text-red-300' : status.phase === 'syncing' ? 'bg-sky-500/15 text-sky-300' : status.pending || status.phase === 'offline' ? 'bg-amber-500/15 text-amber-300' : 'bg-accent/10 text-accent';
  const text =
    status.phase === 'syncing'
      ? t('sync_busy')
      : status.phase === 'error'
        ? `${t('sync_error')}: ${status.error || ''}`
        : status.pending
          ? t('sync_pending', { n: status.pending })
          : status.phase === 'offline'
            ? t('sync_offline')
            : t('sync_ok');
  return (
    <button type="button" onClick={onSync} className={`inline-flex items-center gap-1.5 rounded-full px-3 min-h-[32px] text-xs font-semibold max-w-full ${cls}`}>
      <span className="w-2 h-2 rounded-full bg-current shrink-0" />
      <span className="truncate">{text}</span>
    </button>
  );
}

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Tab "Thu chi": nhật ký thu chi của sổ chung (cùng sổ với web Kế toán, lưu trên Drive PSI_DOCS/.data) — tổng thu /
 * chi tháng này, các khoản mới nhất, chứng từ chưa gửi, trạng thái đồng bộ, nút ＋ Thu / ＋ Chi, Xuất Excel.
 */
export default function CashBook() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const location = useLocation();
  const { store, book, status, error: openError } = useBook();
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState('');
  const [askDemo, setAskDemo] = useState<'thu' | 'chi' | null>(null);
  const [flash, setFlash] = useState<string>((location.state as { flash?: string } | null)?.flash ?? '');
  const pending = usePendingDocs();
  const data = book ? { company: book.company, rows: cashJournal(book) } : null;
  const hasDemo = !!store && store.hasDemo();

  useEffect(() => {
    if (!flash) return;
    const h = setTimeout(() => setFlash(''), 3500);
    return () => clearTimeout(h);
  }, [flash]);

  const sync = () => {
    if (!online()) return setFlash(t('updated_offline'));
    setError('');
    syncNow()
      .then((st) => st.phase === 'error' && setError(st.error || ''))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  };
  /** ＋ Thu / ＋ Chi: sổ còn dữ liệu mẫu thì hỏi xoá trước (chọn "Giữ lại" thì không hỏi nữa). */
  const add = (flow: 'thu' | 'chi') => (hasDemo && !store?.demoKeep ? setAskDemo(flow) : navigate(`/ledger/new/${flow}`));
  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  };
  const doExport = () =>
    run(t('export_busy'), async () => {
      const f = await exportExcel('cash');
      await shareFiles([f]);
    });

  const month = thisMonth();
  const rows = (data?.rows ?? []).filter((r) => all || r.date.startsWith(month));
  const { thu, chi } = cashTotals(rows);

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
        subtitle={data?.company.name || t('ledger_title')}
        title={t('cash_title')}
        right={
          book ? (
            <button type="button" disabled={!!busy} onClick={doExport} aria-label={t('export_excel')} title={t('export_excel')} className="tap rounded-xl flex items-center justify-center text-accent active:bg-fg/10 disabled:opacity-50">
              <ExcelIcon />
            </button>
          ) : undefined
        }
      />
      <div className="flex-1 px-4 pt-3 pb-4 space-y-3">
        {flash && <p className="text-accent text-sm bg-accent/10 rounded-xl px-3 py-2">{flash}</p>}
        {(error || openError) && (
          <p className="text-red-400 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{(error || openError) === 'offline' ? t('cash_offline_first') : error || openError}</p>
        )}
        <div className="flex items-center justify-between gap-2">
          <SyncChip status={status} onSync={sync} />
          {busy && <span className="text-xs text-dim truncate">{busy}</span>}
        </div>
        {hasDemo && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-3 py-2.5 text-sm text-amber-200 flex items-center gap-2">
            <span className="flex-1">🧪 {t('demo_banner')}</span>
            <button type="button" disabled={!!busy} onClick={() => run(t('demo_deleting'), removeDemo)} className="text-xs font-semibold text-amber-100 underline min-h-[32px] px-1 shrink-0">
              {t('demo_delete')}
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={() => add('thu')} className="min-h-[64px] rounded-3xl bg-accent text-on-accent font-bold text-lg active:opacity-80">
            ＋ {t('cash_in')}
          </button>
          <button type="button" onClick={() => add('chi')} className="min-h-[64px] rounded-3xl bg-red-600 text-white font-bold text-lg active:opacity-80">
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
                  <p className="text-fg text-sm font-medium break-words">📎 {p.input.memo}</p>
                  <p className="text-xs text-dim mt-0.5">
                    {fmtYmd(p.input.date)} · <span className="text-amber-300">{t('doc_not_synced')}</span>
                    {p.lastError ? ` · ${p.lastError}` : ''}
                  </p>
                </div>
                {p.attempts > 2 && (
                  <button type="button" onClick={() => removePendingDoc(p.id)} className="text-red-400 text-xs min-h-[32px] px-1" aria-label={t('remove')}>
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="bg-surface rounded-3xl px-4 py-1 border border-fg/5">
          {!data && !openError && (
            <div className="flex justify-center py-10">
              <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          {data && !rows.length && <p className="text-dim text-sm py-6 text-center">{t('cash_empty')}</p>}
          {rows.slice(0, all ? 500 : 300).map((r) => (
            <Row key={r.id} r={r} />
          ))}
          {rows.length > (all ? 500 : 300) && <p className="text-dim text-xs py-3 text-center">{t('cash_more_in_excel', { n: rows.length - (all ? 500 : 300) })}</p>}
        </div>
        {data && <p className="text-[11px] text-dim text-center">{t('cash_sync_note')}</p>}
      </div>
      <ConfirmDialog
        open={!!askDemo}
        title={t('demo_ask_title')}
        message={t('demo_ask_message')}
        confirmLabel={t('demo_ask_delete')}
        cancelLabel={t('demo_ask_keep')}
        onDismiss={() => setAskDemo(null)}
        onConfirm={() => {
          const flow = askDemo;
          setAskDemo(null);
          void run(t('demo_deleting'), async () => {
            await removeDemo();
            navigate(`/ledger/new/${flow}`);
          });
        }}
        onCancel={() => {
          const flow = askDemo;
          setAskDemo(null);
          void keepDemo().finally(() => navigate(`/ledger/new/${flow}`));
        }}
      />
    </div>
  );
}
