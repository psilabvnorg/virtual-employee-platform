// Thu chi trên điện thoại: sổ Google Sheets (docvault-core/ledger), bộ nhớ tạm để hiện ngay / dùng offline,
// và hàng đợi giao dịch offline (IndexedDB "doc-vault-ledger", store "pending-transactions").
//
// Mỗi giao dịch luôn được lưu vào hàng đợi trước, rồi mới gửi: tải PDF hoá đơn lên Drive trước, ghi link vào
// mục trong hàng đợi, sau đó mới thêm dòng vào Sheets. Gửi lại sau khi rớt mạng thì không tải PDF lần hai,
// và cột ID trong Sheets chặn ghi trùng dòng.
import { useEffect, useState } from 'react';
import { openDB, type IDBPDatabase } from 'idb';
import {
  type Account,
  FOLDER_MIME,
  LEDGER_FOLDER_NAME,
  LedgerClient,
  LedgerError,
  type LedgerSettings,
  type NewTransaction,
  type Transaction,
  type TxKind,
  createLedgerClient,
  ledgerSettingsOf,
  ledgerSheetUrl,
  qstr,
  randomId,
  saveLedgerSettings,
  uploadReceipt,
} from 'docvault-core';
import { ensureRoot, getDrive, isSignedIn } from './drive';
import { cachedConfig, refreshTags } from './tags';

const SETTINGS_KEY = 'ledger-settings';
const ACCOUNTS_KEY = 'ledger-accounts';
const LAST_KEY = 'ledger-last-account';
const REASONS_KEY = 'ledger-reasons';
const txKey = (accountId: string) => `ledger-tx-${accountId}`;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const writeJson = (key: string, v: unknown) => localStorage.setItem(key, JSON.stringify(v));

let client: LedgerClient | null = null;
export function getLedger(): LedgerClient {
  client ??= createLedgerClient(getDrive());
  return client;
}

export const online = () => navigator.onLine && isSignedIn();

// ---------- vị trí sổ ----------
export function getSettings(): LedgerSettings | null {
  return readJson<LedgerSettings | null>(SETTINGS_KEY, null) ?? ledgerSettingsOf(cachedConfig());
}

function storeSettings(s: LedgerSettings | null) {
  if (s) writeJson(SETTINGS_KEY, s);
  else localStorage.removeItem(SETTINGS_KEY);
}

export function sheetUrl(s: LedgerSettings | null = getSettings()): string | null {
  return s ? s.url || ledgerSheetUrl(s.spreadsheetId) : null;
}

/**
 * Tìm sổ đã có: trong _docvault_config.json (có thể do web hoặc máy khác tạo), không có thì tìm file sổ
 * do app tạo ở bất kỳ đâu. Offline thì dùng bản đã lưu trên máy.
 */
export async function resolveSettings(): Promise<LedgerSettings | null> {
  if (!online()) return getSettings();
  const drive = getDrive();
  const fromConfig = ledgerSettingsOf(await refreshTags().catch(() => cachedConfig()));
  for (const s of [fromConfig, readJson<LedgerSettings | null>(SETTINGS_KEY, null)]) {
    if (s && (await drive.alive(s.spreadsheetId).catch(() => false))) {
      storeSettings(s);
      if (s.spreadsheetId !== fromConfig?.spreadsheetId) await remember(s).catch(() => {});
      return s;
    }
  }
  const found = await getLedger().findLedger();
  if (found) {
    const s: LedgerSettings = { spreadsheetId: found.id, folderId: found.parents?.[0] ?? '', url: found.webViewLink };
    storeSettings(s);
    await remember(s).catch(() => {});
    return s;
  }
  storeSettings(null);
  return null;
}

async function remember(s: LedgerSettings) {
  const root = await ensureRoot();
  await saveLedgerSettings(getDrive(), root.id, s);
  await refreshTags().catch(() => {});
}

export interface FolderChoice {
  id: string | null; // null = tạo <gốc>/So_thu_chi
  name: string;
  path: string;
}

/**
 * Thư mục chọn được để đặt sổ. Với quyền drive.file app chỉ thấy thư mục do chính nó tạo, nên chỉ liệt kê
 * thư mục gốc và các thư mục con trực tiếp của nó. Chọn thư mục bất kỳ trên Drive: làm trên web (Google Picker).
 */
export async function folderChoices(): Promise<FolderChoice[]> {
  const root = await ensureRoot();
  const subs = await getDrive().listAll(`${qstr(root.id)} in parents and mimeType=${qstr(FOLDER_MIME)} and trashed=false`, { fields: 'id,name' });
  const def = subs.find((f) => f.name === LEDGER_FOLDER_NAME);
  const out: FolderChoice[] = [{ id: def?.id ?? null, name: LEDGER_FOLDER_NAME, path: `${root.name}/${LEDGER_FOLDER_NAME}` }];
  for (const f of subs.sort((a, b) => a.name.localeCompare(b.name, 'vi'))) if (f.id !== def?.id) out.push({ id: f.id, name: f.name, path: `${root.name}/${f.name}` });
  out.push({ id: root.id, name: root.name, path: root.name });
  return out;
}

/** Tạo sổ trong thư mục đã chọn (hoặc nhận lại sổ đã có trong đó) và ghi vào cấu hình chung. */
export async function setupLedger(folder: FolderChoice): Promise<{ settings: LedgerSettings; created: boolean }> {
  const root = await ensureRoot();
  const folderId = folder.id ?? (await getDrive().findOrCreateFolder(LEDGER_FOLDER_NAME, root.id));
  const { file, created } = await getLedger().ensureLedger(folderId);
  const settings: LedgerSettings = { spreadsheetId: file.id, folderId, url: file.webViewLink || ledgerSheetUrl(file.id) };
  storeSettings(settings);
  await remember(settings);
  return { settings, created };
}

function requireSettings(): LedgerSettings {
  const s = getSettings();
  if (!s) throw new LedgerError('not_found', 'Chưa có sổ thu chi.');
  return s;
}

// ---------- tài khoản ----------
export function cachedAccounts(): Account[] {
  const c = readJson<{ spreadsheetId: string; accounts: Account[] } | null>(ACCOUNTS_KEY, null);
  return c && c.spreadsheetId === getSettings()?.spreadsheetId ? c.accounts : [];
}

export async function refreshAccounts(): Promise<Account[]> {
  const s = requireSettings();
  const accounts = await getLedger().listAccounts(s.spreadsheetId);
  writeJson(ACCOUNTS_KEY, { spreadsheetId: s.spreadsheetId, accounts, at: Date.now() });
  return accounts;
}

export async function createAccount(input: { name: string; opening: number; startDate: string }): Promise<Account> {
  const s = requireSettings();
  const acc = await getLedger().addAccount(s.spreadsheetId, input);
  writeJson(ACCOUNTS_KEY, { spreadsheetId: s.spreadsheetId, accounts: [...cachedAccounts().filter((a) => a.id !== acc.id), acc], at: Date.now() });
  setLastAccount(acc.id);
  return acc;
}

export function getLastAccount(): string | null {
  return localStorage.getItem(LAST_KEY);
}
export function setLastAccount(id: string | null) {
  if (id) localStorage.setItem(LAST_KEY, id);
  else localStorage.removeItem(LAST_KEY);
}

// ---------- giao dịch ----------
export function cachedTransactions(accountId: string): Transaction[] {
  return readJson<Transaction[]>(txKey(accountId), []);
}

export async function refreshTransactions(account: Account, limit = 50): Promise<Transaction[]> {
  const list = await getLedger().listTransactions(requireSettings().spreadsheetId, account, limit);
  writeJson(txKey(account.id), list);
  return list;
}

/** Lý do đã nhập gần đây (gợi ý khi gõ). */
export function recentReasons(): string[] {
  return readJson<string[]>(REASONS_KEY, []);
}
function rememberReason(reason: string) {
  const r = reason.trim();
  if (!r) return;
  writeJson(REASONS_KEY, [r, ...recentReasons().filter((x) => x.toLowerCase() !== r.toLowerCase())].slice(0, 40));
}

// ---------- hàng đợi ----------
export interface PendingTx {
  /** = tx.id (uuid) */
  id: string;
  spreadsheetId: string;
  accountId: string;
  sheetId: number;
  tx: Omit<NewTransaction, 'recordedAt' | 'receipt'> & { recordedAt: string };
  /** ArrayBuffer thay vì Blob: WKWebView cũ lưu Blob vào IndexedDB không ổn định. */
  pdf: ArrayBuffer | null;
  /** Có sau khi đã tải PDF lên Drive. */
  receipt?: { url: string; name: string };
  createdAt: string;
  attempts: number;
  lastError?: string;
}

const DB_NAME = 'doc-vault-ledger';
const STORE = 'pending-transactions';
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

export async function listPending(accountId?: string): Promise<PendingTx[]> {
  const all = (await (await getDb()).getAll(STORE)) as PendingTx[];
  return all.filter((p) => !accountId || p.accountId === accountId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function removePending(id: string) {
  await (await getDb()).delete(STORE, id);
  notify();
}

/** Gửi một mục: PDF lên Drive (nếu chưa), rồi thêm dòng vào Sheets, rồi xoá khỏi hàng đợi. */
async function send(item: PendingTx): Promise<void> {
  const db = await getDb();
  if (item.pdf && !item.receipt) {
    const root = await ensureRoot();
    const up = await uploadReceipt(getDrive(), root.id, { ...item.tx, accountId: item.accountId }, new Uint8Array(item.pdf));
    item = { ...item, receipt: { url: up.webViewLink, name: up.name }, pdf: null };
    await db.put(STORE, item);
  }
  await getLedger().addTransaction(
    item.spreadsheetId,
    { id: item.accountId, sheetId: item.sheetId },
    { ...item.tx, receipt: item.receipt ?? null, recordedAt: new Date(item.tx.recordedAt) },
  );
  await db.delete(STORE, item.id);
}

async function attempt(item: PendingTx): Promise<boolean> {
  try {
    await send(item);
    return true;
  } catch (err) {
    const db = await getDb();
    const latest = ((await db.get(STORE, item.id)) as PendingTx | undefined) ?? item;
    await db.put(STORE, { ...latest, attempts: latest.attempts + 1, lastError: err instanceof Error ? err.message : String(err) });
    console.error('[ledger] send failed', item.id, err);
    return false;
  } finally {
    notify();
  }
}

let draining: Promise<number> | null = null;
/** Gửi lần lượt các giao dịch đang chờ. Chỉ một lượt chạy tại một thời điểm. */
export function drainLedger(): Promise<number> {
  if (draining) return draining;
  draining = (async () => {
    if (!online()) return 0;
    let done = 0;
    for (const item of await listPending()) if (await attempt(item)) done++;
    return done;
  })().finally(() => (draining = null));
  return draining;
}

export interface TxInput {
  account: Account;
  kind: TxKind;
  amount: number;
  reason: string;
  /** yyyymmdd */
  date: string;
  category: string;
  pdf: Blob | null;
}

/** Lưu giao dịch: vào hàng đợi trước, có mạng thì gửi ngay. */
export async function recordTransaction(input: TxInput): Promise<'synced' | 'queued'> {
  const s = requireSettings();
  const id = randomId();
  const item: PendingTx = {
    id,
    spreadsheetId: s.spreadsheetId,
    accountId: input.account.id,
    sheetId: input.account.sheetId,
    tx: { id, date: input.date, kind: input.kind, amount: input.amount, reason: input.reason.trim(), category: input.category || undefined, source: 'mobile', recordedAt: new Date().toISOString() },
    pdf: input.pdf ? await input.pdf.arrayBuffer() : null,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  await (await getDb()).put(STORE, item);
  rememberReason(input.reason);
  notify();
  if (!online()) return 'queued';
  // Chờ lượt gửi đang chạy (nếu có) để không gửi trùng cùng lúc.
  if (draining) await draining.catch(() => {});
  const still = (await (await getDb()).get(STORE, id)) as PendingTx | undefined;
  if (!still) return 'synced';
  return (await attempt(still)) ? 'synced' : 'queued';
}

/** Giao dịch đang chờ gửi của một TK (tự cập nhật). */
export function usePending(accountId?: string): PendingTx[] {
  const [items, setItems] = useState<PendingTx[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => listPending(accountId).then((x) => alive && setItems(x)).catch(() => {});
    listeners.add(load);
    load();
    return () => {
      alive = false;
      listeners.delete(load);
    };
  }, [accountId]);
  return items;
}

/** Cộng/trừ các giao dịch chưa gửi vào số dư đã lưu. */
export function pendingDelta(items: PendingTx[]): number {
  return items.reduce((s, p) => s + (p.tx.kind === 'thu' ? p.tx.amount : -p.tx.amount), 0);
}

/** Tự gửi hàng đợi thu chi khi mở app và mỗi khi có mạng trở lại. */
export function useLedgerAutoDrain() {
  useEffect(() => {
    const run = () => drainLedger().catch(console.error);
    run();
    window.addEventListener('online', run);
    return () => window.removeEventListener('online', run);
  }, []);
}
