// Lấy trang tài liệu từ camera, thư viện ảnh hoặc chọn file PDF có sẵn.
// Chụp khi bật "Tự cắt trang khi chụp" (mặc định):
//   - iOS: máy quét tài liệu của Apple (VisionKit, qua @capgo/capacitor-document-scanner). Nó tự chụp khi thấy giấy và
//     app không tắt được bằng API công khai; camera trong app (dưới đây) thì không mở được trên iPhone thật (2026-12-21).
//   - Android / web: camera trong app có khung bám theo tờ giấy, bấm mới chụp (components/LiveCamera) → chỉnh 4 góc
//     (components/CropEditor) → cắt nền, làm phẳng.
// Tắt: camera của hệ điều hành, giữ nguyên cả ảnh.
import { Camera, MediaTypeSelection, type MediaResult } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { DocumentScanner, ResponseType } from '@capgo/capacitor-document-scanner';
import { isPdfBytes, readExifDateFromBlob, toYmd } from 'docvault-core';
import { type ShotResult, askCrop, askShot } from './crop';
import { type PageItem, type PickedPdf, makePage } from './draft';

const isCancel = (err: unknown) => /cancel/i.test(err instanceof Error ? err.message : String(err));

// Cài đặt "Tự cắt trang khi chụp" (Cài đặt → Chụp tài liệu). Mặc định BẬT; chỉ tắt khi người dùng tự tắt (giá trị 'off').
const AUTO_CROP_KEY = 'doc-vault-auto-crop';
export const autoCropEnabled = () => localStorage.getItem(AUTO_CROP_KEY) !== 'off';
export const setAutoCrop = (on: boolean) => localStorage.setItem(AUTO_CROP_KEY, on ? 'on' : 'off');

/** Nút "Chụp": đang bật tự cắt thì chụp + chỉnh khung giấy, được nhiều trang liên tiếp; tắt thì chụp một ảnh thường. */
export async function takePages(): Promise<PageItem[]> {
  if (autoCropEnabled()) return (await scanPages()) ?? cropPages();
  const p = await takePage();
  return p ? [p] : [];
}

/** iOS: quét bằng máy quét của Apple ([] nếu người dùng huỷ); null = không phải iOS hoặc máy quét không dùng được. */
async function scanPages(): Promise<PageItem[] | null> {
  if (Capacitor.getPlatform() !== 'ios') return null;
  try {
    const { scannedImages, status } = await DocumentScanner.scanDocument({
      croppedImageQuality: 90,
      letUserAdjustCrop: true,
      maxNumDocuments: 24,
      responseType: ResponseType.ImageFilePath,
    });
    if (status === 'cancel' || !scannedImages?.length) return [];
    const today = toYmd(new Date());
    const pages: PageItem[] = [];
    for (const path of scannedImages) {
      const blob = await (await fetch(Capacitor.convertFileSrc(path))).blob();
      if (blob.size) pages.push(makePage(blob, today, 'camera'));
    }
    return pages;
  } catch (err) {
    if (isCancel(err)) return [];
    console.warn('[scanner] máy quét của Apple lỗi, dùng camera trong app:', err);
    return null;
  }
}

/** Chụp → chỉnh khung → "Chụp trang tiếp" thì lặp lại. Huỷ camera / bỏ ảnh: dừng, giữ các trang đã xong. */
async function cropPages(): Promise<PageItem[]> {
  const pages: PageItem[] = [];
  for (let n = 1; ; n++) {
    let shot: ShotResult = await askShot();
    if (shot === 'unavailable') {
      try {
        const p = await takePage(); // camera trong app không mở được: chụp bằng camera hệ điều hành rồi vẫn chỉnh khung
        if (p) URL.revokeObjectURL(p.url);
        shot = p && { photo: p.blob, quad: null };
      } catch (err) {
        if (pages.length) return pages; // lỗi camera ở trang sau: không làm mất các trang trước
        throw err;
      }
    }
    if (!shot) return pages;
    const { blob, more } = await askCrop({ photo: shot.photo, hint: shot.quad, index: n });
    if (blob) pages.push(makePage(blob, toYmd(new Date()), 'camera'));
    if (!more) return pages;
  }
}

async function blobOf(result: MediaResult): Promise<Blob | null> {
  if (!result.webPath) return null;
  const blob = await (await fetch(result.webPath)).blob();
  return blob.size ? blob : null;
}

/** Chụp một trang. Ngày gợi ý = ngày chụp. Trả về null nếu người dùng huỷ. */
export async function takePage(): Promise<PageItem | null> {
  try {
    const result = await Camera.takePhoto({ quality: 85, correctOrientation: true, webUseInput: true });
    const blob = await blobOf(result);
    return blob ? makePage(blob, toYmd(new Date()), 'camera') : null;
  } catch (err) {
    if (isCancel(err)) return null;
    throw err;
  }
}

/** Chọn nhiều ảnh từ thư viện. Ngày gợi ý = ngày chụp trong EXIF (hoặc ngày tạo ảnh), không có thì hôm nay. */
export async function pickFromGallery(): Promise<PageItem[]> {
  let results: MediaResult[];
  try {
    ({ results } = await Camera.chooseFromGallery({
      mediaType: MediaTypeSelection.Photo,
      allowMultipleSelection: true,
      includeMetadata: true,
      quality: 85,
    }));
  } catch (err) {
    if (isCancel(err)) return [];
    throw err;
  }
  const pages: PageItem[] = [];
  for (const r of results) {
    const blob = await blobOf(r);
    if (!blob) continue;
    let date = await readExifDateFromBlob(blob);
    if (!date && r.metadata?.creationDate) {
      try {
        date = toYmd(new Date(r.metadata.creationDate));
      } catch {
        date = null;
      }
    }
    pages.push(makePage(blob, date ?? toYmd(new Date()), date ? 'exif' : 'upload'));
  }
  return pages;
}

/** Chọn một file PDF có sẵn (Files trên iOS, trình chọn tệp trên Android). */
export function pickPdf(): Promise<PickedPdf | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.style.display = 'none';
    let settled = false;
    const done = (v: PickedPdf | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(v);
    };
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return done(null);
      const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
      if (!isPdfBytes(head)) {
        settled = true;
        input.remove();
        reject(new Error('not_pdf'));
        return;
      }
      done({ blob: file, name: file.name });
    };
    // WebView mới phát sự kiện "cancel" khi người dùng đóng hộp chọn tệp mà không chọn gì.
    input.addEventListener('cancel', () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}
