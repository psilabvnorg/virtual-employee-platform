import { type DocMeta, DriveError, type UploadedDoc } from 'docvault-core';
import { ensureRoot, getDrive } from './drive';

// Đường dẫn thư mục → id, dùng lại trong phiên để không phải hỏi Drive mỗi lần.
const folderCache = new Map<string, string>();

/** Tải một PDF lên Drive theo quy tắc chung (thư mục năm/quý, tên file, chống trùng, appProperties). */
export async function uploadDocument(meta: DocMeta, pdf: Blob): Promise<UploadedDoc> {
  const root = await ensureRoot();
  const drive = getDrive();
  try {
    return await drive.uploadDoc({ rootId: root.id, meta, pdf, cache: folderCache, description: 'Doc Vault' });
  } catch (err) {
    // Thư mục trong bộ nhớ tạm có thể đã bị xoá trên Drive: xoá tạm rồi thử lại một lần.
    if (err instanceof DriveError && err.status === 404 && folderCache.size) {
      folderCache.clear();
      return drive.uploadDoc({ rootId: root.id, meta, pdf, cache: folderCache, description: 'Doc Vault' });
    }
    throw err;
  }
}

export function clearFolderCache() {
  folderCache.clear();
}
