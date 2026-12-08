// Dữ liệu sổ JSON lưu trên máy (task5.md mục 4): meta, bản ghi đã gộp, commit đã áp dụng, hàng chờ gửi (outbox),
// nhật ký sổ. Mỗi lần ghi là MỘT transaction: bản ghi + outbox cùng có hoặc cùng không.
//   - MemoryPersist: cho kiểm thử (Node).
//   - IdbPersist: IndexedDB của trình duyệt / WebView điện thoại (API gốc, không cần thư viện).
import type { Commit, LogRow, RecordRow } from './ops.ts';
import { recKey } from './ops.ts';

export const LOG_KEEP = 2000;

export interface PersistData {
  meta: Record<string, unknown>;
  records: RecordRow[];
  /** Khoá "<thiết bị>:<seq>" của commit đã áp dụng */
  applied: string[];
  outbox: Commit[];
  log: LogRow[];
}

export interface PersistBatch {
  meta?: Record<string, unknown>;
  put?: RecordRow[];
  /** Khoá bản ghi `${t}/${id}` xoá hẳn (truncate) */
  drop?: string[];
  applied?: string[];
  outboxAdd?: Commit[];
  outboxRemove?: string[];
  log?: LogRow[];
}

export interface LocalPersist {
  load(): Promise<PersistData>;
  write(batch: PersistBatch): Promise<void>;
  /** Xoá sạch dữ liệu sổ trên máy (giữ meta.device) */
  reset(): Promise<void>;
}

const bySeq = (a: Commit, b: Commit) => a.seq - b.seq;

export class MemoryPersist implements LocalPersist {
  meta: Record<string, unknown> = {};
  records = new Map<string, RecordRow>();
  applied = new Set<string>();
  outbox = new Map<string, Commit>();
  log: LogRow[] = [];
  writes = 0;

  async load(): Promise<PersistData> {
    const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
    return { meta: copy(this.meta), records: copy([...this.records.values()]), applied: [...this.applied], outbox: copy([...this.outbox.values()].sort(bySeq)), log: copy(this.log) };
  }

  async write(b: PersistBatch): Promise<void> {
    this.writes++;
    const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
    if (b.meta) Object.assign(this.meta, copy(b.meta));
    for (const k of b.drop ?? []) this.records.delete(k);
    for (const r of b.put ?? []) this.records.set(recKey(r.t, r.id), copy(r));
    for (const k of b.applied ?? []) this.applied.add(k);
    for (const c of b.outboxAdd ?? []) this.outbox.set(c.id, copy(c));
    for (const id of b.outboxRemove ?? []) this.outbox.delete(id);
    if (b.log?.length) this.log = [...this.log, ...copy(b.log)].slice(-LOG_KEEP);
  }

  async reset(): Promise<void> {
    const device = this.meta.device;
    this.meta = device ? { device } : {};
    this.records.clear();
    this.applied.clear();
    this.outbox.clear();
    this.log = [];
  }
}

// ---------- IndexedDB ----------
const STORES = ['meta', 'records', 'applied', 'outbox', 'log'] as const;

const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export class IdbPersist implements LocalPersist {
  readonly name: string;
  private db: Promise<IDBDatabase> | null = null;

  constructor(name: string) {
    this.name = name;
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('records')) db.createObjectStore('records');
        if (!db.objectStoreNames.contains('applied')) db.createObjectStore('applied');
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('log')) db.createObjectStore('log', { autoIncrement: true });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('IndexedDB đang bị một tab khác giữ. Đóng các tab cũ của app rồi thử lại.'));
    });
    return this.db;
  }

  async load(): Promise<PersistData> {
    const db = await this.open();
    const tx = db.transaction([...STORES], 'readonly');
    const metaStore = tx.objectStore('meta');
    const [keys, values, records, applied, outbox, log] = await Promise.all([
      req(metaStore.getAllKeys()),
      req(metaStore.getAll()),
      req(tx.objectStore('records').getAll()),
      req(tx.objectStore('applied').getAllKeys()),
      req(tx.objectStore('outbox').getAll()),
      req(tx.objectStore('log').getAll()),
    ]);
    const meta: Record<string, unknown> = {};
    keys.forEach((k, i) => (meta[String(k)] = values[i]));
    return { meta, records: records as RecordRow[], applied: applied.map(String), outbox: (outbox as Commit[]).sort(bySeq), log: (log as LogRow[]).slice(-LOG_KEEP) };
  }

  async write(b: PersistBatch): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([...STORES], 'readwrite');
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB: ghi bị huỷ (có thể hết dung lượng).'));
    });
    if (b.meta) for (const [k, v] of Object.entries(b.meta)) tx.objectStore('meta').put(v, k);
    const recs = tx.objectStore('records');
    for (const k of b.drop ?? []) recs.delete(k);
    for (const r of b.put ?? []) recs.put(r, recKey(r.t, r.id));
    for (const k of b.applied ?? []) tx.objectStore('applied').put(1, k);
    for (const c of b.outboxAdd ?? []) tx.objectStore('outbox').put(c);
    for (const id of b.outboxRemove ?? []) tx.objectStore('outbox').delete(id);
    if (b.log?.length) {
      const logs = tx.objectStore('log');
      for (const l of b.log) logs.add(l);
      // giữ khoảng LOG_KEEP dòng gần nhất
      const n = await req(logs.count());
      if (n > LOG_KEEP + 500) {
        let drop = n - LOG_KEEP;
        const cur = logs.openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (!c || drop-- <= 0) return;
          c.delete();
          c.continue();
        };
      }
    }
    await done;
  }

  async reset(): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([...STORES], 'readwrite');
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const device = await req(tx.objectStore('meta').get('device'));
    for (const s of STORES) tx.objectStore(s).clear();
    if (device) tx.objectStore('meta').put(device, 'device');
    await done;
  }
}

/** Tên IndexedDB của một sổ. */
export const idbNameOf = (bookId: string) => `docvault-book-${bookId}`;
