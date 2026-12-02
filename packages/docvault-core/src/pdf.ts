// Ghép ảnh thành PDF ngay trên máy (điện thoại / trình duyệt), không cần thư viện ngoài.
// - buildPdf(): phần ghi PDF thuần (chạy được cả trong Node, có unit test)
// - imageToJpeg() / imagesToPdf(): cần canvas + createImageBitmap (trình duyệt, WebView)
// - readExifDate(): đọc ngày chụp trong EXIF của ảnh JPEG

export type PdfQuality = 'sharp' | 'balanced' | 'light';
export type PdfPageSize = 'a4' | 'image';

export const PDF_QUALITY: Readonly<Record<PdfQuality, { maxDim: number; jpeg: number; label: { vi: string; en: string } }>> = {
  sharp: { maxDim: 2400, jpeg: 0.9, label: { vi: 'Rõ nét (tệp lớn hơn)', en: 'Sharp (larger file)' } },
  balanced: { maxDim: 1800, jpeg: 0.8, label: { vi: 'Cân bằng', en: 'Balanced' } },
  light: { maxDim: 1300, jpeg: 0.65, label: { vi: 'Nhẹ (tệp nhỏ)', en: 'Light (small file)' } },
};

/** Khổ A4 theo điểm (1/72 inch). */
export const A4: readonly [number, number] = [595.28, 841.89];

export interface JpegPage {
  /** Dữ liệu JPEG (baseline hoặc progressive), hệ màu RGB. */
  bytes: Uint8Array;
  width: number;
  height: number;
  /** Chỉ với pageSize 'image': số điểm ảnh trên mỗi inch (mặc định 150) → khổ trang = kích thước ảnh / dpi. */
  dpi?: number;
}

/**
 * Trình ghi PDF tối giản: mỗi ảnh là một trang, ảnh nhúng nguyên dạng JPEG (DCTDecode).
 * Đối tượng: 1 = Catalog, 2 = Pages, rồi mỗi trang 3 đối tượng (Page, nội dung, ảnh).
 */
export function buildPdf(pages: readonly JpegPage[], { pageSize = 'a4' }: { pageSize?: PdfPageSize } = {}): Uint8Array {
  if (!pages.length) throw new Error('PDF cần ít nhất một trang.');
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let offset = 0;
  const push = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    parts.push(bytes);
    offset += bytes.length;
  };
  const open = (n: number) => {
    offsets[n] = offset;
    push(`${n} 0 obj\n`);
  };
  const num = (v: number) => Number(v.toFixed(2));

  // Dòng thứ hai có byte > 127 để công cụ khác nhận đây là tệp nhị phân.
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const pageIds: number[] = [];
  pages.forEach((img, i) => {
    let pw: number, ph: number, dw: number, dh: number;
    if (pageSize === 'image') {
      // Trang vừa khít ảnh, mặc định coi ảnh là 150 dpi.
      const dpi = img.dpi ?? 150;
      pw = dw = (img.width * 72) / dpi;
      ph = dh = (img.height * 72) / dpi;
    } else {
      [pw, ph] = img.width > img.height ? [A4[1], A4[0]] : [A4[0], A4[1]];
      const margin = 14;
      const s = Math.min((pw - 2 * margin) / img.width, (ph - 2 * margin) / img.height);
      dw = img.width * s;
      dh = img.height * s;
    }
    const pageId = 3 + i * 3;
    pageIds.push(pageId);
    const content = `q ${num(dw)} 0 0 ${num(dh)} ${num((pw - dw) / 2)} ${num((ph - dh) / 2)} cm /Im0 Do Q`;
    open(pageId);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pw)} ${num(ph)}] /Resources << /XObject << /Im0 ${pageId + 2} 0 R >> >> /Contents ${pageId + 1} 0 R >>\nendobj\n`);
    open(pageId + 1);
    push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
    open(pageId + 2);
    push(`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`);
    push(img.bytes);
    push('\nendstream\nendobj\n');
  });
  open(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  open(2);
  push(`<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>\nendobj\n`);

  const count = 3 + pages.length * 3; // số đối tượng, kể cả đối tượng 0
  const xrefAt = offset;
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let n = 1; n < count; n++) xref += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  push(`${xref}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`);

  const out = new Uint8Array(offset);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Tệp có phải PDF không (kiểm tra 5 byte đầu "%PDF-"). */
export function isPdfBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

/** Đếm số trang của một PDF (ước lượng theo số đối tượng /Type /Page). */
export function countPdfPages(bytes: Uint8Array): number {
  const text = new TextDecoder('latin1').decode(bytes);
  const m = text.match(/\/Type\s*\/Page(?!s)/g);
  return m ? m.length : 0;
}

// ---------- phần dùng canvas (trình duyệt / WebView) ----------

export interface PageSource {
  /** Ảnh gốc (JPEG/PNG/WebP…). */
  blob: Blob;
  /** Góc xoay thêm, bội số của 90. */
  rotate?: number;
  /** Tên để báo lỗi. */
  name?: string;
}

/** Giải mã ảnh (theo đúng chiều EXIF), xoay, thu nhỏ và nén lại thành JPEG. */
export async function imageToJpeg(
  source: PageSource,
  { maxDim, jpeg }: { maxDim: number; jpeg: number } = PDF_QUALITY.balanced,
): Promise<JpegPage> {
  const rotate = (((source.rotate ?? 0) % 360) + 360) % 360;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source.blob, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`Không đọc được ảnh${source.name ? ` "${source.name}"` : ''}. Định dạng không được hỗ trợ (ví dụ HEIC), hãy đổi sang JPG/PNG.`);
  }
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const swap = rotate % 180 !== 0;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D không khả dụng.');
  ctx.fillStyle = '#fff'; // ảnh PNG nền trong suốt thành nền trắng
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.drawImage(bitmap, -w / 2, -h / 2, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', jpeg));
  canvas.width = canvas.height = 0; // giải phóng bộ nhớ sớm trên iOS
  if (!blob) throw new Error(`Không xử lý được ảnh${source.name ? ` "${source.name}"` : ''}.`);
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: swap ? h : w, height: swap ? w : h };
}

export interface ImagesToPdfOptions {
  pageSize?: PdfPageSize;
  quality?: PdfQuality;
  onProgress?: (done: number, total: number) => void;
}

/** Nhiều ảnh → một Blob PDF (mỗi ảnh một trang, theo đúng thứ tự). */
export async function imagesToPdf(sources: readonly PageSource[], opts: ImagesToPdfOptions = {}): Promise<Blob> {
  const q = PDF_QUALITY[opts.quality ?? 'balanced'];
  const pages: JpegPage[] = [];
  for (let i = 0; i < sources.length; i++) {
    opts.onProgress?.(i + 1, sources.length);
    pages.push(await imageToJpeg(sources[i], q));
  }
  const bytes = buildPdf(pages, { pageSize: opts.pageSize ?? 'a4' });
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

// ---------- EXIF ----------

/**
 * Đọc ngày chụp từ EXIF của ảnh JPEG: DateTimeOriginal → DateTimeDigitized → DateTime.
 * Trả về "yyyymmdd" hoặc null nếu không có.
 */
export function readExifDate(input: ArrayBuffer | Uint8Array): string | null {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null; // không phải JPEG
  let pos = 2;
  while (pos + 4 <= view.byteLength) {
    if (view.getUint8(pos) !== 0xff) return null;
    const marker = view.getUint8(pos + 1);
    if (marker === 0xda || marker === 0xd9) return null; // bắt đầu dữ liệu ảnh: không còn EXIF
    const size = view.getUint16(pos + 2);
    if (marker === 0xe1 && pos + 10 <= view.byteLength && view.getUint32(pos + 4) === 0x45786966 /* "Exif" */) {
      return parseTiffDate(view, pos + 10, Math.min(view.byteLength, pos + 2 + size));
    }
    pos += 2 + size;
  }
  return null;
}

function parseTiffDate(view: DataView, tiff: number, end: number): string | null {
  if (tiff + 8 > end) return null;
  const order = view.getUint16(tiff);
  const little = order === 0x4949;
  if (!little && order !== 0x4d4d) return null;
  const u16 = (p: number) => view.getUint16(p, little);
  const u32 = (p: number) => view.getUint32(p, little);
  const readAscii = (entry: number): string | null => {
    const count = u32(entry + 4);
    const at = count > 4 ? tiff + u32(entry + 8) : entry + 8;
    if (at + count > end) return null;
    let s = '';
    for (let i = 0; i < count; i++) {
      const c = view.getUint8(at + i);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const scan = (ifd: number, wanted: number[]): Map<number, number> => {
    const found = new Map<number, number>();
    if (ifd + 2 > end) return found;
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const entry = ifd + 2 + i * 12;
      if (entry + 12 > end) break;
      const tag = u16(entry);
      if (wanted.includes(tag)) found.set(tag, entry);
    }
    return found;
  };
  const ifd0 = tiff + u32(tiff + 4);
  const top = scan(ifd0, [0x0132, 0x8769]);
  const candidates: string[] = [];
  const exifPtr = top.get(0x8769);
  if (exifPtr !== undefined) {
    const sub = scan(tiff + u32(exifPtr + 8), [0x9003, 0x9004]);
    for (const tag of [0x9003, 0x9004]) {
      const e = sub.get(tag);
      const v = e !== undefined ? readAscii(e) : null;
      if (v) candidates.push(v);
    }
  }
  const dt = top.get(0x0132);
  const v = dt !== undefined ? readAscii(dt) : null;
  if (v) candidates.push(v);
  for (const c of candidates) {
    const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(c);
    if (m && m[1] !== '0000') return `${m[1]}${m[2]}${m[3]}`;
  }
  return null;
}

/** Đọc ngày chụp từ một Blob ảnh (chỉ đọc 128 KB đầu). */
export async function readExifDateFromBlob(blob: Blob): Promise<string | null> {
  try {
    return readExifDate(new Uint8Array(await blob.slice(0, 128 * 1024).arrayBuffer()));
  } catch {
    return null;
  }
}
