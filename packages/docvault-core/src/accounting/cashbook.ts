/* Sổ thu chi (chế độ đơn giản) — dùng chung cho web và app điện thoại.
   Một file Google Sheets mặc định ở thư mục gốc (PSI_DOCS/So_thu_chi), cũng chính là sổ kế toán: mỗi khoản thu / chi
   ghi vào đúng tab của sổ (hoá đơn + thanh toán, hoặc thu chi khác) nên bật chế độ kế toán đầy đủ là có ngay
   bút toán, báo cáo. Web và điện thoại tìm sổ qua _docvault_config.json (khoá "accounting") → luôn cùng một file. */
import type { DriveClient } from '../drive.ts';
import type { DocMeta } from '../naming.ts';
import { loadConfig } from '../tags.ts';
import { invoiceProblem } from './build.ts';
import { accountingSettingsOf, saveAccountingSettings } from './flow.ts';
import { postOther, TAB } from './posting.ts';
import { type AccountingClient, type AccountingSettings, invoiceRow, TABLES } from './sheets.ts';
import type { AccountingStore } from './store.ts';
import { transactionLog, type TxLogRow } from './txlog.ts';
import { type Book, type CompanySettings, DEFAULT_VAT_RATE, defaultCompany, type Invoice, type OtherTx, type VatRate } from './types.ts';

export const CASHBOOK_FILE_NAME = 'So_thu_chi';
export const CASHBOOK_SAMPLE_NAME = 'Công ty mẫu (sửa ở Thiết lập)';

export type CashFlow = 'Thu' | 'Chi';
/** 'inv' = có hoá đơn (hoá đơn vào / ra + thanh toán ngay); còn lại = loại Thu chi khác (+ 'luong'). */
export type CashKind = 'inv' | 'luong' | 'nop_thue' | 'tra_no_vay' | 'chi_phi' | 'vay' | 'lai_tien_gui' | 'thu_khac';

export const CASH_KINDS: Readonly<Record<CashFlow, readonly (readonly [CashKind, string])[]>> = {
  Chi: [
    ['inv', 'Mua hàng / dịch vụ — có hoá đơn'],
    ['luong', 'Trả lương'],
    ['nop_thue', 'Nộp thuế'],
    ['tra_no_vay', 'Trả nợ vay'],
    ['chi_phi', 'Chi khác — không có hoá đơn'],
  ],
  Thu: [
    ['inv', 'Bán hàng / dịch vụ — có hoá đơn'],
    ['vay', 'Nhận tiền vay'],
    ['lai_tien_gui', 'Lãi tiền gửi ngân hàng'],
    ['thu_khac', 'Thu khác'],
  ],
};

export const CASH_VAT_RATES: readonly (readonly [string, string])[] = [
  ['10', '10%'],
  ['8', '8%'],
  ['5', '5%'],
  ['0', '0%'],
  ['KCT', 'Không có thuế GTGT'],
];

export const CASH_ACCOUNTS: readonly (readonly [string, string])[] = [
  ['1121', 'Chuyển khoản'],
  ['1111', 'Tiền mặt'],
];

/** Thuế suất GTGT điền sẵn (Thiết lập công ty) — 8% nếu sổ chưa chỉnh. */
export const defaultVatOf = (company: Pick<CompanySettings, 'defaultVat'> | null | undefined): string => String(company?.defaultVat || DEFAULT_VAT_RATE);

/** Tiền thuế nằm trong số tiền đã gồm VAT. */
export function vatIncluded(gross: number, rate: string): number {
  const r = /^\d+$/.test(rate) ? Number(rate) : 0;
  return r ? gross - Math.round((gross * 100) / (100 + r)) : 0;
}

export interface CashTxInput {
  /** ID gốc, ổn định khi gửi lại (hàng đợi offline): các dòng sinh ra dùng ID suy từ đây → không ghi trùng. */
  id: string;
  flow: CashFlow;
  kind: CashKind;
  /** yyyymmdd */
  date: string;
  /** Đã gồm VAT */
  amount: number;
  memo: string;
  party?: string;
  /** 1111 / 1121 */
  cashAccount: string;
  /** Chỉ với kind 'inv' — mặc định theo Thiết lập */
  vatRate?: string;
  docUrl?: string;
  /** Ghi đè phân loại hoá đơn (web gợi ý theo đối tác cũ) */
  category?: Invoice['category'];
  expenseType?: string;
}

export interface CashTxRecords {
  purchases: Record<string, unknown>[];
  sales: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  others: OtherTx[];
  /** ID dòng chính (hoá đơn hoặc thu chi khác) */
  mainId: string;
}

/** Khoản thu / chi → các dòng ghi vào sổ. Ném lỗi nếu dữ liệu không ghi được. */
export function cashTxRecords(company: CompanySettings, input: CashTxInput): CashTxRecords {
  const out: CashTxRecords = { purchases: [], sales: [], payments: [], others: [], mainId: '' };
  if (!(input.amount > 0)) throw new Error('Số tiền phải lớn hơn 0.');
  if (!input.memo.trim()) throw new Error('Nhập nội dung.');
  if (input.kind === 'inv') {
    const dir = input.flow === 'Chi' ? 'in' : 'out';
    const rate = input.vatRate || defaultVatOf(company);
    const vat = vatIncluded(input.amount, rate);
    const inv: Invoice = {
      id: `${dir === 'in' ? 'hdv_' : 'hdr_'}${input.id}`,
      direction: dir,
      series: '',
      number: '',
      date: input.date,
      partyTaxCode: '',
      partyName: input.party?.trim() || '',
      net: input.amount - vat,
      vat,
      total: input.amount,
      rate: rate as VatRate,
      category: input.category || (dir === 'in' ? 'expense' : company.trade && !company.service ? 'goods' : 'service'),
      expenseType: dir === 'in' ? input.expenseType || 'khac' : undefined,
      deductible: dir === 'in',
      citNonDeductible: false,
      status: 'ok',
      lines: [],
      note: input.memo.trim(),
      pdfUrl: input.docUrl,
    };
    const p = invoiceProblem(inv);
    if (p) throw new Error(p);
    (dir === 'in' ? out.purchases : out.sales).push(invoiceRow(inv));
    out.payments.push({ id: `pt_${input.id}`, date: input.date, invoiceId: inv.id, amount: input.amount, cashAccount: input.cashAccount });
    out.mainId = inv.id;
    return out;
  }
  const tx: OtherTx = {
    id: `tck_${input.id}`,
    date: input.date,
    type: input.kind === 'luong' ? 'chi_phi' : input.kind,
    amount: input.amount,
    memo: input.memo.trim(),
    cashAccount: input.cashAccount,
  };
  if (input.party?.trim()) tx.party = input.party.trim();
  // Lương trả thẳng vào chi phí quản lý (6422), được trừ khi tính thuế TNDN.
  if (input.kind === 'luong') Object.assign(tx, { account: '6422', citNonDeductible: false });
  if (input.docUrl) tx.docUrl = input.docUrl;
  postOther(tx, { company }); // kiểm tra định khoản được
  out.others.push(tx);
  out.mainId = tx.id;
  return out;
}

/** Ghi khoản thu / chi vào sổ (JsonStore: một commit). Gọi lại với cùng input.id không ghi trùng (theo ID). */
export async function appendCashTx(acc: Pick<AccountingStore, 'append'>, spreadsheetId: string, company: CompanySettings, input: CashTxInput, source = 'web'): Promise<CashTxRecords> {
  const r = cashTxRecords(company, input);
  if (r.purchases.length) await acc.append(spreadsheetId, 'purchases', r.purchases, source);
  if (r.sales.length) await acc.append(spreadsheetId, 'sales', r.sales, source);
  if (r.payments.length) await acc.append(spreadsheetId, 'payments', r.payments, source);
  if (r.others.length) await acc.append(spreadsheetId, 'others', r.others as unknown as Record<string, unknown>[], source);
  return r;
}

/** Hồ sơ chứng từ của khoản thu / chi — cùng chỗ với "Lưu tài liệu": Hop_dong_va_hoa_don/<năm>/Q<n>/. */
export function cashDocMeta(input: Pick<CashTxInput, 'kind' | 'date' | 'memo' | 'party'>, opts: { tag?: string; docName?: string } = {}): DocMeta {
  return {
    category: 'hop_dong_va_hoa_don',
    docType: input.kind === 'inv' ? 'hoa_don' : 'bien_lai',
    type: opts.tag || '',
    name: opts.docName?.trim() || input.memo.trim() || input.party?.trim() || '',
    date: input.date,
  };
}

export interface CashJournalRow extends TxLogRow {
  flow: CashFlow;
  /** Hoá đơn chưa thanh toán / chờ nhập số tiền: hiện nhưng không cộng vào tổng */
  open?: string;
}

/**
 * Nhật ký thu chi: mỗi giao dịch tiền một dòng, mới nhất trước. Hoá đơn đã thanh toán hiện qua dòng thanh toán
 * (không lặp 2 dòng); hoá đơn chưa thanh toán vẫn hiện (open). Bỏ các bút toán không qua tiền.
 */
export function cashJournal(book: Book): CashJournalRow[] {
  const paid = new Set(book.payments.map((p) => p.invoiceId));
  const out: CashJournalRow[] = [];
  for (const r of transactionLog(book)) {
    const isInv = r.sourceTab === TAB.purchases || r.sourceTab === TAB.sales;
    if (isInv) {
      if (paid.has(r.sourceId)) continue;
      const isIn = r.sourceTab === TAB.purchases;
      out.push({ ...r, flow: isIn ? 'Chi' : 'Thu', open: r.status === 'Chờ xử lý' ? 'Chờ nhập số tiền' : isIn ? 'Chưa trả' : 'Chưa thu' });
    } else if (r.flow) out.push({ ...r, flow: r.flow });
  }
  return out.reverse();
}

export function cashTotals(rows: CashJournalRow[]): { thu: number; chi: number } {
  let thu = 0;
  let chi = 0;
  for (const r of rows) if (!r.open) r.flow === 'Thu' ? (thu += r.amount) : (chi += r.amount);
  return { thu, chi };
}

/**
 * Sổ thu chi của người dùng Google này: theo _docvault_config.json → tìm file sổ do app tạo → chưa có thì tạo
 * PSI_DOCS/So_thu_chi (thông tin công ty mẫu) và ghi vào cấu hình chung để máy khác dùng theo.
 */
/**
 * Sổ dựng dở (file đã tạo trên Drive nhưng bước dựng tab lỗi — vd. lúc đó Google Sheets API chưa bật):
 * dựng lại các tab còn thiếu và ghi thông tin công ty mặc định nếu tab _Cong_ty chưa có.
 */
async function repairBook(acc: AccountingClient, id: string, company: Partial<CompanySettings>): Promise<void> {
  const tabs = new Set((await acc.sheets.getSheets(id)).map((t) => t.title));
  const missing = Object.values(TABLES).some((t) => !tabs.has(t.tab));
  if (!missing && tabs.has(TAB.company)) return;
  await acc.setupBook(id);
  if (!tabs.has(TAB.company)) await acc.saveCompany(id, defaultCompany(company));
}

export async function ensureCashBook(
  acc: AccountingClient,
  drive: DriveClient,
  rootId: string,
  opts: { company?: Partial<CompanySettings>; folderId?: string; name?: string } = {},
): Promise<AccountingSettings & { created: boolean }> {
  const y = new Date().getFullYear();
  const company: Partial<CompanySettings> = { name: CASHBOOK_SAMPLE_NAME, regime: 'tt133', entity: 'tnhh', service: true, trade: true, status: 'new', startDate: `${y}0101`, foundedDate: `${y}0101`, ...opts.company };
  const fromConfig = accountingSettingsOf(await loadConfig(drive, rootId).catch(() => null));
  if (fromConfig && (await drive.alive(fromConfig.spreadsheetId).catch(() => false))) {
    await repairBook(acc, fromConfig.spreadsheetId, company);
    return { ...fromConfig, created: false };
  }
  const found = await acc.findBook();
  if (found) {
    const s: AccountingSettings = { spreadsheetId: found.id, folderId: found.parents?.[0] ?? '', url: found.webViewLink };
    await repairBook(acc, found.id, company);
    await saveAccountingSettings(drive, rootId, s);
    return { ...s, created: false };
  }
  const folderId = opts.folderId || rootId;
  const file = await acc.createBook(folderId, company, opts.name || CASHBOOK_FILE_NAME);
  const s: AccountingSettings = { spreadsheetId: file.id, folderId, url: file.webViewLink };
  await saveAccountingSettings(drive, rootId, s);
  return { ...s, created: true };
}

/**
 * Làm lại sổ thu chi từ đầu: chuyển file sổ đang dùng vào Thùng rác Google Drive (khôi phục được trong 30 ngày),
 * tạo file So_thu_chi mới trống ở cùng thư mục và trỏ cấu hình sang file mới (web và điện thoại cùng theo).
 * Giữ thông tin công ty (tên, MST, thuế suất mặc định…) nếu đọc được từ sổ cũ. Chứng từ đã lưu trên Drive không bị xoá.
 */
export async function resetCashBook(
  acc: AccountingClient,
  drive: DriveClient,
  rootId: string,
  opts: { keepCompany?: boolean; name?: string } = {},
): Promise<AccountingSettings & { created: boolean; trashedId?: string }> {
  const current = accountingSettingsOf(await loadConfig(drive, rootId).catch(() => null));
  let company: Partial<CompanySettings> | undefined;
  let trashedId: string | undefined;
  if (current && (await drive.alive(current.spreadsheetId).catch(() => false))) {
    if (opts.keepCompany !== false) company = await acc.readCompany(current.spreadsheetId).catch(() => undefined);
    await drive.trash(current.spreadsheetId);
    trashedId = current.spreadsheetId;
  }
  const y = new Date().getFullYear();
  const folderId = current?.folderId || rootId;
  const file = await acc.createBook(
    folderId,
    { name: CASHBOOK_SAMPLE_NAME, regime: 'tt133', entity: 'tnhh', service: true, trade: true, status: 'new', startDate: `${y}0101`, foundedDate: `${y}0101`, ...company },
    opts.name || CASHBOOK_FILE_NAME,
  );
  const s: AccountingSettings = { spreadsheetId: file.id, folderId, url: file.webViewLink };
  await saveAccountingSettings(drive, rootId, s);
  return { ...s, created: true, trashedId };
}
