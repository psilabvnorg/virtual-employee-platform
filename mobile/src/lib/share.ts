// Chia sẻ / lưu tệp: điện thoại mở bảng chia sẻ của hệ điều hành (Lưu vào Tệp, Zalo, email…);
// trình duyệt thì chia sẻ nếu được, không thì tải về.
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export interface ShareItem {
  blob: Blob;
  name: string;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

const isUnimplemented = (err: unknown) => /not implemented|unimplemented/i.test(err instanceof Error ? err.message : String(err));

/** Khoá i18n của thông báo "đã lưu ở đâu" sau saveFiles, theo nền tảng. */
export function savedNoticeKey(): 'saved_to_files' | 'saved_to_documents' | 'saved_downloaded' {
  const p = Capacitor.getPlatform();
  return p === 'ios' ? 'saved_to_files' : p === 'android' ? 'saved_to_documents' : 'saved_downloaded';
}

const toFiles = (items: ShareItem[]) => items.map((it) => new File([it.blob], it.name, { type: it.blob.type || 'application/octet-stream' }));

/**
 * Lưu thẳng vào máy, không qua bảng chia sẻ.
 * iOS: thư mục Documents của app, hiện trong ứng dụng Tệp › Trên iPhone › Doc Vault PsiLab
 * (cần UIFileSharingEnabled + LSSupportsOpeningDocumentsInPlace trong Info.plist).
 * Android: thư mục Documents công khai. Trình duyệt: tải về.
 */
export async function saveFiles(items: ShareItem[]): Promise<void> {
  if (!items.length) return;
  if (Capacitor.isNativePlatform()) {
    for (const it of items) {
      await Filesystem.writeFile({ path: it.name, data: await blobToBase64(it.blob), directory: Directory.Documents, recursive: true });
    }
    return;
  }
  for (const file of toFiles(items)) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
}

/**
 * Mở bảng chia sẻ của hệ điều hành (Lưu vào Tệp, Zalo, email…).
 * 'shared': đã mở bảng chia sẻ. 'saved': máy không có bảng chia sẻ (bản cài thiếu plugin Share,
 * trình duyệt không hỗ trợ Web Share) → đã lưu vào máy bằng saveFiles.
 */
export async function shareFiles(items: ShareItem[]): Promise<'shared' | 'saved'> {
  if (!items.length) return 'shared';
  const title = items.length === 1 ? items[0].name : `${items.length} files`;
  const files = toFiles(items);
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Share')) {
    try {
      const uris: string[] = [];
      for (const it of items) {
        const { uri } = await Filesystem.writeFile({ path: it.name, data: await blobToBase64(it.blob), directory: Directory.Cache });
        uris.push(uri);
      }
      await Share.share({ title, files: uris, dialogTitle: title });
      return 'shared';
    } catch (err) {
      if (!isUnimplemented(err)) throw err;
    }
  }
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
    }
  }
  await saveFiles(items);
  return 'saved';
}
