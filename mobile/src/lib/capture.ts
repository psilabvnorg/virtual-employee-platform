// Lấy trang tài liệu từ camera, thư viện ảnh hoặc chọn file PDF có sẵn.
// Chụp: luôn là camera thường, người dùng bấm mới chụp. Bật "Tự cắt trang khi chụp" (mặc định) thì chụp xong hiện màn
// chỉnh khung giấy của app (lib/crop) rồi cắt nền, làm phẳng; tắt thì giữ nguyên cả ảnh.
// Không dùng máy quét của hệ điều hành (VisionKit / ML Kit): chúng tự chụp khi thấy giấy và app không tắt được.
import { Camera, MediaTypeSelection, type MediaResult } from '@capacitor/camera';
import { isPdfBytes, readExifDateFromBlob, toYmd } from 'docvault-core';
import { askCrop } from './crop';
import { type PageItem, type PickedPdf, makePage } from './draft';

const isCancel = (err: unknown) => /cancel/i.test(err instanceof Error ? err.message : String(err));

// Cài đặt "Tự cắt trang khi chụp" (Cài đặt → Chụp tài liệu). Mặc định BẬT; chỉ tắt khi người dùng tự tắt (giá trị 'off').
const AUTO_CROP_KEY = 'doc-vault-auto-crop';
export const autoCropEnabled = () => localStorage.getItem(AUTO_CROP_KEY) !== 'off';
export const setAutoCrop = (on: boolean) => localStorage.setItem(AUTO_CROP_KEY, on ? 'on' : 'off');

/** Nút "Chụp": đang bật tự cắt thì chụp + chỉnh khung giấy, được nhiều trang liên tiếp; tắt thì chụp một ảnh thường. */
export async function takePages(): Promise<PageItem[]> {
  if (autoCropEnabled()) return cropPages();
  const p = await takePage();
  return p ? [p] : [];
}

/** Chụp → chỉnh khung → "Chụp trang tiếp" thì lặp lại. Huỷ camera / bỏ ảnh: dừng, giữ các trang đã xong. */
async function cropPages(): Promise<PageItem[]> {
  const pages: PageItem[] = [];
  for (let n = 1; ; n++) {
    let shot: PageItem | null;
    try {
      shot = await takePage();
    } catch (err) {
      if (pages.length) return pages; // lỗi camera ở trang sau: không làm mất các trang trước
      throw err;
    }
    if (!shot) return pages;
    URL.revokeObjectURL(shot.url);
    const { blob, more } = await askCrop(shot.blob, n);
    if (blob) pages.push(makePage(blob, shot.date, 'camera'));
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
