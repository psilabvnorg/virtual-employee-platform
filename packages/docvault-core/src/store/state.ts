// Trạng thái sổ JSON ↔ Book (engine kế toán không đổi). Dùng lại bookFromTables của sổ Sheets nên kiểu dữ liệu
// được chuẩn hoá giống hệt khi đọc từ Google Sheets.
import { bookFromTables, invoiceRow, type TableName } from '../accounting/sheets.ts';
import { type Book, type CashAccount, type CompanySettings, defaultCompany, type JournalEntry } from '../accounting/types.ts';
import { cashFileOf } from '../accounting/cash-files.ts';
import { clean, liveData, liveRows, OPENING_ID, type Rec, type RecordRow, type State, type StoreTable } from './ops.ts';

/** Bảng có ID dùng chung tên giữa sổ Sheets và sổ JSON. */
export const KEYED_TABLES = ['shareholders', 'contributions', 'purchases', 'sales', 'payments', 'assets', 'prepaids', 'others', 'items', 'stock', 'cashAccounts', 'cashFiles'] as const;
/** Bảng riêng của sổ JSON (không có trong sổ Sheets / bookFromTables) */
const JSON_ONLY = new Set<string>(['cashAccounts', 'cashFiles']);
export type KeyedTable = (typeof KEYED_TABLES)[number];

/** Thứ tự ổn định trên mọi máy: theo HLC lúc tạo bản ghi (_c), rồi theo ID. */
const byCreated = (a: RecordRow, b: RecordRow) => {
  const ca = String(a.data?._c ?? a.hlc);
  const cb = String(b.data?._c ?? b.hlc);
  return ca < cb ? -1 : ca > cb ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

export function rowsOf(state: State, t: StoreTable): Rec[] {
  return liveRows(state, t)
    .sort(byCreated)
    .map((r) => r.data as Rec);
}

export function companyOf(state: State): CompanySettings {
  const c: Rec = {};
  for (const r of liveRows(state, 'company')) c[r.id] = (r.data as { v: unknown }).v;
  return defaultCompany(c as Partial<CompanySettings>);
}

export function openingRows(state: State): Rec[] {
  const d = liveData(state, 'opening', OPENING_ID);
  return Array.isArray(d?.rows) ? (d.rows as Rec[]) : [];
}

export function manualEntriesOf(state: State): JournalEntry[] {
  return rowsOf(state, 'manualEntries').map((d) => {
    const e = d as unknown as JournalEntry;
    return {
      id: String(e.id),
      date: String(e.date ?? ''),
      docNo: String(e.docNo ?? ''),
      memo: String(e.memo ?? ''),
      lines: (Array.isArray(e.lines) ? e.lines : []).map((l) => clean({ account: String(l.account), debit: Number(l.debit) || 0, credit: Number(l.credit) || 0, party: l.party || undefined, nd: Number(l.nd) || undefined })),
      source: e.source && typeof e.source === 'object' ? { tab: String(e.source.tab ?? ''), id: String(e.source.id ?? '') } : { tab: 'But_toan', id: String(e.id) },
      auto: false,
      cf: e.cf || undefined,
      tags: Array.isArray(e.tags) && e.tags.length ? e.tags.map(String) : undefined,
    };
  });
}

export function cashAccountsOfState(state: State): CashAccount[] {
  return rowsOf(state, 'cashAccounts').map((d) => {
    const n = (x: unknown) => (x === undefined || x === null || x === '' ? undefined : Number(x) || 0);
    const s = (x: unknown) => (x === undefined || x === null || x === '' ? undefined : String(x));
    return clean({
      id: String(d.id),
      owner: d.owner === 'personal' ? 'personal' : 'company',
      kind: d.kind === 'cash' ? 'cash' : 'bank',
      bank: s(d.bank),
      number: s(d.number),
      holder: s(d.holder),
      label: s(d.label),
      openingBalance: n(d.openingBalance),
      openingDate: s(d.openingDate),
      archived: d.archived ? true : undefined,
    }) as unknown as CashAccount;
  });
}

/** Dựng Book từ trạng thái sổ JSON. */
export function bookOf(state: State): Book {
  const t: Partial<Record<TableName, Rec[]>> = {};
  for (const name of KEYED_TABLES) if (!JSON_ONLY.has(name)) t[name as TableName] = rowsOf(state, name);
  t.opening = openingRows(state);
  const book = bookFromTables(companyOf(state), t);
  book.manualEntries = manualEntriesOf(state);
  book.cashAccounts = cashAccountsOfState(state);
  book.cashFiles = rowsOf(state, 'cashFiles').map(cashFileOf).filter((f) => f.tx && f.url);
  return book;
}

/** Book → bản ghi theo bảng của sổ JSON (chuyển từ Sheets, dữ liệu mẫu). */
export function bookTables(book: Book): { company: Rec; tables: Record<KeyedTable | 'manualEntries', Rec[]>; opening: Rec[] } {
  const asRec = (x: object) => clean({ ...(x as Rec) });
  return {
    company: clean({ ...(book.company as unknown as Rec) }),
    tables: {
      shareholders: book.shareholders.map(asRec),
      contributions: book.contributions.map(asRec),
      purchases: book.invoices.filter((i) => i.direction === 'in').map((i) => clean({ ...invoiceRow(i), lines: i.lines.map(asRec) })),
      sales: book.invoices.filter((i) => i.direction === 'out').map((i) => clean({ ...invoiceRow(i), lines: i.lines.map(asRec) })),
      payments: book.payments.map(asRec),
      assets: book.assets.map(asRec),
      prepaids: book.prepaids.map(asRec),
      others: book.others.map(asRec),
      items: book.items.map(asRec),
      stock: book.stockMoves.map(asRec),
      manualEntries: book.manualEntries.map(asRec),
      cashAccounts: (book.cashAccounts ?? []).map(asRec),
      cashFiles: (book.cashFiles ?? []).map(asRec),
    },
    opening: book.opening.map(asRec),
  };
}

/** Số bản ghi và tổng tiền từng bảng — so sánh sổ trước / sau khi chuyển dữ liệu. */
export function bookFingerprint(book: Book): Record<string, { n: number; sum: number }> {
  const f = (list: unknown[], amount: (x: never) => number) => ({ n: list.length, sum: list.reduce((s: number, x) => s + (amount(x as never) || 0), 0) });
  return {
    shareholders: f(book.shareholders, (x: Book['shareholders'][number]) => x.committedAmount),
    contributions: f(book.contributions, (x: Book['contributions'][number]) => x.amount),
    purchases: f(book.invoices.filter((i) => i.direction === 'in'), (x: Book['invoices'][number]) => x.total),
    sales: f(book.invoices.filter((i) => i.direction === 'out'), (x: Book['invoices'][number]) => x.total),
    lines: f(book.invoices.flatMap((i) => i.lines), (x: Book['invoices'][number]['lines'][number]) => x.net),
    payments: f(book.payments, (x: Book['payments'][number]) => x.amount),
    assets: f(book.assets, (x: Book['assets'][number]) => x.cost),
    prepaids: f(book.prepaids, (x: Book['prepaids'][number]) => x.amount),
    others: f(book.others, (x: Book['others'][number]) => x.amount),
    items: f(book.items, () => 0),
    stock: f(book.stockMoves, (x: Book['stockMoves'][number]) => x.value),
    opening: f(book.opening, (x: Book['opening'][number]) => x.debit - x.credit),
    manualEntries: f(book.manualEntries, (x: Book['manualEntries'][number]) => x.lines.reduce((s, l) => s + l.debit, 0)),
  };
}
