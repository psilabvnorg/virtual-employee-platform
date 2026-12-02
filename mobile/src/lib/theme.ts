// Giao diện Sáng (mặc định, nền trắng hồng) / Tối. Lưu trên máy, áp dụng trước khi vẽ để không nhấp nháy.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

export type Theme = 'light' | 'dark';
const KEY = 'doc-vault-theme';
const BAR_COLOR: Record<Theme, string> = { light: '#fff5f8', dark: '#0a0a0a' };

export function getTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme: Theme = getTheme()) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOR[theme]);
  // Chữ / biểu tượng trên thanh trạng thái: tối trên nền sáng, sáng trên nền tối.
  if (Capacitor.isNativePlatform()) {
    SystemBars.setStyle({ style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  }
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {}
  applyTheme(theme);
}
