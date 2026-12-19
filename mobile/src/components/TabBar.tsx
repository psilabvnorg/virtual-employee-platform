import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { runLeaveGuards } from '../lib/back';

type Tab = 'pdf' | 'ledger' | 'folder' | 'settings';

/** Tab sáng theo trang đang mở (kể cả các trang con của tab: chụp → xem lại → tag → xong thuộc tab Thư mục). */
export function tabOfPath(path: string): Tab {
  if (path.startsWith('/pdf') || path.startsWith('/compress')) return 'pdf';
  if (path.startsWith('/ledger')) return 'ledger';
  if (path.startsWith('/settings')) return 'settings';
  return 'folder';
}

const ICONS: Record<Tab, React.ReactNode> = {
  pdf: <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5M9 13h6M9 17h4" />,
  ledger: <path d="M4 4h16v16H4zM4 9h16M9 4v16M13 13h4M13 16.5h4" />,
  folder: <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />,
  settings: <path d="M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />,
};

/**
 * Thanh 4 nút cố định dưới cùng, hiện trên mọi trang (gắn một lần ở App.tsx). Chừa vùng thanh home / thanh điều
 * hướng (.safe-bottom), mỗi nút cao ≥ 48px. Trang có dữ liệu chưa lưu (ảnh đã chụp, form đang nhập) đăng ký
 * useBackInterceptor → bấm tab sẽ hỏi trước thay vì bỏ mất dữ liệu.
 * `active` chỉ còn để tương thích các trang cũ; tab sáng tính theo đường dẫn.
 */
export function TabBar(_props: { active?: Tab } = {}) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const active = tabOfPath(pathname);
  const tabs: [Tab, string, string][] = [
    ['pdf', '/pdf', t('nav_pdf')],
    ['folder', '/', t('nav_folder')],
    ['ledger', '/ledger', t('nav_ledger')],
    ['settings', '/settings', t('nav_settings')],
  ];
  return (
    <nav className="kb-hide fixed bottom-0 inset-x-0 z-20 bg-ink/95 backdrop-blur border-t border-muted safe-bottom">
      <div className="flex">
        {tabs.map(([key, path, label]) => {
          const on = key === active;
          return (
            <button
              key={key}
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => {
                if (pathname === path) return;
                if (runLeaveGuards()) return; // trang đang có dữ liệu chưa lưu: hỏi trước
                navigate(path, { replace: on });
              }}
              className={`flex-1 min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-xs font-medium active:bg-fg/5 ${
                on ? 'text-accent' : 'text-dim'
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
