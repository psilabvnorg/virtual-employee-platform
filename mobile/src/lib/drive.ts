// Phiên Google Drive của app: access token (tự làm mới) + thư mục gốc Doc Vault.
// Toàn bộ thao tác Drive đi thẳng từ điện thoại lên Google (không qua backend), dùng docvault-core.
import { DEFAULT_ROOT_NAME, DriveClient, createDrive, type DriveFile } from 'docvault-core';
import { SessionExpiredError, clearUser, getStoredUser, refreshAccessToken, storeUser } from '../hooks/useGoogleAuth';

export { SessionExpiredError };

const ROOT_KEY = 'doc-vault-root';
const LEGACY_FOLDER_KEY = 'doc-vault-root-folder';

export interface RootFolder {
  id: string;
  name: string;
  url?: string;
}

export class NotSignedInError extends Error {
  constructor() {
    super('not_signed_in');
    this.name = 'NotSignedInError';
  }
}

let refreshing: Promise<string> | null = null;

async function refresh(): Promise<string> {
  const user = getStoredUser();
  if (!user?.refreshToken) throw new NotSignedInError();
  // Gộp các yêu cầu làm mới chạy song song thành một.
  refreshing ??= refreshAccessToken(user.refreshToken)
    .then(({ accessToken, expiresAt }) => {
      storeUser({ ...user, accessToken, expiresAt });
      return accessToken;
    })
    .catch((err) => {
      // Phiên Google đã chết: xoá để app chuyển sang trạng thái chưa đăng nhập (tài liệu vào hàng đợi offline,
      // màn hình nhắc đăng nhập lại) thay vì lần nào cũng thử làm mới rồi báo lỗi thô.
      if (err instanceof SessionExpiredError) clearUser();
      throw err;
    })
    .finally(() => (refreshing = null));
  return refreshing;
}

export async function getAccessToken(): Promise<string> {
  const user = getStoredUser();
  if (!user?.accessToken) throw new NotSignedInError();
  // Làm mới khi còn dưới 5 phút
  if (user.refreshToken && user.expiresAt && Date.now() > user.expiresAt - 5 * 60 * 1000) return refresh();
  return user.accessToken;
}

let client: DriveClient | null = null;
export function getDrive(): DriveClient {
  client ??= createDrive({ getToken: getAccessToken, refreshToken: refresh });
  return client;
}

export function getStoredRoot(): RootFolder | null {
  try {
    const raw = localStorage.getItem(ROOT_KEY);
    return raw ? (JSON.parse(raw) as RootFolder) : null;
  } catch {
    return null;
  }
}

export function storeRoot(root: RootFolder | null): void {
  if (root) localStorage.setItem(ROOT_KEY, JSON.stringify(root));
  else localStorage.removeItem(ROOT_KEY);
  // Bản 1.0 lưu thư mục chọn bằng FolderPicker (scope drive). Với drive.file app không ghi được vào
  // thư mục đó nữa nên bỏ hẳn.
  localStorage.removeItem(LEGACY_FOLDER_KEY);
}

const toRoot = (f: DriveFile): RootFolder => ({ id: f.id, name: f.name, url: f.webViewLink || `https://drive.google.com/drive/folders/${f.id}` });

/** Thư mục gốc Doc Vault đã có trên Drive (do app tạo, kể cả từ máy khác / từ web). */
export async function findExistingRoot(): Promise<RootFolder | null> {
  // chỉ thư mục của mình; thư mục công ty được chia sẻ phải chọn ở Cài đặt → Sổ công ty (lib/team.ts)
  const [found] = (await getDrive().findRoots()).filter((f) => (f as { ownedByMe?: boolean }).ownedByMe !== false);
  return found ? toRoot(found) : null;
}

export async function createRoot(name: string = DEFAULT_ROOT_NAME): Promise<RootFolder> {
  const root = toRoot(await getDrive().createRoot(name));
  storeRoot(root);
  return root;
}

/**
 * Thư mục gốc để tải lên: dùng thư mục đã lưu nếu còn, không thì tìm thư mục do app tạo,
 * không có nữa thì tạo mới tên PSI_DOCS.
 */
export async function ensureRoot(): Promise<RootFolder> {
  const drive = getDrive();
  const saved = getStoredRoot();
  if (saved && (await drive.alive(saved.id))) return saved;
  const root = (await findExistingRoot()) ?? toRoot(await drive.createRoot(DEFAULT_ROOT_NAME));
  storeRoot(root);
  return root;
}

export function isSignedIn(): boolean {
  return Boolean(getStoredUser()?.accessToken);
}
