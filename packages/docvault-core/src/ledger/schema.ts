// Cấu trúc file Google Sheets "So_thu_chi" (sổ thu chi).
//
//   Tab "_Tai_khoan" (sheetId 0): mỗi dòng một tài khoản (TK) cần theo dõi.
//     Tổng thu / Tổng chi / Số dư cuối kỳ là CÔNG THỨC tính trên tab giao dịch của TK, nên người dùng
//     sửa hay xoá dòng giao dịch ngay trong Sheets thì số dư vẫn đúng.
//   Mỗi TK một tab giao dịch, liên kết qua sheetId (cột "sheetId"), nên đổi tên tab không mất liên kết.
//
// App đọc/ghi theo TÊN CỘT ở dòng 1 (không theo vị trí), nên người dùng chèn hay đổi thứ tự cột vẫn được.
// Ngày được ghi dưới dạng số serial của Sheets (không phụ thuộc locale), số tiền là số nguyên dương.
import { slugify } from '../naming.ts';

export const LEDGER_FILE_NAME = 'So_thu_chi';
export const LEDGER_FOLDER_NAME = 'So_thu_chi';
export const ACCOUNTS_TITLE = '_Tai_khoan';
export const ACCOUNTS_SHEET_ID = 0;
/** appProperties đánh dấu file sổ do app tạo (tìm lại được kể cả khi bị đổi tên / chuyển chỗ). */
export const LEDGER_PROP = 'docvaultLedger';
export const SPREADSHEET_MIME = 'application/vnd.google-apps.spreadsheet';
export const LEDGER_LOCALE = 'vi_VN';
export const LEDGER_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export type TxKind = 'thu' | 'chi';
export const KIND_LABEL: Readonly<Record<TxKind, string>> = { thu: 'Thu', chi: 'Chi' };

export interface Column<K extends string> {
  key: K;
  header: string;
  required: boolean;
}

export type AccountKey = 'id' | 'name' | 'opening' | 'startDate' | 'totalIn' | 'totalOut' | 'balance' | 'sheetId';
export const ACCOUNT_COLUMNS: readonly Column<AccountKey>[] = [
  { key: 'id', header: 'ID TK', required: true },
  { key: 'name', header: 'Tên TK', required: true },
  { key: 'opening', header: 'Số dư đầu kỳ', required: true },
  { key: 'startDate', header: 'Ngày bắt đầu', required: false },
  { key: 'totalIn', header: 'Tổng thu', required: false },
  { key: 'totalOut', header: 'Tổng chi', required: false },
  { key: 'balance', header: 'Số dư cuối kỳ', required: true },
  { key: 'sheetId', header: 'sheetId', required: true },
];

export type TxKey = 'date' | 'kind' | 'amount' | 'reason' | 'category' | 'receipt' | 'balanceAfter' | 'id' | 'recordedAt' | 'source';
export const TX_COLUMNS: readonly Column<TxKey>[] = [
  { key: 'date', header: 'Ngày', required: true },
  { key: 'kind', header: 'Loại', required: true },
  { key: 'amount', header: 'Số tiền', required: true },
  { key: 'reason', header: 'Lý do', required: false },
  { key: 'category', header: 'Phân loại', required: false },
  { key: 'receipt', header: 'Hoá đơn', required: false },
  { key: 'balanceAfter', header: 'Số dư sau GD', required: false },
  { key: 'id', header: 'ID', required: true },
  { key: 'recordedAt', header: 'Thời điểm ghi', required: false },
  { key: 'source', header: 'Nguồn', required: false },
];

export interface Account {
  id: string;
  name: string;
  opening: number;
  /** yyyymmdd, null nếu ô trống / không đọc được */
  startDate: string | null;
  totalIn: number | null;
  totalOut: number | null;
  /** Đọc thẳng từ ô "Số dư cuối kỳ". null khi ô lỗi (xem `error`). */
  balance: number | null;
  sheetId: number;
  /** Tên tab hiện tại của TK (null nếu tab đã bị xoá). */
  tabTitle: string | null;
  /** 'missing_tab': tab giao dịch đã bị xoá; 'formula_error': ô số dư báo lỗi (#REF!…) hoặc bị gõ đè thành chữ. */
  error?: 'missing_tab' | 'formula_error';
}

export interface Transaction {
  /** null với dòng người dùng tự gõ trong Sheets. */
  id: string | null;
  /** yyyymmdd */
  date: string | null;
  kind: TxKind | null;
  amount: number | null;
  reason: string;
  category: string;
  receiptUrl: string | null;
  receiptName: string;
  /** ISO, giờ Việt Nam không kèm múi giờ: "2026-12-01T12:03:05" */
  recordedAt: string | null;
  source: string;
  /** Số dòng trong Sheets (1 = dòng tiêu đề). */
  row: number;
}

export interface NewTransaction {
  /** uuid sinh trên máy — chống ghi trùng khi hàng đợi offline gửi lại. */
  id: string;
  /** yyyymmdd */
  date: string;
  kind: TxKind;
  amount: number;
  reason: string;
  /** slug type tag (ăn uống, xăng…), tuỳ chọn */
  category?: string;
  receipt?: { url: string; name: string } | null;
  recordedAt?: Date;
  /** "mobile" | "web" */
  source: string;
}

// ---------- cột ----------

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function colLetter(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const headerKey = (v: unknown) => slugify(v == null ? '' : String(v));

export type HeaderMap<K extends string> = Partial<Record<K, number>>;

/**
 * Tìm vị trí từng cột theo tên ở dòng tiêu đề (không phân biệt hoa thường / có dấu hay không).
 * Trả về danh sách cột bắt buộc bị thiếu.
 */
export function mapHeader<K extends string>(row: readonly unknown[] | undefined, columns: readonly Column<K>[]): { map: HeaderMap<K>; missing: K[] } {
  const map: HeaderMap<K> = {};
  const keys = (row ?? []).map(headerKey);
  for (const col of columns) {
    const i = keys.indexOf(headerKey(col.header));
    if (i >= 0) map[col.key] = i;
  }
  return { map, missing: columns.filter((c) => c.required && map[c.key] === undefined).map((c) => c.key) };
}

// ---------- ngày ----------

const EPOCH = Date.UTC(1899, 11, 30);
const DAY = 86_400_000;

/** "20261201" → số serial ngày của Sheets. */
export function ymdToSerial(ymd: string): number {
  return (Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))) - EPOCH) / DAY;
}

/** Số serial (có thể có phần giờ) → "yyyymmdd". */
export function serialToYmd(serial: number): string {
  const d = new Date(EPOCH + Math.floor(serial) * DAY);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Số serial → "yyyy-mm-ddTHH:MM:SS" (giờ ghi trong sổ, không có múi giờ). */
export function serialToLocalIso(serial: number): string {
  return new Date(EPOCH + Math.round(serial * DAY / 1000) * 1000).toISOString().slice(0, 19);
}

/** Một thời điểm → số serial theo giờ của `timeZone` (mặc định giờ Việt Nam). */
export function dateToSerial(date: Date, timeZone = LEDGER_TIME_ZONE): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return (local - EPOCH) / DAY;
}

/** Đọc ngày trong một ô: số serial, hoặc chữ "2026-12-01", "01/12/2026", "20261201". */
export function cellToYmd(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return serialToYmd(v);
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return `${m[1]}${m[2].padStart(2, '0')}${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s);
  if (m) return `${m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}`;
  if (/^\d{8}$/.test(s)) return s;
  return null;
}

/** Ô số tiền: số, hoặc chữ "350.000" (dòng gõ tay khi Sheets không nhận ra là số). */
export function cellToAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string' || !v.trim() || v.trim().startsWith('#')) return null;
  const neg = /^\s*-/.test(v);
  const digits = v.replace(/[^\d]/g, '');
  if (!digits) return null;
  return neg ? -Number(digits) : Number(digits);
}

export function cellToKind(v: unknown): TxKind | null {
  const k = headerKey(v);
  if (k === 'thu') return 'thu';
  if (k === 'chi') return 'chi';
  return null;
}

export function cellText(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

// ---------- công thức ----------
// Công thức gửi qua Sheets API luôn viết theo cú pháp en_US (dấu phẩy ngăn tham số), bất kể locale của file.

/** Tên tab trong công thức: 'Tiền mặt' (nháy đơn trong tên được nhân đôi). */
export function sheetRef(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

/** Chuỗi trong công thức: "abc" (nháy kép được nhân đôi). */
export function strLit(s: string): string {
  return `"${s.replace(/"/g, '""')}"`;
}

/** Tổng thu hoặc tổng chi của một tab giao dịch. */
export function totalFormula(tabTitle: string, kind: TxKind, cols: { amount: string; kind: string }): string {
  const t = sheetRef(tabTitle);
  return `=SUMIFS(${t}!$${cols.amount}:$${cols.amount},${t}!$${cols.kind}:$${cols.kind},${strLit(KIND_LABEL[kind])})`;
}

/** Số dư cuối kỳ = đầu kỳ + thu − chi, tham chiếu theo ROW() nên sắp xếp lại các dòng TK vẫn đúng. */
export function balanceFormula(cols: { opening: string; totalIn: string; totalOut: string }): string {
  const at = (c: string) => `INDEX(${c}:${c},ROW())`;
  return `=N(${at(cols.opening)})+N(${at(cols.totalIn)})-N(${at(cols.totalOut)})`;
}

/**
 * "Số dư sau GD" của một dòng: số dư đầu kỳ của TK + thu − chi từ dòng 2 tới dòng này (theo thứ tự dòng,
 * như sao kê ngân hàng). Chỉ để người xem file Sheets tiện theo dõi — app không đọc cột này.
 */
export function balanceAfterFormula(
  accountsTitle: string,
  accountId: string,
  acc: { id: string; opening: string },
  tx: { amount: string; kind: string },
): string {
  const a = sheetRef(accountsTitle);
  const upto = (c: string) => `INDEX(${c}:${c},2):INDEX(${c}:${c},ROW())`;
  const opening = `IFERROR(INDEX(${a}!${acc.opening}:${acc.opening},MATCH(${strLit(accountId)},${a}!${acc.id}:${acc.id},0)),0)`;
  const sum = (k: TxKind) => `SUMIFS(${upto(tx.amount)},${upto(tx.kind)},${strLit(KIND_LABEL[k])})`;
  return `=IF(INDEX(${tx.amount}:${tx.amount},ROW())="","",${opening}+${sum('thu')}-${sum('chi')})`;
}

export function hyperlinkFormula(url: string, label: string): string {
  return `=HYPERLINK(${strLit(url)},${strLit(label)})`;
}

/** Đọc ngược =HYPERLINK("url","nhãn") (cả dạng dấu ";" khi người dùng tự gõ). */
export function parseHyperlink(formula: unknown): { url: string; label: string } | null {
  if (typeof formula !== 'string') return null;
  const m = /^=\s*HYPERLINK\(\s*"((?:[^"]|"")*)"\s*(?:[,;]\s*"((?:[^"]|"")*)"\s*)?\)\s*$/i.exec(formula.trim());
  if (!m) return null;
  const url = m[1].replace(/""/g, '"');
  return { url, label: (m[2] ?? url).replace(/""/g, '"') };
}

// ---------- tiện ích ----------

export function randomId(prefix = ''): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!prefix && c?.randomUUID) return c.randomUUID();
  const bytes = new Uint8Array(prefix ? 5 : 16);
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (prefix) return `${prefix}${hex}`;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Tên tab hợp lệ, không trùng (Sheets không phân biệt hoa thường khi so tên tab). */
export function uniqueTitle(name: string, taken: Iterable<string>): string {
  const base = name.replace(/[[\]*?/\\:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Tai_khoan';
  const used = new Set([...taken].map((t) => t.toLowerCase()));
  if (!used.has(base.toLowerCase()) && base.toLowerCase() !== ACCOUNTS_TITLE.toLowerCase()) return base;
  for (let i = 2; ; i++) {
    const c = `${base} (${i})`;
    if (!used.has(c.toLowerCase())) return c;
  }
}

/** Sắp giao dịch mới nhất trước: theo ngày, rồi thời điểm ghi, rồi vị trí dòng. */
export function compareTxDesc(a: Transaction, b: Transaction): number {
  return (b.date ?? '').localeCompare(a.date ?? '') || (b.recordedAt ?? '').localeCompare(a.recordedAt ?? '') || b.row - a.row;
}
