// Các hàm đọc / ghi sổ mà web và điện thoại gọi (task5.md 6.1). Hai bản cài:
//   - JsonStore (store/json-store.ts) — mặc định: nhật ký commit JSON trên Drive + dữ liệu trên máy.
//   - AccountingClient (sheets.ts) — sổ Google Sheets cũ, chỉ còn dùng để chuyển dữ liệu sang JSON.
// Tham số `spreadsheetId` giữ nguyên chữ ký cũ; JsonStore bỏ qua nó (một store = một sổ).
import type { Role } from './sheets.ts';
import type { TxLogRow } from './txlog.ts';
import type { Book, CompanySettings, Invoice, JournalEntry } from './types.ts';

export interface AccountingLogRow {
  at: string;
  user: string;
  action: string;
  detail: string;
}

export interface AccountingStore {
  user: string;
  readBook(spreadsheetId: string): Promise<Book>;
  readCompany(spreadsheetId: string): Promise<CompanySettings>;
  saveCompany(spreadsheetId: string, company: CompanySettings): Promise<void>;
  append(spreadsheetId: string, name: string, items: Record<string, unknown>[], source?: string): Promise<{ added: number; duplicates: number }>;
  update(spreadsheetId: string, name: string, item: Record<string, unknown>, source?: string): Promise<void>;
  remove(spreadsheetId: string, name: string, match: (values: Record<string, unknown>) => boolean): Promise<number>;
  replaceAll(spreadsheetId: string, name: string, items: Record<string, unknown>[], source?: string): Promise<void>;
  addInvoice(spreadsheetId: string, inv: Invoice, source?: string): Promise<{ duplicate: boolean }>;
  updateInvoice(spreadsheetId: string, inv: Invoice, source?: string): Promise<void>;
  saveManualEntry(spreadsheetId: string, e: JournalEntry): Promise<void>;
  setLock(spreadsheetId: string, through: string, reason: string): Promise<CompanySettings>;
  log(spreadsheetId: string, action: string, detail?: string): Promise<void>;
  readLog(spreadsheetId: string): Promise<AccountingLogRow[]>;
  role(spreadsheetId: string): Promise<Role>;
  shareWith(fileIds: string[], email: string, role?: 'reader' | 'writer'): Promise<void>;
  /** Tuỳ chọn: chỉ sổ Sheets thật sự ghi (sổ JSON tính lại từ Book khi cần). */
  writeJournal?(spreadsheetId: string, entries: JournalEntry[]): Promise<number>;
  writeTxLog?(spreadsheetId: string, rows: TxLogRow[]): Promise<void>;
  writeSnapshot?(spreadsheetId: string, title: string, values: (string | number)[][]): Promise<void>;
}
