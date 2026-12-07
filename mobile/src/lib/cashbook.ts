// Thu chi trên điện thoại = sổ thu chi chung với web (Hợp Đồng Online → Kế toán): một file Google Sheets
// PSI_DOCS/So_thu_chi trên Drive của tài khoản Google đang đăng nhập. Logic ghi sổ nằm trong docvault-core
// (accounting/cashbook.ts) — web và điện thoại ghi giống hệt nhau.
//
// Mỗi khoản luôn vào hàng đợi (IndexedDB "doc-vault-cashbook") trước rồi mới gửi: tải PDF chứng từ lên kho hồ sơ
// (Hop_dong_va_hoa_don/<năm>/Q<n>), ghi link vào mục trong hàng đợi, sau đó ghi dòng vào sổ. Các dòng dùng ID suy từ
// ID của mục → gửi lại sau khi rớt mạng không tải PDF lần hai và không ghi trùng.
import { useEffect, useState } from 'react';
import { openDB, type IDBPDatabase } from 'idb';
import {
  type AccountingClient,
  type AccountingSettings,
  type CashJournalRow,
  type CashTxInput,
  type CompanySettings,
  appendCashTx,
  cashDocMeta,
  cashJournal,
  createAccountingClient,
  defaultVatOf,
  ensureCashBook,
  resetCashBook,
  ledgerSheetUrl,
  randomId,
} from 'docvault-core';
import { ensureRoot, getDrive, isSignedIn } from './drive';

const SETTINGS_KEY = 'cashbook-settings';
const CACHE_KEY = 'cashbook-cache';
const MEMOS_KEY = 'cashbook-memos';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const writeJson = (key: string, v: unknown) => localStorage.setItem(key, JSON.stringify(v));

let client: AccountingClient | null = null;
function getAcc(): AccountingClient {
  client ??= createAccountingClient(getDrive());
  client.user = 'mobile';
  return client;
}

export const online = () => navigator.onLine && isSignedIn();

// ---------- vị trí sổ ----------
export function getSettings(): AccountingSettings | null {
  return readJson<AccountingSettings | null>(SETTINGS_KEY, null);
}

export function sheetUrl(s: AccountingSettings | null = getSettings()): string | null {
  return s ? s.url || ledgerSheetUrl(s.spreadsheetId) : null;
}

/** Sổ của tài khoản Google này (tìm theo cấu hình chung / file do app tạo, chưa có thì tạo PSI_DOCS/So_thu_chi). */
export async function resolveCashBook(): Promise<AccountingSettings & { created?: boolean }> {
  const cached = getSettings();
  if (!online()) {
    if (cached) return cached;
    throw new Error('offline');
  }
  const root = await ensureRoot();
  const s = await ensureCashBook(getAcc(), getDrive(), root.id);
  writeJson(SETTINGS_KEY, { spreadsheetId: s.spreadsheetId, folderId: s.folderId, url: s.url });
  return s;
}

// ---------- dữ liệu sổ (bản lưu trên máy để mở ngay / offline) ----------
export interface CashCache {
  spreadsheetId: string;
  company: Pick<CompanySettings, 'name' | 'defaultVat'>;
  rows: CashJournalRow[];
  at: number;
}

export function cachedBook(): CashCache | null {
  const c = readJson<CashCache | null>(CACHE_KEY, null);
  return c && c.spreadsheetId === getSettings()?.spreadsheetId ? c : null;
}

/** Đọc lại sổ từ Google Sheets. */
export async function refreshBook(): Promise<CashCache> {
  const s = await resolveCashBook();
  const book = await getAcc().readBook(s.spreadsheetId);
  const c: CashCache = {
    spreadsheetId: s.spreadsheetId,
    company: { name: book.company.name, defaultVat: defaultVatOf(book.company) },
    rows: cashJournal(book).slice(0, 300),
    at: Date.now(),
  };
  writeJson(CACHE_KEY, c);
  return c;
}

/**
 * Đổi thuế suất GTGT mặc định (ghi vào thông tin công ty trong sổ chung → web dùng theo, và ngược lại).
 * Cần có mạng.
 */
export async function saveDefaultVat(rate: string): Promise<void> {
  const s = await resolveCashBook();
  const acc = getAcc();
  const company = await acc.readCompany(s.spreadsheetId);
  await acc.saveCompany(s.spreadsheetId, { ...company, defaultVat: rate });
  const c = cachedBook();
  if (c) writeJson(CACHE_KEY, { ...c, company: { ...c.company, defaultVat: rate } });
}

/**
 * Làm lại sổ thu chi mới trống: file sổ cũ vào Thùng rác Google Drive (khôi phục được 30 ngày), tạo file mới,
 * web và các máy khác tự theo file mới. Xoá luôn các khoản chưa đồng bộ trên máy này. Cần có mạng.
 */
export async function resetCashbook(): Promise<void> {
  if (!online()) throw new Error('offline');
  const root = await ensureRoot();
  const s = await resetCashBook(getAcc(), getDrive(), root.id);
  writeJson(SETTINGS_KEY, { spreadsheetId: s.spreadsheetId, folderId: s.folderId, url: s.url });
  localStorage.removeItem(CACHE_KEY);
  await (await getDb()).clear(STORE);
  notify();
  await refreshBook().catch(() => undefined);
}

/** Nội dung đã nhập gần đây (gợi ý khi gõ). */
export function recentMemos(): string[] {
  return readJson<string[]>(MEMOS_KEY, []);
}
function rememberMemo(memo: string) {
  const r = memo.trim();
  if (!r) return;
  writeJson(MEMOS_KEY, [r, ...recentMemos().filter((x) => x.toLowerCase() !== r.toLowerCase())].slice(0, 40));
}

// ---------- hàng đợi ----------
export interface PendingCash {
  /** = input.id */
  id: string;
  input: CashTxInput;
  tag: string;
  docName: string;
  /** ArrayBuffer thay vì Blob: WKWebView cũ lưu Blob vào IndexedDB không ổn định. */
  pdf: ArrayBuffer | null;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

const DB_NAME = 'doc-vault-cashbook';
const STORE = 'pending';
let dbPromise: Promise<IDBPDatabase> | null = null;
function getDb() {
  dbPromise ??= openDB(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    },
  });
  return dbPromise;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export async function listPending(): Promise<PendingCash[]> {
  const all = (await (await getDb()).getAll(STORE)) as PendingCash[];
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function removePending(id: string) {
  await (await getDb()).delete(STORE, id);
  notify();
}

/** Gửi một mục: PDF vào kho hồ sơ (nếu chưa), rồi ghi sổ, rồi xoá khỏi hàng đợi. */
async function send(item: PendingCash): Promise<void> {
  const db = await getDb();
  const s = await resolveCashBook();
  const root = await ensureRoot();
  if (item.pdf && !item.input.docUrl) {
    const up = await getDrive().uploadDoc({
      rootId: root.id,
      meta: cashDocMeta(item.input, { tag: item.tag, docName: item.docName }),
      pdf: new Uint8Array(item.pdf),
      description: `Thu chi · ${item.input.flow} — ${item.input.memo}`,
      extraAppProperties: { ketoan_tc: item.input.id },
    });
    item = { ...item, input: { ...item.input, docUrl: up.webViewLink }, pdf: null };
    await db.put(STORE, item);
  }
  const company = await getAcc().readCompany(s.spreadsheetId);
  await appendCashTx(getAcc(), s.spreadsheetId, company, item.input, 'mobile');
  await db.delete(STORE, item.id);
}

async function attempt(item: PendingCash): Promise<boolean> {
  try {
    await send(item);
    return true;
  } catch (err) {
    const db = await getDb();
    const latest = ((await db.get(STORE, item.id)) as PendingCash | undefined) ?? item;
    await db.put(STORE, { ...latest, attempts: latest.attempts + 1, lastError: err instanceof Error ? err.message : String(err) });
    console.error('[cashbook] send failed', item.id, err);
    return false;
  } finally {
    notify();
  }
}

let draining: Promise<number> | null = null;
/** Gửi lần lượt các khoản đang chờ. Chỉ một lượt chạy tại một thời điểm. */
export function drainCashbook(): Promise<number> {
  if (draining) return draining;
  draining = (async () => {
    if (!online()) return 0;
    let done = 0;
    for (const item of (await listPending()).reverse()) if (await attempt(item)) done++;
    return done;
  })().finally(() => (draining = null));
  return draining;
}

export interface CashEntry extends Omit<CashTxInput, 'id' | 'docUrl'> {
  tag: string;
  docName: string;
  pdf: Blob | null;
}

/** Lưu khoản thu / chi: vào hàng đợi trước, có mạng thì gửi ngay. */
export async function recordCash(entry: CashEntry): Promise<'synced' | 'queued'> {
  const { tag, docName, pdf, ...rest } = entry;
  const id = randomId();
  const item: PendingCash = {
    id,
    input: { ...rest, id, memo: rest.memo.trim(), party: rest.party?.trim() || undefined },
    tag,
    docName,
    pdf: pdf ? await pdf.arrayBuffer() : null,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  await (await getDb()).put(STORE, item);
  rememberMemo(entry.memo);
  notify();
  if (!online()) return 'queued';
  if (draining) await draining.catch(() => {});
  const still = (await (await getDb()).get(STORE, id)) as PendingCash | undefined;
  if (!still) return 'synced';
  return (await attempt(still)) ? 'synced' : 'queued';
}

/** Các khoản đang chờ gửi (tự cập nhật). */
export function usePendingCash(): PendingCash[] {
  const [items, setItems] = useState<PendingCash[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => listPending().then((x) => alive && setItems(x)).catch(() => {});
    listeners.add(load);
    load();
    return () => {
      alive = false;
      listeners.delete(load);
    };
  }, []);
  return items;
}

/** Tự gửi hàng đợi thu chi khi mở app và mỗi khi có mạng trở lại. */
export function useCashbookAutoDrain() {
  useEffect(() => {
    const run = () => drainCashbook().catch(console.error);
    run();
    window.addEventListener('online', run);
    return () => window.removeEventListener('online', run);
  }, []);
}
