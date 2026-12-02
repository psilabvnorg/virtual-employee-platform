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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
