// Nhật ký commit + snapshot của sổ JSON trên Google Drive (task5.md mục 3):
//   <Root>/.data/book-<bookId>/ { book.json, commits/c-<hlc>-<seq>.json, snapshots/s-<hlc>.json }
// Chạy trên DriveClient nên dùng được cả với Drive thật (quyền drive.file), bộ giả lập trên máy (local/google.ts) và
// Drive giả trong kiểm thử. Không file commit / snapshot nào bị ghi đè: mỗi lần lưu là một file mới. Riêng
// yesterday.json (bản sao đầu ngày) là một file duy nhất, mỗi ngày ghi đè một lần.
import { type DriveClient, DriveError, type DriveFile, FOLDER_MIME, qstr } from '../drive.ts';
import { type Commit, type RecordRow, type Snapshot, STORE_FORMAT } from './ops.ts';

export const DATA_FOLDER_NAME = '.data';
export const BOOK_FILE = 'book.json';
export const KIND_PROP = 'dvKind';
export const BOOK_PROP = 'dvBook';
export const COMMIT_PROP = 'dvCommit';
/** Bản sao toàn bộ sổ chụp lần mở app đầu tiên mỗi ngày (trước khi ai sửa gì trong ngày) — để "Khôi phục về hôm qua". */
export const DAILY_FILE = 'yesterday.json';
export const DAY_PROP = 'dvDay';

export interface DailyCopy {
  v: number;
  /** yyyymmdd (giờ VN): ngày chụp — dữ liệu là trạng thái trước mọi thay đổi của ngày này */
  day: string;
  /** ISO, lúc chụp */
  at: string;
  device: string;
  user?: string;
  hlc: string;
  truncatedAt: string;
  /** Mọi bản ghi, kể cả bia mộ */
  records: RecordRow[];
}

export interface BookMeta {
  v: number;
  bookId: string;
  createdAt: string;
  createdBy?: string;
  /** Bản app tối thiểu đọc / ghi được sổ */
  minClient?: string;
  name?: string;
}

export interface LogFile {
  id: string;
  name: string;
  createdTime: string;
}

const enc = (x: unknown) => new Blob([JSON.stringify(x)], { type: 'application/json' });

export class DriveLog {
  readonly drive: DriveClient;
  readonly bookId: string;
  /** Thư mục book-<id> */
  readonly folderId: string;
  readonly commitsId: string;
  readonly snapshotsId: string;

  constructor(drive: DriveClient, bookId: string, ids: { folderId: string; commitsId: string; snapshotsId: string }) {
    this.drive = drive;
    this.bookId = bookId;
    this.folderId = ids.folderId;
    this.commitsId = ids.commitsId;
    this.snapshotsId = ids.snapshotsId;
  }

  /** Các thư mục sổ JSON mà app thấy được (của mình hoặc được chia sẻ), mới nhất trước. */
  static async findBooks(drive: DriveClient): Promise<DriveFile[]> {
    const { files } = await drive.listFiles(`mimeType=${qstr(FOLDER_MIME)} and appProperties has { key=${qstr(KIND_PROP)} and value='book' } and trashed=false`, {
      fields: 'id,name,parents,appProperties,modifiedTime,webViewLink,ownedByMe',
      pageSize: 20,
      orderBy: 'modifiedTime desc',
    });
    return files ?? [];
  }

  /** Tạo sổ mới: <Root>/.data/book-<id>/ + commits/ + snapshots/ + book.json. */
  static async create(drive: DriveClient, rootId: string, bookId: string, meta: Partial<BookMeta> = {}): Promise<DriveLog> {
    const dataId = await drive.findOrCreateFolder(DATA_FOLDER_NAME, rootId);
    const folder = await drive.createFolder(`book-${bookId}`, dataId, { [KIND_PROP]: 'book', [BOOK_PROP]: bookId });
    const [commits, snapshots] = await Promise.all([
      drive.createFolder('commits', folder.id, { [KIND_PROP]: 'commits', [BOOK_PROP]: bookId }),
      drive.createFolder('snapshots', folder.id, { [KIND_PROP]: 'snapshots', [BOOK_PROP]: bookId }),
    ]);
    const book: BookMeta = { v: STORE_FORMAT, bookId, createdAt: new Date().toISOString(), ...meta };
    await drive.uploadFile({ name: BOOK_FILE, parentId: folder.id, data: enc(book), mimeType: 'application/json', appProperties: { [KIND_PROP]: 'bookmeta', [BOOK_PROP]: bookId } });
    return new DriveLog(drive, bookId, { folderId: folder.id, commitsId: commits.id, snapshotsId: snapshots.id });
  }

  /** Mở sổ theo ID thư mục book-<id>. */
  static async open(drive: DriveClient, folderId: string): Promise<DriveLog & { meta: BookMeta }> {
    const children = await drive.listAll(`${qstr(folderId)} in parents and trashed=false`, { fields: 'id,name,mimeType,appProperties' });
    const find = (name: string) => children.find((f) => f.name === name);
    let meta: BookMeta | null = null;
    const bookFile = find(BOOK_FILE);
    if (bookFile) meta = JSON.parse(await drive.downloadText(bookFile.id)) as BookMeta;
    const folder = await drive.getFile(folderId, 'id,name,appProperties');
    const bookId = meta?.bookId || folder.appProperties?.[BOOK_PROP] || folder.name.replace(/^book-/, '');
    if (!meta) meta = { v: STORE_FORMAT, bookId, createdAt: '' };
    if (meta.v > STORE_FORMAT) throw new DriveError('Sổ được tạo bằng phiên bản app mới hơn. Hãy cập nhật app để mở sổ.', 0, 'newer_format');
    const ensure = async (name: string) => find(name)?.id ?? (await drive.createFolder(name, folderId, { [KIND_PROP]: name, [BOOK_PROP]: bookId })).id;
    const [commitsId, snapshotsId] = await Promise.all([ensure('commits'), ensure('snapshots')]);
    return Object.assign(new DriveLog(drive, bookId, { folderId, commitsId, snapshotsId }), { meta });
  }

  /** Thư mục sổ còn trên Drive (không bị xoá / vào thùng rác). */
  alive(): Promise<boolean> {
    return this.drive.alive(this.folderId);
  }

  /** Người dùng có quyền ghi vào sổ (kế toán) hay chỉ xem (giám đốc được chia sẻ quyền xem). */
  async canWrite(): Promise<boolean> {
    const f = await this.drive.request<{ capabilities?: { canEdit?: boolean; canAddChildren?: boolean } }>(
      'GET',
      `/drive/v3/files/${encodeURIComponent(this.commitsId)}?fields=capabilities(canEdit,canAddChildren)&supportsAllDrives=true`,
    );
    const c = f.capabilities ?? {};
    return c.canAddChildren ?? c.canEdit ?? true;
  }

  // ---------- commit ----------
  /** File commit tạo sau `since` (ISO), hoặc mọi commit nếu không có `since`. */
  async listCommits(since = ''): Promise<LogFile[]> {
    let q = `${qstr(this.commitsId)} in parents and trashed=false`;
    if (since) q += ` and createdTime > ${qstr(since)}`;
    const files = await this.drive.listAll(q, { fields: 'id,name,createdTime', orderBy: 'createdTime', max: 100_000 });
    return files.map((f) => ({ id: f.id, name: f.name, createdTime: f.createdTime ?? '' })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  async findCommit(id: string): Promise<DriveFile | null> {
    const { files } = await this.drive.listFiles(`${qstr(this.commitsId)} in parents and appProperties has { key=${qstr(COMMIT_PROP)} and value=${qstr(id)} } and trashed=false`, {
      fields: 'id,name,createdTime',
      pageSize: 2,
    });
    return files?.[0] ?? null;
  }

  /**
   * Gửi một commit. `retry` = lần trước có thể đã tạo file rồi mới rớt mạng → tìm theo appProperties trước để không tạo trùng.
   */
  async putCommit(c: Commit, retry = false): Promise<DriveFile> {
    if (retry) {
      const hit = await this.findCommit(c.id);
      if (hit) return hit;
    }
    return this.drive.uploadFile({
      name: `${c.id}.json`,
      parentId: this.commitsId,
      data: enc(c),
      mimeType: 'application/json',
      appProperties: { [KIND_PROP]: 'commit', [BOOK_PROP]: this.bookId, [COMMIT_PROP]: c.id },
    });
  }

  async readJson<T>(fileId: string): Promise<T> {
    return JSON.parse(await this.drive.downloadText(fileId)) as T;
  }

  // ---------- snapshot ----------
  async listSnapshots(): Promise<LogFile[]> {
    const files = await this.drive.listAll(`${qstr(this.snapshotsId)} in parents and trashed=false`, { fields: 'id,name,createdTime' });
    return files.map((f) => ({ id: f.id, name: f.name, createdTime: f.createdTime ?? '' })).sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
  }

  /** Snapshot mới nhất đọc được (bỏ qua file hỏng). */
  async latestSnapshot(): Promise<{ file: LogFile; snapshot: Snapshot } | null> {
    for (const file of (await this.listSnapshots()).slice(0, 5)) {
      try {
        const snapshot = await this.readJson<Snapshot>(file.id);
        if (snapshot && Array.isArray(snapshot.records)) return { file, snapshot };
      } catch (err) {
        if (!(err instanceof SyntaxError)) throw err;
      }
    }
    return null;
  }

  /**
   * Dọn snapshot cũ (task6.md 1.2-B): giữ `keep` file mới nhất, chuyển vào Thùng rác các file cũ hơn **do chính
   * thiết bị này tạo** (không đụng file của người khác — có thể không có quyền).
   */
  async pruneSnapshots(device: string, keep = 5): Promise<number> {
    const old = (await this.listSnapshots()).slice(keep).filter((f) => f.name.replace(/\.json$/, '').endsWith(`-${device}`));
    for (const f of old) await this.drive.trash(f.id);
    return old.length;
  }

  putSnapshot(s: Snapshot): Promise<DriveFile> {
    return this.drive.uploadFile({
      name: `s-${s.hlc}.json`,
      parentId: this.snapshotsId,
      data: enc(s),
      mimeType: 'application/json',
      appProperties: { [KIND_PROP]: 'snapshot', [BOOK_PROP]: this.bookId },
    });
  }

  // ---------- bản sao đầu ngày (yesterday.json) ----------
  /** File bản sao đầu ngày của sổ (mới nhất nếu lỡ có hai file do hai máy cùng tạo), null = chưa có. */
  async findDaily(): Promise<{ id: string; day: string } | null> {
    const files = await this.drive.listAll(`${qstr(this.folderId)} in parents and name=${qstr(DAILY_FILE)} and trashed=false`, { fields: 'id,name,appProperties' });
    let best: { id: string; day: string } | null = null;
    for (const f of files) {
      const day = f.appProperties?.[DAY_PROP] ?? '';
      if (!best || day > best.day) best = { id: f.id, day };
    }
    return best;
  }

  /** Ghi bản sao: có file rồi thì ghi đè (chỉ giữ một bản), chưa có thì tạo. */
  async putDaily(copy: DailyCopy, existingId?: string): Promise<void> {
    const appProperties = { [KIND_PROP]: 'daily', [BOOK_PROP]: this.bookId, [DAY_PROP]: copy.day };
    if (existingId) {
      await this.drive.updateContent(existingId, enc(copy), 'application/json');
      await this.drive.updateMetadata(existingId, { appProperties });
      return;
    }
    await this.drive.uploadFile({ name: DAILY_FILE, parentId: this.folderId, data: enc(copy), mimeType: 'application/json', appProperties });
  }

  /** Chia sẻ quyền xem thư mục sổ (giám đốc). */
  async share(email: string, role: 'reader' | 'writer' = 'reader', extraIds: string[] = []): Promise<void> {
    for (const id of [this.folderId, ...extraIds]) {
      await this.drive.request('POST', `/drive/v3/files/${encodeURIComponent(id)}/permissions?sendNotificationEmail=true&supportsAllDrives=true`, {
        json: { type: 'user', role, emailAddress: email },
      });
    }
  }
}
