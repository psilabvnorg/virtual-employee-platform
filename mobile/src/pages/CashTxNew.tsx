import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  CASH_ACCOUNT_ID,
  CASH_KINDS,
  CASH_VAT_RATES,
  type CashFlow,
  type CashKind,
  cashTxCurrent,
  cashTxWarnings,
  defaultAccountId,
  defaultVatOf,
  formatVnd,
  formatVndInput,
  imagesToPdf,
  isValidYmd,
  labelOf,
  parseVnd,
  toYmd,
  vatIncluded,
  ymdToIso,
} from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { goBack, useBackInterceptor } from '../lib/back';
import { pickFromGallery, pickPdf, takePages } from '../lib/capture';
import type { PageItem, PickedPdf } from '../lib/draft';
import { useLang } from '../lib/labels';
import { AccountPicker } from '../components/AccountPicker';
import { cachedCompany, deleteCash, editCash, lastAccount, recentMemos, recordCash, useBook } from '../lib/cashbook';
import { openExternal } from '../lib/labels';
import { useTags } from '../lib/tags';

/**
 * ＋ Thu / ＋ Chi (sổ thu chi chung với web): loại, số tiền (đã gồm VAT), nội dung, ngày, người trả / nhận,
 * tài khoản tiền (tiền mặt / ngân hàng công ty / cá nhân), thuế GTGT (khoản có hoá đơn, mặc định theo Thiết lập trên
 * web), tag + ảnh chứng từ (chụp nhiều trang → PDF, lưu vào kho hồ sơ).
 * /ledger/edit/:base — sửa khoản đã có (task6.md §2): điền sẵn, đổi được cả thu ↔ chi, thay chứng từ, xoá.
 */
export default function CashTxNew() {
  const { flow: flowParam, base } = useParams();
  const editing = !!base;
  const { store, book, error: bookError } = useBook();
  const [flow, setFlow] = useState<CashFlow>(flowParam === 'thu' ? 'Thu' : 'Chi');
  const isIncome = flow === 'Thu';
  const accounts = book?.cashAccounts ?? [];
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useLang();
  const { tags } = useTags('hop_dong_va_hoa_don');
  const defaultVat = defaultVatOf(cachedCompany());

  const [kind, setKind] = useState<CashKind>('inv');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [party, setParty] = useState('');
  const [date, setDate] = useState(() => ymdToIso(toYmd(new Date())));
  // Tài khoản: lần dùng trước theo thu / chi; '' = khoản cũ chuyển khoản chưa gán
  const [account, setAccount] = useState<string | null>(null);
  const [docUrl, setDocUrl] = useState('');
  const [loaded, setLoaded] = useState(!editing);
  const [notEditable, setNotEditable] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [vat, setVat] = useState(defaultVat);
  const [tag, setTag] = useState('');
  const [pages, setPages] = useState<PageItem[]>([]);
  const [picked, setPicked] = useState<PickedPdf | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [askNoReceipt, setAskNoReceipt] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);

  // Sửa: điền sẵn một lần khi sổ đã mở
  useEffect(() => {
    if (!editing || loaded || !store) return;
    const cur = cashTxCurrent(store, base!);
    if (!cur) {
      setNotEditable(true);
      setLoaded(true);
      return;
    }
    const v = cur.input;
    setFlow(v.flow);
    setKind(v.kind);
    setAmount(formatVnd(v.amount));
    setMemo(v.memo);
    setParty(v.party ?? '');
    setDate(ymdToIso(v.date));
    setAccount(v.accountId ?? '');
    if (v.vatRate) setVat(v.vatRate);
    setDocUrl(v.docUrl ?? '');
    setLoaded(true);
  }, [editing, loaded, store, base]);
  // Thêm mới: chọn sẵn tài khoản dùng lần trước khi sổ mở xong. Chỉ một lần, và không bao giờ sau khi người dùng đã
  // chọn — sổ đổi (đồng bộ, vừa thêm tài khoản) thì `book` đổi theo, không được ghi đè lựa chọn.
  const picked_ = useRef(false);
  useEffect(() => {
    if (editing || !book || picked_.current) return;
    setAccount(defaultAccountId(book, lastAccount(flow)));
  }, [editing, book, flow]);
  const pickAccount = (id: string) => {
    picked_.current = true;
    setAccount(id);
  };

  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  useEffect(() => () => pagesRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const dirty = !editing ? !!amount || !!memo.trim() || pages.length > 0 || !!picked : pages.length > 0 || !!picked;
  useBackInterceptor(() => {
    setAskDiscard(true);
    return true;
  }, dirty && !askDiscard && !busy, true);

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
    const list = await takePages();
    if (list.length) {
      setPicked(null);
      setPages((x) => [...x, ...list]);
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

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setError('');
    if (!parseVnd(amount)) return setError(t('amount_invalid'));
    if (!memo.trim()) return setError(t('reason_required'));
    if (!isValidYmd(date.replace(/-/g, ''))) return setError(t('date_invalid'));
    if (!editing && !pages.length && !picked) return setAskNoReceipt(true);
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
      const entry = {
        flow,
        kind,
        date: date.replace(/-/g, ''),
        amount: parseVnd(amount)!,
        memo,
        party,
        ...(account ? { accountId: account } : {}),
        vatRate: kind === 'inv' ? vat : undefined,
      };
      if (editing) {
        const status = await editCash(base!, entry, receipt ? { tag, docName: '', pdf: receipt } : undefined);
        navigate('/ledger', { replace: true, state: { flash: t(status === 'synced' ? 'cash_edited' : 'saved_queued') } });
        return;
      }
      const status = await recordCash({ ...entry, ...(account ? {} : { cashAccount: '1111' }), tag, docName: '', pdf: receipt });
      navigate('/ledger', { replace: true, state: { flash: t(status === 'synced' ? 'cash_saved_synced' : 'saved_queued') } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy('');
    }
  }

  async function remove() {
    setAskDelete(false);
    flushSync(() => setBusy(t('saving_tx')));
    try {
      await deleteCash(base!);
      navigate('/ledger', { replace: true, state: { flash: t('cash_deleted') } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy('');
    }
  }

  if (busy) return <LoadingOverlay message={busy} />;
  if (editing && !loaded && !bookError) return <LoadingOverlay message={t('processing')} />;
  if (editing && !loaded && bookError)
    return (
      <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
        <AppHeader subtitle={t('cash_title')} title={t('cash_edit_out')} />
        <p className="m-4 text-sm text-red-400 bg-red-500/10 rounded-2xl p-4 break-words">{bookError === 'offline' ? t('cash_offline_first') : bookError}</p>
      </div>
    );
  if (notEditable)
    return (
      <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
        <AppHeader subtitle={t('cash_title')} title={t('cash_edit_out')} />
        <p className="m-4 text-sm text-fg2 bg-surface rounded-2xl p-4">{t('cash_not_editable')}</p>
      </div>
    );

  const field = 'w-full min-h-[52px] bg-surface border border-muted rounded-2xl px-4 text-fg text-base focus:outline-none focus:border-accent';
  const chip = (on: boolean) =>
    `min-h-[40px] px-3.5 rounded-full text-sm border ${on ? 'bg-accent text-on-accent border-accent font-semibold' : 'bg-surface text-fg2 border-muted'}`;
  const gross = parseVnd(amount) ?? 0;
  const vatAmt = kind === 'inv' ? vatIncluded(gross, vat) : 0;
  const warnings = account ? cashTxWarnings({ flow, kind, amount: gross, date: date.replace(/-/g, ''), accountId: account }, accounts) : [];
  const seg = (on: boolean) => `min-h-[40px] rounded-full text-sm font-semibold transition-colors ${on ? (isIncome ? 'bg-accent text-on-accent' : 'bg-red-600 text-white') + ' shadow-sm' : 'text-dim'}`;

  return (
    <form onSubmit={submit} className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader
        subtitle={t('cash_title')}
        title={t(editing ? (isIncome ? 'cash_edit_in' : 'cash_edit_out') : isIncome ? 'cash_new_in' : 'cash_new_out')}
        onBack={dirty ? () => setAskDiscard(true) : undefined}
      />

      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-4 space-y-5">
        {editing && (
          <div>
            <span className="block text-sm text-dim mb-1.5">{t('cash_flow')}</span>
            <div role="radiogroup" className="grid grid-cols-2 gap-1 p-1 rounded-full bg-fg/5 border border-fg/10">
              {(['Thu', 'Chi'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={flow === f}
                  onClick={() => {
                    setFlow(f);
                    if (!CASH_KINDS[f].some(([k]) => k === kind)) setKind('inv');
                  }}
                  className={seg(flow === f)}
                >
                  {t(f === 'Thu' ? 'cash_in' : 'cash_out')}
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <span className="block text-sm text-dim mb-1.5">{t('cash_kind')}</span>
          <div className="flex flex-wrap gap-2">
            {CASH_KINDS[flow].map(([k, label]) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="block">
          <span className="block text-sm text-dim mb-1.5">{kind === 'inv' ? t('cash_amount_vat') : t('amount')}</span>
          <div className="relative">
            <span className={`absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-bold ${isIncome ? 'text-accent' : 'text-red-400'}`}>{isIncome ? '+' : '−'}</span>
            <input
              className={`${field} min-h-[64px] pl-10 pr-10 text-right tabular-nums text-2xl font-bold`}
              value={amount}
              onChange={(e) => setAmount(formatVndInput(e.target.value))}
              inputMode="numeric"
              placeholder="0"
              autoFocus={!editing}
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-dim">đ</span>
          </div>
        </label>

        {kind === 'inv' && (
          <div>
            <span className="block text-sm text-dim mb-1.5">{t('cash_vat')}</span>
            <div className="flex flex-wrap gap-2">
              {CASH_VAT_RATES.map(([k, label]) => (
                <button key={k} type="button" aria-pressed={vat === k} onClick={() => setVat(k)} className={chip(vat === k)}>
                  {label}
                </button>
              ))}
            </div>
            {gross > 0 && vatAmt > 0 && (
              <p className="text-xs text-dim mt-2">{t('cash_vat_split', { net: formatVnd(gross - vatAmt), vat: formatVnd(vatAmt) })}</p>
            )}
          </div>
        )}

        <label className="block">
          <span className="block text-sm text-dim mb-1.5">{t('cash_memo')}</span>
          <input className={field} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder={t('reason_ph')} list="cash-memos" maxLength={200} enterKeyHint="next" />
          <datalist id="cash-memos">
            {recentMemos().map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-sm text-dim mb-1.5">{t('tx_date')}</span>
            <input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="block">
            <span className="block text-sm text-dim mb-1.5">{t(isIncome ? 'cash_from' : 'cash_to')}</span>
            <input className={field} value={party} onChange={(e) => setParty(e.target.value)} maxLength={120} placeholder={t('optional')} />
          </label>
        </div>

        <div>
          <span className="block text-sm text-dim mb-1.5">{t(isIncome ? 'cash_account_in' : 'cash_account_out')}</span>
          {/* Sổ chưa mở xong (account = null): hiện Tiền mặt — đúng với giá trị sẽ ghi nếu lưu ngay */}
          <AccountPicker accounts={accounts} value={account ?? CASH_ACCOUNT_ID} onChange={pickAccount} />
          {warnings.map((w) => (
            <p key={w} className="text-xs text-amber-500 bg-amber-500/10 rounded-xl px-3 py-2 mt-2">
              ⚠ {w}
            </p>
          ))}
        </div>

        <div>
          <span className="block text-sm text-dim mb-1.5">{t('tx_category')}</span>
          <div className="flex flex-wrap gap-2">
            {tags.map((x) => (
              <button key={x.id} type="button" aria-pressed={tag === x.id} onClick={() => setTag(tag === x.id ? '' : x.id)} className={chip(tag === x.id)}>
                {labelOf(x.label, lang)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-sm text-dim mb-1.5">{t('receipt')}</span>
          {editing && docUrl && !picked && !pages.length && (
            <div className="flex items-center gap-2 mb-2">
              <button type="button" onClick={() => openExternal(docUrl)} className="min-h-[44px] px-4 rounded-2xl bg-surface border border-muted text-accent text-sm font-semibold">
                📎 {t('cash_view_receipt')}
              </button>
              <span className="text-xs text-dim">{t('cash_replace_receipt')}</span>
            </div>
          )}
          {picked ? (
            <div className="bg-surface rounded-2xl p-3 flex items-center gap-3 border border-fg/5">
              <div className="w-10 h-12 rounded-md bg-red-600 text-white font-black flex items-center justify-center text-xs shrink-0">PDF</div>
              <p className="text-fg text-sm truncate flex-1">{picked.name}</p>
              <button type="button" onClick={() => setPicked(null)} className="tap rounded-xl text-red-400 active:bg-fg/10" aria-label={t('receipt_clear')}>
                ✕
              </button>
            </div>
          ) : (
            pages.length > 0 && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
                {pages.map((p, i) => (
                  <div key={p.id} className="relative shrink-0 w-20 h-24 rounded-xl overflow-hidden bg-surface border border-fg/10">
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
            <button type="button" onClick={shoot} className="min-h-[52px] bg-surface text-fg text-sm font-semibold rounded-2xl border border-muted active:opacity-80">
              📷 {t('receipt_take')}
            </button>
            <button type="button" onClick={gallery} className="min-h-[52px] bg-surface text-fg text-sm font-semibold rounded-2xl border border-muted active:opacity-80">
              🖼 {t('receipt_gallery')}
            </button>
            <button type="button" onClick={pdf} className="min-h-[52px] bg-surface text-fg text-sm font-semibold rounded-2xl border border-muted active:opacity-80">
              📎 {t('receipt_pdf')}
            </button>
          </div>
          {pages.length > 0 && <p className="text-xs text-dim mt-2">{t('receipt_pages', { count: pages.length })}</p>}
        </div>

        {error && <p className="text-red-400 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}
      </div>

      <div className="px-4 pt-3 pb-4 border-t border-fg/5 space-y-2">
        {editing && (
          <button type="button" onClick={() => setAskDelete(true)} className="w-full min-h-[48px] rounded-2xl text-red-500 font-semibold bg-red-500/10">
            {t('cash_delete')}
          </button>
        )}
        <button
          type="submit"
          className={`w-full min-h-[56px] font-bold rounded-2xl text-base active:opacity-80 ${isIncome ? 'bg-accent text-on-accent' : 'bg-red-600 text-white'}`}
        >
          {t('save')}
        </button>
      </div>

      <ConfirmDialog
        open={askDelete}
        title={t('cash_delete_title')}
        message={t('cash_delete_desc')}
        confirmLabel={t('cash_delete')}
        danger
        onConfirm={remove}
        onCancel={() => setAskDelete(false)}
      />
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
          goBack(navigate, '/ledger');
        }}
        onCancel={() => setAskDiscard(false)}
      />
    </form>
  );
}
