import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatVndInput, isValidYmd, toYmd, ymdToIso } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { createAccount, getSettings, online } from '../lib/ledger';

/** B2 + B3: tên TK, số dư đầu kỳ, ngày bắt đầu. */
export default function AccountNew() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [opening, setOpening] = useState('');
  const [date, setDate] = useState(() => ymdToIso(toYmd(new Date())));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!getSettings()) return <Navigate to="/ledger/setup" replace />;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const ymd = date.replace(/-/g, '');
    if (!name.trim()) return setError(t('account_name_required'));
    if (!isValidYmd(ymd)) return setError(t('date_invalid'));
    if (!online()) return setError(t('ledger_need_online'));
    setBusy(true);
    try {
      const acc = await createAccount({ name: name.trim(), opening: Number(opening.replace(/\D/g, '') || 0), startDate: ymd });
      navigate(`/ledger/a/${acc.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const field = 'w-full min-h-[52px] bg-surface border border-muted rounded-2xl px-4 text-white text-base focus:outline-none focus:border-accent';

  return (
    <form onSubmit={save} className="min-h-dvh bg-ink flex flex-col">
      <AppHeader subtitle={t('ledger_title')} title={t('account_new_title')} />
      <div className="flex-1 px-4 pt-4 space-y-5">
        <label className="block">
          <span className="block text-sm text-gray-400 mb-1.5">{t('account_name')}</span>
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('account_name_ph')} maxLength={90} autoFocus enterKeyHint="next" />
        </label>
        <label className="block">
          <span className="block text-sm text-gray-400 mb-1.5">{t('opening_balance')}</span>
          <div className="relative">
            <input
              className={`${field} pr-10 text-right tabular-nums text-lg font-semibold`}
              value={opening}
              onChange={(e) => setOpening(formatVndInput(e.target.value))}
              inputMode="numeric"
              placeholder="0"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">đ</span>
          </div>
        </label>
        <label className="block">
          <span className="block text-sm text-gray-400 mb-1.5">{t('start_date')}</span>
          <input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        {error && <p className="text-red-400 text-sm bg-red-950/40 rounded-xl px-3 py-2 break-words">{error}</p>}
      </div>
      <div className="px-4 pt-3 pb-4 safe-bottom">
        <button type="submit" disabled={busy} className="w-full min-h-[56px] bg-accent text-ink font-bold rounded-2xl text-base active:opacity-80 disabled:opacity-50">
          {busy ? t('processing') : t('save')}
        </button>
      </div>
    </form>
  );
}
