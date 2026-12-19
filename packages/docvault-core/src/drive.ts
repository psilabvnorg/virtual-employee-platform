// Google Drive API v3 qua fetch — chạy được trên điện thoại (WebView), trình duyệt và Node ≥ 18.
//
// Thiết kế cho scope "drive.file": app chỉ thấy file/thư mục do chính app (cùng Google Cloud project)
// tạo ra. Thư mục gốc được đánh dấu appProperties.docvaultRoot=1 nên người dùng đổi tên hay kéo nó
// sang chỗ khác trên Drive thì app vẫn tìm lại được.
import { type DocMeta, buildFileName, folderPath, toAppProperties, uniqueName } from './naming.ts';
import { DEFAULT_ROOT_NAME } from './taxonomy.ts';

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const ROOT_PROP = 'docvaultRoot';
const DEFAULT_API = 'https://www.googleapis.com';

export class DriveError extends Error {
  status: number;
  reason: string;
  constructor(message: string, status = 0, reason = '') {
    super(message);
    this.name = 'DriveError';
    this.status = status;
    this.reason = reason;
  }
}

export interface DriveOptions {
  /** Trả về access token hiện tại (có thể tự làm mới). */
  getToken: () => string | Promise<string>;
  /** Gọi khi Drive trả 401: làm mới token và trả về token mới. Không có thì báo lỗi luôn. */
  refreshToken?: () => Promise<string>;
  /** Mặc định https://www.googleapis.com (đổi được để chạy kiểm thử với máy chủ giả lập). */
  apiBase?: string;
  fetch?: typeof fetch;
  /** Số lần thử lại khi gặp 429 / 5xx / lỗi mạng. */
  retries?: number;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType?: string;
  parents?: string[];
  trashed?: boolean;
  webViewLink?: string;
  createdTime?: string;
  modifiedTime?: string;
  size?: string;
  appProperties?: Record<string, string>;
  description?: string;
}

export interface UploadedDoc {
  id: string;
  name: string;
  webViewLink: string;
  folderId: string;
  /** Đường dẫn tính từ thư mục gốc, ví dụ "Hop_dong_va_hoa_don/2026/Q4/20261124_x-khac-hoa_don.pdf" */
  path: string;
}

/** Escape một chuỗi để đặt trong dấu nháy đơn của câu truy vấn Drive (q). */
export function qstr(value: string): string {
  return `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FILE_FIELDS = 'id,name,mimeType,parents,trashed,webViewLink,createdTime,modifiedTime,size,appProperties,description';

export class DriveClient {
  private readonly opts: DriveOptions;
  private readonly api: string;
  private readonly doFetch: typeof fetch;

  constructor(opts: DriveOptions) {
    this.opts = opts;
    this.api = (opts.apiBase || DEFAULT_API).replace(/\/+$/, '');
    this.doFetch = opts.fetch ?? ((input, init) => fetch(input, init));
  }

  // ---------- tầng thấp ----------
  async request<T = Record<string, unknown>>(
    method: string,
    path: string,
    { json, body, contentType }: { json?: unknown; body?: BodyInit; contentType?: string } = {},
  ): Promise<T> {
    let token = await this.opts.getToken();
    const retries = this.opts.retries ?? 3;
    let refreshed = false;
    for (let attempt = 0; ; attempt++) {
      const headers: Record<string, string> = { authorization: `Bearer ${token}` };
      if (json !== undefined) headers['content-type'] = 'application/json; charset=UTF-8';
      else if (contentType) headers['content-type'] = contentType;
      let res: Response;
      try {
        res = await this.doFetch(/^https?:\/\//.test(path) ? path : this.api + path, { method, headers, body: json !== undefined ? JSON.stringify(json) : body });
      } catch {
        if (attempt < retries) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
        throw new DriveError('Không kết nối được tới Google Drive.', 0, 'network');
      }
      if (res.status === 401 && !refreshed && this.opts.refreshToken) {
        refreshed = true;
        token = await this.opts.refreshToken();
        continue;
      }
      if ((res.status === 429 || res.status >= 500 || res.status === 403) && attempt < retries) {
        let reason = '';
        if (res.status === 403) {
          const data = await res.clone().json().catch(() => ({}));
          reason = data?.error?.errors?.[0]?.reason ?? '';
        }
        if (res.status !== 403 || /rateLimit/i.test(reason)) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
      }
      const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = (data as { error?: { message?: string; errors?: { reason?: string }[] } }).error;
        const reason = err?.errors?.[0]?.reason ?? '';
        let message = err?.message || `Google Drive báo lỗi ${res.status}`;
        if (res.status === 403 && /storageQuotaExceeded|storage quota/i.test(`${reason} ${message}`)) message = 'Google Drive đã hết dung lượng.';
        throw new DriveError(message, res.status, reason);
      }
      return data as T;
    }
  }

  async listFiles(q: string, { fields = FILE_FIELDS, orderBy, pageSize = 100, pageToken }: { fields?: string; orderBy?: string; pageSize?: number; pageToken?: string } = {}) {
    const params = new URLSearchParams({ q, fields: `nextPageToken,files(${fields})`, pageSize: String(pageSize), spaces: 'drive' });
    if (orderBy) params.set('orderBy', orderBy);
    if (pageToken) params.set('pageToken', pageToken);
    return this.request<{ files?: DriveFile[]; nextPageToken?: string }>('GET', `/drive/v3/files?${params}`);
  }

  /** Lấy toàn bộ kết quả (theo trang), tối đa `max` file. */
  async listAll(q: string, { fields, orderBy, max = 1000 }: { fields?: string; orderBy?: string; max?: number } = {}): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const page = await this.listFiles(q, { fields, orderBy, pageSize: Math.min(1000, max - out.length), pageToken });
      out.push(...(page.files ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken && out.length < max);
    return out;
  }

  getFile(id: string, fields = FILE_FIELDS): Promise<DriveFile> {
    return this.request<DriveFile>('GET', `/drive/v3/files/${encodeURIComponent(id)}?fields=${encodeURIComponent(fields)}`);
  }

  /** File/thư mục còn tồn tại và chưa vào thùng rác. */
  async alive(id: string): Promise<boolean> {
    try {
      const f = await this.getFile(id, 'id,trashed');
      return !f.trashed;
    } catch (err) {
      if (err instanceof DriveError && err.status === 404) return false;
      throw err;
    }
  }

  updateMetadata(id: string, patch: Partial<Pick<DriveFile, 'name' | 'appProperties' | 'description' | 'trashed'>> & { writersCanShare?: boolean }): Promise<DriveFile> {
    return this.request<DriveFile>('PATCH', `/drive/v3/files/${encodeURIComponent(id)}?fields=id,name`, { json: patch });
  }

  async trash(id: string): Promise<void> {
    try {
      await this.updateMetadata(id, { trashed: true });
    } catch (err) {
      if (!(err instanceof DriveError && err.status === 404)) throw err;
    }
  }

  /** Tạo file chỉ có metadata (ví dụ Google Sheets rỗng: mimeType application/vnd.google-apps.spreadsheet). */
  createFile(meta: { name: string; mimeType: string; parents?: string[]; appProperties?: Record<string, string> }): Promise<DriveFile> {
    return this.request<DriveFile>('POST', `/drive/v3/files?fields=${encodeURIComponent('id,name,webViewLink,parents,appProperties')}`, { json: meta });
  }

  // ---------- thư mục ----------
  async createFolder(name: string, parentId = 'root', appProperties?: Record<string, string>): Promise<DriveFile> {
    const meta: Record<string, unknown> = { name, mimeType: FOLDER_MIME, parents: [parentId] };
    if (appProperties) meta.appProperties = appProperties;
    return this.request<DriveFile>('POST', `/drive/v3/files?fields=${encodeURIComponent('id,name,webViewLink')}`, { json: meta });
  }

  async findFolder(name: string, parentId: string): Promise<DriveFile | null> {
    const { files } = await this.listFiles(
      `mimeType=${qstr(FOLDER_MIME)} and name=${qstr(name)} and ${qstr(parentId)} in parents and trashed=false`,
      { fields: 'id,name', pageSize: 10, orderBy: 'createdTime' },
    );
    return files?.[0] ?? null;
  }

  async findOrCreateFolder(name: string, parentId: string): Promise<string> {
    const found = await this.findFolder(name, parentId);
    if (found) return found.id;
    return (await this.createFolder(name, parentId)).id;
  }

  /**
   * Tạo (nếu chưa có) chuỗi thư mục con dưới rootId, trả về id thư mục cuối.
   * `cache` (đường dẫn → id) giúp không phải hỏi lại Drive trong cùng một phiên.
   */
  async ensurePath(rootId: string, segments: readonly string[], cache?: Map<string, string>): Promise<string> {
    let parent = rootId;
    let key = rootId;
    for (const seg of segments) {
      key = `${key}/${seg}`;
      let id = cache?.get(key);
      if (!id) {
        id = await this.findOrCreateFolder(seg, parent);
        cache?.set(key, id);
      }
      parent = id;
    }
    return parent;
  }

  /**
   * Các thư mục gốc Doc Vault mà app thấy được: của mình trước (mới nhất trước), rồi thư mục công ty người khác chia sẻ
   * (members.ts) — để máy chưa chọn nơi lưu không tự nhảy vào thư mục của công ty khác.
   */
  async findRoots(): Promise<DriveFile[]> {
    const { files } = await this.listFiles(
      `mimeType=${qstr(FOLDER_MIME)} and appProperties has { key=${qstr(ROOT_PROP)} and value='1' } and trashed=false`,
      { fields: 'id,name,webViewLink,createdTime,modifiedTime,ownedByMe', pageSize: 20, orderBy: 'modifiedTime desc' },
    );
    const list = (files ?? []) as (DriveFile & { ownedByMe?: boolean })[];
    return [...list.filter((f) => f.ownedByMe !== false), ...list.filter((f) => f.ownedByMe === false)];
  }

  /** Tạo thư mục gốc mới ở My Drive, gắn appProperties.docvaultRoot=1. */
  createRoot(name: string = DEFAULT_ROOT_NAME): Promise<DriveFile> {
    return this.createFolder(name.trim() || DEFAULT_ROOT_NAME, 'root', { [ROOT_PROP]: '1' });
  }

  /** Dùng thư mục gốc của mình đã có (mới dùng nhất), chưa có thì tạo. Thư mục công ty được chia sẻ chỉ dùng khi người dùng chọn. */
  async ensureRoot(name: string = DEFAULT_ROOT_NAME): Promise<DriveFile> {
    const [existing] = (await this.findRoots()).filter((f) => (f as { ownedByMe?: boolean }).ownedByMe !== false);
    return existing ?? this.createRoot(name);
  }

  /** Tên các file (không tính thư mục) đang có trong một thư mục. */
  async namesIn(folderId: string): Promise<Set<string>> {
    const files = await this.listAll(`${qstr(folderId)} in parents and trashed=false and mimeType != ${qstr(FOLDER_MIME)}`, { fields: 'id,name' });
    return new Set(files.map((f) => f.name));
  }

  // ---------- tải lên ----------
  async uploadFile({
    name,
    parentId,
    data,
    mimeType,
    appProperties,
    description,
  }: {
    name: string;
    parentId: string;
    data: Blob | Uint8Array;
    mimeType: string;
    appProperties?: Record<string, string>;
    description?: string;
  }): Promise<DriveFile> {
    const meta: Record<string, unknown> = { name, parents: [parentId], mimeType };
    if (appProperties) meta.appProperties = appProperties;
    if (description) meta.description = description;
    const boundary = `dv_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
      data as BlobPart,
      `\r\n--${boundary}--\r\n`,
    ]);
    return this.request<DriveFile>('POST', `/upload/drive/v3/files?uploadType=multipart&fields=${encodeURIComponent('id,name,webViewLink,parents')}`, {
      body,
      contentType: `multipart/related; boundary=${boundary}`,
    });
  }

  /** Ghi đè nội dung một file đã có. */
  updateContent(id: string, data: Blob | Uint8Array, mimeType: string): Promise<DriveFile> {
    return this.request<DriveFile>('PATCH', `/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id,name`, {
      body: data instanceof Blob ? data : new Blob([data as BlobPart], { type: mimeType }),
      contentType: mimeType,
    });
  }

  /**
   * Tải một tài liệu PDF lên đúng thư mục theo quy tắc chung:
   * tạo thư mục còn thiếu, đặt tên theo buildFileName(), tự thêm _2, _3 nếu trùng,
   * ghi toàn bộ metadata vào appProperties để tìm kiếm chỉ cần Drive API.
   */
  async uploadDoc({
    rootId,
    meta,
    pdf,
    description,
    extraAppProperties,
    cache,
  }: {
    rootId: string;
    meta: DocMeta;
    pdf: Blob | Uint8Array;
    description?: string;
    extraAppProperties?: Record<string, string>;
    cache?: Map<string, string>;
  }): Promise<UploadedDoc> {
    const segments = folderPath(meta);
    const folderId = await this.ensurePath(rootId, segments, cache);
    const name = uniqueName(buildFileName(meta), await this.namesIn(folderId));
    const file = await this.uploadFile({
      name,
      parentId: folderId,
      data: pdf,
      mimeType: 'application/pdf',
      appProperties: { ...toAppProperties(meta), ...extraAppProperties },
      description,
    });
    return {
      id: file.id,
      name: file.name || name,
      webViewLink: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
      folderId,
      path: [...segments, file.name || name].join('/'),
    };
  }

  // ---------- file JSON trong thư mục gốc (cấu hình dùng chung) ----------
  async findChildFile(parentId: string, name: string): Promise<DriveFile | null> {
    const { files } = await this.listFiles(`name=${qstr(name)} and ${qstr(parentId)} in parents and trashed=false`, {
      fields: 'id,name,modifiedTime',
      pageSize: 5,
      orderBy: 'modifiedTime desc',
    });
    return files?.[0] ?? null;
  }

  async downloadText(id: string): Promise<string> {
    const token = await this.opts.getToken();
    const res = await this.doFetch(`${this.api}/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new DriveError(`Không đọc được file (${res.status}).`, res.status);
    return res.text();
  }

  async readJson<T>(parentId: string, name: string): Promise<{ id: string; data: T } | null> {
    const f = await this.findChildFile(parentId, name);
    if (!f) return null;
    try {
      return { id: f.id, data: JSON.parse(await this.downloadText(f.id)) as T };
    } catch (err) {
      if (err instanceof SyntaxError) return { id: f.id, data: null as T };
      throw err;
    }
  }

  async writeJson(parentId: string, name: string, data: unknown, existingId?: string): Promise<string> {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const id = existingId ?? (await this.findChildFile(parentId, name))?.id;
    if (id) {
      await this.updateContent(id, blob, 'application/json');
      return id;
    }
    return (await this.uploadFile({ name, parentId, data: blob, mimeType: 'application/json' })).id;
  }
}

export function createDrive(opts: DriveOptions): DriveClient {
  return new DriveClient(opts);
}
