import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DEFAULT_ROOT_NAME } from 'docvault-core';
import { useGoogleAuth, getStoredUser, type GoogleUser } from '../hooks/useGoogleAuth';
import { GoogleIcon } from '../components/GoogleIcon';
import { type RootFolder, createRoot, findExistingRoot, getStoredRoot, storeRoot } from '../lib/drive';
import { LOGO_PATH } from '../lib/branding';
import { useBackInterceptor } from '../lib/back';

const ONBOARD_KEY = 'doc-vault-onboarded';
const STEPS = 3;

interface OnboardProps {
  onComplete: () => void;
}

/**
 * Bước 3 (scope drive.file): không chọn được thư mục có sẵn nữa. App tìm thư mục gốc do chính nó tạo
 * trước đó (appProperties.docvaultRoot=1); chưa có thì hỏi tên (mặc định PSI_DOCS) và tạo ở My Drive.
 */
function RootStep({ user }: { user: GoogleUser }) {
  const { t } = useTranslation();
  const [root, setRoot] = useState<RootFolder | null>(getStoredRoot);
  const [found, setFound] = useState<RootFolder | null>(null);
  const [name, setName] = useState(DEFAULT_ROOT_NAME);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (root) return;
    setBusy(true);
    findExistingRoot()
      .then(setFound)
      .catch((e) => setError(String(e?.message ?? e)))
      .finally(() => setBusy(false));
  }, [user, root]);

  async function create() {
    setBusy(true);
    setError('');
    try {
      setRoot(await createRoot(name));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (root) {
    return (
      <div className="bg-surface rounded-2xl p-4 flex items-center gap-3">
        <span className="text-3xl">📁</span>
        <p className="text-white text-sm flex-1">{t('root_ready', { name: root.name })}</p>
        <span className="text-accent text-xl">✓</span>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {busy && <div className="w-8 h-8 mx-auto border-4 border-accent border-t-transparent rounded-full animate-spin" />}
      {found && !busy && (
        <div className="bg-surface rounded-2xl p-4 space-y-3">
          <p className="text-gray-300 text-sm">{t('root_found', { name: found.name })}</p>
          <button
            type="button"
            onClick={() => {
              storeRoot(found);
              setRoot(found);
            }}
            className="w-full min-h-[48px] bg-accent text-ink font-bold rounded-xl"
          >
            {t('use_this_folder')}
          </button>
        </div>
      )}
      {!busy && (
        <div className="bg-surface rounded-2xl p-4 space-y-2">
          <label className="block text-xs text-gray-500 uppercase tracking-widest font-mono">{t('root_name_label')}</label>
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              className="flex-1 min-h-[48px] bg-ink border border-muted focus:border-accent rounded-xl px-3 text-base text-white outline-none"
            />
            <button type="button" onClick={create} disabled={!name.trim()} className={`min-h-[48px] px-4 rounded-xl text-sm font-bold disabled:opacity-40 ${found ? 'bg-muted text-white' : 'bg-accent text-ink'}`}>
              {t('create_folder')}
            </button>
          </div>
        </div>
      )}
      {error && <p className="text-red-400 text-xs break-all">{error}</p>}
    </div>
  );
}

export default function Onboard({ onComplete }: OnboardProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [user, setUser] = useState<GoogleUser | null>(getStoredUser);
  const [loginError, setLoginError] = useState('');

  const handleLoginSuccess = useCallback((newUser: GoogleUser) => {
    setUser(newUser);
    setLoginError('');
  }, []);
  const handleLoginError = useCallback((msg: string) => {
    if (msg !== 'browser_closed') setLoginError(msg);
  }, []);
  const { login } = useGoogleAuth(handleLoginSuccess, handleLoginError);

  // Back Android trong lúc giới thiệu: lùi một bước.
  useBackInterceptor(() => {
    setStep((s) => s - 1);
    return true;
  }, step > 0);

  function switchLanguage(lang: string) {
    i18n.changeLanguage(lang);
    localStorage.setItem('doc-vault-lang', lang);
  }

  function finish() {
    localStorage.setItem(ONBOARD_KEY, 'true');
    onComplete();
    navigate('/', { replace: true });
  }

  const isLastStep = step === STEPS - 1;
  const langBtn = (lang: string, label: string) => (
    <button
      type="button"
      onClick={() => switchLanguage(lang)}
      className={`flex-1 min-h-[60px] rounded-xl text-sm font-semibold transition-colors ${i18n.language === lang ? 'bg-accent text-ink' : 'text-gray-400'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="min-h-dvh bg-ink flex flex-col safe-top">
      <header className="px-4 pt-8 pb-2 flex flex-col items-center gap-2">
        <img src={LOGO_PATH} alt="PSI" className="w-16 h-16 rounded-2xl bg-white p-1 shrink-0" />
        <p className="text-xs text-accent uppercase tracking-widest font-mono">Doc Vault</p>
      </header>

      <div className="flex justify-center gap-2 py-4">
        {Array.from({ length: STEPS }).map((_, i) => (
          <span key={i} className={`h-2 rounded-full transition-all duration-300 ${i === step ? 'bg-accent w-6' : i < step ? 'bg-accent opacity-40 w-2' : 'bg-muted w-2'}`} />
        ))}
      </div>

      <div className="flex-1 px-6 flex flex-col justify-center gap-6">
        {step === 0 && (
          <>
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t('onboard_step1_title')}</h1>
              <p className="text-gray-400 text-sm">{t('onboard_step1_desc')}</p>
            </div>
            <div className="bg-surface rounded-2xl p-1 flex gap-1">
              {langBtn('en', '🇬🇧 English')}
              {langBtn('vi', '🇻🇳 Tiếng Việt')}
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t('onboard_step2_title')}</h1>
              <p className="text-gray-400 text-sm">{t('onboard_step2_desc')}</p>
            </div>
            {user ? (
              <div className="bg-surface rounded-2xl p-4 flex items-center gap-3">
                <img src={user.picture} alt={user.name} className="w-12 h-12 rounded-full border-2 border-accent shrink-0" referrerPolicy="no-referrer" />
                <div className="flex-1 min-w-0">
                  <p className="text-white font-semibold truncate">{user.name}</p>
                  <p className="text-gray-400 text-sm truncate">{user.email}</p>
                </div>
                <span className="text-accent text-xl shrink-0">✓</span>
              </div>
            ) : (
              <div className="space-y-3">
                <button type="button" onClick={() => login()} className="w-full min-h-[52px] bg-white text-ink font-semibold rounded-2xl text-sm flex items-center justify-center gap-3 active:opacity-80">
                  <GoogleIcon />
                  {t('sign_in_google')}
                </button>
                {loginError && <p className="text-red-400 text-xs px-1 break-all">{loginError}</p>}
              </div>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <div className="text-center space-y-2">
              <h1 className="text-2xl font-bold text-white">{t('onboard_step3_title')}</h1>
              <p className="text-gray-400 text-sm">{t('onboard_step3_desc')}</p>
            </div>
            {user ? (
              <RootStep user={user} />
            ) : (
              <div className="bg-surface rounded-2xl p-4 text-center">
                <p className="text-gray-400 text-sm">{t('onboard_step3_no_account')}</p>
              </div>
            )}
          </>
        )}
      </div>

      <div className="px-6 pb-6 pt-4 space-y-2 safe-bottom">
        <button
          type="button"
          onClick={isLastStep ? finish : () => setStep((s) => s + 1)}
          className="w-full min-h-[56px] bg-accent text-ink font-bold rounded-2xl text-base active:opacity-80"
        >
          {isLastStep ? t('onboard_done') : t('onboard_next')}
        </button>
        {step === 1 && (
          <button type="button" onClick={finish} className="w-full min-h-[48px] text-gray-500 text-sm active:text-gray-300">
            {t('onboard_skip')}
          </button>
        )}
      </div>
    </div>
  );
}
