// Nén ảnh / PDF trên máy. pdf.js (~1.8 MB) chỉ được tải khi nén PDF lần đầu.
import { type CompressOptions, type PdfJsLike, compressImage, compressPdf, isPdfBytes } from 'docvault-core';

let pdfjsPromise: Promise<PdfJsLike> | null = null;

export function loadPdfJs(): Promise<PdfJsLike> {
  pdfjsPromise ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib as unknown as PdfJsLike;
  });
  return pdfjsPromise;
}

export async function isPdfFile(file: Blob): Promise<boolean> {
  return isPdfBytes(new Uint8Array(await file.slice(0, 5).arrayBuffer()));
}

/** Nén một tệp (ảnh hoặc PDF) xuống ≤ target byte. */
export async function compressFile(file: Blob, target: number, opts: CompressOptions = {}) {
  if (await isPdfFile(file)) return { ...(await compressPdf(await loadPdfJs(), file, target, opts)), kind: 'pdf' as const };
  return { ...(await compressImage(file, target, opts)), kind: 'image' as const, pages: 1 };
}

/** Tên tệp sau khi nén: "abc.pdf" → "abc_nen.pdf", ảnh → ".jpg". */
export function compressedName(name: string, kind: 'pdf' | 'image', unchanged: boolean): string {
  if (unchanged) return name;
  const base = name.replace(/\.[^.]+$/, '') || 'tai_lieu';
  return `${base}_nen.${kind === 'pdf' ? 'pdf' : 'jpg'}`;
}

/** Chọn tệp bằng hộp chọn của hệ thống (WebView Capacitor hỗ trợ <input type=file>). */
export function pickFiles(accept = 'application/pdf,.pdf,image/*', multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    input.onchange = () => {
      resolve([...(input.files ?? [])]);
      input.remove();
    };
    // Huỷ chọn: một số WebView không báo sự kiện nào, nên chỉ dọn khi có 'cancel'.
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  });
}
