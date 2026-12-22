import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  CASH_ACCOUNT_ID,
  CASH_KINDS,
  CASH_VAT_RATES,
  CONTRACT_DOC_TYPES,
  type ExtractedFields,
  cashFileMeta,
  cashTagLabel,
  type CashFlow,
  type CashKind,
  cashJournal,
  cashTxCurrent,
  cashTxWarnings,
  defaultAccountId,
  defaultVatOf,
  formatVnd,
  formatVndInput,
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
import { docTypeLabel, useLang } from '../lib/labels';
import { AccountPicker } from '../components/AccountPicker';
import { DocAttach, DriveNamePreview } from '../components/DocAttach';
import { type AttachedDoc, type CaptureStart, CaptureWindow, EMPTY_DOC, docToPdf, hasDoc, releaseDoc } from '../components/PageCapture';
import {
  type NewCashFile,
  cachedCompany,
  deleteCash,
  editCash,
  lastAccount,
  recentMemos,
  recordCash,
  removeCashTxFile,
  txFilesOf,
  useBook,
  usePendingDocs,
} from '../lib/cashbook';
import { openExternal } from '../lib/labels';
import { useTags } from '../lib/tags';
import { aiReadEnabled, aiReadReady, docKey, getApiKey, readInvoice } from '../lib/extract';
import { AiKeyField } from '../components/AiKeyField';

/**
 * ＋ Thu / ＋ Chi (sổ thu chi chung với web): loại, số tiền (đã gồm VAT), nội dung, ngày, người trả / nhận,
 * tài khoản tiền (tiền mặt / ngân hàng công ty / cá nhân), thuế GTGT (khoản có hoá đơn, mặc định theo Thiết lập trên
 * web), tag + file đính kèm tuỳ chọn: hoá đơn / chứng từ và hợp đồng / giấy tờ liên quan (chụp nhiều trang → PDF, lưu
 * vào kho hồ sơ như "Lưu tài liệu").
 * /ledger/edit/:base — sửa khoản đã có (task6.md §2): điền sẵn, đổi được cả thu ↔ chi, xem / xoá / thêm file, xoá khoản.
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
  const pending = usePendingDocs();
  const [askRemoveFile, setAskRemoveFile] = useState<{ id: string; pendingId?: string; label: string } | null>(null);
  const [loaded, setLoaded] = useState(!editing);
  const [notEditable, setNotEditable] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [vat, setVat] = useState(defaultVat);
  const [tag, setTag] = useState('');
  // Tag đang có của khoản đang sửa (để biết người dùng bỏ tag hay khoản vốn không có)
  const [savedTag, setSavedTag] = useState('');
  const [receipt, setReceipt] = useState<AttachedDoc>(EMPTY_DOC);
  // Hợp đồng / giấy tờ liên quan (tuỳ chọn)
  const [contract, setContract] = useState<AttachedDoc>(EMPTY_DOC);
  // Cửa sổ chụp đang mở cho giấy tờ nào
  const [capture, setCapture] = useState<{ kind: 'receipt' | 'contract'; start?: CaptureStart } | null>(null);
  const [cType, setCType] = useState<string>('hop_dong');
  const [cName, setCName] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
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
    const current = cashJournal(store.bookSync()).find((r) => r.base === base)?.tag ?? '';
    setTag(current);
    setSavedTag(current);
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

  // ---------- AI đọc hoá đơn: chỉ điền ô người dùng chưa sửa, không tự lưu ----------
  const touched = useRef(new Set<string>());
  const [aiFields, setAiFields] = useState<ReadonlySet<string>>(new Set());
  const [ai, setAi] = useState<{ state: 'idle' | 'reading' | 'done' | 'error'; notes: string[] }>({ state: 'idle', notes: [] });
  const [hasKey, setHasKey] = useState(() => !!getApiKey());
  const extracted = useRef<ExtractedFields | null>(null);
  const aiAbort = useRef<AbortController | null>(null);
  const touch = (name: string) => {
    touched.current.add(name);
    setAiFields((s) => (s.has(name) ? new Set([...s].filter((x) => x !== name)) : s));
  };
  async function readReceipt() {
    aiAbort.current?.abort();
    const ctl = (aiAbort.current = new AbortController());
    setAi({ state: 'reading', notes: [] });
    try {
      const f = await readInvoice(receipt, flow, ctl.signal);
      if (ctl.signal.aborted) return;
      extracted.current = f;
      const filled = new Set<string>();
      const fill = <T,>(name: string, value: T | undefined, set: (v: T) => void) => {
        if (value === undefined || touched.current.has(name)) return;
        set(value);
        filled.add(name);
      };
      fill('kind', !f.hasInvoice && flow === 'Chi' ? ('chi_phi' as CashKind) : undefined, setKind);
      fill('amount', f.amount === undefined ? undefined : formatVnd(f.amount), setAmount);
      fill('vat', CASH_VAT_RATES.some(([k]) => k === f.vatRate) ? f.vatRate! : undefined, setVat);
      fill('date', f.date && ymdToIso(f.date), setDate);
      fill('party', f.party, setParty);
      fill('memo', f.memo, setMemo);
      if (!savedTag) fill('tag', f.tag, setTag);
      setAiFields(filled);
      setAi({ state: 'done', notes: [...f.warnings, ...(f.hasInvoice && !f.vatRate ? [t('ai_no_vat')] : [])] });
    } catch (err) {
      if (!ctl.signal.aborted) setAi({ state: 'error', notes: [err instanceof Error ? err.message : String(err)] });
    }
  }
  const receiptKey = docKey(receipt);
  const lastKey = useRef('');
  useEffect(() => {
    // đợi chụp xong (đóng cửa sổ chụp) rồi mới đọc
    if (capture || receiptKey === lastKey.current) return;
    lastKey.current = receiptKey;
    aiAbort.current?.abort();
    extracted.current = null;
    setAi({ state: 'idle', notes: [] });
    if (receiptKey && !editing && aiReadReady() && navigator.onLine) void readReceipt();
  }, [receiptKey, capture]);
  useEffect(() => () => aiAbort.current?.abort(), []);

  /** Trường AI đọc được mà form không có ô riêng. */
  const aiExtra = () => {
    const f = extracted.current;
    if (!f || kind !== 'inv') return {};
    return {
      ...(f.invoiceSeries ? { invoiceSeries: f.invoiceSeries } : {}),
      ...(f.invoiceNumber ? { invoiceNumber: f.invoiceNumber } : {}),
      ...(f.partyTaxCode && party.trim() === f.party ? { partyTaxCode: f.partyTaxCode } : {}),
      ...(f.vatAmount && parseVnd(amount) === f.amount && vat === f.vatRate ? { vatAmount: f.vatAmount } : {}),
    };
  };

  const docsRef = useRef([receipt, contract]);
  docsRef.current = [receipt, contract];
  useEffect(() => () => docsRef.current.forEach(releaseDoc), []);

  const attached = hasDoc(receipt) || hasDoc(contract);
  const dirty = !editing ? !!amount || !!memo.trim() || attached : attached;
  useBackInterceptor(() => {
    setAskDiscard(true);
    return true;
  }, dirty && !askDiscard && !busy && !capture, true); // cửa sổ chụp đang mở: back chỉ đóng cửa sổ

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    setError('');
    if (!parseVnd(amount)) return setError(t('amount_invalid'));
    if (!memo.trim()) return setError(t('reason_required'));
    if (!isValidYmd(date.replace(/-/g, ''))) return setError(t('date_invalid'));
    save();
  }

  async function save() {
    flushSync(() => setBusy(t('saving_tx')));
    try {
      const pageName = (n: number) => t('page_n', { n });
      const progress = (done: number, total: number) => setBusy(t('making_pdf', { done, total }));
      const receiptPdf = await docToPdf(receipt, pageName, progress);
      const contractPdf = await docToPdf(contract, pageName, progress);
      const files: NewCashFile[] = [];
      if (receiptPdf) files.push({ kind: 'invoice', pdf: receiptPdf });
      if (contractPdf) files.push({ kind: 'contract', pdf: contractPdf, docType: cType, name: cName });
      setBusy(t('saving_tx'));
      const entry = {
        flow,
        kind,
        date: date.replace(/-/g, ''),
        amount: parseVnd(amount)!,
        memo,
        party,
        ...(account ? { accountId: account } : {}),
        vatRate: kind === 'inv' ? vat : undefined,
        ...(tag || savedTag ? { tag } : {}),
        ...aiExtra(),
      };
      if (editing) {
        const status = await editCash(base!, entry, tag, files);
        navigate('/ledger', { replace: true, state: { flash: t(status === 'synced' ? 'cash_edited' : 'saved_queued') } });
        return;
      }
      const status = await recordCash({ ...entry, ...(account ? {} : { cashAccount: '1111' }), tag, files });
      navigate('/ledger', { replace: true, state: { flash: t(status === 'synced' ? 'cash_saved_synced' : 'saved_queued') } });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy('');
    }
  }

  async function removeFile() {
    const f = askRemoveFile;
    setAskRemoveFile(null);
    if (!f) return;
    try {
      await removeCashTxFile(base!, f.id, f.pendingId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
  const aiRing = (name: string) => (aiFields.has(name) ? ' ring-2 ring-amber-500' : '');
  const fileList = editing ? txFilesOf(store, base!, pending) : { files: [], waiting: [] };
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
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => {
                  touch('kind');
                  setKind(k);
                }} className={chip(kind === k)}>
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
              className={`${field} min-h-[64px] pl-10 pr-10 text-right tabular-nums text-2xl font-bold${aiRing('amount')}`}
              value={amount}
              onChange={(e) => {
                touch('amount');
                setAmount(formatVndInput(e.target.value));
              }}
              inputMode="numeric"
              placeholder="0"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-dim">đ</span>
          </div>
        </label>

        {kind === 'inv' && (
          <div>
            <span className="block text-sm text-dim mb-1.5">{t('cash_vat')}</span>
            <div className="flex flex-wrap gap-2">
              {CASH_VAT_RATES.map(([k, label]) => (
                <button key={k} type="button" aria-pressed={vat === k} onClick={() => {
                  touch('vat');
                  setVat(k);
                }} className={chip(vat === k)}>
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
          <input className={field + aiRing('memo')} value={memo} onChange={(e) => {
            touch('memo');
            setMemo(e.target.value);
          }} placeholder={t('reason_ph')} list="cash-memos" maxLength={200} enterKeyHint="next" />
          <datalist id="cash-memos">
            {recentMemos().map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-sm text-dim mb-1.5">{t('tx_date')}</span>
            <input type="date" className={field + aiRing('date')} value={date} onChange={(e) => {
              touch('date');
              setDate(e.target.value);
            }} />
          </label>
          <label className="block">
            <span className="block text-sm text-dim mb-1.5">{t(isIncome ? 'cash_from' : 'cash_to')}</span>
            <input className={field + aiRing('party')} value={party} onChange={(e) => {
              touch('party');
              setParty(e.target.value);
            }} maxLength={120} placeholder={t('optional')} />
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
            {[...tags, ...(tag && !tags.some((x) => x.id === tag) ? [{ id: tag, label: { vi: cashTagLabel(tag), en: cashTagLabel(tag) } }] : [])].map((x) => (
              <button key={x.id} type="button" aria-pressed={tag === x.id} onClick={() => {
                  touch('tag');
                  setTag(tag === x.id ? '' : x.id);
                }} className={chip(tag === x.id)}>
                {labelOf(x.label, lang)}
              </button>
            ))}
          </div>
        </div>

        {editing && (fileList.files.length > 0 || fileList.waiting.length > 0) && (
          <div>
            <span className="block text-sm text-dim mb-1.5">{t('cash_files')}</span>
            <div className="bg-surface rounded-2xl border border-fg/5 px-3">
              {fileList.files.map((f, i) => (
                <div key={f.id} className="flex items-center gap-2 py-2 border-b border-fg/5 last:border-0">
                  <span className="text-lg">{f.kind === 'contract' ? '📝' : '🧾'}</span>
                  <button type="button" onClick={() => openExternal(f.url)} className="flex-1 min-w-0 min-h-[44px] text-left">
                    <span className="block text-fg text-sm font-medium truncate">{f.name || t(f.kind === 'contract' ? 'cash_file_contract' : 'cash_file_invoice', { n: i + 1 })}</span>
                    <span className="block text-xs text-accent">{t(f.kind === 'contract' ? 'cash_file_contract_kind' : 'cash_file_invoice_kind')} · {t('open')} ↗</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAskRemoveFile({ id: f.id, label: f.name || t(f.kind === 'contract' ? 'cash_file_contract_kind' : 'cash_file_invoice_kind') })}
                    className="tap rounded-xl text-red-400 active:bg-fg/10"
                    aria-label={t('remove')}
                  >
                    ✕
                  </button>
                </div>
              ))}
              {fileList.waiting.map((d) => (
                <div key={d.id} className="flex items-center gap-2 py-2 border-b border-fg/5 last:border-0">
                  <span className="text-lg">{d.fileKind === 'contract' ? '📝' : '🧾'}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-fg text-sm font-medium truncate">{d.docName || d.input.memo}</span>
                    <span className="block text-xs text-amber-500">{t(d.fileKind === 'contract' ? 'contract_not_synced' : 'doc_not_synced')}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setAskRemoveFile({ id: d.fileId ?? d.id, pendingId: d.id, label: d.docName || d.input.memo })}
                    className="tap rounded-xl text-red-400 active:bg-fg/10"
                    aria-label={t('remove')}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <span className="block text-sm text-dim mb-1.5">{t(editing ? 'cash_add_invoice' : 'receipt_optional')}</span>
          <DocAttach doc={receipt} onChange={setReceipt} onOpen={(start) => setCapture({ kind: 'receipt', start })} />
          {!hasKey && (
            <div className="mt-2">
              <AiKeyField
                onChange={(has) => {
                  setHasKey(has);
                  if (has && hasDoc(receipt) && aiReadReady()) void readReceipt();
                }}
              />
            </div>
          )}
          {hasKey && hasDoc(receipt) && aiReadEnabled() && (
            <div className="mt-2 space-y-1" aria-live="polite">
              {ai.state === 'reading' && <p className="text-sm text-accent">{t('ai_reading')}</p>}
              {ai.state === 'done' && <p className="text-sm font-semibold text-amber-500">✨ {t('ai_done')}</p>}
              {ai.notes.map((n) => (
                <p key={n} className="text-xs text-amber-500 bg-amber-500/10 rounded-xl px-3 py-2">
                  ⚠ {ai.state === 'error' ? `${t('ai_failed')} ${n}` : n}
                </p>
              ))}
              {ai.state !== 'reading' && (
                <button type="button" onClick={() => void readReceipt()} className={chip(false)}>
                  {t('ai_read_again')}
                </button>
              )}
              <p className="text-xs text-dim">{t('ai_notice')}</p>
            </div>
          )}
        </div>

        <div>
          <span className="block text-sm text-dim mb-1.5">{t(editing ? 'cash_add_contract' : 'cash_contract')}</span>
          <p className="text-xs text-dim mb-2">{t('cash_contract_hint')}</p>
          <DocAttach doc={contract} onChange={setContract} onOpen={(start) => setCapture({ kind: 'contract', start })} />
          {hasDoc(contract) && (
            <div className="space-y-3 mt-3">
              <div className="flex flex-wrap gap-2">
                {CONTRACT_DOC_TYPES.map((k) => (
                  <button key={k} type="button" aria-pressed={cType === k} onClick={() => setCType(k)} className={chip(cType === k)}>
                    {docTypeLabel(k, lang)}
                  </button>
                ))}
              </div>
              <label className="block">
                <span className="block text-sm text-dim mb-1.5">{t('name_label')}</span>
                <input className={field} value={cName} onChange={(e) => setCName(e.target.value)} placeholder={memo.trim() || t('name_placeholder')} maxLength={80} />
              </label>
              <DriveNamePreview meta={cashFileMeta({ kind, date: date.replace(/-/g, ''), memo, party }, { kind: 'contract', docType: cType, name: cName }, tag)} />
            </div>
          )}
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

      {capture && (
        <CaptureWindow
          title={t('capture_title')}
          subtitle={t(capture.kind === 'receipt' ? 'cash_file_invoice_kind' : 'cash_file_contract_kind')}
          doc={capture.kind === 'receipt' ? receipt : contract}
          onChange={capture.kind === 'receipt' ? setReceipt : setContract}
          start={capture.start}
          onClose={() => setCapture(null)}
        />
      )}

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
        open={!!askRemoveFile}
        title={t('cash_file_remove_title')}
        message={t('cash_file_remove_desc', { name: askRemoveFile?.label ?? '' })}
        confirmLabel={t('remove')}
        danger
        onConfirm={removeFile}
        onCancel={() => setAskRemoveFile(null)}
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
