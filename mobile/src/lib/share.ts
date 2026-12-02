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

export async function shareFiles(items: ShareItem[]): Promise<void> {
  if (!items.length) return;
  const title = items.length === 1 ? items[0].name : `${items.length} files`;
  if (Capacitor.isNativePlatform()) {
    const uris: string[] = [];
    for (const it of items) {
      const { uri } = await Filesystem.writeFile({ path: it.name, data: await blobToBase64(it.blob), directory: Directory.Cache });
      uris.push(uri);
    }
    await Share.share({ title, files: uris, dialogTitle: title });
    return;
  }
  const files = items.map((it) => new File([it.blob], it.name, { type: it.blob.type || 'application/octet-stream' }));
  if (navigator.canShare?.({ files })) {
    await navigator.share({ files, title });
    return;
  }
  for (const file of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
}
