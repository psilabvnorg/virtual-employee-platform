import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { goBack, runInterceptors } from '../lib/back';

interface Props {
  title: string;
  subtitle?: string;
  /** @deprecated Mọi trang đều có nút back; giữ để tương thích, không còn tác dụng. */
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
const HOME = '/pdf';

export function AppHeader({ title, subtitle, onBack, right }: Props) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const hasHistory = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;
  // Trang chủ mở thẳng (không còn trang nào phía sau): nút back mờ đi, không làm gì.
  const canBack = !!onBack || hasHistory || pathname !== HOME;

  function handleBack() {
    if (runInterceptors()) return;
    if (onBack) onBack();
    else goBack(navigate, HOME);
  }

  return (
    <header className="safe-top sticky top-0 z-20 bg-ink/95 backdrop-blur border-b border-fg/5">
      <div className="flex items-center gap-1 px-2 pb-2 pt-1 min-h-[56px]">
        <button
          type="button"
          onClick={handleBack}
          disabled={!canBack}
          aria-label={t('back')}
          className="tap -ml-1 flex items-center gap-0.5 pl-1 pr-3 rounded-xl text-accent font-semibold text-[15px] active:bg-fg/10 disabled:opacity-30"
        >
          <ChevronLeft className="w-7 h-7" />
          <span>{t('back')}</span>
        </button>
        <div className="flex-1 min-w-0 px-1">
          {subtitle && <p className="text-[11px] text-dim uppercase tracking-wider font-semibold truncate">{subtitle}</p>}
          <h1 className="text-lg font-bold text-fg truncate leading-tight">{title}</h1>
        </div>
        {right && <div className="shrink-0 flex items-center">{right}</div>}
      </div>
    </header>
  );
}
