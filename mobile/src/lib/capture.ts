// Lấy trang tài liệu từ camera, thư viện ảnh hoặc chọn file PDF có sẵn.
// Chụp: máy quét tài liệu của hệ điều hành (iOS: VisionKit, Android: ML Kit Document Scanner — qua
// @capgo/capacitor-document-scanner) tự nhận khung giấy, cắt bỏ nền, làm phẳng trang chụp nghiêng, chụp nhiều trang.
// Máy không có máy quét (web / PWA, Android không có Google Play services…) → chụp ảnh thường như trước.
import { Camera, MediaTypeSelection, type MediaResult } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { DocumentScanner, ResponseType, ScannerMode } from '@capgo/capacitor-document-scanner';
import { isPdfBytes, readExifDateFromBlob, toYmd } from 'docvault-core';
import { type PageItem, type PickedPdf, makePage } from './draft';

const isCancel = (err: unknown) => /cancel/i.test(err instanceof Error ? err.message : String(err));

/** Lần trước máy quét báo không dùng được trên máy này → khỏi thử lại trong phiên. */
let scannerBroken = false;
/** Máy quét có trên thiết bị này không (app native; web / PWA thì không). */
export const scannerSupported = () => Capacitor.isNativePlatform() && !scannerBroken;

// Cài đặt "Tự cắt trang khi chụp" (Cài đặt → Chụp tài liệu). Mặc định BẬT; tắt thì nút Chụp mở camera thường
// (giữ nguyên cả ảnh, không cắt nền).
const AUTO_CROP_KEY = 'doc-vault-auto-crop';
// Mặc định TẮT: chỉ bật khi người dùng tự bật trong Cài đặt (giá trị 'on').
export const autoCropEnabled = () => localStorage.getItem(AUTO_CROP_KEY) === 'on';
export const setAutoCrop = (on: boolean) => localStorage.setItem(AUTO_CROP_KEY, on ? 'on' : 'off');

export const scannerAvailable = () => scannerSupported() && autoCropEnabled();

/**
 * Quét tài liệu: trả về các trang đã cắt nền / làm phẳng ([] nếu người dùng huỷ),
 * hoặc null nếu máy quét không dùng được (gọi chụp thường thay thế).
 */
async function scanPages(): Promise<PageItem[] | null> {
  if (!scannerAvailable()) return null;
  try {
    const { scannedImages, status } = await DocumentScanner.scanDocument({
      croppedImageQuality: 90,
      letUserAdjustCrop: true,
      maxNumDocuments: 24,
      responseType: ResponseType.ImageFilePath,
      scannerMode: ScannerMode.Full, // Android: thêm lọc ảnh + ML xoá vết bẩn, ngón tay; iOS bỏ qua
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
    console.warn('[scanner] không dùng được, chuyển sang chụp thường:', err);
    scannerBroken = true;
    return null;
  }
}

/** Nút "Chụp": máy quét tài liệu (nhiều trang, tự cắt nền) nếu đang bật; tắt / không có thì chụp một ảnh thường. */
export async function takePages(): Promise<PageItem[]> {
  const scanned = await scanPages();
  if (scanned) return scanned;
  const p = await takePage();
  return p ? [p] : [];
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
