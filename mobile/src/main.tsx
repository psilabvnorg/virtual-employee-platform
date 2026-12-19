import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import './lib/i18n';
import { Capacitor } from '@capacitor/core';
import { applyTheme } from './lib/theme';

// Giao diện Sáng (mặc định) / Tối: áp dụng trước khi vẽ để không nhấp nháy.
applyTheme();

// Mở app (khởi động nguội) thì vào thẳng tab "Ảnh → PDF". Trong app, "/" vẫn là tab Thư mục.
if (window.location.pathname === '/' && localStorage.getItem('doc-vault-onboarded') === 'true') {
  window.history.replaceState(null, '', '/pdf');
}

// Service workers cause stale-cache issues in Capacitor's WebView — unregister them
if (Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(regs => regs.forEach(r => r.unregister()));
}

// iOS: khi bàn phím bật lên, WKWebView tự đẩy cả tài liệu lên để lộ ô nhập, kéo header lên dưới
// Dynamic Island. #root mới là vùng cuộn (index.css), nên tài liệu luôn phải ở vị trí 0.
if (Capacitor.getPlatform() === 'ios') {
  const pin = () => {
    if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
  };
  window.addEventListener('scroll', pin, { passive: true });
  window.visualViewport?.addEventListener('resize', pin);
  document.addEventListener('focusout', () => setTimeout(pin, 50));
}

// Bàn phím ảo: --kb = chiều cao phần màn hình bị bàn phím che (iOS không thu nhỏ WebView, Android thường đã
// thu nhỏ nên ≈ 0). Khung trượt từ đáy (.kb-lift) nâng lên trên bàn phím; ô đang nhập bị che thì cuộn ra giữa.
const vv = window.visualViewport;
if (vv) {
  const setKb = () => {
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    const open = kb > 80;
    document.documentElement.style.setProperty('--kb', `${open ? kb : 0}px`);
    document.documentElement.classList.toggle('kb-open', open);
  };
  vv.addEventListener('resize', setKb);
  vv.addEventListener('scroll', setKb);
  setKb();
  document.addEventListener('focusin', (e) => {
    const el = e.target as HTMLElement | null;
    if (!el?.matches?.('input, textarea, select, [contenteditable="true"]')) return;
    // Chờ bàn phím mở xong (và khung đáy nâng lên) rồi mới đo.
    for (const ms of [120, 350]) {
      setTimeout(() => {
        if (document.activeElement !== el) return;
        const r = el.getBoundingClientRect();
        if (r.bottom > vv.height - 12 || r.top < 0) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, ms);
    }
  });
}

// Phản hồi chạm: phần tử bấm được nháy nhẹ (.tap-blink trong index.css) để người dùng biết nó bấm được.
const TAPPABLE = 'button, a[href], [role="button"], [role="tab"], [role="switch"], label, select, input[type="checkbox"], input[type="radio"], summary';
// Dùng 'click' (không dùng pointerdown): click chỉ có khi thật sự chạm-nhả, nên kéo cuộn danh sách không làm các dòng nháy.
document.addEventListener(
  'click',
  (e) => {
    const target = e.target as HTMLElement | null;
    // Chạm vào ô nhập chữ (kể cả nằm trong <label>) thì không nháy.
    if (target?.closest?.('textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])')) return;
    const el = target?.closest?.(TAPPABLE) as HTMLElement | null;
    if (!el || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true' || el.dataset.noBlink !== undefined) return;
    el.classList.remove('tap-blink');
    void el.offsetWidth; // chạy lại animation khi chạm liên tiếp
    el.classList.add('tap-blink');
    el.addEventListener('animationend', () => el.classList.remove('tap-blink'), { once: true });
  },
  { passive: true, capture: true },
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
