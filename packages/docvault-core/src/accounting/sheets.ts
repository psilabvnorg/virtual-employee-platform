// Sổ kế toán trên Google Sheets ("So_ke_toan"), giống sổ thu chi của task 2: không backend, không database riêng.
//
//   - Các tab nghiệp vụ (Hoa_don_vao, Gop_von, TSCD…) là nguồn dữ liệu gốc. Mỗi tab có cột "ID" (uuid sinh trên máy)
//     để chống ghi trùng khi hàng đợi offline gửi lại, và cột "Thời điểm ghi" / "Nguồn".
//   - Tab "But_toan" được SINH LẠI từ các tab đó (writeJournal), chỉ giữ các dòng kế toán sửa tay (Tự sinh = FALSE).
//   - Báo cáo không lưu thành công thức: app tính rồi ghi bản chốt ra tab "BC_<kỳ>" (chỉ giá trị).
//   - App đọc/ghi theo TÊN CỘT ở dòng 1, nên người dùng chèn / đổi thứ tự cột vẫn được.
//   - Vai trò: người có quyền sửa file là "kế toán", chỉ xem là "giám đốc" (theo quyền chia sẻ của Google).
import type { DriveClient, DriveFile } from '../drive.ts';
import { qstr } from '../drive.ts';
import { type LedgerOptions, LedgerClient } from '../ledger/sheets.ts';
import type { TxLogRow } from './txlog.ts';
import {
  LEDGER_LOCALE,
  LEDGER_TIME_ZONE,
  SPREADSHEET_MIME,
  cellText,
  cellToAmount,
  cellToYmd,
  dateToSerial,
  mapHeader,
  randomId,
  serialToLocalIso,
  sheetRef,
  ymdToSerial,
} from '../ledger/schema.ts';
import { AccountingError } from './journal.ts';
import { TAB } from './posting.ts';
import type {
  Book,
  CompanySettings,
  Contribution,
  FixedAsset,
  Invoice,
  InvoiceLine,
  Item,
  JournalEntry,
  OpeningBalance,
  OtherTx,
  Payment,
  Prepaid,
  Shareholder,
  StockMove,
} from './types.ts';
import { defaultCompany, emptyBook } from './types.ts';

export const ACCOUNTING_FILE_NAME = 'So_ke_toan';
export const ACCOUNTING_FOLDER_NAME = 'Ke_toan';
export const ACCOUNTING_PROP = 'docvaultAccounting';
/** Thư mục giám đốc gửi ảnh hoá đơn cho kế toán (trên Drive của giám đốc, chia sẻ cho kế toán). */
export const PENDING_FOLDER_NAME = 'Cho_xu_ly';

// ---------- cột ----------
type ColType = 'text' | 'money' | 'num' | 'date' | 'bool' | 'json' | 'enum';
interface Col {
  key: string;
  header: string;
  type: ColType;
  required: boolean;
  /** enum: [mã, nhãn hiển thị trong Sheets] */
  options?: [string, string][];
}
const c = (key: string, header: string, type: ColType = 'text', required = false, options?: [string, string][]): Col => ({ key, header, type, required, options });
const META = [c('recordedAt', 'Thời điểm ghi', 'num'), c('source', 'Nguồn')];

const YESNO: [string, string][] = [['true', 'Có'], ['false', 'Không']];

export interface TableDef {
  tab: string;
  cols: Col[];
  /** Có cột ID (chống trùng, sửa / xoá theo ID) */
  keyed: boolean;
}

const invoiceCols = (party: string): Col[] => [
  c('id', 'ID', 'text', true),
  c('series', 'Ký hiệu'),
  c('number', 'Số'),
  c('date', 'Ngày', 'date', true),
  c('partyTaxCode', `MST ${party}`),
  c('partyName', `Tên ${party}`),
  c('net', 'Tiền hàng', 'money', true),
  c('rate', 'Thuế suất', 'enum', false, [['KCT', 'KCT'], ['KKKNT', 'KKKNT'], ['0', '0%'], ['5', '5%'], ['8', '8%'], ['10', '10%'], ['multi', 'Nhiều thuế suất']]),
  c('vat', 'Tiền thuế', 'money'),
  c('total', 'Tổng', 'money', true),
  c('category', 'Phân loại', 'enum', true, [
    ['goods', 'Hàng hoá'],
    ['expense', 'Chi phí'],
    ['asset', 'Tài sản cố định'],
    ['prepaid', 'Trả trước'],
    ['service', 'Cung cấp dịch vụ'],
    ['other', 'Doanh thu khác'],
    ['asset_disposal', 'Thanh lý tài sản'],
  ]),
  c('expenseType', 'Loại chi phí'),
  c('account', 'TK'),
  c('deductible', 'Được khấu trừ', 'bool'),
  c('citNonDeductible', 'Không được trừ TNDN', 'bool'),
  c('status', 'Trạng thái', 'enum', false, [['ok', 'Đã ghi sổ'], ['pending', 'Chờ kế toán xử lý']]),
  c('ownTaxCode', 'MST công ty trên HĐ'),
  c('pdfUrl', 'PDF'),
  c('xmlUrl', 'XML'),
  c('note', 'Ghi chú'),
  c('tag', 'Tag'),
  ...META,
];

export const TABLES = {
  shareholders: {
    tab: TAB.shareholders,
    keyed: true,
    cols: [
      c('id', 'ID', 'text', true),
      c('name', 'Tên', 'text', true),
      c('type', 'Loại', 'enum', false, [['individual', 'Cá nhân'], ['organization', 'Tổ chức']]),
      c('idNumber', 'CCCD / MST'),
      c('address', 'Địa chỉ'),
      c('committedShares', 'Cổ phần cam kết', 'num'),
      c('committedAmount', 'Vốn cam kết', 'money'),
      c('deadline', 'Hạn góp', 'date'),
      c('paidOpening', 'Đã góp trước khi dùng app', 'money'),
      ...META,
    ],
  },
  contributions: {
    tab: TAB.contributions,
    keyed: true,
    cols: [
      c('id', 'ID', 'text', true),
      c('date', 'Ngày', 'date', true),
      c('shareholderId', 'Cổ đông', 'text', true),
      c('amount', 'Số tiền', 'money', true),
      c('shares', 'Số cổ phần', 'num'),
      c('method', 'Hình thức', 'enum', false, [['cash', 'Tiền mặt'], ['bank', 'Chuyển khoản'], ['asset', 'Tài sản'], ['transfer', 'Chuyển nhượng']]),
      c('cashAccount', 'TK tiền'),
      c('toShareholderId', 'Người nhận chuyển nhượng'),
      c('docUrl', 'Chứng từ'),
      c('note', 'Ghi chú'),
      ...META,
    ],
  },
  purchases: { tab: TAB.purchases, keyed: true, cols: invoiceCols('người bán') },
  sales: { tab: TAB.sales, keyed: true, cols: invoiceCols('người mua') },
  lines: {
    tab: TAB.lines,
    keyed: false,
    cols: [
      c('invoiceId', 'ID hoá đơn', 'text', true),
      c('stt', 'STT', 'num'),
      c('name', 'Tên hàng', 'text', true),
      c('unit', 'ĐVT'),
      c('qty', 'Số lượng', 'num'),
      c('price', 'Đơn giá', 'money'),
      c('net', 'Thành tiền', 'money', true),
      c('rate', 'Thuế suất'),
      c('vat', 'Tiền thuế', 'money'),
      c('itemId', 'Mặt hàng'),
    ],
  },
  payments: {
    tab: TAB.payments,
    keyed: true,
    cols: [
      c('id', 'ID', 'text', true),
      c('date', 'Ngày', 'date', true),
      c('invoiceId', 'Hoá đơn', 'text', true),
      c('amount', 'Số tiền', 'money', true),
      c('cashAccount', 'TK tiền', 'text', true),
      c('ledgerAccountId', 'TK sổ thu chi'),
      c('note', 'Ghi chú'),
      ...META,
    ],
  },
  assets: {
    tab: TAB.assets,
    keyed: true,
    cols: [
      c('id', 'ID', 'text', true),
      c('name', 'Tên', 'text', true),
      c('group', 'Nhóm'),
      c('intangible', 'Vô hình', 'bool'),
      c('cost', 'Nguyên giá', 'money', true),
      c('inServiceDate', 'Ngày sử dụng', 'date', true),
      c('months', 'Số tháng KH', 'num', true),
      c('accumulatedOpening', 'KH luỹ kế đầu kỳ', 'money'),
      c('expenseAccount', 'TK chi phí'),
      c('acquisition', 'Nguồn hình thành', 'enum', false, [['invoice', 'Hoá đơn'], ['opening', 'Số dư đầu kỳ'], ['contribution', 'Góp vốn'], ['cash', 'Mua trả tiền ngay']]),
      c('sourceInvoiceId', 'Hoá đơn gốc'),
      c('contributionId', 'Góp vốn gốc'),
      c('cashAccount', 'TK tiền'),
      c('passengerCar', 'Ô tô dưới 9 chỗ', 'bool'),
      c('status', 'Trạng thái', 'enum', false, [['active', 'Đang dùng'], ['disposed', 'Đã thanh lý'], ['lost', 'Hỏng / mất']]),
      c('disposalDate', 'Ngày ghi giảm', 'date'),
      c('note', 'Ghi chú'),
      ...META,
    ],
  },
  prepaids: {
    tab: TAB.prepaids,
    keyed: true,
    cols: [
      c('id', 'ID', 'text', true),
      c('name', 'Tên', 'text', true),
      c('amount', 'Số tiền', 'money', true),
      c('startDate', 'Ngày bắt đầu', 'date', true),
      c('months', 'Số tháng phân bổ', 'num', true),
      c('expenseAccount', 'TK chi phí'),
      c('sourceInvoiceId', 'Hoá đơn gốc'),
      c('allocatedOpening', 'Đã phân bổ trước khi dùng app', 'money'),
      c('citNonDeductible', 'Không được trừ TNDN', 'bool'),
      ...META,
    ],
  },
  others: {
    tab: TAB.others,
    keyed: true,
    cols: [
      c('id', 'ID', 'text', true),
      c('date', 'Ngày', 'date', true),
      c('type', 'Loại', 'text', true),
      c('amount', 'Số tiền', 'money', true),
      c('memo', 'Diễn giải'),
      c('cashAccount', 'TK tiền'),
      c('toCashAccount', 'TK tiền nhận'),
      c('account', 'TK'),
      c('debitAccount', 'TK Nợ'),
      c('creditAccount', 'TK Có'),
      c('party', 'Đối tượng'),
      c('citNonDeductible', 'Không được trừ TNDN', 'bool'),
      c('ledgerAccountId', 'TK sổ thu chi'),
      c('ledgerTxId', 'ID giao dịch thu chi'),
      c('tag', 'Tag'),
      c('docUrl', 'Chứng từ'),
      ...META,
    ],
  },
  journal: {
    tab: TAB.journal,
    keyed: false,
    cols: [
      c('entryId', 'ID bút toán', 'text', true),
      c('date', 'Ngày', 'date', true),
      c('docNo', 'Số CT'),
      c('memo', 'Diễn giải'),
      c('account', 'TK', 'text', true),
      c('debit', 'Nợ', 'money'),
      c('credit', 'Có', 'money'),
      c('party', 'Đối tượng'),
      c('sourceTab', 'Nguồn (tab)'),
      c('sourceId', 'Nguồn (ID)'),
      c('auto', 'Tự sinh', 'bool', true),
      c('cf', 'Mã dòng tiền'),
      c('tags', 'Tag'),
      c('nd', 'Không được trừ', 'money'),
    ],
  },
  opening: {
    tab: TAB.opening,
    keyed: false,
    cols: [c('account', 'TK', 'text', true), c('debit', 'Nợ', 'money'), c('credit', 'Có', 'money'), c('party', 'Đối tượng')],
  },
  log: {
    tab: TAB.log,
    keyed: false,
    cols: [c('at', 'Thời điểm', 'num', true), c('user', 'Người dùng'), c('action', 'Thao tác', 'text', true), c('detail', 'Chi tiết')],
  },
  items: {
    tab: TAB.items,
    keyed: true,
    cols: [c('id', 'ID', 'text', true), c('name', 'Tên', 'text', true), c('unit', 'ĐVT'), c('aliases', 'Tên gọi khác', 'json'), ...META],
  },
  stock: {
    tab: TAB.stock,
    keyed: true,
    cols: [
      c('id', 'ID', 'text', true),
      c('date', 'Ngày', 'date', true),
      c('itemId', 'Mặt hàng', 'text', true),
      c('dir', 'Nhập / Xuất', 'enum', false, [['in', 'Nhập'], ['out', 'Xuất']]),
      c('qty', 'Số lượng', 'num', true),
      c('value', 'Giá trị', 'money'),
      c('kind', 'Loại', 'enum', false, [['opening', 'Tồn đầu kỳ'], ['adjust', 'Điều chỉnh']]),
      c('note', 'Ghi chú'),
      ...META,
    ],
  },
  /** Nhật ký giao dịch: mọi giao dịch, mỗi dòng một giao dịch + link chứng từ. SINH LẠI từ sổ (writeTxLog), chỉ để đọc. */
  txlog: {
    tab: TAB.txlog,
    keyed: false,
    cols: [
      c('date', 'Ngày', 'date', true),
      c('type', 'Loại giao dịch', 'text', true),
      c('flow', 'Thu / Chi'),
      c('docNo', 'Số chứng từ'),
      c('party', 'Đối tác'),
      c('memo', 'Diễn giải'),
      c('net', 'Tiền hàng', 'money'),
      c('vat', 'Thuế GTGT', 'money'),
      c('amount', 'Số tiền', 'money', true),
      c('account', 'TK tiền / công nợ'),
      c('status', 'Trạng thái'),
      c('docUrl', 'Chứng từ (link hồ sơ)'),
      c('sourceTab', 'Nguồn (tab)'),
      c('sourceId', 'Nguồn (ID)'),
    ],
  },
} satisfies Record<string, TableDef>;

/** Bảng chỉ ghi (sinh lại từ sổ) — readBook không đọc, sổ cũ chưa có tab vẫn mở được. */
const OUTPUT_TABLES = new Set<TableName>(['txlog']);

export type TableName = keyof typeof TABLES;

const COMPANY_TAB = TAB.company;
/** Khoá trong tab _Cong_ty (key / value), theo thứ tự hiển thị. */
const COMPANY_KEYS: [keyof CompanySettings, string, ColType][] = [
  ['name', 'Tên công ty', 'text'],
  ['taxCode', 'MST', 'text'],
  ['address', 'Địa chỉ', 'text'],
  ['entity', 'Loại hình (tnhh / cp)', 'text'],
  ['singleMember', 'TNHH một thành viên', 'bool'],
  ['charterCapital', 'Vốn điều lệ', 'money'],
  ['foundedDate', 'Ngày cấp GCN ĐKDN', 'date'],
  ['regime', 'Chế độ kế toán (tt133 / tt132)', 'text'],
  ['service', 'Hoạt động dịch vụ', 'bool'],
  ['trade', 'Hoạt động thương mại', 'bool'],
  ['status', 'Tình trạng (new / existing)', 'text'],
  ['startDate', 'Ngày bắt đầu ghi sổ', 'date'],
  ['fiscalStartMonth', 'Tháng bắt đầu năm tài chính', 'num'],
  ['parValue', 'Mệnh giá cổ phần', 'money'],
  ['citRate', 'Thuế suất TNDN', 'num'],
  ['defaultVat', 'Thuế suất GTGT mặc định (8 / 10)', 'text'],
  ['lockedThrough', 'Đã khoá sổ tới ngày', 'date'],
  ['templateSet', 'Bộ mẫu biểu', 'text'],
  ['expenseMap', 'Ánh xạ chi phí → TK', 'json'],
  ['lossCarryforward', 'Lỗ năm trước được chuyển', 'json'],
  ['holidays', 'Ngày nghỉ thêm', 'json'],
];

// ---------- chuyển đổi ô ----------
type CellValue = string | number | boolean;
type Cell = { userEnteredValue?: { stringValue?: string; numberValue?: number; boolValue?: boolean } };

function toCell(col: Col, v: unknown): Cell {
  if (v === undefined || v === null || v === '') return {};
  switch (col.type) {
    case 'money':
    case 'num':
      return typeof v === 'number' && Number.isFinite(v) ? { userEnteredValue: { numberValue: v } } : {};
    case 'date':
      return /^\d{8}$/.test(String(v)) ? { userEnteredValue: { numberValue: ymdToSerial(String(v)) } } : {};
    case 'bool':
      return { userEnteredValue: { boolValue: !!v } };
    case 'json':
      return { userEnteredValue: { stringValue: JSON.stringify(v) } };
    case 'enum': {
      const label = col.options?.find(([k]) => k === String(v))?.[1];
      return { userEnteredValue: { stringValue: label ?? String(v) } };
    }
    default:
      return { userEnteredValue: { stringValue: String(v) } };
  }
}

function fromCell(col: Col, v: CellValue | undefined): unknown {
  if (v === undefined || v === '') return col.type === 'bool' ? undefined : col.type === 'json' ? undefined : col.type === 'money' || col.type === 'num' ? undefined : '';
  switch (col.type) {
    case 'money':
      return cellToAmount(v) ?? undefined;
    case 'num':
      return typeof v === 'number' ? v : Number(String(v).replace(',', '.')) || 0;
    case 'date':
      return cellToYmd(v) ?? '';
    case 'bool':
      if (typeof v === 'boolean') return v;
      return /^(true|có|co|x|1|yes)$/i.test(String(v).trim());
    case 'json':
      try {
        return JSON.parse(String(v));
      } catch {
        return undefined;
      }
    case 'enum': {
      const s = cellText(v);
      const hit = col.options?.find(([k, label]) => k === s || label.toLowerCase() === s.toLowerCase());
      return hit ? hit[0] : s;
    }
    default:
      return cellText(v);
  }
}

const FMT_MONEY = { type: 'NUMBER', pattern: '#,##0' };
const FMT_DATE = { type: 'DATE', pattern: 'dd/mm/yyyy' };
const FMT_DATETIME = { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' };

export interface SheetRow {
  /** Số dòng trong Sheets (1 = tiêu đề) */
  row: number;
  values: Record<string, unknown>;
}

export interface AccountingSettings {
  spreadsheetId: string;
  folderId: string;
  url?: string;
  updatedAt?: string;
}

export type Role = 'accountant' | 'director';

export class AccountingClient {
  readonly drive: DriveClient;
  /** Dùng lại tầng thấp (readValues, batchUpdate, getSheets) của sổ thu chi */
  readonly sheets: LedgerClient;
  /** Tên / email người đang dùng — ghi vào Nhat_ky */
  user = '';

  constructor(drive: DriveClient, opts: LedgerOptions = {}) {
    this.drive = drive;
    this.sheets = new LedgerClient(drive, opts);
  }

  // ---------- sổ ----------
  async findBook(folderId?: string): Promise<DriveFile | null> {
    let q = `mimeType=${qstr(SPREADSHEET_MIME)} and appProperties has { key=${qstr(ACCOUNTING_PROP)} and value='1' } and trashed=false`;
    if (folderId) q += ` and ${qstr(folderId)} in parents`;
    const { files } = await this.drive.listFiles(q, { fields: 'id,name,webViewLink,parents,modifiedTime', pageSize: 10, orderBy: 'modifiedTime desc' });
    return files?.[0] ?? null;
  }

  /** Tạo file So_ke_toan, dựng mọi tab và ghi thông tin công ty. */
  async createBook(folderId: string, company: Partial<CompanySettings>, name = ACCOUNTING_FILE_NAME): Promise<DriveFile> {
    const file = await this.drive.createFile({ name, mimeType: SPREADSHEET_MIME, parents: [folderId], appProperties: { [ACCOUNTING_PROP]: '1' } });
    await this.setupBook(file.id);
    await this.saveCompany(file.id, defaultCompany(company));
    await this.log(file.id, 'Tạo sổ', `${company.name ?? ''} — ${company.regime ?? 'tt133'}, ${company.entity ?? 'tnhh'}`);
    return file;
  }

  /** Dựng các tab còn thiếu (gọi được nhiều lần: sổ cũ thiếu tab mới sau khi nâng cấp app). */
  async setupBook(spreadsheetId: string): Promise<void> {
    const existing = await this.sheets.getSheets(spreadsheetId);
    const taken = new Set(existing.map((s) => s.title));
    const requests: unknown[] = [];
    const first = existing[0];
    let nextId = 1000;
    const used = new Set(existing.map((s) => s.sheetId));
    const newId = () => {
      while (used.has(nextId)) nextId++;
      used.add(nextId);
      return nextId;
    };
    const header = (sheetId: number, headers: string[]) => ({
      updateCells: {
        start: { sheetId, rowIndex: 0, columnIndex: 0 },
        rows: [{ values: headers.map((h) => ({ userEnteredValue: { stringValue: h }, userEnteredFormat: { textFormat: { bold: true } } })) }],
        fields: 'userEnteredValue,userEnteredFormat.textFormat.bold',
      },
    });
    if (!taken.has(COMPANY_TAB)) {
      requests.push({ updateSpreadsheetProperties: { properties: { locale: LEDGER_LOCALE, timeZone: LEDGER_TIME_ZONE }, fields: 'locale,timeZone' } });
      // tab đầu tiên của file mới ("Sheet1") đổi tên thành _Cong_ty
      if (first && existing.length === 1 && !Object.values(TABLES).some((t) => t.tab === first.title)) {
        requests.push({ updateSheetProperties: { properties: { sheetId: first.sheetId, title: COMPANY_TAB, gridProperties: { frozenRowCount: 1 } }, fields: 'title,gridProperties.frozenRowCount' } });
        requests.push(header(first.sheetId, ['Khoá', 'Giá trị', 'Mô tả']));
      } else {
        const id = newId();
        requests.push({ addSheet: { properties: { sheetId: id, title: COMPANY_TAB, gridProperties: { frozenRowCount: 1 } } } });
        requests.push(header(id, ['Khoá', 'Giá trị', 'Mô tả']));
      }
    }
    for (const t of Object.values(TABLES) as TableDef[]) {
      if (taken.has(t.tab)) continue;
      const id = newId();
      requests.push({ addSheet: { properties: { sheetId: id, title: t.tab, gridProperties: { frozenRowCount: 1, columnCount: Math.max(26, t.cols.length) } } } });
      requests.push(header(id, t.cols.map((x) => x.header)));
      t.cols.forEach((col, i) => {
        const range = { sheetId: id, startRowIndex: 1, startColumnIndex: i, endColumnIndex: i + 1 };
        const fmt = col.type === 'money' ? FMT_MONEY : col.type === 'date' ? FMT_DATE : col.key === 'recordedAt' || col.key === 'at' ? FMT_DATETIME : null;
        if (fmt) requests.push({ repeatCell: { range, cell: { userEnteredFormat: { numberFormat: fmt } }, fields: 'userEnteredFormat.numberFormat' } });
        if (col.type === 'enum' && col.options) {
          requests.push({ setDataValidation: { range, rule: { condition: { type: 'ONE_OF_LIST', values: col.options.map(([, l]) => ({ userEnteredValue: l })) }, strict: false, showCustomUi: true } } });
        }
      });
      // Tab hệ thống: chỉ cảnh báo khi sửa tay (task3.md mục 8)
      const system = t.tab === TAB.journal || t.tab === TAB.log || t.tab === TAB.txlog;
      requests.push({
        addProtectedRange: {
          protectedRange: {
            range: system ? { sheetId: id } : { sheetId: id, startRowIndex: 0, endRowIndex: 1 },
            description: system ? 'Do app sinh tự động — sửa ở tab nghiệp vụ (hoá đơn, góp vốn…) thay vì ở đây.' : 'Tên cột — app đọc theo tên cột này.',
            warningOnly: true,
          },
        },
      });
    }
    if (requests.length) await this.sheets.batchUpdate(spreadsheetId, requests);
  }

  // ---------- đọc / ghi bảng ----------
  private async tabOf(spreadsheetId: string, tab: string): Promise<{ sheetId: number; title: string }> {
    const s = (await this.sheets.getSheets(spreadsheetId)).find((x) => x.title === tab);
    if (!s) throw new AccountingError('structure', `Sổ kế toán thiếu tab "${tab}". Mở "Thiết lập kế toán" để dựng lại tab.`);
    return s;
  }

  /** Đọc mọi dòng của một bảng theo tên cột. */
  async readTable(spreadsheetId: string, name: TableName): Promise<{ rows: SheetRow[]; header: CellValue[] }> {
    const def = TABLES[name] as TableDef;
    const rows = await this.sheets.readValues(spreadsheetId, `${sheetRef(def.tab)}!A1:AZ`);
    const { map, missing } = mapHeader(rows[0], def.cols);
    if (missing.length) {
      const names = missing.map((k) => def.cols.find((x) => x.key === k)!.header);
      throw new AccountingError('structure', `Tab "${def.tab}" thiếu cột ${names.map((n) => `"${n}"`).join(', ')}. Hãy khôi phục tên cột ở dòng 1.`);
    }
    const out: SheetRow[] = [];
    rows.slice(1).forEach((r, i) => {
      if (!r.some((v) => v !== '' && v !== undefined)) return;
      const values: Record<string, unknown> = {};
      for (const col of def.cols) {
        const idx = (map as Record<string, number | undefined>)[col.key];
        if (idx === undefined) continue;
        const v = fromCell(col, r[idx]);
        if (v !== undefined) values[col.key] = v;
      }
      out.push({ row: i + 2, values });
    });
    return { rows: out, header: rows[0] ?? [] };
  }

  private rowCells(def: TableDef, header: CellValue[], values: Record<string, unknown>, source: string): Cell[] {
    const { map } = mapHeader(header, def.cols);
    const m = map as Record<string, number | undefined>;
    const width = Math.max(header.length, ...Object.values(m).map((i) => (i ?? 0) + 1));
    const cells: Cell[] = Array.from({ length: width }, () => ({}));
    for (const col of def.cols) {
      const idx = m[col.key];
      if (idx === undefined) continue;
      let v = values[col.key];
      if (col.key === 'recordedAt' && v === undefined) v = dateToSerial(new Date());
      if (col.key === 'source' && v === undefined) v = source;
      cells[idx] = toCell(col, v);
    }
    return cells;
  }

  /**
   * Thêm dòng. Bảng có ID: dòng có ID đã tồn tại thì bỏ qua (hàng đợi offline gửi lại) — trả về số dòng bị bỏ qua.
   */
  async append(spreadsheetId: string, name: TableName, items: Record<string, unknown>[], source = 'web'): Promise<{ added: number; duplicates: number }> {
    if (!items.length) return { added: 0, duplicates: 0 };
    const def = TABLES[name] as TableDef;
    const tab = await this.tabOf(spreadsheetId, def.tab);
    const { rows, header } = await this.readTable(spreadsheetId, name);
    const ids = new Set(def.keyed ? rows.map((r) => String(r.values.id ?? '')) : []);
    const fresh = def.keyed ? items.filter((x) => !ids.has(String(x.id))) : items;
    if (fresh.length) {
      await this.sheets.batchUpdate(spreadsheetId, [
        { appendCells: { sheetId: tab.sheetId, rows: fresh.map((x) => ({ values: this.rowCells(def, header, x, source) })), fields: 'userEnteredValue' } },
      ]);
    }
    return { added: fresh.length, duplicates: items.length - fresh.length };
  }

  /** Ghi đè dòng có ID (giữ nguyên các cột người dùng tự thêm). */
  async update(spreadsheetId: string, name: TableName, item: Record<string, unknown>, source = 'web'): Promise<void> {
    const def = TABLES[name] as TableDef;
    if (!def.keyed) throw new AccountingError('invalid', `Tab ${def.tab} không sửa theo ID.`);
    const tab = await this.tabOf(spreadsheetId, def.tab);
    const { rows, header } = await this.readTable(spreadsheetId, name);
    const hit = rows.find((r) => r.values.id === item.id);
    if (!hit) throw new AccountingError('not_found', `Không tìm thấy dòng ${String(item.id)} trong tab ${def.tab}.`);
    const cells = this.rowCells(def, header, { ...item, recordedAt: dateToSerial(new Date()) }, source);
    await this.sheets.batchUpdate(spreadsheetId, [
      { updateCells: { start: { sheetId: tab.sheetId, rowIndex: hit.row - 1, columnIndex: 0 }, rows: [{ values: cells }], fields: 'userEnteredValue' } },
    ]);
  }

  /** Xoá các dòng có ID (bảng có ID) hoặc thoả điều kiện. */
  async remove(spreadsheetId: string, name: TableName, match: (values: Record<string, unknown>) => boolean): Promise<number> {
    const def = TABLES[name] as TableDef;
    const tab = await this.tabOf(spreadsheetId, def.tab);
    const { rows } = await this.readTable(spreadsheetId, name);
    const hits = rows.filter((r) => match(r.values)).map((r) => r.row).sort((a, b) => b - a);
    if (!hits.length) return 0;
    // xoá từ dưới lên để số dòng phía trên không đổi
    await this.sheets.batchUpdate(
      spreadsheetId,
      hits.map((row) => ({ deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: row - 1, endIndex: row } } })),
    );
    return hits.length;
  }

  /** Thay toàn bộ dữ liệu của bảng (giữ dòng tiêu đề). */
  async replaceAll(spreadsheetId: string, name: TableName, items: Record<string, unknown>[], source = 'web'): Promise<void> {
    const def = TABLES[name] as TableDef;
    const tab = await this.tabOf(spreadsheetId, def.tab);
    const { rows, header } = await this.readTable(spreadsheetId, name);
    const requests: unknown[] = [];
    const last = rows.length ? Math.max(...rows.map((r) => r.row)) : 1;
    if (last > 1) requests.push({ deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: 1, endIndex: last } } });
    if (items.length) requests.push({ appendCells: { sheetId: tab.sheetId, rows: items.map((x) => ({ values: this.rowCells(def, header, x, source) })), fields: 'userEnteredValue' } });
    if (requests.length) await this.sheets.batchUpdate(spreadsheetId, requests);
  }

  // ---------- công ty ----------
  async readCompany(spreadsheetId: string): Promise<CompanySettings> {
    const rows = await this.sheets.readValues(spreadsheetId, `${sheetRef(COMPANY_TAB)}!A1:C`);
    const kv = new Map(rows.slice(1).map((r) => [cellText(r[0]), r[1]]));
    const out: Record<string, unknown> = {};
    for (const [key, , type] of COMPANY_KEYS) {
      const v = fromCell(c(key, key, type), kv.get(key) as CellValue | undefined);
      if (v !== undefined && v !== '') out[key] = v;
    }
    return defaultCompany(out as Partial<CompanySettings>);
  }

  async saveCompany(spreadsheetId: string, company: CompanySettings): Promise<void> {
    const tab = await this.tabOf(spreadsheetId, COMPANY_TAB);
    const rows = COMPANY_KEYS.map(([key, label, type]) => ({
      values: [{ userEnteredValue: { stringValue: key } }, toCell(c(key, key, type), company[key]), { userEnteredValue: { stringValue: label } }],
    }));
    const existing = await this.sheets.readValues(spreadsheetId, `${sheetRef(COMPANY_TAB)}!A1:C`);
    const requests: unknown[] = [];
    if (existing.length > 1) requests.push({ deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: 1, endIndex: existing.length } } });
    requests.push({ appendCells: { sheetId: tab.sheetId, rows, fields: 'userEnteredValue' } });
    await this.sheets.batchUpdate(spreadsheetId, requests);
  }

  // ---------- cả sổ ----------
  /** Đọc toàn bộ sổ vào bộ nhớ (một công ty nhỏ: vài nghìn chứng từ / năm). */
  async readBook(spreadsheetId: string): Promise<Book> {
    const names = (Object.keys(TABLES) as TableName[]).filter((n) => !OUTPUT_TABLES.has(n));
    const [company, ...tables] = await Promise.all([this.readCompany(spreadsheetId), ...names.map((n) => this.readTable(spreadsheetId, n))]);
    const t = Object.fromEntries(names.map((n, i) => [n, tables[i].rows.map((r) => r.values)])) as Record<TableName, Record<string, unknown>[]>;
    return bookFromTables(company, t);
  }

  // ---------- nghiệp vụ hay dùng ----------
  /** Lưu hoá đơn (và các dòng hàng). Trùng ID → bỏ qua. */
  async addInvoice(spreadsheetId: string, inv: Invoice, source = 'web'): Promise<{ duplicate: boolean }> {
    const r = await this.append(spreadsheetId, inv.direction === 'in' ? 'purchases' : 'sales', [invoiceRow(inv)], source);
    if (r.added && inv.lines.length) {
      await this.append(spreadsheetId, 'lines', inv.lines.map((l, i) => ({ invoiceId: inv.id, stt: i + 1, ...l })), source);
    }
    return { duplicate: r.duplicates > 0 };
  }

  async updateInvoice(spreadsheetId: string, inv: Invoice, source = 'web'): Promise<void> {
    await this.update(spreadsheetId, inv.direction === 'in' ? 'purchases' : 'sales', invoiceRow(inv), source);
    await this.remove(spreadsheetId, 'lines', (v) => v.invoiceId === inv.id);
    if (inv.lines.length) await this.append(spreadsheetId, 'lines', inv.lines.map((l, i) => ({ invoiceId: inv.id, stt: i + 1, ...l })), source);
  }

  /** Sinh lại tab But_toan: giữ dòng sửa tay (Tự sinh = FALSE), thay toàn bộ dòng tự sinh. */
  async writeJournal(spreadsheetId: string, entries: JournalEntry[]): Promise<number> {
    const def = TABLES.journal;
    const tab = await this.tabOf(spreadsheetId, def.tab);
    const { rows, header } = await this.readTable(spreadsheetId, 'journal');
    const autoRows = rows.filter((r) => r.values.auto !== false).map((r) => r.row).sort((a, b) => b - a);
    const requests: unknown[] = [];
    // gộp các dòng liền nhau để xoá ít lệnh
    let i = 0;
    while (i < autoRows.length) {
      let start = autoRows[i];
      const end = autoRows[i];
      while (i + 1 < autoRows.length && autoRows[i + 1] === start - 1) start = autoRows[++i];
      requests.push({ deleteDimension: { range: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: start - 1, endIndex: end } } });
      i++;
    }
    const lines = entries
      .filter((e) => e.auto)
      .flatMap((e) =>
        e.lines.map((l) => ({
          entryId: e.id,
          date: e.date,
          docNo: e.docNo,
          memo: e.memo,
          account: l.account,
          debit: l.debit || undefined,
          credit: l.credit || undefined,
          party: l.party,
          sourceTab: e.source.tab,
          sourceId: e.source.id,
          auto: true,
          cf: e.cf,
          tags: e.tags?.join(','),
          nd: l.nd,
        })),
      );
    if (lines.length) requests.push({ appendCells: { sheetId: tab.sheetId, rows: lines.map((x) => ({ values: this.rowCells(def, header, x, 'app') })), fields: 'userEnteredValue' } });
    if (requests.length) await this.sheets.batchUpdate(spreadsheetId, requests);
    return lines.length;
  }

  /** Ghi lại tab Nhat_ky_giao_dich từ sổ (transactionLog). Sổ cũ chưa có tab thì dựng tab trước. */
  async writeTxLog(spreadsheetId: string, rows: TxLogRow[]): Promise<void> {
    const items = rows.map(({ id: _id, ...r }) => r as unknown as Record<string, unknown>);
    try {
      await this.replaceAll(spreadsheetId, 'txlog', items, 'app');
    } catch (err) {
      if (!(err instanceof AccountingError) || err.code !== 'structure') throw err;
      await this.setupBook(spreadsheetId);
      await this.replaceAll(spreadsheetId, 'txlog', items, 'app');
    }
  }

  /** Lưu một bút toán kế toán nhập / sửa tay (thay bút toán tay cùng ID nếu có). */
  async saveManualEntry(spreadsheetId: string, e: JournalEntry): Promise<void> {
    await this.remove(spreadsheetId, 'journal', (v) => v.entryId === e.id && v.auto === false);
    await this.append(
      spreadsheetId,
      'journal',
      e.lines.map((l) => ({ entryId: e.id, date: e.date, docNo: e.docNo, memo: e.memo, account: l.account, debit: l.debit || undefined, credit: l.credit || undefined, party: l.party, sourceTab: e.source.tab, sourceId: e.source.id, auto: false, cf: e.cf, tags: e.tags?.join(','), nd: l.nd })),
    );
    await this.log(spreadsheetId, 'Sửa bút toán tay', `${e.docNo} ${e.memo}`);
  }

  /** Bản chốt báo cáo: tab BC_<kỳ>, chỉ giá trị. */
  async writeSnapshot(spreadsheetId: string, title: string, values: (string | number)[][]): Promise<void> {
    const sheets = await this.sheets.getSheets(spreadsheetId);
    const old = sheets.find((s) => s.title === title);
    const requests: unknown[] = [];
    let sheetId: number;
    if (old) {
      sheetId = old.sheetId;
      requests.push({ deleteSheet: { sheetId } });
    }
    const used = new Set(sheets.map((s) => s.sheetId));
    sheetId = 5000;
    while (used.has(sheetId)) sheetId++;
    requests.push({ addSheet: { properties: { sheetId, title, gridProperties: { frozenRowCount: 2 } } } });
    requests.push({
      updateCells: {
        start: { sheetId, rowIndex: 0, columnIndex: 0 },
        rows: values.map((r) => ({ values: r.map((v) => (typeof v === 'number' ? { userEnteredValue: { numberValue: v } } : { userEnteredValue: { stringValue: String(v ?? '') } })) })),
        fields: 'userEnteredValue',
      },
    });
    requests.push({ addProtectedRange: { protectedRange: { range: { sheetId }, description: 'Bản chốt báo cáo — không sửa.', warningOnly: true } } });
    await this.sheets.batchUpdate(spreadsheetId, requests);
  }

  async log(spreadsheetId: string, action: string, detail = ''): Promise<void> {
    await this.append(spreadsheetId, 'log', [{ at: dateToSerial(new Date()), user: this.user, action, detail }]);
  }

  async readLog(spreadsheetId: string): Promise<{ at: string; user: string; action: string; detail: string }[]> {
    const { rows } = await this.readTable(spreadsheetId, 'log');
    return rows.map((r) => ({ at: typeof r.values.at === 'number' ? serialToLocalIso(r.values.at) : '', user: String(r.values.user ?? ''), action: String(r.values.action ?? ''), detail: String(r.values.detail ?? '') }));
  }

  /** Khoá sổ tới hết ngày `through` (yyyymmdd); mở khoá = khoá tới ngày sớm hơn, bắt buộc ghi lý do. */
  async setLock(spreadsheetId: string, through: string, reason: string): Promise<CompanySettings> {
    const company = await this.readCompany(spreadsheetId);
    const unlocking = !!company.lockedThrough && through < company.lockedThrough;
    if (unlocking && !reason.trim()) throw new AccountingError('invalid', 'Mở khoá kỳ phải ghi lý do.');
    const next = { ...company, lockedThrough: through };
    await this.saveCompany(spreadsheetId, next);
    await this.log(spreadsheetId, unlocking ? 'Mở khoá kỳ' : 'Khoá kỳ', `${unlocking ? `${company.lockedThrough} → ` : ''}${through || '(không khoá)'}${reason ? ` — ${reason}` : ''}`);
    return next;
  }

  // ---------- vai trò, chia sẻ ----------
  /** Kế toán = có quyền sửa file sổ; giám đốc = chỉ xem. */
  async role(spreadsheetId: string): Promise<Role> {
    const f = await this.drive.request<{ capabilities?: { canEdit?: boolean } }>('GET', `/drive/v3/files/${encodeURIComponent(spreadsheetId)}?fields=capabilities(canEdit)&supportsAllDrives=true`);
    return f.capabilities?.canEdit ? 'accountant' : 'director';
  }

  /** Chia sẻ quyền xem file sổ (và thư mục chứng từ) cho giám đốc. */
  async shareWith(fileIds: string[], email: string, role: 'reader' | 'writer' = 'reader'): Promise<void> {
    const e = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new AccountingError('invalid', 'Email không hợp lệ.');
    for (const id of fileIds) {
      await this.drive.request('POST', `/drive/v3/files/${encodeURIComponent(id)}/permissions?sendNotificationEmail=true&supportsAllDrives=true`, {
        json: { type: 'user', role, emailAddress: e },
      });
    }
  }
}

/**
 * Dữ liệu dạng dòng (khoá = tên cột trong TABLES) → Book. Dùng chung cho sổ Google Sheets và sổ JSON (store/):
 * mọi kiểu được chuẩn hoá ở đây (chuỗi rỗng, số 0, giá trị mặc định). Hoá đơn lấy dòng hàng từ trường `lines`
 * của chính nó nếu có (sổ JSON), không thì từ bảng `lines` (sổ Sheets).
 */
export function bookFromTables(company: CompanySettings, tables: Partial<Record<TableName, Record<string, unknown>[]>>): Book {
  const t = new Proxy(tables, { get: (o, k) => (o as Record<string | symbol, unknown>)[k] ?? [] }) as Record<TableName, Record<string, unknown>[]>;
  const book = emptyBook(company);
  const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const opt = (v: unknown) => (v === undefined || v === '' ? undefined : String(v));

  book.shareholders = t.shareholders.map(
    (r): Shareholder => ({
      id: str(r.id),
      name: str(r.name),
      type: r.type === 'organization' ? 'organization' : 'individual',
      idNumber: str(r.idNumber),
      address: str(r.address),
      committedShares: num(r.committedShares),
      committedAmount: num(r.committedAmount),
      deadline: str(r.deadline),
      paidOpening: num(r.paidOpening),
    }),
  );
  book.contributions = t.contributions.map(
    (r): Contribution => ({
      id: str(r.id),
      date: str(r.date),
      shareholderId: str(r.shareholderId),
      amount: num(r.amount),
      shares: num(r.shares),
      method: (['cash', 'bank', 'asset', 'transfer'].includes(str(r.method)) ? str(r.method) : 'bank') as Contribution['method'],
      cashAccount: str(r.cashAccount),
      toShareholderId: opt(r.toShareholderId),
      docUrl: opt(r.docUrl),
      note: opt(r.note),
    }),
  );
  const toLine = (r: Record<string, unknown>): InvoiceLine => ({ name: str(r.name), unit: str(r.unit), qty: num(r.qty), price: num(r.price), net: num(r.net), rate: (str(r.rate) || 'KCT') as InvoiceLine['rate'], vat: num(r.vat), itemId: opt(r.itemId) });
  const lines = new Map<string, InvoiceLine[]>();
  for (const r of t.lines) {
    const list = lines.get(str(r.invoiceId)) ?? [];
    list.push(toLine(r));
    lines.set(str(r.invoiceId), list);
  }
  const toInvoice = (r: Record<string, unknown>, direction: 'in' | 'out'): Invoice => ({
    id: str(r.id),
    direction,
    series: str(r.series),
    number: str(r.number),
    date: str(r.date),
    partyTaxCode: str(r.partyTaxCode),
    partyName: str(r.partyName),
    net: num(r.net),
    vat: num(r.vat),
    total: num(r.total),
    rate: (str(r.rate) || 'KCT') as Invoice['rate'],
    category: (str(r.category) || (direction === 'in' ? 'expense' : 'service')) as Invoice['category'],
    expenseType: opt(r.expenseType),
    account: opt(r.account),
    deductible: r.deductible === undefined ? direction === 'in' : !!r.deductible,
    citNonDeductible: !!r.citNonDeductible,
    status: r.status === 'pending' ? 'pending' : 'ok',
    lines: Array.isArray(r.lines) ? (r.lines as Record<string, unknown>[]).map(toLine) : lines.get(str(r.id)) ?? [],
    ownTaxCode: opt(r.ownTaxCode),
    pdfUrl: opt(r.pdfUrl),
    xmlUrl: opt(r.xmlUrl),
    note: opt(r.note),
    tag: opt(r.tag),
  });
  book.invoices = [...t.purchases.map((r) => toInvoice(r, 'in')), ...t.sales.map((r) => toInvoice(r, 'out'))];
  book.payments = t.payments.map((r): Payment => ({ id: str(r.id), date: str(r.date), invoiceId: str(r.invoiceId), amount: num(r.amount), cashAccount: str(r.cashAccount) || '1121', ledgerAccountId: opt(r.ledgerAccountId), note: opt(r.note) }));
  book.assets = t.assets.map(
    (r): FixedAsset => ({
      id: str(r.id),
      name: str(r.name),
      group: (str(r.group) || 'khac') as FixedAsset['group'],
      intangible: !!r.intangible,
      cost: num(r.cost),
      inServiceDate: str(r.inServiceDate),
      months: num(r.months),
      accumulatedOpening: num(r.accumulatedOpening),
      expenseAccount: str(r.expenseAccount) || '6422',
      acquisition: (str(r.acquisition) || 'invoice') as FixedAsset['acquisition'],
      sourceInvoiceId: opt(r.sourceInvoiceId),
      contributionId: opt(r.contributionId),
      cashAccount: opt(r.cashAccount),
      passengerCar: !!r.passengerCar,
      status: (str(r.status) || 'active') as FixedAsset['status'],
      disposalDate: opt(r.disposalDate),
      note: opt(r.note),
    }),
  );
  book.prepaids = t.prepaids.map(
    (r): Prepaid => ({
      id: str(r.id),
      name: str(r.name),
      amount: num(r.amount),
      startDate: str(r.startDate),
      months: num(r.months),
      expenseAccount: str(r.expenseAccount) || '6422',
      sourceInvoiceId: opt(r.sourceInvoiceId),
      allocatedOpening: num(r.allocatedOpening),
      citNonDeductible: !!r.citNonDeductible,
    }),
  );
  book.others = t.others.map(
    (r): OtherTx => ({
      id: str(r.id),
      date: str(r.date),
      type: str(r.type) as OtherTx['type'],
      amount: num(r.amount),
      memo: str(r.memo),
      cashAccount: str(r.cashAccount),
      toCashAccount: opt(r.toCashAccount),
      account: opt(r.account),
      debitAccount: opt(r.debitAccount),
      creditAccount: opt(r.creditAccount),
      party: opt(r.party),
      citNonDeductible: r.citNonDeductible === undefined ? undefined : !!r.citNonDeductible,
      ledgerAccountId: opt(r.ledgerAccountId),
      ledgerTxId: opt(r.ledgerTxId),
      docUrl: opt(r.docUrl),
      tag: opt(r.tag),
    }),
  );
  book.items = t.items.map((r): Item => ({ id: str(r.id), name: str(r.name), unit: str(r.unit), aliases: Array.isArray(r.aliases) ? r.aliases.map(String) : [] }));
  book.stockMoves = t.stock.map(
    (r): StockMove => ({ id: str(r.id), date: str(r.date), itemId: str(r.itemId), dir: r.dir === 'out' ? 'out' : 'in', qty: num(r.qty), value: num(r.value), kind: r.kind === 'adjust' ? 'adjust' : 'opening', note: opt(r.note) }),
  );
  book.opening = t.opening.filter((r) => str(r.account)).map((r): OpeningBalance => ({ account: str(r.account), debit: num(r.debit), credit: num(r.credit), party: opt(r.party) }));
  const manual = new Map<string, JournalEntry>();
  for (const r of t.journal) {
    if (r.auto !== false) continue;
    const id = str(r.entryId);
    const e = manual.get(id) ?? {
      id,
      date: str(r.date),
      docNo: str(r.docNo),
      memo: str(r.memo),
      lines: [],
      source: { tab: str(r.sourceTab) || TAB.journal, id: str(r.sourceId) || id },
      auto: false,
      cf: opt(r.cf),
      tags: str(r.tags) ? str(r.tags).split(',').map((x) => x.trim()) : undefined,
    };
    e.lines.push({ account: str(r.account), debit: num(r.debit), credit: num(r.credit), ...(opt(r.party) ? { party: str(r.party) } : {}), ...(num(r.nd) ? { nd: num(r.nd) } : {}) });
    manual.set(id, e);
  }
  book.manualEntries = [...manual.values()];
  return book;
}

/** Dòng tab Hoa_don_vao / Hoa_don_ra của một hoá đơn (không gồm dòng hàng). */
export function invoiceRow(inv: Invoice): Record<string, unknown> {
  const { lines: _lines, direction: _d, ...rest } = inv;
  return rest;
}

export const newId = (prefix = '') => randomId(prefix);

export function createAccountingClient(drive: DriveClient, opts?: LedgerOptions): AccountingClient {
  return new AccountingClient(drive, opts);
}
