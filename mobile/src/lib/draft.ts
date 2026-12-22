// Tài liệu đang làm dở trong luồng Chụp → Xem lại → Tag → Tải lên.
// Giữ ngoài React để các trang (route) khác nhau cùng đọc/ghi, và để quay lại trang trước không mất ảnh.
import { useSyncExternalStore } from 'react';
import { type CategoryId, type DocMeta, type DocTypeId, getCategory, toYmd } from 'docvault-core';

export type DateSource = 'camera' | 'exif' | 'upload';

export interface PageItem {
  id: string;
  blob: Blob;
  url: string;
  rotate: number;
  /** Ngày gợi ý của riêng trang này (yyyymmdd) và nguồn của nó. */
  date: string;
  dateSource: DateSource;
  /** Ảnh trước khi cắt, để chỉnh khung lại */
  original?: Blob;
}

export interface PickedPdf {
  blob: Blob;
  name: string;
}

export interface Draft {
  category: CategoryId | null;
  docType: DocTypeId | null;
  pages: PageItem[];
  /** PDF người dùng chọn sẵn (thay cho ảnh). */
  picked: PickedPdf | null;
  /** PDF đã ghép xong, sẵn sàng tải lên. */
  pdf: Blob | null;
  pageCount: number;
  type: string;
  name: string;
  /** yyyymmdd — null: dùng ngày gợi ý */
  date: string | null;
  /** name/type giữ lại từ tài liệu trước (nút "Chụp tiếp cùng hợp đồng"). */
  carried: boolean;
}

const empty = (): Draft => ({
  category: null,
  docType: null,
  pages: [],
  picked: null,
  pdf: null,
  pageCount: 0,
  type: '',
  name: '',
  date: null,
  carried: false,
});

let draft: Draft = empty();
const listeners = new Set<() => void>();

function set(patch: Partial<Draft>) {
  draft = { ...draft, ...patch };
  listeners.forEach((l) => l());
}

export function useDraft(): Draft {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => draft,
  );
}

export function getDraft(): Draft {
  return draft;
}

function releasePages(pages: PageItem[]) {
  pages.forEach((p) => URL.revokeObjectURL(p.url));
}

/** Bắt đầu tài liệu mới. `carry`: giữ name/type của tài liệu vừa tải (cùng một bộ hồ sơ). */
export function startDraft(category: CategoryId, docType: DocTypeId | null = null, carry?: { name: string; type: string }) {
  releasePages(draft.pages);
  draft = { ...empty(), category, docType: getCategory(category).hasDocType ? docType ?? 'khac' : null };
  if (carry) Object.assign(draft, { name: carry.name, type: carry.type, carried: true });
  set({});
}

export function setDocType(docType: DocTypeId) {
  set({ docType });
}

let seq = 0;
export function makePage(blob: Blob, date: string, dateSource: DateSource): PageItem {
  return { id: `p${Date.now().toString(36)}${++seq}`, blob, url: URL.createObjectURL(blob), rotate: 0, date, dateSource };
}

export function addPages(pages: PageItem[]) {
  if (!pages.length) return;
  set({ pages: [...draft.pages, ...pages], picked: null, pdf: null });
}

export function removePage(id: string) {
  const page = draft.pages.find((p) => p.id === id);
  if (page) URL.revokeObjectURL(page.url);
  set({ pages: draft.pages.filter((p) => p.id !== id), pdf: null });
}

/** Thay một trang (sau khi chỉnh khung lại). */
export function replacePage(page: PageItem) {
  const old = draft.pages.find((p) => p.id === page.id);
  if (!old) return;
  URL.revokeObjectURL(old.url);
  set({ pages: draft.pages.map((p) => (p.id === page.id ? page : p)), pdf: null });
}

export function movePage(id: string, delta: -1 | 1) {
  const pages = [...draft.pages];
  const i = pages.findIndex((p) => p.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= pages.length) return;
  [pages[i], pages[j]] = [pages[j], pages[i]];
  set({ pages, pdf: null });
}

export function rotatePage(id: string) {
  set({ pages: draft.pages.map((p) => (p.id === id ? { ...p, rotate: (p.rotate + 90) % 360 } : p)), pdf: null });
}

export function setPickedPdf(picked: PickedPdf | null) {
  releasePages(draft.pages);
  set({ picked, pages: [], pdf: picked ? picked.blob : null, pageCount: 0 });
}

export function setPdf(pdf: Blob, pageCount: number) {
  set({ pdf, pageCount });
}

export function setTags(patch: Partial<Pick<Draft, 'type' | 'name' | 'date'>>) {
  set(patch);
}

export function resetDraft() {
  releasePages(draft.pages);
  draft = empty();
  set({});
}

/** Ngày gợi ý: theo trang đầu (ngày chụp / EXIF), không có thì hôm nay (ngày tải lên). */
export function suggestedDate(d: Draft = draft): { date: string; source: DateSource } {
  const first = d.pages[0];
  if (first) return { date: first.date, source: first.dateSource };
  return { date: toYmd(new Date()), source: 'upload' };
}

export function draftMeta(d: Draft = draft): DocMeta | null {
  if (!d.category) return null;
  return { category: d.category, docType: d.docType, type: d.type, name: d.name, date: d.date ?? suggestedDate(d).date };
}

export function hasContent(d: Draft = draft): boolean {
  return d.pages.length > 0 || !!d.picked;
}
