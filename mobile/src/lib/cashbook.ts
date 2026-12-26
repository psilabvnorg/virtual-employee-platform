// Thu chi trên điện thoại = sổ chung với web (Kế toán): nhật ký commit JSON trên Drive PSI_DOCS/.data/book-<id>/
// (task5.md), bản sao trong IndexedDB của máy. Logic ghi sổ nằm trong docvault-core (store/ + accounting/cashbook.ts)
// — web và điện thoại ghi giống hệt nhau.
//
// Ghi một khoản = một commit vào sổ trên máy ngay (offline vẫn thấy trong danh sách), JsonStore tự gửi lên Drive khi có
// mạng. Ảnh / PDF chứng từ vào hàng đợi riêng (IndexedDB "doc-vault-cashdocs"): có mạng thì tải lên kho hồ sơ
// (Hop_dong_va_hoa_don/<năm>/Q<n>) rồi gắn link vào dòng sổ — dòng hiện "chờ chứng từ" tới lúc đó.
import { useEffect, useState } from 'react';
import { openDB, type IDBPDatabase } from 'idb';
import {
  type Book,
  type CashAccount,
  type CashFile,
  type CashFileKind,
  addCashFile,
  cashTxFiles,
  cashFileMeta,
  removeCashFile,
  type CashTxInput,
  type JsonBookSettings,
  type JsonStore,
  type RestorePreview,
  type RestoreResult,
  type SyncStatus,
  appendCashTx,
  deleteCashTx,
  editCashTx,
  saveCashAccount,
  bookExportName,
  bookWorkbook,
  cashDocMeta,
  tagsFor,
  type DocMeta,
  cashTxRecords,
  defaultVatOf,
  exportRange,
  IdbPersist,
  idbNameOf,
  openCachedJsonBook,
  openJsonBook,
  randomId,
  toYmd,
} from 'docvault-core';
import { getStoredUser } from '../hooks/useGoogleAuth';
import { ensureRoot, getDrive, isSignedIn } from './drive';
import { cachedConfig } from './tags';

const SETTINGS_KEY = 'cashbook-json';
const COMPANY_KEY = 'cashbook-company';
const MEMOS_KEY = 'cashbook-memos';
const SOURCE = 'mobile';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const writeJson = (key: string, v: unknown) => localStorage.setItem(key, JSON.stringify(v));

export const online = () => navigator.onLine && isSignedIn();
const today = () => toYmd(new Date());

// ---------- mở sổ (một lần mỗi phiên) ----------
const persistFor = (bookId: string) => new IdbPersist(idbNameOf(bookId));
// user = Gmail đang đăng nhập: nhiều nhân viên cùng nhập sổ công ty thì nhật ký ghi đúng người.
const openOpts = () => ({ persistFor, user: getStoredUser()?.email || SOURCE, source: SOURCE, devicePrefix: 'mob' });

let store: JsonStore | null = null;
let opening: Promise<JsonStore> | null = null;
const bookListeners = new Set<() => void>();
const notifyBook = () => bookListeners.forEach((l) => l());

export function getSettings(): JsonBookSettings | null {
  return readJson<JsonBookSettings | null>(SETTINGS_KEY, null);
}

function attach(s: JsonStore): JsonStore {
  store = s;
  const remember = () => {
    const c = s.bookSync().company;
    writeJson(COMPANY_KEY, { name: c.name, taxCode: c.taxCode, defaultVat: defaultVatOf(c) });
  };
  remember();
  s.onChange(() => {
    remember();
    notifyBook();
  });
  s.onStatus(notifyBook);
  notifyBook();
  return s;
}

/**
 * Sổ của tài khoản Google này. Có mạng: tìm / tạo / chuyển từ Google Sheets cũ (openJsonBook, như web).
 * Offline: mở bản trên máy theo vị trí đã nhớ. Chưa từng mở sổ mà offline → lỗi 'offline'.
 */
export function getBook(): Promise<JsonStore> {
  if (store) return Promise.resolve(store);
  opening ??= (async () => {
    const cached = getSettings();
    if (online()) {
      try {
        const root = await ensureRoot();
        const o = await openJsonBook(getDrive(), root.id, { ...openOpts(), today: today() });
        writeJson(SETTINGS_KEY, o.settings);
        return attach(o.store);
      } catch (err) {
        if (!cached) throw err;
        console.error('[sổ] mở trên Drive lỗi, dùng bản trên máy', err);
      }
    }
    if (!cached) throw new Error('offline');
    return attach(await openCachedJsonBook(getDrive(), cached, openOpts()));
  })().finally(() => (opening = null));
  return opening;
}

/** Thông tin công ty nhớ từ lần mở sổ trước (mở form ngay, không chờ sổ). */
export function cachedCompany(): { name: string; taxCode?: string; defaultVat: string } | null {
  return readJson<{ name: string; taxCode?: string; defaultVat: string } | null>(COMPANY_KEY, null);
}

export interface BookView {
  store: JsonStore | null;
  book: Book | null;
  status: SyncStatus | null;
  error: string;
}

/** Sổ đang mở + trạng thái đồng bộ (tự vẽ lại khi sổ đổi — kể cả do máy khác ghi). */
export function useBook(): BookView {
  const [view, setView] = useState<BookView>(() => ({ store, book: store?.bookSync() ?? null, status: store ? { ...store.status } : null, error: '' }));
  useEffect(() => {
    let alive = true;
    const paint = () => alive && store && setView({ store, book: store.bookSync(), status: { ...store.status }, error: '' });
    bookListeners.add(paint);
    getBook()
      .then(paint)
      .catch((err) => alive && setView((v) => ({ ...v, error: err instanceof Error ? err.message : String(err) })));
    return () => {
      alive = false;
      bookListeners.delete(paint);
    };
  }, []);
  return view;
}

/** Đồng bộ ngay (nút "Đồng bộ ngay" / kéo để tải lại): gửi + nhận commit, gửi chứng từ đang chờ. */
export async function syncNow(): Promise<SyncStatus> {
  const s = await getBook();
  const st = await s.sync();
  await drainDocs().catch(console.error);
  return st;
}

/**
 * Đồng bộ ngầm: khi mở app, khi có mạng lại, khi quay lại app, mỗi 60 giây.
 * JsonStore tự hẹn gửi 2 giây sau mỗi lần ghi.
 */
export function useBookSync() {
  useEffect(() => {
    const run = () => {
      if (!isSignedIn() && !getSettings()) return;
      void migrateOldQueue()
        .then(async () => {
          if (online()) await syncNow();
          else await getBook();
        })
        .catch((err) => err instanceof Error && err.message === 'offline' ? undefined : console.error('[sổ] đồng bộ', err));
    };
    run();
    const onVis = () => document.visibilityState === 'visible' && run();
    const timer = setInterval(() => document.visibilityState === 'visible' && online() && run(), 60_000);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
}

// ---------- thông tin công ty ----------
/** Đổi thuế suất GTGT mặc định (ghi vào sổ chung → web dùng theo). Offline vẫn ghi, có mạng tự gửi. */
export async function saveDefaultVat(rate: string): Promise<void> {
  const s = await getBook();
  await s.saveCompany('', { ...s.bookSync().company, defaultVat: rate });
}

// ---------- dữ liệu mẫu / xoá dữ liệu (dùng chung với web: Thiết lập → Dữ liệu) ----------
export async function createDemo(): Promise<number> {
  return (await getBook()).createDemo(today());
}
export async function removeDemo(): Promise<number> {
  return (await getBook()).removeDemo({ withRefs: true });
}
export async function keepDemo(): Promise<void> {
  await (await getBook()).setDemoKeep(true);
}
/** Xoá toàn bộ dữ liệu thu chi / kế toán (giữ thông tin công ty) — các máy khác xoá theo khi đồng bộ. */
export async function truncateAll(): Promise<void> {
  const s = await getBook();
  await s.truncateAll();
  await (await getDocsDb()).clear(DOCS);
  notifyDocs();
}

/** Khôi phục về bản sao đầu ngày (yesterday.json, app tự lưu lần mở đầu tiên mỗi ngày): xem trước / làm / hoàn tác. */
export async function previewRestore(): Promise<RestorePreview | null> {
  const s = await getBook();
  await s.sync();
  return s.previewRestore();
}
export async function restoreDaily(): Promise<RestoreResult | null> {
  return (await getBook()).restoreDaily();
}
export async function undoRestore(before: RestoreResult['before']): Promise<void> {
  await (await getBook()).undoRestore(before);
}

/** File Excel (.xlsx) của sổ — chạy cả khi offline. */
export async function exportExcel(scope: 'cash' | 'full' = 'cash'): Promise<{ name: string; blob: Blob }> {
  const s = await getBook();
  const book = s.bookSync();
  const range = exportRange(book, '', '', today());
  const bytes = bookWorkbook(book, {
    from: range.from,
    to: range.to,
    scope,
    tags: tagsFor('hop_dong_va_hoa_don', cachedConfig()),
    meta: { company: book.company, preparedBy: s.user, preparedAt: new Date().toLocaleString('vi-VN', { hour12: false }), log: await s.readLog() },
  });
  return { name: bookExportName(book.company, range.from, range.to), blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) };
}

// ---------- nội dung đã nhập gần đây (gợi ý khi gõ) ----------
export function recentMemos(): string[] {
  return readJson<string[]>(MEMOS_KEY, []);
}
function rememberMemo(memo: string) {
  const r = memo.trim();
  if (!r) return;
  writeJson(MEMOS_KEY, [r, ...recentMemos().filter((x) => x.toLowerCase() !== r.toLowerCase())].slice(0, 40));
}

// ---------- hàng đợi file đính kèm (hoá đơn, hợp đồng…) ----------
// Mỗi file một mục, khoá `<ID khoản>#<ID file>`: lưu PDF trên máy trước, có mạng thì tải lên Drive rồi thêm vào bảng
// cashFiles của sổ (addCashFile). Mục kiểu cũ (khoá = ID khoản, không có fileKind) vẫn gửi theo cách cũ: gắn link
// vào docUrl / pdfUrl của bản ghi.
export interface PendingDoc {
  id: string;
  /** Có: file đính kèm (cách mới). Không: chứng từ kiểu cũ */
  fileKind?: CashFileKind;
  fileId?: string;
  docType?: string;
  /** Tên file / thư mục trên Drive */
  meta?: DocMeta;
  /** Kiểu cũ: bảng + ID dòng chính trong sổ, và trường chứa link */
  table?: 'purchases' | 'sales' | 'others';
  recordId?: string;
  field?: 'pdfUrl' | 'docUrl';
  input: Pick<CashTxInput, 'flow' | 'kind' | 'date' | 'memo' | 'party' | 'amount'>;
  tag: string;
  docName: string;
  /** ArrayBuffer thay vì Blob: WKWebView cũ lưu Blob vào IndexedDB không ổn định. */
  pdf: ArrayBuffer;
  /** Đã tải lên mà chưa gắn vào sổ (gửi lại không tải lần hai) */
  url?: string;
  /** Tên file Drive đặt khi tải lên */
  uploadedName?: string;
  /** Kiểu cũ: thay chứng từ cũ */
  replace?: boolean;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

const DOCS_DB = 'doc-vault-cashdocs';
const DOCS = 'docs';
let docsDb: Promise<IDBPDatabase> | null = null;
function getDocsDb() {
  docsDb ??= openDB(DOCS_DB, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(DOCS)) db.createObjectStore(DOCS, { keyPath: 'id' });
    },
  });
  return docsDb;
}
/** ID khoản thu chi của một mục trong hàng đợi */
export const docBase = (docId: string) => docId.split('#')[0];
export const isContractDoc = (d: Pick<PendingDoc, 'fileKind'>) => d.fileKind === 'contract';
const docListeners = new Set<() => void>();
const notifyDocs = () => docListeners.forEach((l) => l());

export async function listPendingDocs(): Promise<PendingDoc[]> {
  const all = (await (await getDocsDb()).getAll(DOCS)) as PendingDoc[];
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export async function removePendingDoc(id: string) {
  await (await getDocsDb()).delete(DOCS, id);
  notifyDocs();
}

/** Tải một file lên kho hồ sơ rồi gắn vào khoản thu chi. */
async function sendDoc(item: PendingDoc): Promise<void> {
  const db = await getDocsDb();
  const s = await getBook();
  const base = docBase(item.id);
  if (!item.url) {
    const root = await ensureRoot();
    const up = await getDrive().uploadDoc({
      rootId: root.id,
      meta: item.meta ?? cashDocMeta(item.input, { tag: item.tag, docName: item.docName }),
      pdf: new Uint8Array(item.pdf),
      description: `Thu chi · ${item.input.flow} — ${item.input.memo}${isContractDoc(item) ? ' (hợp đồng / giấy tờ liên quan)' : ''}`,
      extraAppProperties: { ketoan_tc: base },
    });
    item = { ...item, url: up.webViewLink, uploadedName: up.name };
    await db.put(DOCS, item);
  }
  await s.sync(); // lấy bản mới nhất (máy khác có thể vừa sửa / xoá)
  if (item.fileKind) {
    // Luôn ghi vào bảng file (kể cả khoản kế toán đã sửa ở chế độ đầy đủ); khoản đã bị xoá thì bản ghi file không hiện ở đâu
    await addCashFile(s, base, { id: item.fileId, kind: item.fileKind, url: item.url!, name: item.uploadedName, docType: item.docType, addedAt: item.createdAt });
  } else if (item.table && item.field) {
    const cur = s.rows(item.table).find((r) => r.id === item.recordId);
    if (cur && (!cur[item.field] || item.replace) && cur[item.field] !== item.url) {
      await s.transaction('Gắn chứng từ', item.input.memo, (st) => st.update('', item.table!, { ...cur, [item.field!]: item.url }, SOURCE));
    }
  }
  await db.delete(DOCS, item.id);
}

let draining: Promise<number> | null = null;
/** Gửi lần lượt các chứng từ đang chờ. Chỉ một lượt chạy tại một thời điểm. */
export function drainDocs(): Promise<number> {
  if (draining) return draining;
  draining = (async () => {
    if (!online()) return 0;
    let done = 0;
    const db = await getDocsDb();
    for (const item of (await listPendingDocs()).reverse()) {
      try {
        await sendDoc(item);
        done++;
      } catch (err) {
        const latest = ((await db.get(DOCS, item.id)) as PendingDoc | undefined) ?? item;
        await db.put(DOCS, { ...latest, attempts: latest.attempts + 1, lastError: err instanceof Error ? err.message : String(err) });
        console.error('[thu chi] gửi chứng từ lỗi', item.id, err);
      } finally {
        notifyDocs();
      }
    }
    return done;
  })().finally(() => (draining = null));
  return draining;
}

/** Chứng từ đang chờ gửi (tự cập nhật). */
export function usePendingDocs(): PendingDoc[] {
  const [items, setItems] = useState<PendingDoc[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => listPendingDocs().then((x) => alive && setItems(x)).catch(() => {});
    docListeners.add(load);
    load();
    return () => {
      alive = false;
      docListeners.delete(load);
    };
  }, []);
  return items;
}

// ---------- ghi khoản thu / chi ----------
/** File chọn trên màn nhập: hoá đơn / chứng từ, hoặc hợp đồng / giấy tờ liên quan (lưu như "Lưu tài liệu"). */
export interface NewCashFile {
  kind: CashFileKind;
  pdf: Blob;
  /** Hợp đồng: hop_dong, phu_luc_hop_dong, co_cq, khac… */
  docType?: string;
  /** Tên gợi nhớ; trống thì dùng nội dung khoản thu chi */
  name?: string;
}

export interface CashEntry extends Omit<CashTxInput, 'id' | 'docUrl'> {
  tag: string;
  /** File đính kèm (tuỳ chọn) */
  files: NewCashFile[];
}

/**
 * Lưu khoản thu / chi: ghi vào sổ trên máy ngay (một commit), file đính kèm vào hàng đợi; có mạng thì gửi luôn.
 * 'synced': sổ và file đều đã lên Drive. 'queued': đã lưu trên máy, sẽ tự gửi.
 */
export async function recordCash(entry: CashEntry): Promise<'synced' | 'queued'> {
  const { tag, files, ...rest } = entry;
  const s = await getBook();
  const company = s.bookSync().company;
  const input: CashTxInput = { ...rest, ...(tag ? { tag } : {}), id: randomId(), memo: rest.memo.trim(), party: rest.party?.trim() || undefined };
  const accounts = s.bookSync().cashAccounts ?? [];
  await s.transaction(`${input.flow === 'Thu' ? 'Thu' : 'Chi'} tiền`, input.memo, (st) => appendCashTx(st, '', company, input, SOURCE, accounts));
  rememberMemo(entry.memo);
  if (input.accountId) rememberAccount(input.flow, input.accountId);
  for (const f of files) await queueFile(input, f, tag);
  return finish(s, input.id, files.length > 0);
}

async function queueFile(input: CashTxInput, f: NewCashFile, tag: string) {
  const fileId = randomId('cf_');
  const item: PendingDoc = {
    id: `${input.id}#${fileId}`,
    fileKind: f.kind,
    fileId,
    docType: f.kind === 'contract' ? f.docType || 'hop_dong' : undefined,
    meta: cashFileMeta(input, f, tag),
    input: { flow: input.flow, kind: input.kind, date: input.date, memo: input.memo, party: input.party, amount: input.amount },
    tag,
    docName: f.name ?? '',
    pdf: await f.pdf.arrayBuffer(),
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  await (await getDocsDb()).put(DOCS, item);
  notifyDocs();
}

async function finish(s: JsonStore, id: string, pdf: boolean): Promise<'synced' | 'queued'> {
  if (!online()) return 'queued';
  const st = await s.sync();
  if (pdf) await drainDocs().catch(() => 0);
  const docsLeft = pdf ? (await listPendingDocs()).some((d) => docBase(d.id) === id) : false;
  return st.pending === 0 && st.phase !== 'error' && !docsLeft ? 'synced' : 'queued';
}

// ---------- sửa / xoá khoản thu chi, tài khoản tiền (task6.md §2, §3) ----------
const LAST_ACCOUNT_KEY = (flow: string) => `cashbook-last-account-${flow}`;
export const lastAccount = (flow: string): string | null => localStorage.getItem(LAST_ACCOUNT_KEY(flow));
const rememberAccount = (flow: string, id: string) => localStorage.setItem(LAST_ACCOUNT_KEY(flow), id);

/**
 * Sửa khoản thu / chi (một commit trên máy, đồng bộ khi có mạng). `files` = file thêm vào khoản (không thay file cũ —
 * xoá file cũ bằng removeCashTxFile). Chứng từ kiểu cũ đang chờ gửi được trỏ sang dòng mới nếu đổi loại.
 */
export async function editCash(base: string, patch: Partial<CashTxInput>, tag: string, files: NewCashFile[] = []): Promise<'synced' | 'queued'> {
  const s = await getBook();
  const b = s.bookSync();
  const r = await editCashTx(s, b.company, base, { ...patch, memo: patch.memo?.trim(), party: patch.party?.trim() || undefined }, b.cashAccounts ?? []);
  if (patch.accountId && patch.flow) rememberAccount(patch.flow, patch.accountId);
  const input: CashTxInput = { ...(patch as CashTxInput), id: base };
  const db = await getDocsDb();
  const waiting = (await db.get(DOCS, base)) as PendingDoc | undefined;
  if (waiting && !waiting.fileKind) {
    const isInv = input.kind === 'inv';
    await db.put(DOCS, { ...waiting, table: isInv ? (input.flow === 'Chi' ? 'purchases' : 'sales') : 'others', recordId: r.mainId, field: isInv ? 'pdfUrl' : 'docUrl' } satisfies PendingDoc);
    notifyDocs();
  }
  for (const f of files) await queueFile(input, f, tag);
  return finish(s, base, files.length > 0 || !!waiting);
}

/** File của một khoản: đã có trong sổ (gồm link cũ) + đang chờ gửi trên máy này. */
export function txFilesOf(s: JsonStore | null, base: string, pending: PendingDoc[]): { files: CashFile[]; waiting: PendingDoc[] } {
  return { files: s ? cashTxFiles(s, base) : [], waiting: pending.filter((d) => docBase(d.id) === base) };
}

/** Bỏ một file khỏi khoản (file trên Drive giữ nguyên). Đang chờ gửi thì bỏ khỏi hàng đợi. */
export async function removeCashTxFile(base: string, fileId: string, pendingId?: string): Promise<void> {
  if (pendingId) return removePendingDoc(pendingId);
  const s = await getBook();
  await removeCashFile(s, base, fileId);
  if (online()) void s.sync();
}

export async function deleteCash(base: string): Promise<void> {
  const s = await getBook();
  await deleteCashTx(s, s.bookSync().company, base);
  for (const d of await listPendingDocs()) if (docBase(d.id) === base) await removePendingDoc(d.id).catch(() => undefined);
  if (online()) void s.sync();
}

/** Thêm / sửa tài khoản tiền (đồng bộ cho web và máy khác). */
export async function saveAccount(x: Partial<CashAccount>): Promise<CashAccount> {
  const s = await getBook();
  const acc = await saveCashAccount(s, x);
  if (online()) void s.sync();
  return acc;
}

/** Kiểm tra trước khi lưu (cùng luật với lúc ghi): trả thông báo lỗi hoặc ''. */
export function checkCash(entry: Omit<CashEntry, 'tag' | 'docName' | 'pdf'>): string {
  const c = store?.bookSync().company;
  if (!c) return '';
  try {
    cashTxRecords(c, { ...entry, id: 'check', memo: entry.memo.trim() }, store?.bookSync().cashAccounts ?? []);
    return '';
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

// ---------- hàng đợi của bản cũ (sổ Google Sheets) → sổ JSON, một lần ----------
interface OldPending {
  id: string;
  input: CashTxInput;
  tag: string;
  docName: string;
  pdf: ArrayBuffer | null;
  createdAt: string;
}
let migrated = false;
/**
 * Bản trước ghi khoản thu chi vào hàng đợi "doc-vault-cashbook" rồi mới ghi Google Sheets. Khoản nào còn kẹt
 * (chưa gửi được) chuyển vào sổ JSON, cùng ID → không trùng nếu sổ cũ đã kịp có dòng đó (đã chuyển sang khi nâng cấp).
 */
async function migrateOldQueue(): Promise<void> {
  if (migrated) return;
  // WebView cũ chưa có indexedDB.databases(): khi đó mở thẳng DB cũ để kiểm tra
  const dbs = typeof indexedDB.databases === 'function' ? await indexedDB.databases().catch(() => null) : null;
  if (dbs && !dbs.some((d) => d.name === 'doc-vault-cashbook')) {
    migrated = true;
    return;
  }
  const old = await openDB('doc-vault-cashbook', 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('pending')) db.createObjectStore('pending', { keyPath: 'id' });
    },
  });
  const items = (await old.getAll('pending')) as OldPending[];
  if (!items.length) {
    old.close();
    migrated = true;
    return;
  }
  const s = await getBook();
  const company = s.bookSync().company;
  for (const it of items.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const r = cashTxRecords(company, it.input);
    const exists = s.rows(r.purchases.length ? 'purchases' : r.sales.length ? 'sales' : 'others').some((x) => x.id === r.mainId);
    if (!exists) await s.transaction(`${it.input.flow} tiền`, `${it.input.memo} (từ hàng đợi bản cũ)`, (st) => appendCashTx(st, '', company, it.input, SOURCE));
    if (it.pdf && !it.input.docUrl) {
      const isInv = it.input.kind === 'inv';
      await (await getDocsDb()).put(DOCS, {
        id: it.input.id,
        table: isInv ? (it.input.flow === 'Chi' ? 'purchases' : 'sales') : 'others',
        recordId: r.mainId,
        field: isInv ? 'pdfUrl' : 'docUrl',
        input: it.input,
        tag: it.tag,
        docName: it.docName,
        pdf: it.pdf,
        createdAt: it.createdAt,
        attempts: 0,
      } satisfies PendingDoc);
    }
    await old.delete('pending', it.id);
  }
  old.close();
  notifyDocs();
  migrated = true;
}
