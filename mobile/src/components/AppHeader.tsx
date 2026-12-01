import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { goBack, runInterceptors } from '../lib/back';
import { LOGO_PATH } from '../lib/branding';

interface Props {
  title: string;
  subtitle?: string;
  /** Mặc định: có nút back. Trang gốc của tab thì truyền false để hiện logo. */
  back?: boolean;
  /** Thay hành vi back mặc định (quay lại trang trước). */
  onBack?: () => void;
  right?: React.ReactNode;
}

export function ChevronLeft({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 18l-6-6 6-6" />
    </svg>
  );
}

/**
 * Header dùng chung cho mọi trang.
 * - Tự chừa vùng an toàn phía trên (Dynamic Island, notch, status bar Android tràn viền): .safe-top
 * - Nút back tối thiểu 48×48 (Apple yêu cầu ≥ 44pt) có icon chevron và chữ "Quay lại".
 */
export function AppHeader({ title, subtitle, back = true, onBack, right }: Props) {
  const navigate = useNavigate();
  const { t } = useTranslation();

  function handleBack() {
    if (runInterceptors()) return;
    if (onBack) onBack();
    else goBack(navigate);
  }

  return (
    <header className="safe-top sticky top-0 z-20 bg-ink/95 backdrop-blur border-b border-white/5">
      <div className="flex items-center gap-1 px-2 pb-2 pt-1 min-h-[56px]">
        {back ? (
          <button
            type="button"
            onClick={handleBack}
            aria-label={t('back')}
            className="tap -ml-1 flex items-center gap-0.5 pl-1 pr-3 rounded-xl text-accent font-semibold text-[15px] active:bg-white/10"
          >
            <ChevronLeft className="w-7 h-7" />
            <span>{t('back')}</span>
          </button>
        ) : (
          <img src={LOGO_PATH} alt="PSI" className="w-10 h-10 rounded-xl bg-white p-0.5 shrink-0 ml-2 mr-2" />
        )}
        <div className="flex-1 min-w-0 px-1">
          {subtitle && <p className="text-[11px] text-gray-500 uppercase tracking-widest font-mono truncate">{subtitle}</p>}
          <h1 className="text-lg font-bold text-white truncate leading-tight">{title}</h1>
        </div>
        {right && <div className="shrink-0 flex items-center">{right}</div>}
      </div>
    </header>
  );
}
