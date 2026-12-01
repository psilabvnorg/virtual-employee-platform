// Sổ thu chi trên Google Sheets: tạo sổ, thêm TK, thêm giao dịch, đọc số dư và giao dịch gần nhất.
//
// Sheets API v4 chấp nhận scope drive.file với file do app tạo, nên không phải xin thêm quyền.
// Mọi lệnh ghi dùng spreadsheets.batchUpdate:
//   - thêm TK: tạo tab + định dạng + dòng ở _Tai_khoan trong MỘT lệnh (không có trạng thái nửa vời);
//   - thêm giao dịch: appendCells theo sheetId — Google tự nối vào sau dòng cuối có dữ liệu, nên hai máy
//     ghi cùng lúc không đè lên nhau, và đổi tên tab không ảnh hưởng.
import { type DriveClient, type DriveFile, qstr } from '../drive.ts';
import { isValidYmd } from '../naming.ts';
import { MAX_AMOUNT } from './money.ts';
import {
  ACCOUNTS_SHEET_ID,
  ACCOUNTS_TITLE,
  ACCOUNT_COLUMNS,
  type Account,
  type AccountKey,
  type HeaderMap,
  KIND_LABEL,
  LEDGER_FILE_NAME,
  LEDGER_LOCALE,
  LEDGER_PROP,
  LEDGER_TIME_ZONE,
  type NewTransaction,
  SPREADSHEET_MIME,
  TX_COLUMNS,
  type Transaction,
  type TxKey,
  balanceAfterFormula,
  balanceFormula,
  cellText,
  cellToAmount,
  cellToKind,
  cellToYmd,
  colLetter,
  compareTxDesc,
  dateToSerial,
  hyperlinkFormula,
  mapHeader,
  parseHyperlink,
  randomId,
  serialToLocalIso,
  sheetRef,
  totalFormula,
  uniqueTitle,
  ymdToSerial,
} from './schema.ts';

const DEFAULT_SHEETS_API = 'https://sheets.googleapis.com';

export type LedgerErrorCode = 'structure' | 'missing_tab' | 'not_found' | 'invalid';

export class LedgerError extends Error {
  code: LedgerErrorCode;
  constructor(code: LedgerErrorCode, message: string) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
  }
}

interface SheetProps {
  sheetId: number;
  title: string;
  index?: number;
}

type CellValue = string | number | boolean;
type Cell = { userEnteredValue?: { stringValue?: string; numberValue?: number; formulaValue?: string } };

const str = (s: string): Cell => ({ userEnteredValue: { stringValue: s } });
const num = (n: number): Cell => ({ userEnteredValue: { numberValue: n } });
const fx = (f: string): Cell => ({ userEnteredValue: { formulaValue: f } });

const FMT_MONEY = { type: 'NUMBER', pattern: '#,##0' };
const FMT_DATE = { type: 'DATE', pattern: 'dd/mm/yyyy' };
const FMT_DATETIME = { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' };

export interface LedgerOptions {
  /** Mặc định https://sheets.googleapis.com (đổi được để kiểm thử với máy chủ giả lập). */
  sheetsApiBase?: string;
}

export interface NewAccount {
  name: string;
  opening: number;
  /** yyyymmdd */
  startDate: string;
}

export class LedgerClient {
  readonly drive: DriveClient;
  private readonly api: string;

  constructor(drive: DriveClient, opts: LedgerOptions = {}) {
    this.drive = drive;
    this.api = (opts.sheetsApiBase || DEFAULT_SHEETS_API).replace(/\/+$/, '');
  }

  private call<T>(method: string, path: string, json?: unknown): Promise<T> {
    return this.drive.request<T>(method, `${this.api}/v4/spreadsheets/${path}`, json === undefined ? {} : { json });
  }

  // ---------- tầng thấp ----------
  async getSheets(spreadsheetId: string): Promise<SheetProps[]> {
    const data = await this.call<{ sheets?: { properties: SheetProps }[] }>(
      'GET',
      `${encodeURIComponent(spreadsheetId)}?fields=${encodeURIComponent('sheets.properties(sheetId,title,index)')}`,
    );
    return (data.sheets ?? []).map((s) => s.properties);
  }

  async readValues(spreadsheetId: string, range: string, render: 'UNFORMATTED_VALUE' | 'FORMULA' = 'UNFORMATTED_VALUE'): Promise<CellValue[][]> {
    const params = new URLSearchParams({ valueRenderOption: render, dateTimeRenderOption: 'SERIAL_NUMBER', majorDimension: 'ROWS' });
    const data = await this.call<{ values?: CellValue[][] }>('GET', `${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?${params}`);
    return data.values ?? [];
  }

  batchUpdate<T = { replies?: unknown[] }>(spreadsheetId: string, requests: unknown[]): Promise<T> {
    return this.call<T>('POST', `${encodeURIComponent(spreadsheetId)}:batchUpdate`, { requests });
  }

  /** Tab _Tai_khoan: theo sheetId 0, không có thì theo tên. */
  private accountsSheet(sheets: SheetProps[]): SheetProps {
    const s = sheets.find((x) => x.sheetId === ACCOUNTS_SHEET_ID) ?? sheets.find((x) => x.title === ACCOUNTS_TITLE);
    if (!s) throw new LedgerError('structure', `Sổ thu chi thiếu tab ${ACCOUNTS_TITLE}.`);
    return s;
  }

  // ---------- sổ ----------
  /** Sổ do app tạo trong một thư mục (hoặc ở bất kỳ đâu nếu không truyền folderId). */
  async findLedger(folderId?: string): Promise<DriveFile | null> {
    let q = `mimeType=${qstr(SPREADSHEET_MIME)} and appProperties has { key=${qstr(LEDGER_PROP)} and value='1' } and trashed=false`;
    if (folderId) q += ` and ${qstr(folderId)} in parents`;
    const { files } = await this.drive.listFiles(q, { fields: 'id,name,webViewLink,parents,modifiedTime', pageSize: 10, orderBy: 'modifiedTime desc' });
    return files?.[0] ?? null;
  }

  /** Tạo file Sheets mới trong thư mục và dựng tab _Tai_khoan. */
  async createLedger(folderId: string, name = LEDGER_FILE_NAME): Promise<DriveFile> {
    const file = await this.drive.createFile({ name, mimeType: SPREADSHEET_MIME, parents: [folderId], appProperties: { [LEDGER_PROP]: '1' } });
    await this.setupLedger(file.id);
    return file;
  }

  /** Dùng sổ đã có trong thư mục, chưa có thì tạo. */
  async ensureLedger(folderId: string): Promise<{ file: DriveFile; created: boolean }> {
    const found = await this.findLedger(folderId);
    if (found) return { file: found, created: false };
    return { file: await this.createLedger(folderId), created: true };
  }

  async setupLedger(spreadsheetId: string): Promise<void> {
    const [first] = await this.getSheets(spreadsheetId);
    const sheetId = first?.sheetId ?? ACCOUNTS_SHEET_ID;
    const n = ACCOUNT_COLUMNS.length;
    const col = (k: AccountKey) => ACCOUNT_COLUMNS.findIndex((c) => c.key === k);
    const range = (c: number) => ({ sheetId, startRowIndex: 1, startColumnIndex: c, endColumnIndex: c + 1 });
    await this.batchUpdate(spreadsheetId, [
      { updateSpreadsheetProperties: { properties: { locale: LEDGER_LOCALE, timeZone: LEDGER_TIME_ZONE }, fields: 'locale,timeZone' } },
      { updateSheetProperties: { properties: { sheetId, title: ACCOUNTS_TITLE, gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } },
      headerRequest(sheetId, ACCOUNT_COLUMNS.map((c) => c.header)),
      ...(['opening', 'totalIn', 'totalOut', 'balance'] as const).map((k) => formatRequest(range(col(k)), FMT_MONEY)),
      formatRequest(range(col('startDate')), FMT_DATE),
      // Cả tab chỉ cảnh báo khi sửa: số dư là công thức, gõ đè thành số thì sẽ đứng yên mãi.
      {
        addProtectedRange: {
          protectedRange: {
            range: { sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: n },
            description: 'Do app Doc Vault quản lý. Sửa ở đây có thể làm sai số dư.',
            warningOnly: true,
          },
        },
      },
    ]);
  }

  // ---------- tài khoản ----------
  private async accountsHeader(spreadsheetId: string, title: string): Promise<HeaderMap<AccountKey>> {
    const [header] = await this.readValues(spreadsheetId, `${sheetRef(title)}!1:1`);
    const { map, missing } = mapHeader(header, ACCOUNT_COLUMNS);
    if (missing.length) throw structureError(title, missing.map((k) => ACCOUNT_COLUMNS.find((c) => c.key === k)!.header));
    return map;
  }

  async listAccounts(spreadsheetId: string): Promise<Account[]> {
    const sheets = await this.getSheets(spreadsheetId);
    const acc = this.accountsSheet(sheets);
    const rows = await this.readValues(spreadsheetId, `${sheetRef(acc.title)}!A1:Z`);
    const { map, missing } = mapHeader(rows[0], ACCOUNT_COLUMNS);
    if (missing.length) throw structureError(acc.title, missing.map((k) => ACCOUNT_COLUMNS.find((c) => c.key === k)!.header));
    const get = (row: CellValue[], k: AccountKey) => (map[k] === undefined ? undefined : row[map[k]!]);
    const out: Account[] = [];
    for (const row of rows.slice(1)) {
      const id = cellText(get(row, 'id'));
      if (!id) continue;
      const sheetId = Number(get(row, 'sheetId'));
      const tab = sheets.find((s) => s.sheetId === sheetId && s.sheetId !== acc.sheetId);
      const balanceCell = get(row, 'balance');
      const balance = typeof balanceCell === 'number' ? balanceCell : null;
      const a: Account = {
        id,
        name: cellText(get(row, 'name')) || tab?.title || id,
        opening: cellToAmount(get(row, 'opening')) ?? 0,
        startDate: cellToYmd(get(row, 'startDate')),
        totalIn: numOrNull(get(row, 'totalIn')),
        totalOut: numOrNull(get(row, 'totalOut')),
        balance,
        sheetId,
        tabTitle: tab?.title ?? null,
      };
      if (!tab) a.error = 'missing_tab';
      else if (balance === null) a.error = 'formula_error';
      out.push(a);
    }
    return out;
  }

  /** Tạo tab giao dịch + dòng TK ở _Tai_khoan trong một lệnh batchUpdate. */
  async addAccount(spreadsheetId: string, input: NewAccount): Promise<Account> {
    const name = input.name.trim();
    if (!name) throw new LedgerError('invalid', 'Chưa nhập tên tài khoản.');
    if (!Number.isInteger(input.opening) || Math.abs(input.opening) > MAX_AMOUNT) throw new LedgerError('invalid', 'Số dư đầu kỳ không hợp lệ.');
    if (!isValidYmd(input.startDate)) throw new LedgerError('invalid', 'Ngày bắt đầu không hợp lệ.');

    const sheets = await this.getSheets(spreadsheetId);
    const acc = this.accountsSheet(sheets);
    const accMap = await this.accountsHeader(spreadsheetId, acc.title);

    const id = randomId('tk_');
    const used = new Set(sheets.map((s) => s.sheetId));
    let sheetId: number;
    do sheetId = 1 + Math.floor(Math.random() * 2_000_000_000);
    while (used.has(sheetId));
    const title = uniqueTitle(name, sheets.map((s) => s.title));

    // Bố cục tab giao dịch mới: đúng thứ tự TX_COLUMNS.
    const txCol = (k: TxKey) => TX_COLUMNS.findIndex((c) => c.key === k);
    const L = (k: TxKey) => colLetter(txCol(k));
    const range = (k: TxKey) => ({ sheetId, startRowIndex: 1, startColumnIndex: txCol(k), endColumnIndex: txCol(k) + 1 });
    const accL = (k: AccountKey) => colLetter(accMap[k]!);

    const width = Math.max(...Object.values(accMap).map((i) => i! + 1));
    const cells: Cell[] = Array.from({ length: width }, () => ({}));
    const put = (k: AccountKey, c: Cell) => {
      if (accMap[k] !== undefined) cells[accMap[k]!] = c;
    };
    put('id', str(id));
    put('name', str(name));
    put('opening', num(input.opening));
    put('startDate', num(ymdToSerial(input.startDate)));
    put('totalIn', fx(totalFormula(title, 'thu', { amount: L('amount'), kind: L('kind') })));
    put('totalOut', fx(totalFormula(title, 'chi', { amount: L('amount'), kind: L('kind') })));
    if (accMap.totalIn !== undefined && accMap.totalOut !== undefined) {
      put('balance', fx(balanceFormula({ opening: accL('opening'), totalIn: accL('totalIn'), totalOut: accL('totalOut') })));
    } else {
      // Người dùng đã xoá cột tổng: tính thẳng trong ô số dư.
      const t = sheetRef(title);
      const sum = (k: 'thu' | 'chi') => `SUMIFS(${t}!$${L('amount')}:$${L('amount')},${t}!$${L('kind')}:$${L('kind')},"${KIND_LABEL[k]}")`;
      put('balance', fx(`=N(INDEX(${accL('opening')}:${accL('opening')},ROW()))+${sum('thu')}-${sum('chi')}`));
    }
    put('sheetId', num(sheetId));

    await this.batchUpdate(spreadsheetId, [
      { addSheet: { properties: { sheetId, title, gridProperties: { frozenRowCount: 1, columnCount: TX_COLUMNS.length } } } },
      headerRequest(sheetId, TX_COLUMNS.map((c) => c.header)),
      formatRequest(range('date'), FMT_DATE),
      formatRequest(range('amount'), FMT_MONEY),
      formatRequest(range('balanceAfter'), FMT_MONEY),
      formatRequest(range('recordedAt'), FMT_DATETIME),
      // Chặn lỗi gõ tay hay gặp nhất: "chi tiêu", "Chi " (thừa dấu cách), số tiền là chữ, ngày sai.
      validationRequest(range('kind'), { type: 'ONE_OF_LIST', values: [{ userEnteredValue: KIND_LABEL.thu }, { userEnteredValue: KIND_LABEL.chi }] }, true),
      validationRequest(range('amount'), { type: 'NUMBER_GREATER', values: [{ userEnteredValue: '0' }] }),
      validationRequest(range('date'), { type: 'DATE_IS_VALID' }),
      {
        addProtectedRange: {
          protectedRange: { range: { sheetId, startRowIndex: 0, endRowIndex: 1 }, description: 'Tên cột — app đọc theo tên cột này.', warningOnly: true },
        },
      },
      {
        addProtectedRange: {
          protectedRange: { range: { ...range('balanceAfter') }, description: 'Công thức tự tính.', warningOnly: true },
        },
      },
      { appendCells: { sheetId: acc.sheetId, rows: [{ values: cells }], fields: 'userEnteredValue' } },
    ]);

    return { id, name, opening: input.opening, startDate: input.startDate, totalIn: 0, totalOut: 0, balance: input.opening, sheetId, tabTitle: title };
  }

  /** Tìm TK theo id (đọc lại _Tai_khoan). */
  async getAccount(spreadsheetId: string, accountId: string): Promise<Account> {
    const a = (await this.listAccounts(spreadsheetId)).find((x) => x.id === accountId);
    if (!a) throw new LedgerError('not_found', 'Không tìm thấy tài khoản trong sổ (có thể đã bị xoá trong Google Sheets).');
    return a;
  }

  private async txTab(spreadsheetId: string, account: Pick<Account, 'sheetId'>): Promise<{ tab: SheetProps; acc: SheetProps }> {
    const sheets = await this.getSheets(spreadsheetId);
    const acc = this.accountsSheet(sheets);
    const tab = sheets.find((s) => s.sheetId === Number(account.sheetId) && s.sheetId !== acc.sheetId);
    if (!tab) throw new LedgerError('missing_tab', 'Tab giao dịch của tài khoản này đã bị xoá trong Google Sheets.');
    return { tab, acc };
  }

  // ---------- giao dịch ----------
  /**
   * Thêm một giao dịch. Nếu ID đã có trong tab (hàng đợi gửi lại) thì bỏ qua, trả về duplicate=true.
   */
  async addTransaction(spreadsheetId: string, account: Pick<Account, 'id' | 'sheetId'>, tx: NewTransaction): Promise<{ duplicate: boolean }> {
    if (!Number.isInteger(tx.amount) || tx.amount <= 0 || tx.amount > MAX_AMOUNT) throw new LedgerError('invalid', 'Số tiền phải là số nguyên dương.');
    if (!isValidYmd(tx.date)) throw new LedgerError('invalid', 'Ngày giao dịch không hợp lệ.');
    if (tx.kind !== 'thu' && tx.kind !== 'chi') throw new LedgerError('invalid', 'Loại giao dịch phải là thu hoặc chi.');

    const { tab, acc } = await this.txTab(spreadsheetId, account);
    const [rows, accHeader] = await Promise.all([
      this.readValues(spreadsheetId, `${sheetRef(tab.title)}!A1:Z`),
      this.readValues(spreadsheetId, `${sheetRef(acc.title)}!1:1`),
    ]);
    const { map, missing } = mapHeader(rows[0], TX_COLUMNS);
    if (missing.length) throw structureError(tab.title, missing.map((k) => TX_COLUMNS.find((c) => c.key === k)!.header));
    if (rows.slice(1).some((r) => cellText(r[map.id!]) === tx.id)) return { duplicate: true };

    const width = Math.max(rows[0].length, ...Object.values(map).map((i) => i! + 1));
    const cells: Cell[] = Array.from({ length: width }, () => ({}));
    const put = (k: TxKey, c: Cell) => {
      if (map[k] !== undefined) cells[map[k]!] = c;
    };
    const L = (k: TxKey) => colLetter(map[k]!);
    put('date', num(ymdToSerial(tx.date)));
    put('kind', str(KIND_LABEL[tx.kind]));
    put('amount', num(tx.amount));
    put('reason', str(tx.reason.trim()));
    if (tx.category) put('category', str(tx.category));
    if (tx.receipt) put('receipt', fx(hyperlinkFormula(tx.receipt.url, tx.receipt.name.replace(/\.pdf$/i, ''))));
    const accMap = mapHeader(accHeader[0], ACCOUNT_COLUMNS).map;
    if (accMap.id !== undefined && accMap.opening !== undefined) {
      put('balanceAfter', fx(balanceAfterFormula(acc.title, account.id, { id: colLetter(accMap.id), opening: colLetter(accMap.opening) }, { amount: L('amount'), kind: L('kind') })));
    }
    put('id', str(tx.id));
    put('recordedAt', num(dateToSerial(tx.recordedAt ?? new Date())));
    put('source', str(tx.source));

    await this.batchUpdate(spreadsheetId, [{ appendCells: { sheetId: tab.sheetId, rows: [{ values: cells }], fields: 'userEnteredValue' } }]);
    return { duplicate: false };
  }

  /** N giao dịch mới nhất (theo ngày, rồi thời điểm ghi), gồm cả dòng người dùng tự gõ trong Sheets. */
  async listTransactions(spreadsheetId: string, account: Pick<Account, 'sheetId'>, limit = 50): Promise<Transaction[]> {
    const { tab } = await this.txTab(spreadsheetId, account);
    const range = `${sheetRef(tab.title)}!A1:Z`;
    const [rows, formulas] = await Promise.all([this.readValues(spreadsheetId, range), this.readValues(spreadsheetId, range, 'FORMULA')]);
    const { map, missing } = mapHeader(rows[0], TX_COLUMNS);
    if (missing.length) throw structureError(tab.title, missing.map((k) => TX_COLUMNS.find((c) => c.key === k)!.header));
    const at = (row: CellValue[] | undefined, k: TxKey) => (map[k] === undefined || !row ? undefined : row[map[k]!]);
    const out: Transaction[] = [];
    rows.forEach((row, i) => {
      if (i === 0) return;
      const amount = cellToAmount(at(row, 'amount'));
      const kind = cellToKind(at(row, 'kind'));
      if (amount === null && kind === null) return; // dòng trống / ghi chú
      const link = parseHyperlink(at(formulas[i], 'receipt'));
      const recorded = at(row, 'recordedAt');
      out.push({
        id: cellText(at(row, 'id')) || null,
        date: cellToYmd(at(row, 'date')),
        kind,
        amount,
        reason: cellText(at(row, 'reason')),
        category: cellText(at(row, 'category')),
        receiptUrl: link?.url ?? null,
        receiptName: link?.label ?? cellText(at(row, 'receipt')),
        recordedAt: typeof recorded === 'number' ? serialToLocalIso(recorded) : null,
        source: cellText(at(row, 'source')),
        row: i + 1,
      });
    });
    return out.sort(compareTxDesc).slice(0, limit);
  }
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function structureError(tab: string, headers: string[]): LedgerError {
  return new LedgerError('structure', `Tab "${tab}" thiếu cột ${headers.map((h) => `"${h}"`).join(', ')}. Hãy khôi phục tên cột ở dòng 1 trong Google Sheets.`);
}

function headerRequest(sheetId: number, headers: string[]) {
  return {
    updateCells: {
      start: { sheetId, rowIndex: 0, columnIndex: 0 },
      rows: [{ values: headers.map((h) => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true } } })) }],
      fields: 'userEnteredValue,userEnteredFormat.textFormat.bold',
    },
  };
}

function formatRequest(range: Record<string, number>, numberFormat: { type: string; pattern: string }) {
  return { repeatCell: { range, cell: { userEnteredFormat: { numberFormat } }, fields: 'userEnteredFormat.numberFormat' } };
}

function validationRequest(range: Record<string, number>, condition: Record<string, unknown>, dropdown = false) {
  return { setDataValidation: { range, rule: { condition, strict: true, showCustomUi: dropdown } } };
}

export function createLedgerClient(drive: DriveClient, opts?: LedgerOptions): LedgerClient {
  return new LedgerClient(drive, opts);
}
