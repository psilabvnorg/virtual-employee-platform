// Google Sheets API v4 giả lập trong bộ nhớ, dạng hàm fetch, ghép với fake-drive (file Sheets tạo qua Drive).
// Có bộ tính công thức tối giản — đủ cho các công thức sổ thu chi dùng (SUMIFS, INDEX, ROW, MATCH, IF, IFERROR, N,
// HYPERLINK) — để kiểm thử "người dùng sửa tay trong Sheets thì số dư vẫn đúng".
import { createFakeDrive } from './fake-drive.ts';

export interface FakeCell {
  v?: string | number | boolean;
  f?: string;
}
export interface FakeSheet {
  sheetId: number;
  title: string;
  rows: FakeCell[][];
  protected: number;
  validations: number;
  formats: number;
}
export interface FakeSpreadsheet {
  id: string;
  locale: string;
  timeZone: string;
  sheets: FakeSheet[];
}

const SHEETS_HOST = 'sheets.fake.test';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const quoteTitle = (t: string) => `'${t.replace(/'/g, "''")}'`;

// ---------- bộ tính công thức ----------
class FormulaError extends Error {}
interface Range {
  kind: 'range';
  sheet: FakeSheet;
  c1: number;
  c2: number;
  r1: number; // 0-based
  r2: number; // 0-based, bao gồm; Infinity = hết cột
}
type Val = number | string | boolean | Range;

type Tok = { t: 'num'; v: number } | { t: 'str'; v: string } | { t: 'range'; sheet: string | null; c1: string; c2: string } | { t: 'fn'; v: string } | { t: 'op'; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const rest = () => src.slice(i);
  while (i < src.length) {
    const s = rest();
    let m: RegExpExecArray | null;
    if ((m = /^\s+/.exec(s))) { i += m[0].length; continue; }
    if ((m = /^"((?:[^"]|"")*)"/.exec(s))) { out.push({ t: 'str', v: m[1].replace(/""/g, '"') }); i += m[0].length; continue; }
    if ((m = /^\d+(?:\.\d+)?/.exec(s))) { out.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue; }
    if ((m = /^(?:'((?:[^']|'')*)'|([A-Za-z_][\w]*))!\$?([A-Z]+):\$?([A-Z]+)/.exec(s))) {
      out.push({ t: 'range', sheet: (m[1] ?? m[2]).replace(/''/g, "'"), c1: m[3], c2: m[4] }); i += m[0].length; continue;
    }
    if ((m = /^\$?([A-Z]+):\$?([A-Z]+)(?![\w(])/.exec(s))) { out.push({ t: 'range', sheet: null, c1: m[1], c2: m[2] }); i += m[0].length; continue; }
    if ((m = /^([A-Z][A-Z0-9.]*)\s*\(/.exec(s))) { out.push({ t: 'fn', v: m[1] }); i += m[0].length; continue; }
    if ((m = /^(<=|>=|<>|[=<>+\-&(),:])/.exec(s))) { out.push({ t: 'op', v: m[1] }); i += m[0].length; continue; }
    throw new FormulaError(`fake-sheets: không hiểu công thức tại: ${s}`);
  }
  return out;
}

function createEvaluator(book: FakeSpreadsheet) {
  const sheetByTitle = (title: string) => {
    const s = book.sheets.find((x) => x.title === title);
    if (!s) throw new FormulaError('#REF!');
    return s;
  };

  function evaluate(sheet: FakeSheet, row: number, formula: string, depth = 0): Val {
    if (depth > 20) throw new FormulaError('#REF!');
    const toks = tokenize(formula.replace(/^=/, ''));
    let p = 0;
    const peek = () => toks[p];
    const isOp = (v: string) => peek()?.t === 'op' && (peek() as { v: string }).v === v;
    const expect = (v: string) => {
      if (!isOp(v)) throw new FormulaError(`fake-sheets: thiếu "${v}"`);
      p++;
    };

    const cellVal = (s: FakeSheet, r: number, c: number): number | string | boolean => {
      const cell = s.rows[r]?.[c];
      if (!cell) return '';
      if (cell.f) {
        const v = scalar(evaluate(s, r, cell.f, depth + 1));
        return v;
      }
      return cell.v ?? '';
    };
    const scalar = (v: Val): number | string | boolean => {
      if (typeof v !== 'object') return v;
      if (v.c1 !== v.c2 || v.r1 !== v.r2) throw new FormulaError('#VALUE!');
      return cellVal(v.sheet, v.r1, v.c1);
    };
    const toNum = (v: Val): number => {
      const s = scalar(v);
      if (typeof s === 'number') return s;
      if (typeof s === 'boolean') return s ? 1 : 0;
      if (s === '') return 0;
      const n = Number(s);
      if (Number.isNaN(n)) throw new FormulaError('#VALUE!');
      return n;
    };
    const lastRow = (s: FakeSheet) => s.rows.length - 1;
    const cellsOf = (r: Val): { s: FakeSheet; r: number; c: number }[] => {
      if (typeof r !== 'object') throw new FormulaError('#VALUE!');
      const out = [];
      for (let i = r.r1; i <= Math.min(r.r2, lastRow(r.sheet)); i++) out.push({ s: r.sheet, r: i, c: r.c1 });
      return out;
    };
    const eq = (a: number | string | boolean, b: number | string | boolean) =>
      typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b;
    const matches = (v: number | string | boolean, crit: number | string | boolean) => {
      if (typeof crit === 'string') {
        const m = /^(<=|>=|<>|<|>|=)?(.*)$/.exec(crit)!;
        const op = m[1] ?? '=';
        const rhs: number | string = m[2] !== '' && !Number.isNaN(Number(m[2])) ? Number(m[2]) : m[2];
        if (op === '=' ) return eq(v, rhs);
        if (op === '<>') return !eq(v, rhs);
        if (typeof v !== 'number' || typeof rhs !== 'number') return false;
        return op === '<' ? v < rhs : op === '>' ? v > rhs : op === '<=' ? v <= rhs : v >= rhs;
      }
      return eq(v, crit);
    };

    const fns: Record<string, (args: (() => Val)[]) => Val> = {
      ROW: () => row + 1,
      N: ([a]) => {
        const v = scalar(a());
        return typeof v === 'number' ? v : 0;
      },
      IF: ([c, a, b]) => (scalar(c()) ? a() : b ? b() : false),
      IFERROR: ([a, b]) => {
        try {
          const v = a();
          scalar(v);
          return v;
        } catch (e) {
          if (e instanceof FormulaError) return b();
          throw e;
        }
      },
      INDEX: ([r, n]) => {
        const range = r();
        if (typeof range !== 'object') throw new FormulaError('#VALUE!');
        const i = range.r1 + toNum(n()) - 1;
        return { kind: 'range', sheet: range.sheet, c1: range.c1, c2: range.c1, r1: i, r2: i };
      },
      MATCH: ([v, r]) => {
        const needle = scalar(v());
        const range = r() as Range;
        const idx = cellsOf(range).findIndex((x) => eq(cellVal(x.s, x.r, x.c), needle));
        if (idx < 0) throw new FormulaError('#N/A');
        return idx + 1;
      },
      SUMIFS: (args) => {
        const sumCells = cellsOf(args[0]());
        const pairs: [ReturnType<typeof cellsOf>, number | string | boolean][] = [];
        for (let i = 1; i < args.length; i += 2) pairs.push([cellsOf(args[i]()), scalar(args[i + 1]())]);
        let total = 0;
        sumCells.forEach((cell, k) => {
          if (!pairs.every(([cells, crit]) => cells[k] && matches(cellVal(cells[k].s, cells[k].r, cells[k].c), crit))) return;
          const v = cellVal(cell.s, cell.r, cell.c);
          if (typeof v === 'number') total += v;
        });
        return total;
      },
      HYPERLINK: ([, label]) => scalar(label()),
    };

    function primary(): Val {
      const tok = toks[p++];
      if (!tok) throw new FormulaError('fake-sheets: công thức cụt');
      if (tok.t === 'num' || tok.t === 'str') return tok.v;
      if (tok.t === 'range') {
        const s = tok.sheet === null ? sheet : sheetByTitle(tok.sheet);
        return { kind: 'range', sheet: s, c1: colIndex(tok.c1), c2: colIndex(tok.c2), r1: 0, r2: Infinity };
      }
      if (tok.t === 'fn') {
        const args: (() => Val)[] = [];
        // Đánh giá lười: IF/IFERROR chỉ tính nhánh cần thiết. Ghi lại vị trí token của từng đối số.
        const starts: [number, number][] = [];
        if (!isOp(')')) {
          for (;;) {
            const start = p;
            // Bỏ qua đối số (không tính): tới dấu "," hoặc ")" ở cùng cấp ngoặc.
            let depth = 0;
            while (p < toks.length) {
              const k = toks[p];
              if (k.t === 'fn' || (k.t === 'op' && k.v === '(')) depth++;
              else if (k.t === 'op' && k.v === ')') {
                if (depth === 0) break;
                depth--;
              } else if (k.t === 'op' && k.v === ',' && depth === 0) break;
              p++;
            }
            starts.push([start, p]);
            if (isOp(',')) { p++; continue; }
            break;
          }
        }
        expect(')');
        const end = p;
        for (const [a, b] of starts) {
          args.push(() => {
            const save = p;
            p = a;
            const v = expr();
            if (p !== b) throw new FormulaError('fake-sheets: lỗi phân tích đối số');
            p = save;
            return v;
          });
        }
        p = end;
        const fn = fns[tok.v];
        if (!fn) throw new FormulaError(`fake-sheets: chưa hỗ trợ hàm ${tok.v}`);
        return fn(args);
      }
      if (tok.v === '(') {
        const v = expr();
        expect(')');
        return v;
      }
      if (tok.v === '-') return -toNum(primary());
      throw new FormulaError(`fake-sheets: token lạ ${tok.v}`);
    }
    // Toán tử ":" giữa hai tham chiếu ô (INDEX(...):INDEX(...)).
    function rangeOp(): Val {
      let a = primary();
      while (isOp(':')) {
        p++;
        const b = primary();
        if (typeof a !== 'object' || typeof b !== 'object') throw new FormulaError('#VALUE!');
        a = { kind: 'range', sheet: a.sheet, c1: a.c1, c2: a.c1, r1: Math.min(a.r1, b.r1), r2: Math.max(a.r2, b.r2) };
      }
      return a;
    }
    function additive(): Val {
      let a = rangeOp();
      while (isOp('+') || isOp('-')) {
        const op = (toks[p++] as { v: string }).v;
        const b = rangeOp();
        a = op === '+' ? toNum(a) + toNum(b) : toNum(a) - toNum(b);
      }
      return a;
    }
    function concat(): Val {
      let a = additive();
      while (isOp('&')) {
        p++;
        a = String(scalar(a)) + String(scalar(additive()));
      }
      return a;
    }
    function expr(): Val {
      const a = concat();
      for (const op of ['=', '<>', '<=', '>=', '<', '>']) {
        if (isOp(op)) {
          p++;
          const x = scalar(a);
          const y = scalar(concat());
          if (op === '=') return eq(x, y);
          if (op === '<>') return !eq(x, y);
          return op === '<' ? x < y : op === '>' ? x > y : op === '<=' ? x <= y : x >= y;
        }
      }
      return a;
    }
    const v = expr();
    if (p !== toks.length) throw new FormulaError('fake-sheets: thừa token');
    return v;
  }

  return (sheet: FakeSheet, row: number, cell: FakeCell): number | string | boolean => {
    if (!cell.f) return cell.v ?? '';
    try {
      const v = evaluate(sheet, row, cell.f);
      if (typeof v !== 'object') return v;
      const cv = v.sheet.rows[v.r1]?.[v.c1];
      return cv ? (cv.f ? String(evaluate(v.sheet, v.r1, cv.f)) : cv.v ?? '') : '';
    } catch (e) {
      if (e instanceof FormulaError) return e.message.startsWith('#') ? e.message : '#ERROR!';
      throw e;
    }
  };
}

// ---------- máy chủ ----------
export function createFakeGoogle() {
  const drive = createFakeDrive();
  const books = new Map<string, FakeSpreadsheet>();
  const batches: unknown[][] = [];

  function book(id: string): FakeSpreadsheet | null {
    let b = books.get(id);
    if (b) return b;
    const f = drive.files.get(id);
    if (!f || f.mimeType !== 'application/vnd.google-apps.spreadsheet') return null;
    b = { id, locale: 'en_US', timeZone: 'America/Los_Angeles', sheets: [{ sheetId: 0, title: 'Sheet1', rows: [], protected: 0, validations: 0, formats: 0 }] };
    books.set(id, b);
    return b;
  }

  function parseA1(b: FakeSpreadsheet, range: string): { sheet: FakeSheet; r1: number; r2: number; c1: number; c2: number } | null {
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

  const lastDataRow = (s: FakeSheet) => {
    for (let r = s.rows.length - 1; r >= 0; r--) if (s.rows[r]?.some((c) => c && (c.f || (c.v !== undefined && c.v !== '')))) return r;
    return -1;
  };

  const toCell = (cd: { userEnteredValue?: { stringValue?: string; numberValue?: number; formulaValue?: string; boolValue?: boolean } }): FakeCell => {
    const u = cd?.userEnteredValue;
    if (!u) return {};
    if (u.formulaValue !== undefined) return { f: u.formulaValue };
    if (u.numberValue !== undefined) return { v: u.numberValue };
    if (u.boolValue !== undefined) return { v: u.boolValue };
    return { v: u.stringValue ?? '' };
  };

  function writeRows(s: FakeSheet, r0: number, c0: number, rows: { values?: unknown[] }[], fields: string) {
    rows.forEach((row, i) => {
      const target = (s.rows[r0 + i] ??= []);
      (row.values ?? []).forEach((cd, j) => {
        if (!/userEnteredValue/.test(fields)) return;
        const cell = toCell(cd as never);
        if (cell.f === undefined && cell.v === undefined) return;
        target[c0 + j] = cell;
      });
    });
  }

  function applyRequest(b: FakeSpreadsheet, req: Record<string, any>): unknown {
    const sheetById = (id: number) => {
      const s = b.sheets.find((x) => x.sheetId === id);
      if (!s) throw Object.assign(new Error(`No grid with id: ${id}`), { status: 400 });
      return s;
    };
    if (req.updateSpreadsheetProperties) {
      Object.assign(b, req.updateSpreadsheetProperties.properties);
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
      if (b.sheets.some((s) => s.title.toLowerCase() === String(pr.title).toLowerCase())) {
        throw Object.assign(new Error(`A sheet with the name "${pr.title}" already exists.`), { status: 400 });
      }
      const s: FakeSheet = { sheetId: pr.sheetId ?? Math.floor(Math.random() * 1e9), title: pr.title, rows: [], protected: 0, validations: 0, formats: 0 };
      b.sheets.push(s);
      return { addSheet: { properties: { sheetId: s.sheetId, title: s.title } } };
    }
    if (req.updateCells) {
      const { start, rows, fields } = req.updateCells;
      writeRows(sheetById(start.sheetId), start.rowIndex ?? 0, start.columnIndex ?? 0, rows, fields);
      return {};
    }
    if (req.appendCells) {
      const s = sheetById(req.appendCells.sheetId);
      writeRows(s, lastDataRow(s) + 1, 0, req.appendCells.rows, req.appendCells.fields);
      return {};
    }
    if (req.deleteDimension) {
      const r = req.deleteDimension.range;
      const s = sheetById(r.sheetId);
      if (r.dimension !== 'ROWS') throw Object.assign(new Error('fake-sheets: chỉ xoá dòng'), { status: 400 });
      s.rows.splice(r.startIndex, (r.endIndex ?? s.rows.length) - r.startIndex);
      return {};
    }
    if (req.deleteSheet) {
      b.sheets = b.sheets.filter((x) => x.sheetId !== req.deleteSheet.sheetId);
      return {};
    }
    if (req.repeatCell) { sheetById(req.repeatCell.range.sheetId).formats++; return {}; }
    if (req.setDataValidation) { sheetById(req.setDataValidation.range.sheetId).validations++; return {}; }
    if (req.addProtectedRange) { sheetById(req.addProtectedRange.protectedRange.range.sheetId).protected++; return {}; }
    throw Object.assign(new Error(`fake-sheets: chưa hỗ trợ ${Object.keys(req)[0]}`), { status: 400 });
  }

  const sheetsFetch = async (url: URL, init: RequestInit): Promise<Response> => {
    const method = (init.method || 'GET').toUpperCase();
    const auth = new Headers(init.headers).get('authorization');
    if (auth !== 'Bearer good') return json(401, { error: { code: 401, message: 'Invalid Credentials' } });
    const m = /^\/v4\/spreadsheets\/([^/:]+)(?::batchUpdate|\/values\/(.+))?$/.exec(url.pathname);
    if (!m) return json(404, { error: { code: 404, message: 'not found' } });
    const b = book(decodeURIComponent(m[1]));
    if (!b) return json(404, { error: { code: 404, message: 'Requested entity was not found.' } });

    if (url.pathname.endsWith(':batchUpdate') && method === 'POST') {
      const body = JSON.parse(String(init.body));
      batches.push(body.requests);
      // Nguyên tử như Sheets thật: lỗi ở một yêu cầu thì không áp dụng yêu cầu nào.
      const snapshot = structuredClone(b);
      try {
        const replies = body.requests.map((r: Record<string, unknown>) => applyRequest(b, r));
        return json(200, { spreadsheetId: b.id, replies });
      } catch (e) {
        Object.assign(b, snapshot);
        return json((e as { status?: number }).status ?? 500, { error: { code: 400, message: (e as Error).message } });
      }
    }
    if (m[2] && method === 'GET') {
      const range = decodeURIComponent(m[2]);
      const r = parseA1(b, range);
      if (!r) return json(400, { error: { code: 400, message: `Unable to parse range: ${range}` } });
      const render = url.searchParams.get('valueRenderOption') || 'FORMATTED_VALUE';
      const evalCell = createEvaluator(b);
      const values: unknown[][] = [];
      for (let i = r.r1; i <= Math.min(r.r2, r.sheet.rows.length - 1); i++) {
        const row = r.sheet.rows[i] ?? [];
        const out: unknown[] = [];
        for (let j = r.c1; j <= Math.min(r.c2, row.length - 1); j++) {
          const c = row[j];
          out.push(!c ? '' : render === 'FORMULA' && c.f ? c.f : evalCell(r.sheet, i, c));
        }
        while (out.length && out[out.length - 1] === '') out.pop();
        values.push(out);
      }
      while (values.length && values[values.length - 1].length === 0) values.pop();
      return json(200, { range, majorDimension: 'ROWS', values });
    }
    if (method === 'GET') return json(200, { spreadsheetId: b.id, properties: { locale: b.locale, timeZone: b.timeZone }, sheets: b.sheets.map((s, index) => ({ properties: { sheetId: s.sheetId, title: s.title, index } })) });
    return json(404, { error: { code: 404, message: 'not found' } });
  };

  const fetchImpl = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    if (url.host === SHEETS_HOST) return sheetsFetch(url, init);
    return drive.fetch(input, init);
  };

  // ---------- thao tác "người dùng sửa tay trong Sheets" ----------
  const sheetOf = (bookId: string, title: string) => {
    const s = books.get(bookId)?.sheets.find((x) => x.title === title);
    if (!s) throw new Error(`fake-sheets: không có tab ${title}`);
    return s;
  };
  const user = {
    /** Gõ vào ô (A1). Chuỗi bắt đầu bằng "=" là công thức. */
    set(bookId: string, title: string, a1: string, value: string | number) {
      const m = /^([A-Z]+)(\d+)$/.exec(a1)!;
      const s = sheetOf(bookId, title);
      const row = (s.rows[Number(m[2]) - 1] ??= []);
      row[colIndex(m[1])] = typeof value === 'string' && value.startsWith('=') ? { f: value } : { v: value };
    },
    deleteRow(bookId: string, title: string, rowNumber: number) {
      sheetOf(bookId, title).rows.splice(rowNumber - 1, 1);
    },
    /** Đổi tên tab: Sheets tự sửa mọi công thức tham chiếu tới tab đó. */
    renameSheet(bookId: string, from: string, to: string) {
      const b = books.get(bookId)!;
      sheetOf(bookId, from).title = to;
      for (const s of b.sheets) for (const row of s.rows) for (const c of row ?? []) if (c?.f) c.f = c.f.split(quoteTitle(from)).join(quoteTitle(to));
    },
    deleteSheet(bookId: string, title: string) {
      const b = books.get(bookId)!;
      b.sheets = b.sheets.filter((s) => s.title !== title);
    },
    /** Đổi chỗ hai cột (cả tiêu đề và dữ liệu), không sửa công thức — chỉ dùng để thử việc đọc/ghi theo tên cột. */
    swapColumns(bookId: string, title: string, a: string, b: string) {
      const s = sheetOf(bookId, title);
      const i = colIndex(a);
      const j = colIndex(b);
      for (const row of s.rows) if (row) [row[i], row[j]] = [row[j], row[i]];
    },
    get(bookId: string, title: string, a1: string): number | string | boolean {
      const m = /^([A-Z]+)(\d+)$/.exec(a1)!;
      const s = sheetOf(bookId, title);
      const c = s.rows[Number(m[2]) - 1]?.[colIndex(m[1])];
      return c ? createEvaluator(books.get(bookId)!)(s, Number(m[2]) - 1, c) : '';
    },
  };

  return { drive, books, batches, user, fetch: fetchImpl as typeof fetch, sheetsApiBase: `https://${SHEETS_HOST}` };
}
