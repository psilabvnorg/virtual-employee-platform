import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BANKS, type CashAccount, cashAccountLabel, cashAccountList, formatVndInput, parseVnd } from 'docvault-core';
import { useBackInterceptor } from '../lib/back';
import { saveAccount } from '../lib/cashbook';

const icon = (a: Pick<CashAccount, 'kind' | 'owner'>) => (a.kind === 'cash' ? '💵' : a.owner === 'personal' ? '👤' : '🏦');

/**
 * Hàng nút chọn tài khoản tiền (task6.md 3.4): [💵 Tiền mặt] [🏦 VCB •3456] [👤 TCB •7788 · Cá nhân] [＋ Thêm tài khoản].
 * value '' = khoản cũ chuyển khoản chưa gán tài khoản (chỉ hiện khi đang sửa khoản như vậy).
 */
export function AccountPicker({ accounts, value, onChange }: { accounts: CashAccount[]; value: string; onChange: (id: string) => void }) {
  const { t } = useTranslation();
  const [adding, setAdding] = useState(false);
  const list = cashAccountList({ cashAccounts: accounts });
  const chip = (on: boolean, personal = false) =>
    `min-h-[44px] px-3.5 rounded-2xl text-sm border text-left ${on ? 'bg-accent text-on-accent border-accent font-semibold' : `bg-surface text-fg2 border-muted ${personal ? 'border-dashed' : ''}`}`;
  return (
    <>
      <div className="flex flex-wrap gap-2" role="radiogroup">
        {list.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={value === a.id} onClick={() => onChange(a.id)} className={chip(value === a.id, a.owner === 'personal')}>
            {icon(a)} {cashAccountLabel(a)}
            {a.owner === 'personal' && <span className="opacity-80"> · {t('cash_account_personal')}</span>}
          </button>
        ))}
        {value === '' && (
          <button type="button" role="radio" aria-checked className={chip(true)}>
            ❔ {t('cash_account_unassigned')}
          </button>
        )}
        <button type="button" onClick={() => setAdding(true)} className="min-h-[44px] px-3.5 rounded-2xl text-sm border border-dashed border-accent text-accent font-semibold">
          {t('cash_account_add')}
        </button>
      </div>
      {adding && (
        <AccountSheet
          onClose={() => setAdding(false)}
          onSaved={(a) => {
            setAdding(false);
            onChange(a.id);
          }}
        />
      )}
    </>
  );
}

/** Danh sách tài khoản tiền trong Cài đặt: sửa tên, số dư đầu, ẩn; thêm mới. */
export function AccountList({ accounts }: { accounts: CashAccount[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<CashAccount | 'new' | null>(null);
  const list = cashAccountList({ cashAccounts: accounts }, { archived: true }).filter((a) => a.kind !== 'cash' || a.owner === 'personal');
  return (
    <>
      {list.map((a) => (
        <button key={a.id} type="button" onClick={() => setOpen(a)} className={`w-full flex items-center gap-3 min-h-[52px] px-3 rounded-xl bg-ink text-left ${a.archived ? 'opacity-50' : ''}`}>
          <span>{icon(a)}</span>
          <span className="flex-1 min-w-0">
            <span className="block text-fg text-sm font-semibold truncate">{cashAccountLabel(a)}</span>
            <span className="block text-dim text-xs truncate">{[a.number, a.holder, t(a.owner === 'personal' ? 'cash_account_personal' : 'cash_account_company')].filter(Boolean).join(' · ')}</span>
          </span>
          <span className="text-accent text-sm">›</span>
        </button>
      ))}
      <button type="button" onClick={() => setOpen('new')} className="w-full min-h-[44px] rounded-xl border border-dashed border-accent text-accent text-sm font-semibold">
        {t('cash_account_add')}
      </button>
      {open && <AccountSheet account={open === 'new' ? undefined : open} onClose={() => setOpen(null)} onSaved={() => setOpen(null)} />}
    </>
  );
}

/** Bảng thêm tài khoản (trượt từ dưới lên). */
export function AccountSheet({ onClose, onSaved, account }: { onClose: () => void; onSaved: (a: CashAccount) => void; account?: CashAccount }) {
  const { t } = useTranslation();
  const known = account?.bank && BANKS.some((b) => b.code === account.bank);
  const [owner, setOwner] = useState<'company' | 'personal'>(account?.owner ?? 'company');
  const [bank, setBank] = useState(account?.bank ? (known ? account.bank : '_other') : '');
  const [otherBank, setOtherBank] = useState(known ? '' : account?.bank ?? '');
  const [number, setNumber] = useState(account?.number ?? '');
  const [holder, setHolder] = useState(account?.holder ?? '');
  const [label, setLabel] = useState(account?.label ?? '');
  const [opening, setOpening] = useState(account?.openingBalance ? formatVndInput(String(account.openingBalance)) : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pickingBank, setPickingBank] = useState(false);
  useBackInterceptor(() => {
    onClose();
    return true;
  }, !pickingBank);

  async function save(archived = !!account?.archived) {
    setError('');
    setBusy(true);
    try {
      const a = await saveAccount({
        ...(account ?? {}),
        archived,
        owner,
        kind: 'bank',
        bank: bank === '_other' ? otherBank : bank,
        number,
        holder,
        label,
        openingBalance: parseVnd(opening) ?? 0,
      });
      onSaved(a);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const field = 'w-full min-h-[48px] bg-ink border border-muted rounded-2xl px-4 text-fg text-base focus:outline-none focus:border-accent';
  const seg = (on: boolean) => `min-h-[40px] rounded-full text-sm font-semibold transition-colors ${on ? 'bg-accent text-on-accent shadow-sm' : 'text-dim'}`;
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center kb-lift" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="w-full max-w-lg bg-surface rounded-t-3xl p-5 pb-8 safe-bottom max-h-[90dvh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-fg text-lg font-bold">{t(account ? 'cash_acc_edit' : 'cash_acc_new')}</h2>
        <div>
          <span className="block text-sm text-dim mb-1.5">{t('cash_acc_owner')}</span>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-fg/5 border border-fg/10" role="radiogroup">
            <button type="button" role="radio" aria-checked={owner === 'company'} onClick={() => setOwner('company')} className={seg(owner === 'company')}>
              {t('cash_acc_owner_company')}
            </button>
            <button type="button" role="radio" aria-checked={owner === 'personal'} onClick={() => setOwner('personal')} className={seg(owner === 'personal')}>
              {t('cash_acc_owner_personal')}
            </button>
          </div>
          {owner === 'personal' && <p className="text-xs text-dim mt-2">{t('cash_acc_personal_note')}</p>}
        </div>
        <label className="block">
          <span className="block text-sm text-dim mb-1.5">{t('cash_acc_bank')}</span>
          <button type="button" className={`${field} flex items-center justify-between gap-2 text-left`} onClick={() => setPickingBank(true)}>
            <span className={`truncate ${bank ? '' : 'text-dim'}`}>
              {bank === '_other' ? t('cash_acc_bank_other') : bank ? (BANKS.find((b) => b.code === bank)?.short ?? bank) : t('cash_acc_bank_pick')}
            </span>
            <span className="text-dim">🔍</span>
          </button>
        </label>
        {pickingBank && (
          <BankSearch
            value={bank}
            onClose={() => setPickingBank(false)}
            onPick={(code) => {
              setBank(code);
              setPickingBank(false);
            }}
          />
        )}
        {bank === '_other' && (
          <label className="block">
            <span className="block text-sm text-dim mb-1.5">{t('cash_acc_bank_other_name')}</span>
            <input className={field} value={otherBank} onChange={(e) => setOtherBank(e.target.value)} maxLength={60} />
          </label>
        )}
        <label className="block">
          <span className="block text-sm text-dim mb-1.5">{t('cash_acc_number')}</span>
          <input className={`${field} tabular-nums`} value={number} onChange={(e) => setNumber(e.target.value)} inputMode="numeric" maxLength={30} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-sm text-dim mb-1.5">{t('cash_acc_holder')}</span>
            <input className={field} value={holder} onChange={(e) => setHolder(e.target.value)} maxLength={80} placeholder={t('optional')} />
          </label>
          <label className="block">
            <span className="block text-sm text-dim mb-1.5">{t('cash_acc_label')}</span>
            <input className={field} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder={t('optional')} />
          </label>
        </div>
        {account && (
          <label className="block">
            <span className="block text-sm text-dim mb-1.5">{t('cash_balance')}</span>
            <input className={`${field} tabular-nums text-right`} value={opening} onChange={(e) => setOpening(formatVndInput(e.target.value))} inputMode="numeric" />
          </label>
        )}
        {account && (
          <button type="button" disabled={busy} onClick={() => save(!account.archived)} className="w-full min-h-[44px] rounded-2xl border border-muted text-fg2 text-sm font-semibold">
            {t(account.archived ? 'cash_acc_unarchive' : 'cash_acc_archive')}
          </button>
        )}
        {error && <p className="text-red-400 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={onClose} className="min-h-[52px] rounded-2xl bg-fg/5 text-fg font-semibold">
            {t('cancel')}
          </button>
          <button type="button" disabled={busy} onClick={() => save()} className="min-h-[52px] rounded-2xl bg-accent text-on-accent font-bold disabled:opacity-50">
            {t('save')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Bỏ dấu tiếng Việt để tìm "ngoai thuong" ra "Ngoại thương". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/** Chọn ngân hàng: ô tìm (tên, viết tắt, mã, BIN — không cần dấu) + danh sách. Toàn màn hình, nằm trên bàn phím. */
function BankSearch({ value, onPick, onClose }: { value: string; onPick: (code: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  useBackInterceptor(() => {
    onClose();
    return true;
  }, true);
  const words = fold(q).split(/\s+/).filter(Boolean);
  const list = BANKS.filter((b) => {
    const hay = fold(`${b.short} ${b.code} ${b.name} ${b.bin ?? ''}`);
    return words.every((w) => hay.includes(w));
  });
  const row = (on: boolean) => `w-full min-h-[56px] px-4 py-2 flex items-center gap-3 text-left border-b border-fg/5 ${on ? 'bg-accent/10' : ''}`;
  return (
    <div className="fixed inset-0 z-[60] bg-surface flex flex-col kb-lift" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
      <div className="safe-top px-4 pt-3 pb-3 flex items-center gap-2 border-b border-fg/10">
        <input
          autoFocus
          type="search"
          enterKeyHint="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('cash_acc_bank_search')}
          className="flex-1 min-w-0 min-h-[44px] bg-ink border border-muted rounded-2xl px-4 text-fg text-base focus:outline-none focus:border-accent"
        />
        <button type="button" onClick={onClose} className="min-h-[44px] px-3 text-accent font-semibold">
          {t('cancel')}
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {list.map((b) => (
          <button key={b.code} type="button" onClick={() => onPick(b.code)} className={row(value === b.code)}>
            <span className="flex-1 min-w-0">
              <span className="block text-fg font-semibold">{b.short}</span>
              <span className="block text-dim text-xs truncate">{b.name}</span>
            </span>
            {value === b.code && <span className="text-accent">✓</span>}
          </button>
        ))}
        {!list.length && <p className="px-4 py-6 text-dim text-sm text-center">{t('cash_acc_bank_none')}</p>}
        <button type="button" onClick={() => onPick('_other')} className={row(value === '_other')}>
          <span className="flex-1 text-fg">{t('cash_acc_bank_other')}</span>
          {value === '_other' && <span className="text-accent">✓</span>}
        </button>
      </div>
    </div>
  );
}
