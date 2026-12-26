import React, { useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DEFAULT_ROOT_NAME } from 'docvault-core';
import { useGoogleAuth, getStoredUser, type GoogleUser } from '../hooks/useGoogleAuth';
import { useOfflineQueue } from '../hooks/useOfflineQueue';
import { AppHeader } from '../components/AppHeader';
import { autoCropEnabled, lastScanner, setAutoCrop } from '../lib/capture';
import { aiReadEnabled, getApiKey, setAiRead } from '../lib/extract';
import { AiKeyField } from '../components/AiKeyField';
import { AccountList } from '../components/AccountPicker';
import { cachedCompany, createDemo, online as cashOnline, previewRestore, removeDemo, restoreDaily, saveDefaultVat, syncNow, undoRestore, useBook } from '../lib/cashbook';
import type { RestorePreview, RestoreResult } from 'docvault-core';
import { trashDrivePdfs, wipeBookData } from '../lib/wipe';
import { SyncChip } from './CashBook';
import { DEFAULT_VAT_OPTIONS, defaultVatOf } from 'docvault-core';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GoogleIcon } from '../components/GoogleIcon';
import { APP_VERSION } from '../lib/branding';
import { type RootFolder, createRoot, ensureRoot, getStoredRoot, storeRoot } from '../lib/drive';
import { openExternal } from '../lib/labels';
import { clearFolderCache } from '../lib/upload';
import { type Theme, getTheme, setTheme } from '../lib/theme';
import { TeamSection } from '../components/TeamSection';
import { useTeam } from '../lib/team';

// Cờ cũ của công tắc "Google Sheets & OCR máy chủ" (đã bỏ) — vẫn dọn khi xoá dữ liệu app.
const SHEETS_KEY = 'doc-vault-sheets-enabled';
const sectionLabel = 'text-xs text-dim uppercase tracking-wider font-semibold mb-2';

export default function Settings() {
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<GoogleUser | null>(getStoredUser);
  const [root, setRoot] = useState<RootFolder | null>(getStoredRoot);
  const [rootBusy, setRootBusy] = useState(false);
  const [newRootOpen, setNewRootOpen] = useState(false);
  const [newRootName, setNewRootName] = useState(DEFAULT_ROOT_NAME);
  const [error, setError] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [theme, setThemeState] = useState<Theme>(getTheme);
  const [autoCrop, setAutoCropState] = useState(autoCropEnabled);
  const [aiRead, setAiReadState] = useState(aiReadEnabled);
  const [hasKey, setHasKey] = useState(() => !!getApiKey());
  const [build, setBuild] = useState(''); // số bản build trong app (TestFlight), để biết máy đang chạy bản nào
  useEffect(() => {
    if (Capacitor.isNativePlatform()) CapApp.getInfo().then((i) => setBuild(i.build)).catch(() => undefined);
  }, []);
  // Sổ thu chi / kế toán chung với web: thuế GTGT mặc định, đồng bộ, dữ liệu mẫu, xoá toàn bộ dữ liệu.
  const { store, book, status } = useBook();
  const vat = defaultVatOf(book?.company ?? cachedCompany());
  const [vatBusy, setVatBusy] = useState(false);
  const [vatMsg, setVatMsg] = useState('');
  async function changeVat(rate: string) {
    if (rate === vat || vatBusy) return;
    setVatBusy(true);
    setVatMsg('');
    try {
      await saveDefaultVat(rate);
      setVatMsg(t(cashOnline() ? 'vat_saved' : 'saved_queued'));
    } catch (err) {
      setVatMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setVatBusy(false);
    }
  }
  const [showTruncate, setShowTruncate] = useState(false);
  const [showWipePdf, setShowWipePdf] = useState(false);
  const [dataBusy, setDataBusy] = useState('');
  const [dataMsg, setDataMsg] = useState('');
  async function dataAction(label: string, fn: () => Promise<unknown>, done: string) {
    setDataBusy(label);
    setDataMsg('');
    try {
      await fn();
      setDataMsg(done);
    } catch (err) {
      setDataMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDataBusy('');
    }
  }
  // Khôi phục về bản sao đầu ngày (yesterday.json)
  const [restorePv, setRestorePv] = useState<RestorePreview | null>(null);
  const [undoBefore, setUndoBefore] = useState<RestoreResult['before'] | null>(null);
  const fmtDay = (d: string) => `${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}`;
  async function checkRestore() {
    if (!cashOnline()) return setDataMsg(t('wipe_offline'));
    setDataBusy(t('restore_checking'));
    setDataMsg('');
    setUndoBefore(null);
    try {
      const pv = await previewRestore();
      if (!pv) setDataMsg(t('restore_none'));
      else if (!pv.added && !pv.removed && !pv.changed) setDataMsg(t('restore_same', { day: fmtDay(pv.day) }));
      else setRestorePv(pv);
    } catch (err) {
      setDataMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDataBusy('');
    }
  }
  async function doRestore() {
    const day = restorePv ? fmtDay(restorePv.day) : '';
    setRestorePv(null);
    setDataBusy(t('restore_busy'));
    setDataMsg('');
    try {
      const r = await restoreDaily();
      if (!r) setDataMsg(t('restore_none'));
      else {
        setUndoBefore(r.before);
        setDataMsg(t('restore_done', { day }));
      }
    } catch (err) {
      setDataMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDataBusy('');
    }
  }
  async function doUndoRestore() {
    if (!undoBefore) return;
    const before = undoBefore;
    setUndoBefore(null);
    await dataAction(t('restore_busy'), () => undoRestore(before), t('restore_undone'));
  }
  const { queueCount, drainQueue, draining } = useOfflineQueue();
  // Sổ công ty dùng chung: chỉ chủ thư mục gốc mới tạo / xoá dữ liệu cả sổ, xoá PDF trên Drive.
  const team = useTeam(!!user);
  const isOwner = !team.access || team.access.owner;

  const { login, logout } = useGoogleAuth(
    (u) => {
      setUser(u);
      setError('');
      team.reload();
    },
    (msg) => msg !== 'browser_closed' && setError(msg),
  );

  // Đã đăng nhập mà chưa biết thư mục gốc (ví dụ vừa nâng cấp từ bản 1.0): tìm hoặc tạo.
  useEffect(() => {
    if (!user || root || !navigator.onLine) return;
    setRootBusy(true);
    ensureRoot()
      .then(setRoot)
      .catch((e) => setError(String(e?.message ?? e)))
      .finally(() => setRootBusy(false));
  }, [user, root]);

  function switchLanguage(lang: string) {
    i18n.changeLanguage(lang);
    localStorage.setItem('doc-vault-lang', lang);
  }

  function handleLogout() {
    logout();
    storeRoot(null);
    clearFolderCache();
    setUser(null);
    setRoot(null);
  }

  async function handleCreateRoot() {
    setError('');
    setRootBusy(true);
    try {
      const r = await createRoot(newRootName);
      clearFolderCache();
      setRoot(r);
      setNewRootOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRootBusy(false);
    }
  }

  async function handleDeleteAccount() {
    logout();
    storeRoot(null);
    for (const k of [SHEETS_KEY, 'doc-vault-google-user', 'doc-vault-google-user-v2', 'doc-vault-lang', 'doc-vault-tags-config', 'doc-vault-tags-pending', 'last-category', 'doc-vault-onboarded']) {
      localStorage.removeItem(k);
    }
    try {
      indexedDB.deleteDatabase('doc-vault-queue');
    } catch {
      // best-effort
    }
    setShowDeleteConfirm(false);
    window.location.replace('/onboard');
  }

  const langBtn = (lang: string, label: string) => (
    <button
      type="button"
      onClick={() => switchLanguage(lang)}
      className={`flex-1 min-h-[48px] rounded-xl text-sm font-semibold transition-colors ${i18n.language === lang ? 'bg-accent text-on-accent' : 'text-dim'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader subtitle={t('app_name')} title={t('settings_title')} onBack={() => navigate('/pdf', { replace: true })} />

      <div className="flex-1 px-4 pt-3 space-y-5">
        {error && <p className="text-red-400 text-xs break-all bg-red-500/10 rounded-xl px-3 py-2">{error}</p>}

        <section>
          <p className={sectionLabel}>{t('language')}</p>
          <div className="bg-surface rounded-2xl p-1 flex gap-1">
            {langBtn('en', '🇬🇧 English')}
            {langBtn('vi', '🇻🇳 Tiếng Việt')}
          </div>
        </section>

        <section>
          <p className={sectionLabel}>{t('appearance')}</p>
          <div className="bg-surface rounded-2xl p-1 flex gap-1">
            {(['light', 'dark'] as Theme[]).map((th) => (
              <button
                key={th}
                type="button"
                onClick={() => {
                  setTheme(th);
                  setThemeState(th);
                }}
                className={`flex-1 min-h-[48px] rounded-xl text-sm font-semibold transition-colors ${theme === th ? 'bg-accent text-on-accent' : 'text-dim'}`}
              >
                {th === 'light' ? `☀️ ${t('theme_light')}` : `🌙 ${t('theme_dark')}`}
              </button>
            ))}
          </div>
        </section>

        <section>
          <p className={sectionLabel}>{t('capture_section')}</p>
          <div className="bg-surface rounded-2xl p-4">
            <div className="flex items-center gap-3">
              <span className="text-2xl" aria-hidden="true">✂️</span>
              <div className="flex-1 min-w-0">
                <p className="text-fg font-semibold">{t('auto_crop')}</p>
                <p className="text-dim text-xs leading-relaxed mt-0.5">{t(autoCrop ? 'auto_crop_on' : 'auto_crop_off')}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoCrop}
                aria-label={t('auto_crop')}
                onClick={() => {
                  setAutoCrop(!autoCrop);
                  setAutoCropState(!autoCrop);
                }}
                className={`relative shrink-0 w-14 h-8 rounded-full transition-colors ${autoCrop ? 'bg-accent' : 'bg-muted'}`}
              >
                <span className={`absolute top-1 left-1 w-6 h-6 rounded-full bg-white shadow transition-transform ${autoCrop ? 'translate-x-6' : ''}`} />
              </button>
            </div>
          </div>
          <div className="bg-surface rounded-2xl p-4 mt-2 space-y-3">
           <div className="flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-fg font-semibold">{t('ai_setting')}</p>
              <p className="text-dim text-xs leading-relaxed mt-0.5">{t('ai_setting_desc')}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hasKey && aiRead}
              disabled={!hasKey}
              aria-label={t('ai_setting')}
              onClick={() => {
                setAiRead(!aiRead);
                setAiReadState(!aiRead);
              }}
              className={`relative shrink-0 w-14 h-8 rounded-full transition-colors disabled:opacity-40 ${hasKey && aiRead ? 'bg-accent' : 'bg-muted'}`}
            >
              <span className={`absolute top-1 left-1 w-6 h-6 rounded-full bg-white shadow transition-transform ${hasKey && aiRead ? 'translate-x-6' : ''}`} />
            </button>
           </div>
            <AiKeyField onChange={setHasKey} />
          </div>
        </section>

        <section>
          <p className={sectionLabel}>{t('google_account')}</p>
          {user ? (
            <div className="bg-surface rounded-2xl p-4">
              <div className="flex items-center gap-3 mb-4">
                <img src={user.picture} alt={user.name} className="w-12 h-12 rounded-full border-2 border-accent" referrerPolicy="no-referrer" />
                <div className="flex-1 min-w-0">
                  <p className="text-fg font-semibold truncate">{user.name}</p>
                  <p className="text-dim text-sm truncate">{user.email}</p>
                </div>
              </div>
              <button type="button" onClick={handleLogout} className="w-full min-h-[48px] bg-muted text-fg2 rounded-xl text-sm font-medium active:opacity-70">
                {t('sign_out')}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => login()} className="w-full min-h-[52px] bg-white text-gray-900 border border-black/10 font-semibold rounded-2xl text-sm flex items-center justify-center gap-3 active:opacity-80">
              <GoogleIcon />
              {t('sign_in_google')}
            </button>
          )}
        </section>

        {user && <TeamSection team={team} pendingCommits={status?.pending ?? 0} store={store} book={book} onLogin={() => login()} />}

        {user && (
          <section>
            <p className={sectionLabel}>{t('cash_title')}</p>
            <div className="bg-surface rounded-2xl p-4 space-y-2">
              <p className="text-fg font-semibold">{t('vat_default')}</p>
              <div className="bg-ink rounded-xl p-1 flex gap-1">
                {DEFAULT_VAT_OPTIONS.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={vat === k}
                    disabled={vatBusy}
                    onClick={() => changeVat(k)}
                    className={`flex-1 min-h-[44px] rounded-lg text-sm font-semibold transition-colors disabled:opacity-60 ${vat === k ? 'bg-accent text-on-accent' : 'text-dim'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-dim text-xs leading-relaxed">{vatMsg || t('vat_default_hint')}</p>
            </div>
            <div className="bg-surface rounded-2xl p-4 space-y-2 mt-3">
              <p className="text-fg font-semibold">{t('cash_accounts')}</p>
              <p className="text-dim text-xs leading-relaxed">{t('cash_accounts_hint')}</p>
              <AccountList accounts={book?.cashAccounts ?? []} />
            </div>
            <div className="bg-surface rounded-2xl p-4 space-y-2 mt-3">
              <p className="text-fg font-semibold">{t('sync_title')}</p>
              <div className="flex items-center gap-2 flex-wrap">
                <SyncChip status={status} onSync={() => void syncNow().catch((e) => setDataMsg(e instanceof Error ? e.message : String(e)))} />
              </div>
              <p className="text-dim text-xs leading-relaxed">{t('sync_hint')}</p>
              <button
                type="button"
                disabled={!store || !cashOnline() || status?.phase === 'syncing'}
                onClick={() => void syncNow().catch((e) => setDataMsg(e instanceof Error ? e.message : String(e)))}
                className="w-full min-h-[44px] rounded-xl border border-accent/40 text-accent text-sm font-semibold active:opacity-70 disabled:opacity-50"
              >
                {t('sync_now')}
              </button>
            </div>
            {isOwner && <div className="bg-surface rounded-2xl p-4 space-y-2 mt-3">
              <p className="text-fg font-semibold">{t('data_title')}</p>
              <p className="text-dim text-xs leading-relaxed">{t('restore_hint')}</p>
              <button type="button" disabled={!store || !!dataBusy} onClick={() => void checkRestore()} className="w-full min-h-[44px] rounded-xl border border-accent/40 text-accent text-sm font-semibold active:opacity-70 disabled:opacity-50">
                {t('restore_day')}
              </button>
              {undoBefore && !dataBusy && (
                <button type="button" onClick={() => void doUndoRestore()} className="w-full min-h-[44px] rounded-xl border border-muted text-fg2 text-sm font-semibold active:opacity-70">
                  {t('restore_undo')}
                </button>
              )}
              <p className="text-dim text-xs leading-relaxed">{store?.hasDemo() ? t('data_has_demo') : t('data_no_demo')}</p>
              {store?.hasDemo() ? (
                <button type="button" disabled={!!dataBusy} onClick={() => dataAction(t('demo_deleting'), removeDemo, t('demo_deleted'))} className="w-full min-h-[44px] rounded-xl border border-muted text-fg2 text-sm font-semibold active:opacity-70 disabled:opacity-50">
                  {t('demo_delete')}
                </button>
              ) : (
                <button type="button" disabled={!store || !!dataBusy} onClick={() => dataAction(t('demo_creating'), createDemo, t('demo_created'))} className="w-full min-h-[44px] rounded-xl border border-muted text-fg2 text-sm font-semibold active:opacity-70 disabled:opacity-50">
                  {t('demo_create')}
                </button>
              )}
              <button
                type="button"
                disabled={!store || !!dataBusy}
                onClick={() => (cashOnline() ? setShowTruncate(true) : setDataMsg(t('wipe_offline')))}
                className="w-full min-h-[44px] rounded-xl border border-red-500/40 text-red-400 text-sm font-semibold active:opacity-70 disabled:opacity-50"
              >
                {t('truncate')}
              </button>
              <button
                type="button"
                disabled={!!dataBusy}
                onClick={() => (cashOnline() ? setShowWipePdf(true) : setDataMsg(t('wipe_offline')))}
                className="w-full min-h-[44px] rounded-xl border border-red-500/40 text-red-400 text-sm font-semibold active:opacity-70 disabled:opacity-50"
              >
                {t('wipe_pdf')}
              </button>
              {(dataBusy || dataMsg) && <p className="text-dim text-xs leading-relaxed break-words">{dataBusy || dataMsg}</p>}
            </div>}
          </section>
        )}

        {user && (
          <section>
            <p className={sectionLabel}>{t('storage_folder')}</p>
            <div className="bg-surface rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-3">
                <span className="text-2xl">📁</span>
                <div className="flex-1 min-w-0">
                  <p className="text-fg font-semibold truncate">{rootBusy ? '…' : root?.name ?? t('no_root')}</p>
                  <p className="text-dim text-xs font-mono truncate">My Drive / {root?.name ?? DEFAULT_ROOT_NAME}</p>
                </div>
                {root?.url && (
                  <button type="button" onClick={() => openExternal(root.url!)} className="min-h-[44px] px-3 text-accent text-sm font-semibold rounded-xl active:bg-fg/5">
                    {t('open_folder')} ↗
                  </button>
                )}
              </div>
              <p className="text-dim text-xs leading-relaxed">{t('folder_hint')}</p>
              {newRootOpen ? (
                <div className="space-y-2 pt-1">
                  <label className="block text-xs text-dim">{t('root_name_label')}</label>
                  <div className="flex gap-2">
                    <input
                      value={newRootName}
                      onChange={(e) => setNewRootName(e.target.value)}
                      maxLength={100}
                      className="flex-1 min-h-[48px] bg-ink border border-accent rounded-xl px-3 text-base text-fg outline-none"
                    />
                    <button type="button" onClick={handleCreateRoot} disabled={rootBusy || !newRootName.trim()} className="min-h-[48px] px-4 bg-accent text-on-accent rounded-xl text-sm font-bold disabled:opacity-40">
                      {t('create')}
                    </button>
                  </div>
                  <p className="text-dim text-xs">{t('new_root_desc')}</p>
                  <button type="button" onClick={() => setNewRootOpen(false)} className="w-full min-h-[44px] text-dim text-sm">
                    {t('cancel')}
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setNewRootOpen(true)} className="w-full min-h-[48px] border border-dashed border-accent text-accent rounded-xl text-sm font-semibold active:bg-accent/10">
                  ＋ {t('new_root')}
                </button>
              )}
            </div>
          </section>
        )}

        <section>
          <p className={sectionLabel}>{t('offline_queue')}</p>
          <div className="bg-surface rounded-2xl p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-fg text-sm font-medium">{t('pending', { count: queueCount })}</p>
              <p className="text-dim text-xs mt-0.5">{t('saved_offline')}</p>
            </div>
            {queueCount > 0 && (
              <button type="button" onClick={() => drainQueue()} disabled={draining} className="min-h-[44px] bg-accent text-on-accent text-xs font-bold px-4 rounded-xl disabled:opacity-50">
                {draining ? t('uploading_btn') : t('upload_now_short')}
              </button>
            )}
          </div>
        </section>

        {user && (
          <section>
            <p className={sectionLabel}>{t('delete_account')}</p>
            <button type="button" onClick={() => setShowDeleteConfirm(true)} className="w-full min-h-[48px] bg-surface text-red-400 rounded-2xl text-sm font-medium active:opacity-70 border border-red-500/40">
              {t('delete_account_btn')}
            </button>
          </section>
        )}

        <section className="pb-4">
          <p className={sectionLabel}>{t('about')}</p>
          <div className="bg-surface rounded-2xl p-4 divide-y divide-muted">
            <div className="flex justify-between items-center pb-2">
              <span className="text-dim text-sm">{t('version')}</span>
              <span className="text-fg2 text-xs font-mono">{APP_VERSION}{build && ` (${build})`}</span>
            </div>
            {lastScanner() && (
              <div className="flex justify-between items-center gap-3 py-2">
                <span className="text-dim text-sm shrink-0">{t('scanner_used')}</span>
                <span className="text-fg2 text-xs font-mono break-all text-right">{lastScanner()}</span>
              </div>
            )}
            <button type="button" onClick={() => openExternal('https://psilabvnorg.github.io/virtual-employee-platform/privacy-policy.html')} className="block w-full text-left pt-2 min-h-[44px] text-accent text-sm underline-offset-2 underline">
              {t('privacy_policy')}
            </button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={!!restorePv}
        title={restorePv ? t('restore_title', { day: fmtDay(restorePv.day) }) : ''}
        message={
          restorePv
            ? t('restore_warning', {
                day: fmtDay(restorePv.day),
                time: new Date(restorePv.at).toLocaleTimeString(i18n.language === 'vi' ? 'vi-VN' : 'en-GB', { hour: '2-digit', minute: '2-digit' }),
                added: restorePv.added,
                removed: restorePv.removed,
                changed: restorePv.changed,
                tables: restorePv.tables.map((x) => x.label).join(', '),
              })
            : ''
        }
        confirmLabel={t('restore_confirm')}
        danger
        onConfirm={() => void doRestore()}
        onCancel={() => setRestorePv(null)}
      />
      <ConfirmDialog
        open={showTruncate}
        title={t('truncate_title')}
        message={t('truncate_warning')}
        confirmLabel={t('truncate_confirm')}
        danger
        onConfirm={() => {
          setShowTruncate(false);
          setDataBusy(t('truncate_busy'));
          setDataMsg('');
          wipeBookData()
            .then((sheets) => setDataMsg(t('truncate_done', { sheets })))
            .catch((err) => setDataMsg(err instanceof Error ? err.message : String(err)))
            .finally(() => setDataBusy(''));
        }}
        onCancel={() => setShowTruncate(false)}
      />
      <ConfirmDialog
        open={showWipePdf}
        title={t('wipe_pdf_title')}
        message={t('wipe_pdf_warning')}
        confirmLabel={t('wipe_pdf_confirm')}
        danger
        onConfirm={() => {
          setShowWipePdf(false);
          setDataBusy(t('wipe_pdf_busy', { done: 0, total: '…' }));
          setDataMsg('');
          trashDrivePdfs((done, total) => setDataBusy(t('wipe_pdf_busy', { done, total })))
            .then((count) => setDataMsg(t('wipe_pdf_done', { count })))
            .catch((err) => setDataMsg(err instanceof Error ? err.message : String(err)))
            .finally(() => setDataBusy(''));
        }}
        onCancel={() => setShowWipePdf(false)}
      />
      <ConfirmDialog
        open={showDeleteConfirm}
        title={t('delete_account_title')}
        message={t('delete_account_warning')}
        confirmLabel={t('delete_account_confirm')}
        danger
        onConfirm={handleDeleteAccount}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </div>
  );
}
