import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

type Tab = 'capture' | 'search' | 'ledger' | 'folder' | 'settings';

const ICONS: Record<Tab, React.ReactNode> = {
  capture: <path d="M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8z" />,
  search: <path d="M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.5-4.5" />,
  ledger: <path d="M4 4h16v16H4zM4 9h16M9 4v16M13 13h4M13 16.5h4" />,
  folder: <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />,
  settings: <path d="M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />,
};

/** Thanh tab dưới cùng: chừa vùng thanh home / thanh điều hướng (.safe-bottom), mỗi nút cao ≥ 48px. */
export function TabBar({ active }: { active: Tab }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const tabs: [Tab, string, string][] = [
    ['capture', '/', t('nav_capture')],
    ['search', '/search', t('nav_search')],
    ['ledger', '/ledger', t('nav_ledger')],
    ['folder', '/folder', t('nav_folder')],
    ['settings', '/settings', t('nav_settings')],
  ];
  return (
    <nav className="fixed bottom-0 inset-x-0 z-20 bg-ink/95 backdrop-blur border-t border-muted safe-bottom">
      <div className="flex">
        {tabs.map(([key, path, label]) => {
          const on = key === active;
          return (
            <button
              key={key}
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => !on && navigate(path, { replace: true })}
              className={`flex-1 min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-xs font-medium active:bg-white/5 ${
                on ? 'text-accent' : 'text-gray-400'
              }`}
            >
              <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {ICONS[key]}
              </svg>
              {label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
