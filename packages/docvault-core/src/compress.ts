// Nén ảnh / PDF xuống dưới một dung lượng mục tiêu (ví dụ 10 MB → dưới 2 MB), ngay trên máy (canvas).
//  - Ảnh: thu nhỏ + nén lại JPEG, chọn mức rõ nét cao nhất mà vẫn ≤ mục tiêu.
//  - PDF: pdf.js vẽ từng trang ra ảnh rồi ghép lại (buildPdf). Hợp với bản scan / ảnh chụp;
//    chữ trong PDF thành ảnh (không chọn / tìm được chữ nữa).
// pdf.js do bên gọi nạp (mobile: import từ npm, web: file vendor) rồi truyền vào, để gói này không phụ thuộc pdf.js.
import { type JpegPage, buildPdf, isPdfBytes } from './pdf.ts';

/** Các mức nén, từ rõ nét nhất tới nhẹ nhất: tỉ lệ kích thước (so với bản gốc) và chất lượng JPEG. */
export const COMPRESS_LADDER: ReadonlyArray<readonly [scale: number, jpeg: number]> = [
  [1, 0.85],
  [1, 0.75],
  [0.9, 0.68],
  [0.8, 0.62],
  [0.7, 0.58],
  [0.6, 0.54],
  [0.5, 0.5],
  [0.42, 0.46],
  [0.35, 0.42],
  [0.28, 0.38],
  [0.22, 0.34],
];

/** Mục tiêu gợi sẵn (byte). */
export const COMPRESS_TARGETS = [500 * 1024, 1024 * 1024, 2 * 1024 * 1024, 5 * 1024 * 1024] as const;

/** Cạnh dài tối đa khi giải mã ảnh / vẽ trang PDF (mức 1 của bậc nén). */
const MAX_IMAGE_DIM = 3000;
const PDF_RENDER_DIM = 2200;

export interface CompressResult {
  blob: Blob;
  /** Dung lượng gốc. */
  before: number;
  after: number;
  /** false: đã nén hết mức mà vẫn lớn hơn mục tiêu. */
  reached: boolean;
  /** true: tệp gốc đã nhỏ hơn mục tiêu, giữ nguyên. */
  unchanged: boolean;
  /** Mức đã dùng (chỉ số trong COMPRESS_LADDER), -1 nếu giữ nguyên. */
  level: number;
}

export interface CompressOptions {
  onProgress?: (msg: { phase: 'read' | 'compress'; done: number; total: number }) => void;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Kết quả nhẹ nhất mà vẫn ≤ mục tiêu: tìm nhị phân trên COMPRESS_LADDER (dung lượng giảm dần theo bậc). */
async function searchLadder<T extends { size: number }>(target: number, encode: (level: number) => Promise<T>): Promise<{ best: T; level: number; reached: boolean }> {
  let lo = 0;
  let hi = COMPRESS_LADDER.length - 1;
  let best: T | null = null;
  let bestLevel = -1;
  const cache = new Map<number, T>();
  const at = async (i: number) => {
    if (!cache.has(i)) cache.set(i, await encode(i));
    return cache.get(i)!;
  };
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = await at(mid);
    if (r.size <= target) {
      best = r;
      bestLevel = mid;
      hi = mid - 1; // còn vừa → thử mức rõ hơn
    } else lo = mid + 1;
  }
  if (best) return { best, level: bestLevel, reached: true };
  const last = COMPRESS_LADDER.length - 1;
  return { best: await at(last), level: last, reached: false };
}

async function decode(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Không đọc được ảnh. Định dạng không được hỗ trợ (ví dụ HEIC), hãy đổi sang JPG/PNG.');
  }
}

/** Vẽ bitmap theo tỉ lệ rồi nén JPEG. */
async function encodeBitmap(bitmap: ImageBitmap, maxDim: number, scale: number, jpeg: number): Promise<{ blob: Blob; width: number; height: number }> {
  const s = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height)) * scale;
  const w = Math.max(1, Math.round(bitmap.width * s));
  const h = Math.max(1, Math.round(bitmap.height * s));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D không khả dụng.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', jpeg));
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error('Không nén được ảnh.');
  return { blob, width: w, height: h };
}

/** Nén một ảnh xuống ≤ target byte. Kết quả là JPEG (ảnh PNG trong suốt thành nền trắng). */
export async function compressImage(file: Blob, target: number, opts: CompressOptions = {}): Promise<CompressResult> {
  const before = file.size;
  if (before <= target && file.type === 'image/jpeg') return { blob: file, before, after: before, reached: true, unchanged: true, level: -1 };
  opts.onProgress?.({ phase: 'compress', done: 0, total: 1 });
  const bitmap = await decode(file);
  try {
    const { best, level, reached } = await searchLadder(target, async (i) => {
      const [scale, jpeg] = COMPRESS_LADDER[i];
      const r = await encodeBitmap(bitmap, MAX_IMAGE_DIM, scale, jpeg);
      return { blob: r.blob, size: r.blob.size };
    });
    opts.onProgress?.({ phase: 'compress', done: 1, total: 1 });
    // Ảnh gốc đã nhỏ hơn bản nén (hiếm): giữ ảnh gốc.
    if (before <= best.size && before <= target) return { blob: file, before, after: before, reached: true, unchanged: true, level: -1 };
    return { blob: best.blob, before, after: best.size, reached, unchanged: false, level };
  } finally {
    bitmap.close();
  }
}

/** Phần pdf.js cần dùng (tương thích pdfjs-dist 4.x). */
export interface PdfJsLike {
  getDocument(src: { data: Uint8Array; isEvalSupported?: boolean; useSystemFonts?: boolean }): { promise: Promise<PdfDocLike> };
}
interface PdfDocLike {
  numPages: number;
  getPage(n: number): Promise<{
    getViewport(o: { scale: number }): { width: number; height: number };
    render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown; background?: string }): { promise: Promise<void> };
    cleanup(): void;
  }>;
  destroy(): Promise<void>;
}

/** Vẽ từng trang PDF thành JPEG chất lượng cao (cạnh dài ≈ PDF_RENDER_DIM). Giữ JPEG thay vì canvas để đỡ tốn RAM trên điện thoại. */
export async function renderPdfPages(pdfjs: PdfJsLike, bytes: Uint8Array, opts: CompressOptions = {}): Promise<{ blob: Blob; dpi: number }[]> {
  const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true }).promise;
  try {
    const out: { blob: Blob; dpi: number }[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      opts.onProgress?.({ phase: 'read', done: n, total: doc.numPages });
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const zoom = PDF_RENDER_DIM / Math.max(base.width, base.height); // điểm ảnh trên mỗi point (1/72 inch)
      const viewport = page.getViewport({ scale: zoom });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D không khả dụng.');
      await page.render({ canvasContext: ctx, viewport, background: '#ffffff' }).promise;
      page.cleanup();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      canvas.width = canvas.height = 0;
      if (!blob) throw new Error(`Không đọc được trang ${n}.`);
      out.push({ blob, dpi: 72 * zoom });
    }
    return out;
  } finally {
    await doc.destroy();
  }
}

/**
 * Nén một PDF xuống ≤ target byte: vẽ lại từng trang thành ảnh JPEG cùng một mức nén, ghép thành PDF mới
 * (khổ trang theo ảnh, giữ tỉ lệ trang gốc). PDF gốc đã nhỏ hơn mục tiêu thì giữ nguyên.
 */
export async function compressPdf(pdfjs: PdfJsLike, file: Blob, target: number, opts: CompressOptions = {}): Promise<CompressResult & { pages: number }> {
  const before = file.size;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdfBytes(bytes)) throw new Error('Tệp không phải PDF.');
  const rendered = await renderPdfPages(pdfjs, bytes, opts);
  if (before <= target) return { blob: file, before, after: before, reached: true, unchanged: true, level: -1, pages: rendered.length };
  let pass = 0;
  const { best, level, reached } = await searchLadder(target, async (i) => {
    const [scale, jpeg] = COMPRESS_LADDER[i];
    pass++;
    const pages: JpegPage[] = [];
    for (let k = 0; k < rendered.length; k++) {
      opts.onProgress?.({ phase: 'compress', done: Math.min(pass, 4), total: 4 });
      const bitmap = await decode(rendered[k].blob);
      try {
        const r = await encodeBitmap(bitmap, PDF_RENDER_DIM, scale, jpeg);
        // dpi giảm theo tỉ lệ thu nhỏ → khổ giấy giữ đúng như trang gốc.
        pages.push({ bytes: new Uint8Array(await r.blob.arrayBuffer()), width: r.width, height: r.height, dpi: (rendered[k].dpi * r.width) / bitmap.width });
      } finally {
        bitmap.close();
      }
    }
    const pdf = buildPdf(pages, { pageSize: 'image' });
    return { blob: new Blob([pdf as BlobPart], { type: 'application/pdf' }), size: pdf.length };
  });
  if (best.size >= before) return { blob: file, before, after: before, reached: before <= target, unchanged: true, level: -1, pages: rendered.length };
  return { blob: best.blob, before, after: best.size, reached, unchanged: false, level, pages: rendered.length };
}
