// Đọc hoá đơn bằng AI để điền sẵn form thu chi: gửi tối đa 3 trang thẳng tới Claude bằng API key người dùng nhập.
// Kiểm tra kết quả ở docvault-core (extract.ts). Tắt được ở Cài đặt.
import { EXTRACT_MAX_PAGES, EXTRACT_MAX_SIDE, type ExtractedFields, requestExtraction, tagsFor } from 'docvault-core';
import type { AttachedDoc } from '../components/PageCapture';
import { cachedCompany } from './cashbook';
import { loadPdfJs } from './compress';
import { toJpegBase64 } from './ocr';
import { cachedConfig } from './tags';

const OFF_KEY = 'doc-vault-ai-read-off';
export const aiReadEnabled = () => localStorage.getItem(OFF_KEY) !== '1';
export const setAiRead = (on: boolean) => (on ? localStorage.removeItem(OFF_KEY) : localStorage.setItem(OFF_KEY, '1'));

// API key chỉ lưu trên máy này (không đồng bộ lên Drive)
const KEY_KEY = 'doc-vault-claude-api-key';
export const getApiKey = () => localStorage.getItem(KEY_KEY) ?? '';
export const setApiKey = (key: string) => (key ? localStorage.setItem(KEY_KEY, key.trim()) : localStorage.removeItem(KEY_KEY));
/** Chỉ đọc hoá đơn khi đã có key và công tắc bật. */
export const aiReadReady = () => !!getApiKey() && aiReadEnabled();

async function pdfImages(pdf: Blob): Promise<string[]> {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()), isEvalSupported: false, useSystemFonts: true }).promise;
  const out: string[] = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, EXTRACT_MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: EXTRACT_MAX_SIDE / Math.max(size.width, size.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D unavailable');
      await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
      page.cleanup();
      out.push(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
      canvas.width = canvas.height = 0;
    }
  } finally {
    await doc.destroy();
  }
  return out;
}

/** Khoá nhận biết giấy tờ đã đổi (thêm / xoá / xoay / cắt lại trang). */
export const docKey = (d: AttachedDoc) => (d.picked ? `pdf:${d.picked.name}:${d.picked.blob.size}` : d.pages.map((p) => `${p.id}:${p.rotate}:${p.blob.size}`).join('|'));

export async function readInvoice(doc: AttachedDoc, flow: 'Thu' | 'Chi', signal: AbortSignal): Promise<ExtractedFields> {
  const images: string[] = [];
  if (doc.picked) images.push(...(await pdfImages(doc.picked.blob)));
  else for (const p of doc.pages.slice(0, EXTRACT_MAX_PAGES)) images.push(await toJpegBase64({ blob: p.blob, rotate: p.rotate }, EXTRACT_MAX_SIDE));
  const company = cachedCompany();
  const tags = tagsFor('hop_dong_va_hoa_don', cachedConfig()).map((t) => ({ id: t.id, label: t.label.vi }));
  return requestExtraction({ apiKey: getApiKey(), signal }, { images, flow, tags, company: { name: company?.name, taxCode: company?.taxCode } });
}
