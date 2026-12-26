// Sổ kế toán / thu chi dạng nhật ký commit JSON (task5.md). Thay Google Sheets làm nơi lưu:
//   - Mọi thao tác đọc chạy trên dữ liệu trong máy (IndexedDB) → mở sổ ngay, dùng được khi offline.
//   - Mỗi thao tác ghi của người dùng = MỘT commit (trọn vẹn hoặc không có gì), lưu vào máy + hàng chờ (outbox) cùng lúc,
//     rồi đồng bộ ngầm lên Drive (DriveLog). Máy khác kéo commit về và gộp theo HLC (bản ghi sau thắng).
//   - Có cùng các hàm với AccountingClient (sổ Sheets) nên web / điện thoại chỉ đổi chỗ khởi tạo. Tham số
//     `spreadsheetId` của các hàm đó được bỏ qua (một JsonStore = một sổ).
//
// Gom commit: các lệnh ghi liên tiếp trong cùng một lượt xử lý (không chen lệnh chờ mạng) tự gộp thành một commit;
// `transaction(action, detail, fn)` gộp tường minh và huỷ hết nếu fn lỗi.
import { DEMO_COMPANY_NAME, demoRecords, isDemoId } from '../accounting/demo.ts';
import { AccountingError } from '../accounting/journal.ts';
import { invoiceRow, type Role } from '../accounting/sheets.ts';
import type { TxLogRow } from '../accounting/txlog.ts';
import { type Book, type CompanySettings, defaultCompany, type Invoice, type JournalEntry } from '../accounting/types.ts';
import type { DriveClient } from '../drive.ts';
import { DriveError } from '../drive.ts';
import { type DailyCopy, DriveLog } from './drive-log.ts';
import { HlcClock, hlcString, newDeviceId } from './hlc.ts';
import {
  applyCommit,
  type Commit,
  commitId,
  emptyState,
  type LateFlag,
  liveData,
  liveRows,
  type LogRow,
  mergeRecords,
  type Op,
  OPENING_ID,
  parseCommitName,
  type Rec,
  type RecordRow,
  recKey,
  type RestoreDiff,
  restoreDiff,
  type Snapshot,
  type State,
  STORE_FORMAT,
  type StoreTable,
} from './ops.ts';
import type { LocalPersist } from './persist.ts';
import { bookOf, companyOf, KEYED_TABLES, type KeyedTable, openingRows, rowsOf } from './state.ts';

export const SNAPSHOT_EVERY = 200;
const SNAPSHOT_MAX_AGE = 7 * 86_400_000;
const CURSOR_SKEW_MS = 2 * 60_000;
const PULL_PARALLEL = 6;

export type SyncPhase = 'local' | 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncStatus {
  phase: SyncPhase;
  /** Số commit chưa gửi lên Drive */
  pending: number;
  /** Lỗi gần nhất (tiếng Việt) */
  error?: string;
  /** Cần đăng nhập Google lại */
  needsLogin?: boolean;
  /** Sổ do bản app mới hơn ghi → cần cập nhật app */
  needsUpdate?: boolean;
  /** ISO — lần đồng bộ thành công gần nhất */
  lastSync?: string;
}

export interface StoreChange {
  /** true = do máy khác ghi (sync kéo về) */
  remote: boolean;
  commits: number;
}

export interface JsonStoreOptions {
  persist: LocalPersist;
  /** Nơi đồng bộ trên Drive; null = chỉ lưu trên máy */
  log?: DriveLog | null;
  bookId?: string;
  user?: string;
  /** 'web' | 'mobile' | … — ghi vào commit */
  source?: string;
  /** Tiền tố mã thiết bị khi tạo mới ('web', 'mob') */
  devicePrefix?: string;
  /** Đồng hồ (kiểm thử lệch giờ) */
  now?: () => number;
  snapshotEvery?: number;
}

interface Batch {
  hlc: string;
  seq: number;
  ops: Op[];
  action: string;
  detail: string;
  extra: string[];
  /** Giá trị trước khi đổi (để huỷ) */
  undo: Map<string, RecordRow | undefined>;
  undoTruncatedAt: string;
  changed: Map<string, RecordRow>;
  dropped: Set<string>;
  explicit: boolean;
  /** Nhật ký nhập kèm (chuyển từ Sheets) */
  attach: LogRow[];
}

interface Meta {
  device: string;
  seq: number;
  hlc: string;
  /** createdTime (ISO) của file commit mới nhất đã đọc */
  cursor: string;
  covers: Record<string, number>;
  lastSnapshotAt: string;
  lastSync: string;
  flags: LateFlag[];
  truncatedAt: string;
  /** Không hỏi "xoá dữ liệu mẫu trước khi nhập thật?" nữa */
  demoKeep: boolean;
  /** yyyymmdd: ngày máy này đã xử lý xong bản sao đầu ngày (yesterday.json) — mỗi ngày chỉ làm một lần */
  dailyDay: string;
}

/** Thay đổi khi khôi phục, theo bảng (để hiện cho người dùng trước khi bấm). */
export interface RestorePreview {
  /** yyyymmdd: ngày của bản sao */
  day: string;
  /** ISO: lúc chụp bản sao */
  at: string;
  added: number;
  removed: number;
  changed: number;
  tables: { table: string; label: string; added: number; removed: number; changed: number }[];
}

export interface RestoreResult extends RestorePreview {
  /** Trạng thái ngay trước khi khôi phục — đưa vào undoRestore() để hoàn tác */
  before: RecordRow[];
}

const TABLE_LABEL: Record<string, string> = {
  company: 'thông tin công ty',
  shareholders: 'cổ đông / thành viên',
  contributions: 'góp vốn',
  purchases: 'hoá đơn vào',
  sales: 'hoá đơn ra',
  payments: 'thanh toán',
  assets: 'TSCĐ',
  prepaids: 'chi phí trả trước',
  others: 'thu chi khác',
  items: 'mặt hàng',
  stock: 'kho',
  opening: 'số dư đầu kỳ',
  manualEntries: 'bút toán tay',
  reports: 'bản chốt báo cáo',
  cashAccounts: 'tài khoản tiền',
  cashFiles: 'file đính kèm',
};

/** Trường ngày của bản ghi (cảnh báo ghi vào kỳ đã khoá). */
const DATE_FIELD: Partial<Record<StoreTable, string>> = {
  contributions: 'date',
  purchases: 'date',
  sales: 'date',
  payments: 'date',
  others: 'date',
  stock: 'date',
  manualEntries: 'date',
  assets: 'inServiceDate',
  prepaids: 'startDate',
};

const META_DROP = new Set(['recordedAt', 'source']);
const strip = (x: Rec): Rec => {
  const out: Rec = {};
  for (const [k, v] of Object.entries(x)) if (v !== undefined && !META_DROP.has(k)) out[k] = v;
  return out;
};

function errorText(err: unknown): { text: string; login?: boolean; offline?: boolean } {
  if (err instanceof DriveError) {
    if (err.status === 401) return { text: 'Phiên Google đã hết hạn — cần đăng nhập lại để đồng bộ.', login: true };
    if (err.reason === 'network' || err.status === 0) return { text: 'Không có mạng — dữ liệu vẫn lưu trên máy, sẽ gửi khi có mạng.', offline: true };
    if (err.status === 403) return { text: `Google Drive từ chối: ${err.message}` };
    if (err.status === 404) return { text: 'Không tìm thấy thư mục sổ trên Google Drive (có thể đã bị xoá).' };
    return { text: err.message };
  }
  const e = err as Error;
  if (e && (e.name === 'NotSignedInError' || e.name === 'SessionExpiredError' || /not_signed_in/.test(e.message))) return { text: 'Cần đăng nhập Google để đồng bộ.', login: true };
  if (e && e.name === 'TypeError' && /fetch|network/i.test(e.message)) return { text: 'Không có mạng — dữ liệu vẫn lưu trên máy, sẽ gửi khi có mạng.', offline: true };
  return { text: e?.message || String(err) };
}

export class JsonStore {
  readonly persist: LocalPersist;
  log_: DriveLog | null;
  readonly bookId: string;
  user: string;
  source: string;
  private state: State = emptyState();
  private applied = new Set<string>();
  private outbox: Commit[] = [];
  private logRows: LogRow[] = [];
  private meta: Meta;
  private clock: HlcClock;
  private batch: Batch | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private bookCache: Book | null = null;
  private syncing: Promise<SyncStatus> | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(c: StoreChange) => void>();
  private statusListeners = new Set<(s: SyncStatus) => void>();
  private readOnly = false;
  private roleCache: Role | null = null;
  private snapshotEvery: number;
  private wall: () => number;
  status: SyncStatus;

  private constructor(o: JsonStoreOptions, meta: Meta) {
    this.persist = o.persist;
    this.log_ = o.log ?? null;
    this.bookId = o.bookId ?? o.log?.bookId ?? 'local';
    this.user = o.user ?? '';
    this.source = o.source ?? 'web';
    this.meta = meta;
    this.wall = o.now ?? Date.now;
    this.clock = new HlcClock(meta.device, meta.hlc, this.wall);
    this.snapshotEvery = o.snapshotEvery ?? SNAPSHOT_EVERY;
    this.status = { phase: this.log_ ? 'idle' : 'local', pending: 0, lastSync: meta.lastSync || undefined };
  }

  /** Mở sổ: đọc dữ liệu trên máy (không cần mạng). Gọi sync() sau đó để kéo dữ liệu mới. */
  static async open(o: JsonStoreOptions): Promise<JsonStore> {
    const data = await o.persist.load();
    const m = data.meta as Partial<Meta>;
    const meta: Meta = {
      device: typeof m.device === 'string' && m.device ? m.device : newDeviceId(o.devicePrefix ?? 'dev'),
      seq: Number(m.seq) || 0,
      hlc: String(m.hlc ?? ''),
      cursor: String(m.cursor ?? ''),
      covers: (m.covers as Record<string, number>) ?? {},
      lastSnapshotAt: String(m.lastSnapshotAt ?? ''),
      lastSync: String(m.lastSync ?? ''),
      flags: Array.isArray(m.flags) ? (m.flags as LateFlag[]) : [],
      truncatedAt: String(m.truncatedAt ?? ''),
      demoKeep: !!m.demoKeep,
      dailyDay: String(m.dailyDay ?? ''),
    };
    const s = new JsonStore(o, meta);
    for (const r of data.records) s.state.records.set(recKey(r.t, r.id), r);
    s.state.truncatedAt = meta.truncatedAt;
    s.applied = new Set(data.applied);
    s.outbox = data.outbox;
    s.logRows = data.log;
    s.status.pending = s.outbox.length;
    if (!m.device) await o.persist.write({ meta: { device: meta.device } });
    return s;
  }

  get device(): string {
    return this.meta.device;
  }
  get driveLog(): DriveLog | null {
    return this.log_;
  }
  /** Sổ chưa có dữ liệu nào (máy mới, chưa đồng bộ) */
  get empty(): boolean {
    return this.state.records.size === 0;
  }
  get flags(): LateFlag[] {
    return this.meta.flags;
  }
  get demoKeep(): boolean {
    return this.meta.demoKeep;
  }

  // =====================================================================
  // sự kiện
  // =====================================================================
  /** Sổ đổi (máy này ghi hoặc kéo về từ máy khác). Trả về hàm huỷ đăng ký. */
  onChange(cb: (c: StoreChange) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  onStatus(cb: (s: SyncStatus) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }
  private emit(c: StoreChange) {
    this.bookCache = null;
    for (const l of this.listeners) {
      try {
        l(c);
      } catch (err) {
        console.error(err);
      }
    }
  }
  private setStatus(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch, pending: this.outbox.length };
    if (!patch.error && patch.phase && patch.phase !== 'error' && patch.phase !== 'offline') {
      delete this.status.error;
      delete this.status.needsLogin;
    }
    for (const l of this.statusListeners) {
      try {
        l(this.status);
      } catch (err) {
        console.error(err);
      }
    }
  }

  // =====================================================================
  // đọc
  // =====================================================================
  async readBook(_sid?: string): Promise<Book> {
    return this.bookSync();
  }
  /** Book từ dữ liệu trên máy (có bộ nhớ đệm tới lần đổi kế tiếp). */
  bookSync(): Book {
    this.bookCache ??= bookOf(this.state);
    return this.bookCache;
  }
  async readCompany(_sid?: string): Promise<CompanySettings> {
    return companyOf(this.state);
  }
  async readLog(_sid?: string): Promise<LogRow[]> {
    await this.flush(); // nhật ký của lần ghi đang gom (cùng nhịp) cũng phải đọc thấy
    return [...this.logRows].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }
  /** Gmail người ghi bản ghi lần cuối ('' = không rõ: dữ liệu cũ / app bản cũ). */
  authorOf(t: StoreTable, id: string): string {
    return this.state.records.get(recKey(t, id))?.by ?? '';
  }
  /** Nhật ký sổ (không chờ lần ghi đang gom) — cho dashboard; chỉ đọc, không sao chép. */
  logSync(): readonly LogRow[] {
    return this.logRows;
  }
  /** Bản ghi của một bảng (dạng dòng, gồm cả trường demo / _c). */
  rows(t: StoreTable): Rec[] {
    return rowsOf(this.state, t);
  }
  /** Bản chốt báo cáo đã lưu (mới nhất trước). */
  reports(): Rec[] {
    return rowsOf(this.state, 'reports').reverse();
  }

  async role(_sid?: string): Promise<Role> {
    if (this.roleCache) return this.roleCache;
    if (!this.log_) return (this.roleCache = 'accountant');
    try {
      this.readOnly = !(await this.log_.canWrite());
    } catch (err) {
      // offline: giữ vai trò đã biết (lưu trong meta không cần thiết — mặc định cho ghi, máy chủ Drive sẽ từ chối nếu sai)
      if (!(err instanceof DriveError) || err.status !== 0) throw err;
    }
    this.roleCache = this.readOnly ? 'director' : 'accountant';
    return this.roleCache;
  }

  // =====================================================================
  // ghi: commit
  // =====================================================================
  private begin(explicit = false): Batch {
    if (this.readOnly) throw new AccountingError('invalid', 'Bạn chỉ có quyền xem sổ này. Không ghi được — nhờ chủ sổ cấp quyền "Nhập liệu".');
    if (!this.batch) {
      this.batch = {
        hlc: this.clock.now(),
        seq: this.meta.seq + 1,
        ops: [],
        action: '',
        detail: '',
        extra: [],
        undo: new Map(),
        undoTruncatedAt: this.state.truncatedAt,
        changed: new Map(),
        dropped: new Set(),
        explicit,
        attach: [],
      };
      this.meta.seq = this.batch.seq;
    } else if (explicit) this.batch.explicit = true;
    return this.batch;
  }

  private op(op: Op): void {
    const b = this.begin();
    // nhớ giá trị cũ để huỷ được
    const keys: string[] = [];
    if (op.op === 'truncate') for (const k of this.state.records.keys()) keys.push(k);
    else if (op.op === 'patch') for (const f of Object.keys(op.data)) keys.push(op.t === 'company' ? recKey('company', f) : recKey(op.t, `${op.id ?? 'main'}.${f}`));
    else if (op.op === 'replace') keys.push(recKey(op.t, '_all'));
    else keys.push(recKey(op.t, op.id));
    for (const k of keys) if (!b.undo.has(k)) b.undo.set(k, this.state.records.get(k));
    const r = applyCommit(this.state, { hlc: b.hlc, ops: [op], user: this.user });
    for (const row of r.changed) {
      const k = recKey(row.t, row.id);
      b.changed.set(k, row);
      b.dropped.delete(k);
    }
    for (const k of r.dropped) {
      b.dropped.add(k);
      b.changed.delete(k);
    }
    b.ops.push(op);
    this.bookCache = null;
    if (!b.explicit && !this.flushTimer) this.flushTimer = setTimeout(() => void this.flush().catch((e) => console.error('[sổ] lưu lỗi', e)), 0);
  }

  private rollback(): void {
    const b = this.batch;
    if (!b) return;
    this.batch = null;
    for (const [k, prev] of b.undo) {
      if (prev) this.state.records.set(k, prev);
      else this.state.records.delete(k);
    }
    this.state.truncatedAt = b.undoTruncatedAt;
    this.meta.seq = b.seq - 1;
    this.bookCache = null;
  }

  /**
   * Ghi các thao tác trong fn thành MỘT commit (nhãn action / detail vào nhật ký sổ). fn lỗi → huỷ mọi thay đổi.
   */
  async transaction<T>(action: string, detail: string, fn: (store: this) => T | Promise<T>): Promise<T> {
    if (this.batch?.explicit) return fn(this); // lồng trong một transaction khác: gộp vào commit ngoài
    await this.flush();
    const b = this.begin(true);
    b.action ||= action;
    b.detail ||= detail;
    let out: T;
    try {
      out = await fn(this);
    } catch (err) {
      this.rollback();
      throw err;
    }
    await this.flush(true);
    return out;
  }

  /** Lưu commit đang gom (nếu có) xuống máy và đưa vào hàng chờ gửi. */
  flush(force = false): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const b = this.batch;
    if (!b || (b.explicit && !force)) return this.writing;
    this.batch = null;
    if (!b.ops.length) {
      this.meta.seq = b.seq - 1;
      return this.writing;
    }
    const tables = [...new Set(b.ops.map((o) => o.t))].filter((t) => t !== '*');
    const action = b.action || 'Cập nhật sổ';
    const detail = [b.detail || (b.action ? '' : tables.map((t) => TABLE_LABEL[t] ?? t).join(', ')), ...b.extra].filter(Boolean).join(' · ');
    const at = new Date(this.wall()).toISOString();
    const commit: Commit = { v: STORE_FORMAT, id: commitId(b.hlc, b.seq), hlc: b.hlc, device: this.meta.device, seq: b.seq, user: this.user, source: this.source, at, action, detail, ops: b.ops };
    if (b.attach.length) commit.log = b.attach;
    const logRow: LogRow = { at, user: this.user, action, detail };
    this.outbox.push(commit);
    this.applied.add(`${commit.device}:${commit.seq}`);
    this.logRows.push(...b.attach, logRow);
    this.meta.hlc = this.clock.last;
    this.meta.truncatedAt = this.state.truncatedAt;
    const batch = {
      meta: { seq: this.meta.seq, hlc: this.meta.hlc, truncatedAt: this.meta.truncatedAt },
      put: [...b.changed.values()],
      drop: [...b.dropped],
      applied: [`${commit.device}:${commit.seq}`],
      outboxAdd: [commit],
      log: [...b.attach, logRow],
    };
    this.writing = this.writing.then(() => this.persist.write(batch));
    this.setStatus({});
    this.emit({ remote: false, commits: 1 });
    this.scheduleSync(2000);
    return this.writing;
  }

  // ---------- ghi theo bảng (giống AccountingClient) ----------
  private keyed(name: string): name is KeyedTable | 'manualEntries' | 'reports' {
    return (KEYED_TABLES as readonly string[]).includes(name) || name === 'manualEntries' || name === 'reports';
  }

  private putRecord(t: StoreTable, data: Rec): void {
    const id = String(data.id ?? '');
    if (!id) throw new AccountingError('invalid', `Thiếu ID khi ghi ${TABLE_LABEL[t] ?? t}.`);
    const cur = liveData(this.state, t, id);
    const next = strip(data);
    next._c = cur?._c ?? this.batch?.hlc ?? this.clock.last;
    if (cur?.demo && next.demo === undefined) next.demo = true;
    if ((t === 'purchases' || t === 'sales') && !Array.isArray(next.lines)) next.lines = Array.isArray(cur?.lines) ? cur.lines : [];
    this.op({ t, op: 'put', id, data: next });
  }

  private live(t: StoreTable): RecordRow[] {
    return liveRows(this.state, t);
  }

  private invoiceRecords(): { t: 'purchases' | 'sales'; data: Rec }[] {
    return [...this.live('purchases').map((r) => ({ t: 'purchases' as const, data: r.data! })), ...this.live('sales').map((r) => ({ t: 'sales' as const, data: r.data! }))];
  }

  private manualRows(): { entry: Rec; rows: Rec[] }[] {
    return this.live('manualEntries').map((r) => {
      const e = r.data as unknown as JournalEntry;
      const rows = (e.lines ?? []).map((l) => ({ entryId: e.id, date: e.date, docNo: e.docNo, memo: e.memo, account: l.account, debit: l.debit || undefined, credit: l.credit || undefined, party: l.party, sourceTab: e.source?.tab, sourceId: e.source?.id, auto: false, cf: e.cf, tags: e.tags?.join(','), nd: l.nd }));
      return { entry: r.data!, rows };
    });
  }

  private entriesFromJournalRows(rows: Rec[]): JournalEntry[] {
    const byId = new Map<string, JournalEntry>();
    for (const r of rows) {
      if (r.auto !== false) continue;
      const id = String(r.entryId ?? '');
      const e = byId.get(id) ?? {
        id,
        date: String(r.date ?? ''),
        docNo: String(r.docNo ?? ''),
        memo: String(r.memo ?? ''),
        lines: [],
        source: { tab: String(r.sourceTab || 'But_toan'), id: String(r.sourceId || id) },
        auto: false,
        cf: r.cf ? String(r.cf) : undefined,
        tags: r.tags ? String(r.tags).split(',').map((x) => x.trim()) : undefined,
      };
      e.lines.push({ account: String(r.account), debit: Number(r.debit) || 0, credit: Number(r.credit) || 0, ...(r.party ? { party: String(r.party) } : {}), ...(Number(r.nd) ? { nd: Number(r.nd) } : {}) });
      byId.set(id, e);
    }
    return [...byId.values()];
  }

  private lineOf(r: Rec): Rec {
    const { invoiceId: _i, stt: _s, ...rest } = r;
    return strip(rest);
  }

  /** Thêm dòng. Bảng có ID: ID đã có thì bỏ qua (gửi lại không ghi trùng). */
  async append(_sid: string, name: string, items: Rec[], _source?: string): Promise<{ added: number; duplicates: number }> {
    if (!items.length) return { added: 0, duplicates: 0 };
    if (name === 'txlog') return { added: 0, duplicates: 0 };
    if (name === 'log') {
      for (const x of items) await this.log(_sid, String(x.action ?? ''), String(x.detail ?? ''));
      return { added: items.length, duplicates: 0 };
    }
    if (name === 'lines') {
      const groups = new Map<string, Rec[]>();
      for (const r of items) groups.set(String(r.invoiceId), [...(groups.get(String(r.invoiceId)) ?? []), r]);
      let added = 0;
      for (const [invId, rows] of groups) {
        const hit = this.invoiceRecords().find((x) => x.data.id === invId);
        if (!hit) throw new AccountingError('not_found', `Không tìm thấy hoá đơn ${invId} để thêm dòng hàng.`);
        const lines = [...((hit.data.lines as Rec[]) ?? []), ...rows.sort((a, b) => Number(a.stt ?? 0) - Number(b.stt ?? 0)).map((r) => this.lineOf(r))];
        this.putRecord(hit.t, { ...hit.data, lines });
        added += rows.length;
      }
      return { added, duplicates: 0 };
    }
    if (name === 'journal') {
      const entries = this.entriesFromJournalRows(items);
      for (const e of entries) this.putRecord('manualEntries', e as unknown as Rec);
      return { added: items.length, duplicates: 0 };
    }
    if (name === 'opening') {
      this.op({ t: 'opening', op: 'replace', data: [...openingRows(this.state), ...items.map(strip)] });
      return { added: items.length, duplicates: 0 };
    }
    if (!this.keyed(name)) throw new AccountingError('invalid', `Bảng ${name} không có trong sổ.`);
    let added = 0;
    for (const x of items) {
      if (liveData(this.state, name, String(x.id))) continue;
      this.putRecord(name, x);
      added++;
    }
    return { added, duplicates: items.length - added };
  }

  /** Ghi đè bản ghi có ID. */
  async update(_sid: string, name: string, item: Rec, _source?: string): Promise<void> {
    if (!this.keyed(name)) throw new AccountingError('invalid', `Bảng ${name} không sửa theo ID.`);
    if (!liveData(this.state, name, String(item.id))) throw new AccountingError('not_found', `Không tìm thấy dòng ${String(item.id)} (${TABLE_LABEL[name] ?? name}).`);
    this.putRecord(name, item);
  }

  /** Xoá các bản ghi thoả điều kiện; trả về số bản ghi bị xoá. */
  async remove(_sid: string, name: string, match: (values: Rec) => boolean): Promise<number> {
    if (name === 'lines') {
      let n = 0;
      for (const inv of this.invoiceRecords()) {
        const lines = (inv.data.lines as Rec[]) ?? [];
        const keep = lines.filter((l, i) => !match({ invoiceId: inv.data.id, stt: i + 1, ...l }));
        if (keep.length === lines.length) continue;
        n += lines.length - keep.length;
        this.putRecord(inv.t, { ...inv.data, lines: keep });
      }
      return n;
    }
    if (name === 'journal') {
      let n = 0;
      for (const m of this.manualRows()) {
        if (!m.rows.some((r) => match(r))) continue;
        this.op({ t: 'manualEntries', op: 'del', id: String(m.entry.id) });
        n++;
      }
      return n;
    }
    if (name === 'opening') {
      const rows = openingRows(this.state);
      const keep = rows.filter((r) => !match(r));
      if (keep.length !== rows.length) this.op({ t: 'opening', op: 'replace', data: keep });
      return rows.length - keep.length;
    }
    if (name === 'txlog' || name === 'log') return 0;
    if (!this.keyed(name)) throw new AccountingError('invalid', `Bảng ${name} không có trong sổ.`);
    let n = 0;
    for (const r of this.live(name)) {
      if (!match(r.data!)) continue;
      this.op({ t: name, op: 'del', id: r.id });
      n++;
    }
    return n;
  }

  /** Thay toàn bộ bảng. */
  async replaceAll(_sid: string, name: string, items: Rec[], _source?: string): Promise<void> {
    if (name === 'txlog' || name === 'log') return;
    if (name === 'opening') {
      this.op({ t: 'opening', op: 'replace', data: items.map(strip) });
      return;
    }
    if (name === 'lines') {
      await this.remove(_sid, 'lines', () => true);
      await this.append(_sid, 'lines', items);
      return;
    }
    if (name === 'journal') {
      await this.remove(_sid, 'journal', () => true);
      await this.append(_sid, 'journal', items);
      return;
    }
    if (!this.keyed(name)) throw new AccountingError('invalid', `Bảng ${name} không có trong sổ.`);
    const ids = new Set(items.map((x) => String(x.id)));
    for (const r of this.live(name)) if (!ids.has(r.id)) this.op({ t: name, op: 'del', id: r.id });
    for (const x of items) this.putRecord(name, x);
  }

  async saveCompany(_sid: string, company: CompanySettings): Promise<void> {
    const cur = companyOf(this.state);
    const has = new Set(this.live('company').map((r) => r.id));
    const patch: Rec = {};
    for (const [k, v] of Object.entries(company)) {
      if (v === undefined) continue;
      if (has.has(k) && JSON.stringify((cur as unknown as Rec)[k]) === JSON.stringify(v)) continue;
      patch[k] = v;
    }
    if (Object.keys(patch).length) this.op({ t: 'company', op: 'patch', id: 'main', data: patch });
  }

  async addInvoice(_sid: string, inv: Invoice, _source?: string): Promise<{ duplicate: boolean }> {
    const t = inv.direction === 'in' ? 'purchases' : 'sales';
    if (liveData(this.state, t, inv.id)) return { duplicate: true };
    this.putRecord(t, { ...invoiceRow(inv), lines: inv.lines });
    return { duplicate: false };
  }

  async updateInvoice(_sid: string, inv: Invoice, _source?: string): Promise<void> {
    this.putRecord(inv.direction === 'in' ? 'purchases' : 'sales', { ...invoiceRow(inv), lines: inv.lines });
  }

  async saveManualEntry(_sid: string, e: JournalEntry): Promise<void> {
    this.putRecord('manualEntries', { ...(e as unknown as Rec), auto: false });
    await this.log(_sid, 'Sửa bút toán tay', `${e.docNo} ${e.memo}`);
  }

  async removeManualEntry(_sid: string, id: string): Promise<void> {
    if (liveData(this.state, 'manualEntries', id)) this.op({ t: 'manualEntries', op: 'del', id });
  }

  /** Bút toán tự sinh không lưu nữa (tính lại từ sổ) — giữ hàm cho trang cũ. Trả về số dòng như bản Sheets. */
  async writeJournal(_sid: string, entries: JournalEntry[]): Promise<number> {
    return entries.filter((e) => e.auto).reduce((s, e) => s + e.lines.length, 0);
  }
  async writeTxLog(_sid: string, _rows: TxLogRow[]): Promise<void> {}
  /** Sổ JSON không có tab: không cần dựng. */
  async setupBook(_sid?: string): Promise<void> {}

  /** Bản chốt báo cáo → một bản ghi `reports` (thay tab BC_<kỳ> của Google Sheets). */
  async writeSnapshot(_sid: string, title: string, values: (string | number)[][], extra: Rec = {}): Promise<void> {
    this.putRecord('reports', { id: title, title, values, at: new Date(this.wall()).toISOString(), user: this.user, ...extra });
  }

  async log(_sid: string, action: string, detail = ''): Promise<void> {
    const b = this.begin();
    if (!b.action) {
      b.action = action;
      b.detail = detail;
    } else if (b.action !== action || b.detail !== detail) b.extra.push(`${action}${detail ? `: ${detail}` : ''}`);
    if (!b.explicit && !this.flushTimer) this.flushTimer = setTimeout(() => void this.flush().catch((e) => console.error('[sổ] lưu lỗi', e)), 0);
    if (!b.ops.length) {
      // nhật ký không kèm thay đổi dữ liệu (vd. "Mời giám đốc xem"): vẫn là một commit để máy khác thấy
      b.ops.push({ t: 'reports', op: 'patch', id: '_log', data: {} });
    }
  }

  /** Gắn các dòng nhật ký có sẵn (sổ cũ) vào commit đang gom. */
  attachLog(rows: LogRow[]): void {
    this.begin().attach.push(...rows);
  }

  /** Khoá sổ tới hết ngày `through` (yyyymmdd); mở khoá = khoá tới ngày sớm hơn, bắt buộc ghi lý do. */
  async setLock(_sid: string, through: string, reason: string): Promise<CompanySettings> {
    const company = companyOf(this.state);
    const unlocking = !!company.lockedThrough && through < company.lockedThrough;
    if (unlocking && !reason.trim()) throw new AccountingError('invalid', 'Mở khoá kỳ phải ghi lý do.');
    await this.transaction(unlocking ? 'Mở khoá kỳ' : 'Khoá kỳ', `${unlocking ? `${company.lockedThrough} → ` : ''}${through || '(không khoá)'}${reason ? ` — ${reason}` : ''}`, () => {
      this.op({ t: 'company', op: 'patch', id: 'main', data: { lockedThrough: through } });
    });
    return companyOf(this.state);
  }

  /** Chia sẻ quyền xem thư mục sổ (và thư mục chứng từ) cho giám đốc. */
  async shareWith(fileIds: string[], email: string, role: 'reader' | 'writer' = 'reader'): Promise<void> {
    const e = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new AccountingError('invalid', 'Email không hợp lệ.');
    if (!this.log_) throw new AccountingError('invalid', 'Sổ chỉ lưu trên máy này — không chia sẻ qua Google Drive được.');
    for (const id of [...new Set(fileIds)]) {
      await this.log_.drive.request('POST', `/drive/v3/files/${encodeURIComponent(id)}/permissions?sendNotificationEmail=true&supportsAllDrives=true`, {
        json: { type: 'user', role, emailAddress: e },
      });
    }
  }

  /** Đánh dấu đã xem các cảnh báo "ghi sau khoá sổ". */
  async clearFlags(): Promise<void> {
    this.meta.flags = [];
    await this.persist.write({ meta: { flags: [] } });
    this.emit({ remote: false, commits: 0 });
  }

  // =====================================================================
  // sổ mới, dữ liệu mẫu, xoá dữ liệu (task5.md 6.8)
  // =====================================================================
  /** Khởi tạo sổ mới: thông tin công ty (+ dữ liệu mẫu). Một commit "Tạo sổ". */
  async initBook(company: Partial<CompanySettings>, opts: { demo?: boolean; today?: string } = {}): Promise<void> {
    const c = defaultCompany(company);
    await this.transaction('Tạo sổ', `${c.name} — ${c.regime}, ${c.entity}${opts.demo ? ' · kèm dữ liệu mẫu' : ''}`, () => {
      this.op({ t: 'company', op: 'patch', id: 'main', data: c as unknown as Rec });
      if (opts.demo) this.addDemoOps(opts.today);
    });
  }

  private addDemoOps(today?: string): number {
    const company = companyOf(this.state);
    const t = today ?? isoToday(this.wall());
    const recs = demoRecords(company, t);
    for (const r of recs) this.putRecord(r.t, r.data);
    if (!company.name.trim()) this.op({ t: 'company', op: 'patch', id: 'main', data: { name: 'Công ty mẫu (sửa ở Thiết lập)' } });
    return recs.length;
  }

  /** Sổ có bản ghi mẫu không. */
  hasDemo(): boolean {
    for (const r of this.state.records.values()) if (r.t !== 'company' && !r.deleted && isDemoId(r.id)) return true;
    return false;
  }

  /** Thêm bộ dữ liệu mẫu (một commit), không đụng dữ liệu thật. */
  async createDemo(today?: string): Promise<number> {
    let n = 0;
    await this.transaction('Tạo dữ liệu mẫu', '', () => {
      n = this.addDemoOps(today);
      this.batch!.detail = `${n} bản ghi`;
    });
    return n;
  }

  /** Bản ghi THẬT đang tham chiếu tới bản ghi mẫu (thanh toán của hoá đơn mẫu, TSCĐ từ hoá đơn mẫu, dòng hàng mặt hàng mẫu…). */
  demoRefs(): { t: StoreTable; id: string; label: string; kind: 'delete' | 'unlink' }[] {
    const out: { t: StoreTable; id: string; label: string; kind: 'delete' | 'unlink' }[] = [];
    const real = (t: StoreTable) => this.live(t).filter((r) => !isDemoId(r.id));
    for (const r of real('payments')) if (isDemoId(r.data!.invoiceId)) out.push({ t: 'payments', id: r.id, label: `Thanh toán ${fmtMoney(r.data!.amount)} ngày ${fmtDate(r.data!.date)}`, kind: 'delete' });
    for (const t of ['assets', 'prepaids'] as const) for (const r of real(t)) if (isDemoId(r.data!.sourceInvoiceId)) out.push({ t, id: r.id, label: `${TABLE_LABEL[t]} "${String(r.data!.name ?? r.id)}"`, kind: 'delete' });
    for (const r of real('contributions')) if (isDemoId(r.data!.shareholderId) || isDemoId(r.data!.toShareholderId)) out.push({ t: 'contributions', id: r.id, label: `Góp vốn ${fmtMoney(r.data!.amount)} ngày ${fmtDate(r.data!.date)}`, kind: 'delete' });
    for (const r of real('stock')) if (isDemoId(r.data!.itemId)) out.push({ t: 'stock', id: r.id, label: `Kho: ${String(r.data!.note ?? r.id)}`, kind: 'delete' });
    for (const t of ['purchases', 'sales'] as const)
      for (const r of real(t)) if (((r.data!.lines as Rec[]) ?? []).some((l) => isDemoId(l.itemId))) out.push({ t, id: r.id, label: `Dòng hàng của ${TABLE_LABEL[t]} ${String(r.data!.number || r.id)} (bỏ liên kết mặt hàng mẫu)`, kind: 'unlink' });
    return out;
  }

  /** Xoá mọi bản ghi mẫu (một commit). withRefs: xoá kèm / bỏ liên kết các bản ghi thật trỏ tới bản ghi mẫu. */
  async removeDemo(opts: { withRefs?: boolean } = {}): Promise<number> {
    const refs = opts.withRefs === false ? [] : this.demoRefs();
    let n = 0;
    await this.transaction('Xoá dữ liệu mẫu', '', () => {
      for (const r of [...this.state.records.values()]) {
        if (r.t === 'company' || r.deleted || !isDemoId(r.id)) continue;
        this.op({ t: r.t, op: 'del', id: r.id });
        n++;
      }
      for (const ref of refs) {
        if (ref.kind === 'delete') this.op({ t: ref.t, op: 'del', id: ref.id });
        else {
          const d = liveData(this.state, ref.t, ref.id)!;
          this.putRecord(ref.t, { ...d, lines: ((d.lines as Rec[]) ?? []).map((l) => (isDemoId(l.itemId) ? { ...l, itemId: undefined } : l)) });
        }
      }
      this.batch!.detail = `${n} bản ghi mẫu${refs.length ? `, ${refs.length} bản ghi liên quan` : ''}`;
    });
    return n;
  }

  /**
   * Số bản ghi thật (không phải dữ liệu mẫu) của sổ — dùng để hỏi có chép sang sổ khác không.
   */
  realCount(): number {
    let n = 0;
    for (const r of this.state.records.values()) if (r.t !== 'company' && r.t !== 'reports' && !r.deleted && !isDemoId(r.id) && r.id !== OPENING_ID) n++;
    return n + (openingRows(this.state).length ? 1 : 0);
  }

  /**
   * Chép dữ liệu thật của sổ khác (vd. bản dùng thử trong trình duyệt) vào sổ này, thành MỘT commit.
   * Bản ghi trùng ID đã có thì bỏ qua (chép lại không ghi trùng); dữ liệu mẫu không chép.
   * Thông tin công ty chỉ chép khi sổ này còn là công ty mẫu; số dư đầu kỳ chỉ chép khi sổ này chưa có.
   */
  async importFrom(src: JsonStore, detail = ''): Promise<{ added: number; duplicates: number }> {
    let added = 0;
    let duplicates = 0;
    await this.transaction('Chép dữ liệu từ sổ khác', detail, async () => {
      const mine = companyOf(this.state);
      const theirs = companyOf(src.state);
      const sample = (name: string) => !name.trim() || name === DEMO_COMPANY_NAME;
      if (sample(mine.name) && !sample(theirs.name)) await this.saveCompany('', theirs);
      for (const t of [...KEYED_TABLES, 'manualEntries'] as const) {
        const rows = src.rows(t).filter((r) => !isDemoId(r.id));
        const r = await this.append('', t, rows);
        added += r.added;
        duplicates += r.duplicates;
      }
      const opening = openingRows(src.state);
      if (opening.length && !openingRows(this.state).length) {
        await this.replaceAll('', 'opening', opening);
        added++;
      }
      this.batch!.detail ||= `${added} bản ghi`;
    });
    return { added, duplicates };
  }

  /** Xoá toàn bộ dữ liệu thu chi / kế toán (giữ thông tin công ty). Máy khác cũng xoá theo khi đồng bộ. */
  async truncateAll(): Promise<void> {
    await this.transaction('Xoá toàn bộ dữ liệu', this.user ? `bởi ${this.user}` : '', () => {
      this.op({ t: '*', op: 'truncate' });
    });
  }

  /** Không hỏi "xoá dữ liệu mẫu trước khi nhập thật?" nữa (máy này). */
  async setDemoKeep(keep = true): Promise<void> {
    this.meta.demoKeep = keep;
    await this.persist.write({ meta: { demoKeep: keep } });
  }

  // =====================================================================
  // đồng bộ (task5.md mục 5)
  // =====================================================================
  /** Hẹn một lượt đồng bộ sau ms (gộp nhiều lần hẹn). */
  scheduleSync(ms = 2000): void {
    if (!this.log_) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.sync().catch(() => undefined);
    }, ms);
  }

  /** Gửi commit trên máy lên Drive, kéo commit của máy khác về. Chỉ một lượt chạy tại một thời điểm. */
  sync(): Promise<SyncStatus> {
    if (!this.log_) return Promise.resolve(this.status);
    this.syncing ??= this.runSync().finally(() => (this.syncing = null));
    return this.syncing;
  }

  private async runSync(): Promise<SyncStatus> {
    const log = this.log_!;
    await this.flush();
    await this.writing;
    this.setStatus({ phase: 'syncing' });
    try {
      await this.push(log);
      const pulled = await this.pull(log);
      await this.maybeDailyCopy(log);
      await this.maybeSnapshot(log);
      this.meta.lastSync = new Date(this.wall()).toISOString();
      await this.persist.write({ meta: { lastSync: this.meta.lastSync } });
      this.setStatus({ phase: 'idle', lastSync: this.meta.lastSync, needsUpdate: undefined });
      if (pulled) this.emit({ remote: true, commits: pulled });
    } catch (err) {
      const e = errorText(err);
      const newer = err instanceof DriveError && err.reason === 'newer_format';
      this.setStatus({ phase: e.offline ? 'offline' : 'error', error: e.text, needsLogin: e.login || undefined, needsUpdate: newer || undefined });
    }
    return this.status;
  }

  private async push(log: DriveLog): Promise<void> {
    for (const c of [...this.outbox]) {
      const retry = !!(c as Commit & { tried?: boolean }).tried;
      if (!retry) {
        (c as Commit & { tried?: boolean }).tried = true;
        await this.persist.write({ outboxAdd: [c] });
      }
      await log.putCommit(stripTried(c), retry);
      this.outbox = this.outbox.filter((x) => x.id !== c.id);
      await this.persist.write({ outboxRemove: [c.id] });
      this.setStatus({ phase: 'syncing' });
    }
  }

  /** Kéo commit mới về và gộp; trả về số commit của máy khác đã áp dụng. */
  private async pull(log: DriveLog): Promise<number> {
    let fresh = 0;
    if (!this.meta.cursor && !Object.keys(this.meta.covers).length) {
      // máy mới / lần đầu: lấy snapshot mới nhất trước
      const snap = await log.latestSnapshot();
      if (snap) {
        fresh += await this.loadSnapshot(snap.snapshot);
        // Bắt đầu từ mốc của snapshot: không liệt kê lại mọi commit từ ngày lập sổ (task6.md 1.2-A).
        if (snap.snapshot.cursor) {
          this.meta.cursor = snap.snapshot.cursor;
          await this.persist.write({ meta: { cursor: this.meta.cursor } });
        }
      }
    }
    const since = this.meta.cursor ? new Date(Date.parse(this.meta.cursor) - CURSOR_SKEW_MS).toISOString() : '';
    const files = await log.listCommits(since);
    const todo = files.filter((f) => {
      const p = parseCommitName(f.name);
      return p && !this.applied.has(`${p.device}:${p.seq}`) && p.seq > (this.meta.covers[p.device] ?? 0);
    });
    const commits: Commit[] = new Array(todo.length);
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const k = i++;
        commits[k] = await log.readJson<Commit>(todo[k].id);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PULL_PARALLEL, todo.length) }, worker));
    fresh += await this.applyRemote(commits.filter(Boolean));
    const latest = files.reduce((m, f) => (f.createdTime > m ? f.createdTime : m), this.meta.cursor);
    if (latest !== this.meta.cursor) {
      this.meta.cursor = latest;
      await this.persist.write({ meta: { cursor: latest } });
    }
    return fresh;
  }

  /** Áp commit của máy khác (đã sắp theo tên = theo HLC). */
  async applyRemote(commits: Commit[]): Promise<number> {
    const put = new Map<string, RecordRow>();
    const drop = new Set<string>();
    const applied: string[] = [];
    const log: LogRow[] = [];
    const flags: LateFlag[] = [];
    let n = 0;
    for (const c of [...commits].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const key = `${c.device}:${c.seq}`;
      if (this.applied.has(key)) continue;
      if ((c.v ?? 1) > STORE_FORMAT) throw new DriveError('Sổ có dữ liệu do bản app mới hơn ghi. Hãy cập nhật app để đồng bộ tiếp.', 0, 'newer_format');
      const lockedBefore = companyOf(this.state).lockedThrough;
      this.clock.observe(c.hlc);
      const r = applyCommit(this.state, c);
      for (const row of r.changed) {
        const k = recKey(row.t, row.id);
        put.set(k, row);
        drop.delete(k);
        const f = DATE_FIELD[row.t];
        const date = f && row.data ? String(row.data[f] ?? '') : '';
        if (lockedBefore && date && date <= lockedBefore && c.device !== this.meta.device && !row.deleted)
          flags.push({ commitId: c.id, t: row.t, id: row.id, date, lockedThrough: lockedBefore, user: c.user, at: c.at, action: c.action });
      }
      for (const k of r.dropped) {
        drop.add(k);
        put.delete(k);
      }
      this.applied.add(key);
      applied.push(key);
      if (c.action) log.push({ at: c.at, user: c.user, action: c.action, detail: c.detail });
      if (Array.isArray(c.log)) log.push(...c.log);
      n++;
    }
    if (!n) return 0;
    this.logRows.push(...log);
    this.meta.hlc = this.clock.last;
    this.meta.truncatedAt = this.state.truncatedAt;
    if (flags.length) this.meta.flags = [...this.meta.flags, ...flags].slice(-200);
    await this.persist.write({ meta: { hlc: this.meta.hlc, truncatedAt: this.meta.truncatedAt, flags: this.meta.flags }, put: [...put.values()], drop: [...drop], applied, log });
    this.bookCache = null;
    return n;
  }

  private async loadSnapshot(s: Snapshot): Promise<number> {
    if ((s.v ?? 1) > STORE_FORMAT) throw new DriveError('Sổ có dữ liệu do bản app mới hơn ghi. Hãy cập nhật app để mở sổ.', 0, 'newer_format');
    const r = mergeRecords(this.state, s.records, s.truncatedAt);
    this.clock.observe(s.hlc);
    for (const [d, n] of Object.entries(s.covers ?? {})) this.meta.covers[d] = Math.max(this.meta.covers[d] ?? 0, n);
    const seen = (Array.isArray(s.seen) ? s.seen : []).filter((k) => !this.applied.has(k));
    for (const k of seen) this.applied.add(k);
    this.meta.hlc = this.clock.last;
    this.meta.truncatedAt = this.state.truncatedAt;
    const have = new Set(this.logRows.map((l) => `${l.at}|${l.action}|${l.detail}`));
    const log = (s.log ?? []).filter((l) => !have.has(`${l.at}|${l.action}|${l.detail}`));
    this.logRows.push(...log);
    await this.persist.write({ meta: { covers: this.meta.covers, hlc: this.meta.hlc, truncatedAt: this.meta.truncatedAt }, put: r.changed, drop: r.dropped, applied: seen, log });
    this.bookCache = null;
    return r.changed.length ? 1 : 0;
  }

  // =====================================================================
  // bản sao đầu ngày (yesterday.json) + khôi phục
  // =====================================================================
  /**
   * Lần đồng bộ đầu tiên mỗi ngày (mở web / app): nếu trên Drive chưa có bản sao của hôm nay thì chụp toàn bộ sổ ghi đè
   * vào yesterday.json. Chỉ chụp khi trong sổ chưa có thay đổi nào từ 0h hôm nay (giờ VN) — nếu đã có (ví dụ máy
   * offline sửa từ sáng rồi mới đồng bộ) thì giữ bản sao cũ, để không ghi đè bản tốt bằng dữ liệu có thể đã nhập sai.
   */
  private async maybeDailyCopy(log: DriveLog): Promise<void> {
    const today = isoToday(this.wall());
    if (this.meta.dailyDay === today || this.readOnly || this.empty) return;
    const done = async () => {
      this.meta.dailyDay = today;
      await this.persist.write({ meta: { dailyDay: today } });
    };
    try {
      const cur = await log.findDaily();
      if (cur && cur.day >= today) return await done();
      const cut = hlcString(vnMidnight(today), 0, '');
      for (const r of this.state.records.values()) if (r.hlc >= cut) return await done();
      const copy: DailyCopy = {
        v: STORE_FORMAT,
        day: today,
        at: new Date(this.wall()).toISOString(),
        device: this.meta.device,
        user: this.user || undefined,
        hlc: this.clock.last,
        truncatedAt: this.state.truncatedAt,
        records: [...this.state.records.values()],
      };
      await log.putDaily(copy, cur?.id);
      await done();
    } catch (err) {
      // chỉ có quyền xem: không ghi được, để máy của người nhập liệu ghi. Lỗi khác: thử lại ở lần đồng bộ sau.
      if (err instanceof DriveError && err.status === 403) return await done();
      console.warn('[sổ] không ghi được bản sao đầu ngày', err);
    }
  }

  /** Đọc bản sao đầu ngày trên Drive (null = chưa có). */
  async loadDailyCopy(): Promise<DailyCopy | null> {
    const log = this.log_;
    if (!log) return null;
    const f = await log.findDaily();
    if (!f) return null;
    const copy = await log.readJson<DailyCopy>(f.id);
    if ((copy.v ?? 1) > STORE_FORMAT) throw new DriveError('Bản sao do bản app mới hơn ghi. Hãy cập nhật app để khôi phục.', 0, 'newer_format');
    return Array.isArray(copy.records) ? copy : null;
  }

  private summarize(d: RestoreDiff, copy: Pick<DailyCopy, 'day' | 'at'>): RestorePreview {
    const tables = Object.entries(d.tables).map(([table, n]) => ({ table, label: TABLE_LABEL[table] ?? table, ...n }));
    const sum = (k: 'added' | 'removed' | 'changed') => tables.reduce((s, x) => s + x[k], 0);
    return { day: copy.day, at: copy.at, added: sum('added'), removed: sum('removed'), changed: sum('changed'), tables };
  }

  /** Xem trước: khôi phục về bản sao đầu ngày sẽ đổi những gì (null = chưa có bản sao). */
  async previewRestore(): Promise<RestorePreview | null> {
    await this.flush();
    const copy = await this.loadDailyCopy();
    return copy ? this.summarize(restoreDiff(this.state, copy.records), copy) : null;
  }

  /**
   * Đưa sổ về đúng bản sao đầu ngày, bằng MỘT commit mới (đồng bộ sang mọi máy như mọi lần ghi khác; lịch sử cũ giữ
   * nguyên). Trả về trạng thái trước khi khôi phục để hoàn tác.
   */
  async restoreDaily(): Promise<RestoreResult | null> {
    await this.sync(); // lấy thay đổi mới nhất của máy khác trước khi so
    const copy = await this.loadDailyCopy();
    if (!copy) return null;
    const before = [...this.state.records.values()];
    const preview = await this.applyRecords(copy.records, 'Khôi phục dữ liệu', `về đầu ngày ${fmtDate(copy.day)}`, copy);
    return { ...preview, before };
  }

  /** Hoàn tác một lần khôi phục (truyền `before` của restoreDaily). */
  async undoRestore(before: RecordRow[]): Promise<RestorePreview> {
    return this.applyRecords(before, 'Hoàn tác khôi phục', '', { day: isoToday(this.wall()), at: new Date(this.wall()).toISOString() });
  }

  private async applyRecords(target: RecordRow[], action: string, detail: string, copy: Pick<DailyCopy, 'day' | 'at'>): Promise<RestorePreview> {
    await this.flush();
    const d = restoreDiff(this.state, target);
    const preview = this.summarize(d, copy);
    if (!d.ops.length) return preview;
    const counts = [preview.added && `lấy lại ${preview.added}`, preview.removed && `bỏ ${preview.removed}`, preview.changed && `trả lại ${preview.changed}`].filter(Boolean).join(', ');
    await this.transaction(action, [detail, counts && `${counts} dòng`].filter(Boolean).join(' · '), () => {
      for (const op of d.ops) this.op(op);
    });
    await this.sync(); // gửi ngay để máy khác thấy (offline: commit nằm trong hàng chờ, gửi khi có mạng)
    return preview;
  }

  /** seq liền mạch lớn nhất đã áp dụng của từng thiết bị. */
  private coversNow(): Record<string, number> {
    const out = { ...this.meta.covers };
    const devices = new Set([...Object.keys(out), ...[...this.applied].map((k) => k.slice(0, k.lastIndexOf(':')))]);
    for (const d of devices) {
      let n = out[d] ?? 0;
      while (this.applied.has(`${d}:${n + 1}`)) n++;
      if (n) out[d] = n;
    }
    return out;
  }

  /** Commit đã áp dụng nằm sau chỗ hổng của `covers` (ghi vào snapshot để máy mới khỏi tải lại). */
  private seenBeyond(covers: Record<string, number>): string[] | undefined {
    const out: string[] = [];
    for (const k of this.applied) {
      const i = k.lastIndexOf(':');
      if (Number(k.slice(i + 1)) > (covers[k.slice(0, i)] ?? 0)) out.push(k);
    }
    return out.length ? out : undefined;
  }

  /** Số commit chưa có trong snapshot nào. */
  uncovered(): number {
    let n = 0;
    for (const k of this.applied) {
      const i = k.lastIndexOf(':');
      if (Number(k.slice(i + 1)) > (this.meta.covers[k.slice(0, i)] ?? 0)) n++;
    }
    return n;
  }

  private async maybeSnapshot(log: DriveLog): Promise<void> {
    const un = this.uncovered();
    if (!un) return;
    const age = this.meta.lastSnapshotAt ? this.wall() - Date.parse(this.meta.lastSnapshotAt) : Infinity;
    if (un < this.snapshotEvery && !(age > SNAPSHOT_MAX_AGE && un >= 20)) return;
    await this.createSnapshot(log);
  }

  /** Ghi trạng thái đầy đủ lên Drive (máy mới chỉ cần tải snapshot + vài commit). */
  async createSnapshot(log = this.log_): Promise<void> {
    if (!log) return;
    const covers = this.coversNow();
    const s: Snapshot = {
      v: STORE_FORMAT,
      hlc: this.clock.now(),
      device: this.meta.device,
      at: new Date(this.wall()).toISOString(),
      covers,
      cursor: this.meta.cursor || undefined,
      seen: this.seenBeyond(covers),
      truncatedAt: this.state.truncatedAt,
      records: [...this.state.records.values()],
      log: this.logRows.slice(-500),
    };
    await log.putSnapshot(s);
    await log.pruneSnapshots(this.meta.device).catch(() => undefined);
    this.meta.covers = covers;
    this.meta.lastSnapshotAt = s.at;
    this.meta.hlc = this.clock.last;
    await this.persist.write({ meta: { covers, lastSnapshotAt: s.at, hlc: this.meta.hlc } });
  }

  /**
   * Thư mục sổ trên Drive bị xoá mà máy còn dữ liệu: tạo lại sổ trên Drive từ dữ liệu trên máy (một snapshot).
   */
  async restoreTo(log: DriveLog): Promise<void> {
    this.log_ = log;
    this.meta.covers = {};
    this.meta.cursor = '';
    await this.createSnapshot(log);
    await this.persist.write({ meta: { cursor: '' } });
    await this.sync();
  }
}

const stripTried = (c: Commit): Commit => {
  const { tried: _t, ...rest } = c as Commit & { tried?: boolean };
  return rest;
};
const fmtMoney = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('vi-VN') : String(v ?? ''));
const fmtDate = (v: unknown) => {
  const s = String(v ?? '');
  return /^\d{8}$/.test(s) ? `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}` : s;
};
/** 0h (giờ Việt Nam) của ngày yyyymmdd, ms */
function vnMidnight(day: string): number {
  return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8))) - 7 * 3_600_000;
}
/** yyyymmdd theo giờ Việt Nam */
function isoToday(ms: number): string {
  const d = new Date(ms + 7 * 3_600_000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Dùng trong kiểm thử / công cụ: JsonStore cho một DriveClient + thư mục sổ. */
export async function openDriveStore(drive: DriveClient, folderId: string, persist: LocalPersist, opts: Omit<JsonStoreOptions, 'persist' | 'log'> = {}): Promise<JsonStore> {
  const log = await DriveLog.open(drive, folderId);
  return JsonStore.open({ ...opts, persist, log, bookId: log.bookId });
}
