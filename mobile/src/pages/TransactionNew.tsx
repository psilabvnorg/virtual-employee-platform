import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatVndInput, imagesToPdf, isValidYmd, labelOf, parseVnd, toYmd, ymdToIso } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { goBack, useBackInterceptor } from '../lib/back';
import { pickFromGallery, pickPdf, takePage } from '../lib/capture';
import type { PageItem, PickedPdf } from '../lib/draft';
import { useLang } from '../lib/labels';
import { cachedAccounts, recentReasons, recordTransaction } from '../lib/ledger';
import { useTags } from '../lib/tags';

/** Thêm khoản thu / khoản chi: số tiền, lý do, ngày, phân loại, ảnh hoá đơn (chụp nhiều trang → PDF). */
export default function TransactionNew() {
  const { id = '', kind: kindParam } = useParams();
  const kind = kindParam === 'thu' ? 'thu' : 'chi';
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useLang();
  const account = cachedAccounts().find((a) => a.id === id);
  const { tags } = useTags('hop_dong_va_hoa_don');

  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(() => ymdToIso(toYmd(new Date())));
  const [category, setCategory] = useState('');
  const [pages, setPages] = useState<PageItem[]>([]);
  const [picked, setPicked] = useState<PickedPdf | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [askNoReceipt, setAskNoReceipt] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);

  // Giải phóng ảnh xem trước khi rời trang.
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  useEffect(() => () => pagesRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const dirty = !!amount || !!reason.trim() || pages.length > 0 || !!picked;
  useBackInterceptor(() => {
    setAskDiscard(true);
    return true;
  }, dirty && !askDiscard && !busy);

  if (!account) return <Navigate to="/ledger" replace />;

  async function addReceipt(fn: () => Promise<void>) {
    setError('');
    flushSync(() => setBusy(t('processing')));
    try {
      await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg === 'not_pdf' ? t('not_pdf') : t('camera_failed', { msg }));
    } finally {
      setBusy('');
    }
  }
  const shoot = () => addReceipt(async () => {
    const p = await takePage();
    if (p) {
      setPicked(null);
      setPages((x) => [...x, p]);
    }
  });
  const gallery = () => addReceipt(async () => {
    const list = await pickFromGallery();
    if (list.length) {
      setPicked(null);
      setPages((x) => [...x, ...list]);
    }
  });
  const pdf = () => addReceipt(async () => {
    const f = await pickPdf();
    if (f) {
      pages.forEach((p) => URL.revokeObjectURL(p.url));
      setPages([]);
      setPicked(f);
    }
  });
  function removePage(pid: string) {
    setPages((x) => {
      const p = x.find((y) => y.id === pid);
      if (p) URL.revokeObjectURL(p.url);
      return x.filter((y) => y.id !== pid);
    });
  }

  function validate(): boolean {
    setError('');
    if (!parseVnd(amount)) return setError(t('amount_invalid')), false;
    if (!reason.trim()) return setError(t('reason_required')), false;
    if (!isValidYmd(date.replace(/-/g, ''))) return setError(t('date_invalid')), false;
    return true;
  }

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!validate()) return;
    // Khoản chi nên có hoá đơn: cho bỏ qua nhưng phải xác nhận.
    if (kind === 'chi' && !pages.length && !picked) return setAskNoReceipt(true);
    save();
  }

  async function save() {
    setAskNoReceipt(false);
    flushSync(() => setBusy(t('saving_tx')));
    try {
      let receipt: Blob | null = picked?.blob ?? null;
      if (pages.length) {
        receipt = await imagesToPdf(
          pages.map((p, i) => ({ blob: p.blob, rotate: p.rotate, name: t('page_n', { n: i + 1 }) })),
          { onProgress: (done, total) => setBusy(t('making_pdf', { done, total })) },
        );
        setBusy(t('saving_tx'));
      }
      const status = await recordTransaction({
        account: account!,
        kind,
        amount: parseVnd(amount)!,
        reason,
        date: date.replace(/-/g, ''),
        category,
        pdf: receipt,
      });
      navigate(`/ledger/a/${id}`, { replace: true, state: { flash: t(status === 'synced' ? 'saved_synced' : 'saved_queued') } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy('');
    }
  }

  if (busy) return <LoadingOverlay message={busy} />;

  const field = 'w-full min-h-[52px] bg-surface border border-muted rounded-2xl px-4 text-white text-base focus:outline-none focus:border-accent';
  const reasons = recentReasons();
  const isIncome = kind === 'thu';

  return (
    <form onSubmit={submit} className="min-h-dvh bg-ink flex flex-col">
      <AppHeader subtitle={account.name} title={t(isIncome ? 'income' : 'expense')} onBack={dirty ? () => setAskDiscard(true) : undefined} />

      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-4 space-y-5">
        <label className="block">
          <span className="block text-sm text-gray-400 mb-1.5">{t('amount')}</span>
          <div className="relative">
            <span className={`absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-bold ${isIncome ? 'text-accent' : 'text-red-400'}`}>{isIncome ? '+' : '−'}</span>
            <input
              className={`${field} min-h-[64px] pl-10 pr-10 text-right tabular-nums text-2xl font-bold`}
              value={amount}
              onChange={(e) => setAmount(formatVndInput(e.target.value))}
              inputMode="numeric"
              placeholder="0"
              autoFocus
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">đ</span>
          </div>
        </label>

        <label className="block">
          <span className="block text-sm text-gray-400 mb-1.5">{t('reason')}</span>
          <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('reason_ph')} list="ledger-reasons" maxLength={200} enterKeyHint="done" />
          <datalist id="ledger-reasons">
            {reasons.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>

        <label className="block">
          <span className="block text-sm text-gray-400 mb-1.5">{t('tx_date')}</span>
          <input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>

        <div>
          <span className="block text-sm text-gray-400 mb-1.5">{t('tx_category')}</span>
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => {
              const on = category === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setCategory(on ? '' : tag.id)}
                  className={`min-h-[40px] px-3.5 rounded-full text-sm border ${on ? 'bg-accent text-ink border-accent font-semibold' : 'bg-surface text-gray-200 border-muted'}`}
                >
                  {labelOf(tag.label, lang)}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="block text-sm text-gray-400 mb-1.5">
            {t('receipt')}
            {!isIncome && <span className="text-amber-300"> *</span>}
          </span>
          {picked ? (
            <div className="bg-surface rounded-2xl p-3 flex items-center gap-3 border border-white/5">
              <div className="w-10 h-12 rounded-md bg-red-600 text-white font-black flex items-center justify-center text-xs shrink-0">PDF</div>
              <p className="text-white text-sm truncate flex-1">{picked.name}</p>
              <button type="button" onClick={() => setPicked(null)} className="tap rounded-xl text-red-400 active:bg-white/10" aria-label={t('receipt_clear')}>
                ✕
              </button>
            </div>
          ) : (
            pages.length > 0 && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
                {pages.map((p, i) => (
                  <div key={p.id} className="relative shrink-0 w-20 h-24 rounded-xl overflow-hidden bg-surface border border-white/10">
                    <img src={p.url} alt={t('page_n', { n: i + 1 })} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removePage(p.id)}
                      aria-label={t('remove')}
                      className="absolute top-0 right-0 w-9 h-9 flex items-center justify-center text-white bg-black/60 rounded-bl-xl text-sm"
                    >
                      ✕
                    </button>
                    <span className="absolute bottom-0 inset-x-0 text-center text-[10px] bg-black/60 text-white">{i + 1}</span>
                  </div>
                ))}
              </div>
            )
          )}
          <div className="grid grid-cols-3 gap-2 mt-1">
            <button type="button" onClick={shoot} className="min-h-[52px] bg-surface text-white text-sm font-semibold rounded-2xl border border-muted active:opacity-80">
              📷 {t('receipt_take')}
            </button>
            <button type="button" onClick={gallery} className="min-h-[52px] bg-surface text-white text-sm font-semibold rounded-2xl border border-muted active:opacity-80">
              🖼 {t('receipt_gallery')}
            </button>
            <button type="button" onClick={pdf} className="min-h-[52px] bg-surface text-white text-sm font-semibold rounded-2xl border border-muted active:opacity-80">
              📎 {t('receipt_pdf')}
            </button>
          </div>
          {pages.length > 0 && <p className="text-xs text-gray-500 mt-2">{t('receipt_pages', { count: pages.length })}</p>}
        </div>

        {error && <p className="text-red-400 text-sm bg-red-950/40 rounded-xl px-3 py-2 break-words">{error}</p>}
      </div>

      <div className="px-4 pt-3 pb-4 safe-bottom border-t border-white/5">
        <button
          type="submit"
          className={`w-full min-h-[56px] font-bold rounded-2xl text-base active:opacity-80 ${isIncome ? 'bg-accent text-ink' : 'bg-red-600 text-white'}`}
        >
          {t('save')}
        </button>
      </div>

      <ConfirmDialog
        open={askNoReceipt}
        title={t('no_receipt_title')}
        message={t('no_receipt_desc')}
        confirmLabel={t('no_receipt_confirm')}
        onConfirm={save}
        onCancel={() => setAskNoReceipt(false)}
      />
      <ConfirmDialog
        open={askDiscard}
        title={t('tx_discard_title')}
        confirmLabel={t('discard_confirm')}
        danger
        onConfirm={() => {
          setAskDiscard(false);
          goBack(navigate, `/ledger/a/${id}`);
        }}
        onCancel={() => setAskDiscard(false)}
      />
    </form>
  );
}
