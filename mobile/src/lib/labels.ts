// Nhãn hiển thị lấy từ docvault-core theo ngôn ngữ đang chọn.
import { useTranslation } from 'react-i18next';
import { CATEGORIES, type CategoryId, DOC_TYPES, type DocTypeId, type Lang, type Tag, labelOf } from 'docvault-core';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';

export function useLang(): Lang {
  const { i18n } = useTranslation();
  return i18n.language === 'vi' ? 'vi' : 'en';
}

export function categoryLabel(id: CategoryId | null | undefined, lang: Lang): string {
  const c = CATEGORIES.find((x) => x.id === id);
  return c ? labelOf(c.label, lang) : '';
}

export function docTypeLabel(id: DocTypeId | null | undefined, lang: Lang): string {
  const d = DOC_TYPES.find((x) => x.id === id);
  return d ? labelOf(d.label, lang) : '';
}

export function tagLabel(id: string, tags: Tag[], lang: Lang): string {
  const tag = tags.find((x) => x.id === id);
  return tag ? labelOf(tag.label, lang) : id;
}

/** "20261124" → "24/11/2026" */
export function fmtYmd(ymd: string | undefined | null): string {
  if (!ymd || ymd.length !== 8) return ymd ?? '';
  return `${ymd.slice(6, 8)}/${ymd.slice(4, 6)}/${ymd.slice(0, 4)}`;
}

/** Mở link Drive: trình duyệt trong app trên điện thoại, tab mới trên web. */
export function openExternal(url: string) {
  if (Capacitor.isNativePlatform()) Browser.open({ url }).catch(() => window.open(url, '_blank'));
  else window.open(url, '_blank', 'noopener');
}
