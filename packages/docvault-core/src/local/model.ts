// Mô hình Drive v3 + Sheets v4 tối giản dùng chung cho:
//  - chế độ offline (src/local/google.ts: lưu vào thư mục trên máy, sổ là file .xlsx)
//  - Google giả lập trong kiểm thử (test/fake-drive.ts, test/fake-sheets.ts)
// Chỉ gồm những gì DriveClient / LedgerClient / AccountingClient dùng.

export interface ModelCell {
  v?: string | number | boolean;
  /** Công thức (chỉ bản giả lập kiểm thử tính được; offline lưu nguyên văn) */
  f?: string;
}
export type NumberFormatKind = 'date' | 'datetime' | 'money';
export interface ModelSheet {
  sheetId: number;
  title: string;
  rows: ModelCell[][];
  /** Số lần gọi addProtectedRange / setDataValidation / repeatCell (kiểm thử đếm) */
  protected: number;
  validations: number;
  formats: number;
  /** Định dạng số theo cột (từ repeatCell) — offline dùng khi ghi .xlsx */
  numFormats?: Record<number, NumberFormatKind>;
}
export interface ModelBook {
  id: string;
  locale: string;
  timeZone: string;
  sheets: ModelSheet[];
}

export const SPREADSHEET_MIME_G = 'application/vnd.google-apps.spreadsheet';

export const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
export const apiError = (status: number, message: string, reason = '') =>
  jsonResponse(status, { error: { code: status, message, errors: reason ? [{ reason }] : [] } });

/** Lỗi trả về dưới dạng mã HTTP (400 = yêu cầu sai…) */
export class ModelError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

// ---------- Drive: câu truy vấn q ----------
export interface QFile {
  name: string;
  mimeType: string;
  parents: string[];
  trashed: boolean;
  appProperties?: Record<string, string>;
  createdTime?: string;
  modifiedTime?: string;
}
const STR = `'((?:\\\\.|[^'\\\\])*)'`;
const unq = (s: string) => s.replace(/\\(.)/g, '$1');

/** Bộ phân tích câu truy vấn q (chỉ các mệnh đề app dùng, nối bằng "and"). */
export function parseQ(q: string): (f: QFile) => boolean {
  const preds: ((f: QFile) => boolean)[] = [];
  let rest = q.trim();
  const clauses: [RegExp, (m: RegExpExecArray) => (f: QFile) => boolean][] = [
    [new RegExp(`^appProperties has \\{ key=${STR} and value=${STR} \\}`), (m) => (f) => f.appProperties?.[unq(m[1])] === unq(m[2])],
    [new RegExp(`^mimeType\\s*(!=|=)\\s*${STR}`), (m) => (f) => (m[1] === '=') === (f.mimeType === unq(m[2]))],
    [new RegExp(`^name\\s*=\\s*${STR}`), (m) => (f) => f.name === unq(m[1])],
    [new RegExp(`^${STR} in parents`), (m) => (f) => f.parents.includes(unq(m[1]))],
    [/^trashed\s*=\s*(true|false)/, (m) => (f) => f.trashed === (m[1] === 'true')],
    [
      new RegExp(`^(createdTime|modifiedTime|name)\\s*(>=|<=|>|<)\\s*${STR}`),
      (m) => (f) => {
        const raw = (f as unknown as Record<string, string | undefined>)[m[1]] ?? '';
        const want = unq(m[3]);
        // thời điểm: so theo ms (Drive nhận cả dạng không có "Z" / không có phần nghìn giây)
        const a = m[1] === 'name' ? raw : Date.parse(raw);
        const b = m[1] === 'name' ? want : Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(want) ? want : `${want}Z`);
        return m[2] === '>' ? a > b : m[2] === '>=' ? a >= b : m[2] === '<' ? a < b : a <= b;
      },
    ],
  ];
  while (rest) {
    const hit = clauses.map(([re, mk]) => [re.exec(rest), mk] as const).find(([m]) => m);
    if (!hit || !hit[0]) throw new ModelError(`Không hiểu truy vấn: ${rest}`);
    preds.push(hit[1](hit[0]));
    rest = rest.slice(hit[0][0].length).replace(/^\s+and\s+/, '').trim();
  }
  return (f) => preds.every((p) => p(f));
}

/** Tách body multipart/related của uploadFile thành metadata + nội dung (giữ nguyên byte). */
export function parseMultipart(raw: Uint8Array, contentType: string): { meta: Record<string, any>; media: Uint8Array } {
  const boundary = /boundary=([^;]+)/.exec(contentType)?.[1];
  if (!boundary) throw new ModelError('Thiếu boundary multipart.');
  // Tách trên byte (không giải mã cả body: "latin1" của TextDecoder là windows-1252, làm hỏng byte 0x80–0x9F).
  const enc = (s: string) => new TextEncoder().encode(s);
  const find = (needle: Uint8Array, from: number) => {
    outer: for (let i = from; i <= raw.length - needle.length; i++) {
      for (let j = 0; j < needle.length; j++) if (raw[i + j] !== needle[j]) continue outer;
      return i;
    }
    return -1;
  };
  const delim = enc(`--${boundary}`);
  const crlf2 = enc('\r\n\r\n');
  const parts: Uint8Array[] = [];
  let at = find(delim, 0);
  while (at >= 0) {
    const start = at + delim.length;
    const next = find(delim, start);
    if (next < 0) break;
    const head = find(crlf2, start);
    let end = next;
    if (raw[end - 2] === 13 && raw[end - 1] === 10) end -= 2;
    parts.push(head >= 0 && head < next ? raw.subarray(head + 4, end) : new Uint8Array());
    at = next;
  }
  if (!parts.length) throw new ModelError('Body multipart không hợp lệ.');
  return { meta: JSON.parse(new TextDecoder().decode(parts[0])), media: parts[1] ?? new Uint8Array() };
}

// ---------- Sheets ----------
export function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function newBook(id: string): ModelBook {
  return { id, locale: 'en_US', timeZone: 'America/Los_Angeles', sheets: [newSheet(0, 'Sheet1')] };
}
export function newSheet(sheetId: number, title: string): ModelSheet {
  return { sheetId, title, rows: [], protected: 0, validations: 0, formats: 0 };
}

export interface A1 {
  sheet: ModelSheet;
  r1: number;
  r2: number;
  c1: number;
  c2: number;
}
export function parseA1(b: ModelBook, range: string): A1 | null {
  const m = /^(?:'((?:[^']|'')*)'|([^!]+))!(.*)$/.exec(range);
  if (!m) return null;
  const sheet = b.sheets.find((s) => s.title === (m[1] ?? m[2]).replace(/''/g, "'"));
  if (!sheet) return null;
  const a1 = m[3];
  let x: RegExpExecArray | null;
  if ((x = /^(\d+):(\d+)$/.exec(a1))) return { sheet, r1: Number(x[1]) - 1, r2: Number(x[2]) - 1, c1: 0, c2: 25 };
  if ((x = /^([A-Z]+)(\d+):([A-Z]+)(\d*)$/.exec(a1))) {
    return { sheet, c1: colIndex(x[1]), r1: Number(x[2]) - 1, c2: colIndex(x[3]), r2: x[4] ? Number(x[4]) - 1 : Infinity };
  }
  return null;
}

export const lastDataRow = (s: ModelSheet) => {
  for (let r = s.rows.length - 1; r >= 0; r--) if (s.rows[r]?.some((c) => c && (c.f || (c.v !== undefined && c.v !== '')))) return r;
  return -1;
};

/** Đọc vùng ô; cell(sheet, r, c) trả giá trị hiển thị (bản kiểm thử tính công thức). Cắt ô trống cuối dòng / dòng trống cuối như Sheets. */
export function readRange(r: A1, cell: (s: ModelSheet, row: number, c: ModelCell) => unknown): unknown[][] {
  const values: unknown[][] = [];
  for (let i = r.r1; i <= Math.min(r.r2, r.sheet.rows.length - 1); i++) {
    const row = r.sheet.rows[i] ?? [];
    const out: unknown[] = [];
    for (let j = r.c1; j <= Math.min(r.c2, row.length - 1); j++) {
      const c = row[j];
      out.push(!c ? '' : cell(r.sheet, i, c));
    }
    while (out.length && out[out.length - 1] === '') out.pop();
    values.push(out);
  }
  while (values.length && values[values.length - 1].length === 0) values.pop();
  return values;
}

type CellData = { userEnteredValue?: { stringValue?: string; numberValue?: number; formulaValue?: string; boolValue?: boolean } };
const toCell = (cd: CellData | undefined): ModelCell | null => {
  const u = cd?.userEnteredValue;
  if (!u) return null;
  if (u.formulaValue !== undefined) return { f: u.formulaValue };
  if (u.numberValue !== undefined) return { v: u.numberValue };
  if (u.boolValue !== undefined) return { v: u.boolValue };
  return { v: u.stringValue ?? '' };
};

/**
 * Ghi dòng như Sheets: fields có userEnteredValue thì ô không có giá trị bị xoá trắng
 * (trừ khi clearEmpty=false — appendCells không xoá gì).
 */
function writeRows(s: ModelSheet, r0: number, c0: number, rows: { values?: unknown[] }[], fields: string, clearEmpty: boolean) {
  if (!/userEnteredValue|^\*$/.test(fields)) return;
  rows.forEach((row, i) => {
    const target = (s.rows[r0 + i] ??= []);
    (row.values ?? []).forEach((cd, j) => {
      const cell = toCell(cd as CellData);
      if (cell) target[c0 + j] = cell;
      else if (clearEmpty) delete target[c0 + j];
    });
  });
}

const fmtKind = (nf: { type?: string; pattern?: string } | undefined): NumberFormatKind | null =>
  nf?.type === 'DATE' ? 'date' : nf?.type === 'DATE_TIME' ? 'datetime' : nf?.type === 'NUMBER' && /#,##0/.test(nf.pattern ?? '') ? 'money' : null;

/** Áp dụng một yêu cầu batchUpdate. Ném ModelError khi yêu cầu sai (như Sheets trả 400). */
export function applyRequest(b: ModelBook, req: Record<string, any>): unknown {
  const sheetById = (id: number) => {
    const s = b.sheets.find((x) => x.sheetId === id);
    if (!s) throw new ModelError(`No grid with id: ${id}`);
    return s;
  };
  if (req.updateSpreadsheetProperties) {
    const { locale, timeZone } = req.updateSpreadsheetProperties.properties ?? {};
    if (locale) b.locale = locale;
    if (timeZone) b.timeZone = timeZone;
    return {};
  }
  if (req.updateSheetProperties) {
    const pr = req.updateSheetProperties.properties;
    const s = sheetById(pr.sheetId);
    if (pr.title) s.title = pr.title;
    return {};
  }
  if (req.addSheet) {
    const pr = req.addSheet.properties;
    if (b.sheets.some((s) => s.title.toLowerCase() === String(pr.title).toLowerCase())) throw new ModelError(`A sheet with the name "${pr.title}" already exists.`);
    let id = pr.sheetId;
    if (id === undefined) for (id = 1; b.sheets.some((s) => s.sheetId === id); id++);
    const s = newSheet(id, pr.title);
    b.sheets.push(s);
    return { addSheet: { properties: { sheetId: s.sheetId, title: s.title } } };
  }
  if (req.updateCells) {
    const { start, rows, fields } = req.updateCells;
    writeRows(sheetById(start.sheetId), start.rowIndex ?? 0, start.columnIndex ?? 0, rows, fields, true);
    return {};
  }
  if (req.appendCells) {
    const s = sheetById(req.appendCells.sheetId);
    writeRows(s, lastDataRow(s) + 1, 0, req.appendCells.rows, req.appendCells.fields, false);
    return {};
  }
  if (req.deleteDimension) {
    const r = req.deleteDimension.range;
    const s = sheetById(r.sheetId);
    if (r.dimension !== 'ROWS') throw new ModelError('Chỉ hỗ trợ xoá dòng.');
    s.rows.splice(r.startIndex, (r.endIndex ?? s.rows.length) - r.startIndex);
    return {};
  }
  if (req.deleteSheet) {
    b.sheets = b.sheets.filter((x) => x.sheetId !== req.deleteSheet.sheetId);
    return {};
  }
  if (req.repeatCell) {
    const { range, cell } = req.repeatCell;
    const s = sheetById(range.sheetId);
    s.formats++;
    const kind = fmtKind(cell?.userEnteredFormat?.numberFormat);
    if (kind && range.startColumnIndex !== undefined) {
      for (let c = range.startColumnIndex; c < (range.endColumnIndex ?? range.startColumnIndex + 1); c++) (s.numFormats ??= {})[c] = kind;
    }
    return {};
  }
  if (req.setDataValidation) {
    sheetById(req.setDataValidation.range.sheetId).validations++;
    return {};
  }
  if (req.addProtectedRange) {
    sheetById(req.addProtectedRange.protectedRange.range.sheetId).protected++;
    return {};
  }
  throw new ModelError(`Chưa hỗ trợ ${Object.keys(req)[0]}`);
}

/** batchUpdate nguyên tử như Sheets thật: lỗi ở một yêu cầu thì không áp dụng yêu cầu nào. Trả về sổ mới (không sửa sổ cũ). */
export function applyBatch(b: ModelBook, requests: Record<string, unknown>[]): { book: ModelBook; replies: unknown[] } {
  const book = structuredClone(b);
  const replies = requests.map((r) => applyRequest(book, r));
  return { book, replies };
}

export function sheetsMeta(b: ModelBook) {
  return {
    spreadsheetId: b.id,
    properties: { locale: b.locale, timeZone: b.timeZone },
    sheets: b.sheets.map((s, index) => ({ properties: { sheetId: s.sheetId, title: s.title, index } })),
  };
}
