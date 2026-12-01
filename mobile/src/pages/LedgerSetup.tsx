import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AppHeader } from '../components/AppHeader';
import { TabBar } from '../components/TabBar';
import { type FolderChoice, folderChoices, online, refreshAccounts, resolveSettings, setupLedger } from '../lib/ledger';

/** B1: chọn thư mục đặt file sổ "So_thu_chi" (hoặc nhận lại sổ đã có). */
export default function LedgerSetup() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [choices, setChoices] = useState<FolderChoice[]>([]);
  const [selected, setSelected] = useState(0);
  const [status, setStatus] = useState<'checking' | 'ready' | 'saving' | 'offline'>('checking');
  const [error, setError] = useState('');

  async function finish() {
    const accounts = await refreshAccounts().catch(() => []);
    navigate(accounts.length ? '/ledger?all=1' : '/ledger/new', { replace: true });
  }

  useEffect(() => {
    if (!online()) return setStatus('offline');
    let alive = true;
    (async () => {
      try {
        // Sổ đã tạo trên web hoặc máy khác: dùng luôn.
        if (await resolveSettings()) return alive && (await finish());
        const list = await folderChoices();
        if (!alive) return;
        setChoices(list);
        setStatus('ready');
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : String(err));
        setStatus('ready');
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function create() {
    const folder = choices[selected];
    if (!folder) return;
    setError('');
    setStatus('saving');
    try {
      await setupLedger(folder);
      await finish();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus('ready');
    }
  }

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader back={false} subtitle={t('ledger_title')} title={t('ledger_setup_title')} />
      <div className="flex-1 px-4 pt-4 pb-4 space-y-4">
        <p className="text-gray-400 text-sm leading-relaxed">{t('ledger_setup_desc')}</p>
        {error && <p className="text-red-400 text-sm bg-red-950/40 rounded-xl px-3 py-2 break-words">{error}</p>}

        {status === 'offline' && <p className="text-amber-300 text-sm bg-amber-950/40 rounded-xl px-3 py-3">{t('ledger_need_online')}</p>}
        {status === 'checking' && (
          <div className="flex items-center gap-3 text-gray-400 text-sm py-6">
            <div className="w-6 h-6 border-[3px] border-accent border-t-transparent rounded-full animate-spin" />
            {t('ledger_checking')}
          </div>
        )}

        {(status === 'ready' || status === 'saving') && choices.length > 0 && (
          <>
            <ul className="space-y-2" role="radiogroup">
              {choices.map((c, i) => (
                <li key={`${c.id}-${c.path}`}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected === i}
                    onClick={() => setSelected(i)}
                    className={`w-full min-h-[60px] text-left rounded-2xl px-4 py-3 flex items-center gap-3 border ${
                      selected === i ? 'bg-accent/10 border-accent' : 'bg-surface border-white/5'
                    }`}
                  >
                    <span className={`w-5 h-5 rounded-full border-2 shrink-0 ${selected === i ? 'border-accent bg-accent' : 'border-gray-500'}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-white font-semibold truncate">📁 {c.path}</span>
                      {i === 0 && <span className="block text-xs text-accent">{t('ledger_default_folder')}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-gray-500 leading-relaxed">{t('ledger_folder_hint')}</p>
          </>
        )}
      </div>

      {(status === 'ready' || status === 'saving') && choices.length > 0 && (
        <div className="px-4 pb-4">
          <button
            type="button"
            onClick={create}
            disabled={status === 'saving'}
            className="w-full min-h-[56px] bg-accent text-ink font-bold rounded-2xl text-base active:opacity-80 disabled:opacity-50"
          >
            {status === 'saving' ? t('processing') : t('ledger_create')}
          </button>
        </div>
      )}
      <TabBar active="ledger" />
    </div>
  );
}
