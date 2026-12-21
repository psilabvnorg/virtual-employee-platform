// Nhận dạng chữ (OCR) → văn bản thuần.
//   - App iOS / Android: engine có sẵn của máy qua plugin nội bộ `capacitor-native-ocr` (Apple Vision / Google ML Kit):
//     nhanh, chạy offline, đọc được tiếng Việt có dấu.
//   - Trình duyệt (chạy thử `npm run dev`): tesseract.js (tải mô hình từ mạng, chậm hơn).
// Ảnh được xoay theo góc người dùng đã chọn và thu nhỏ (cạnh dài ≤ 3000 px) trước khi gửi sang phần native.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { loadPdfJs } from './compress';

interface NativeOcrPlugin {
  recognize(o: { image: string; languages?: string[] }): Promise<{ text: string; engine: string; languages?: string[] }>;
  /** iOS: 4 góc tờ giấy, toạ độ 0..1 gốc trên trái; corners rỗng = không thấy giấy. */
  detectDocument(o: { image: string }): Promise<{ corners: [number, number][]; confidence?: number }>;
}

export const NativeOcr = registerPlugin<NativeOcrPlugin>('NativeOcr');

export const nativeOcrAvailable = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeOcr');

export interface OcrImage {
  blob: Blob;
  /** Góc xoay người dùng chọn (độ, bội số 90) */
  rotate?: number;
}

export interface OcrProgress {
  /** Trang đang đọc (1…total) */
  page: number;
  total: number;
}

const MAX_SIDE = 3000;

/** Ảnh → JPEG base64 đã xoay đúng chiều và thu nhỏ. */
export async function toJpegBase64(img: OcrImage, maxSide = MAX_SIDE): Promise<string> {
  const bmp = await createImageBitmap(img.blob); // trình duyệt / WebView tự xoay theo EXIF
  const rot = (((img.rotate ?? 0) % 360) + 360) % 360;
  const swap = rot === 90 || rot === 270;
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  bmp.close();
  const url = canvas.toDataURL('image/jpeg', 0.9);
  canvas.width = canvas.height = 0;
  return url.slice(url.indexOf(',') + 1);
}

type Tess = { recognize(img: Blob | string): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> };
let tess: Promise<Tess> | null = null;
function tesseract(): Promise<Tess> {
  tess ??= import('tesseract.js').then(({ createWorker }) => createWorker(['vie', 'eng']) as unknown as Promise<Tess>);
  return tess;
}

/** Một ảnh → văn bản. */
export async function ocrImage(img: OcrImage): Promise<string> {
  const b64 = await toJpegBase64(img);
  if (nativeOcrAvailable()) {
    const r = await NativeOcr.recognize({ image: b64, languages: ['vi-VN', 'en-US'] });
    return tidy(r.text);
  }
  const w = await tesseract();
  return tidy((await w.recognize(`data:image/jpeg;base64,${b64}`)).data.text);
}

/** Nhiều ảnh (các trang) → một văn bản, các trang cách nhau bởi dòng "— Trang n —". */
export async function ocrImages(images: OcrImage[], onProgress?: (p: OcrProgress) => void): Promise<string> {
  const out: string[] = [];
  for (let i = 0; i < images.length; i++) {
    onProgress?.({ page: i + 1, total: images.length });
    out.push(await ocrImage(images[i]));
  }
  return joinPages(out);
}

/** PDF (vd. bản scan) → vẽ từng trang thành ảnh rồi nhận dạng. Tối đa `maxPages` trang. */
export async function ocrPdf(pdf: Blob, onProgress?: (p: OcrProgress) => void, maxPages = 30): Promise<string> {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()), isEvalSupported: false, useSystemFonts: true }).promise;
  const out: string[] = [];
  try {
    const total = Math.min(doc.numPages, maxPages);
    for (let n = 1; n <= total; n++) {
      onProgress?.({ page: n, total });
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(2400 / Math.max(base.width, base.height), 4) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D unavailable');
      await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
      page.cleanup();
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
      canvas.width = canvas.height = 0;
      out.push(blob ? await ocrImage({ blob }) : '');
    }
  } finally {
    await doc.destroy();
  }
  return joinPages(out);
}

function joinPages(pages: string[]): string {
  if (pages.length <= 1) return pages[0] ?? '';
  return pages.map((t, i) => `— Trang ${i + 1} —\n${t}`).join('\n\n');
}

/** Bỏ khoảng trắng thừa cuối dòng và dòng trống liên tiếp. */
function tidy(text: string): string {
  return (text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
