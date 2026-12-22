// Kiểu dữ liệu của sổ kế toán. Tab nghiệp vụ (hoá đơn, góp vốn, TSCĐ…) là nguồn gốc; bút toán sinh lại từ chúng.
// Ngày luôn là chuỗi "yyyymmdd". Tiền là số nguyên VND.
import type { Regime } from './chart.ts';

// ---------- bút toán ----------
export interface JournalLine {
  account: string;
  debit: number;
  credit: number;
  /** Đối tượng công nợ (MST / tên khách, NCC, cổ đông…). */
  party?: string;
  /** Phần của dòng Nợ chi phí KHÔNG được trừ khi tính thuế TNDN (mục 5.2). */
  nd?: number;
}

export interface JournalEntry {
  id: string;
  /** yyyymmdd */
  date: string;
  docNo: string;
  memo: string;
  lines: JournalLine[];
  /** Dòng gốc sinh ra bút toán (tab + ID) — để bấm từ báo cáo về chứng từ. */
  source: { tab: string; id: string };
  /** true = tự sinh (sẽ được sinh lại); false = kế toán nhập / sửa tay. */
  auto: boolean;
  /** Mã dòng tiền B03 cho phần tiền của bút toán ('01'…'35'), 'noi_bo' = chuyển giữa các TK tiền. */
  cf?: string;
  /** 'ket_chuyen' (kết chuyển cuối năm — loại khỏi phát sinh B02), 'lai_vay', 'khau_hao', 'gia_von'… */
  tags?: string[];
}

// ---------- công ty ----------
export type EntityType = 'tnhh' | 'cp';
export type CompanyStatus = 'new' | 'existing';

/** Thuế suất GTGT mặc định khi chưa chỉnh ở Thiết lập. */
export const DEFAULT_VAT_RATE = '8';
/** Lựa chọn thuế suất mặc định ở Thiết lập (web và điện thoại). */
export const DEFAULT_VAT_OPTIONS: readonly (readonly [string, string])[] = [
  ['8', '8%'],
  ['10', '10%'],
];

export interface CompanySettings {
  name: string;
  taxCode: string;
  address: string;
  /** Vốn điều lệ đăng ký */
  charterCapital: number;
  /** Ngày cấp GCN ĐKDN (yyyymmdd) — tính hạn góp vốn 90 ngày */
  foundedDate: string;
  regime: Regime;
  entity: EntityType;
  /** Công ty TNHH một thành viên */
  singleMember?: boolean;
  service: boolean;
  trade: boolean;
  status: CompanyStatus;
  /** Ngày bắt đầu ghi sổ trên app (yyyymmdd): số dư đầu kỳ tính tới trước ngày này. */
  startDate: string;
  /** Tháng bắt đầu năm tài chính (1 = tháng 1). */
  fiscalStartMonth: number;
  /** Mệnh giá cổ phần (công ty cổ phần) */
  parValue: number;
  /** Thuế suất TNDN, mặc định 0.2 */
  citRate: number;
  /** Thuế suất GTGT điền sẵn khi nhập hoá đơn / thu chi: '8' (mặc định) | '10' */
  defaultVat: string;
  /** Kỳ đã khoá tới hết ngày này (yyyymmdd), rỗng = chưa khoá */
  lockedThrough: string;
  /** Bộ mẫu biểu đang dùng, ví dụ "tt133" hoặc "tt133-v2" */
  templateSet: string;
  /** Ánh xạ phân loại chi phí → TK (ghi đè mặc định) */
  expenseMap: Record<string, string>;
  /** Lỗ các năm trước khi dùng app, được chuyển: { "2024": 120000000 } */
  lossCarryforward: Record<string, number>;
  /** Ngày nghỉ thêm (yyyymmdd), ngoài thứ 7, CN và các ngày lễ cố định */
  holidays: string[];
}

// ---------- cổ đông / thành viên ----------
export interface Shareholder {
  id: string;
  name: string;
  type: 'individual' | 'organization';
  /** CCCD hoặc MST */
  idNumber: string;
  address: string;
  /** Công ty cổ phần: số cổ phần cam kết; TNHH: 0 */
  committedShares: number;
  /** Số tiền cam kết góp (CP: = cổ phần × mệnh giá) */
  committedAmount: number;
  /** Hạn góp (yyyymmdd), rỗng = ngày cấp GCN + 90 ngày */
  deadline: string;
  /** Số đã góp trước ngày bắt đầu ghi sổ (công ty đang hoạt động) */
  paidOpening: number;
}

export type ContributionMethod = 'cash' | 'bank' | 'asset' | 'transfer';

export interface Contribution {
  id: string;
  date: string;
  shareholderId: string;
  amount: number;
  shares: number;
  method: ContributionMethod;
  /** TK tiền nhận (1111 / 1121) */
  cashAccount: string;
  /** Chuyển nhượng: người nhận (shareholderId là người chuyển) */
  toShareholderId?: string;
  docUrl?: string;
  note?: string;
}

// ---------- hoá đơn ----------
/** Thuế suất: KCT = không chịu thuế, KKKNT = không kê khai tính nộp. */
export type VatRate = 'KCT' | 'KKKNT' | '0' | '5' | '8' | '10';
export const VAT_RATES: readonly VatRate[] = ['KCT', 'KKKNT', '0', '5', '8', '10'];

export type PurchaseCategory = 'goods' | 'expense' | 'asset' | 'prepaid';
export type SaleCategory = 'goods' | 'service' | 'other' | 'asset_disposal';

export interface InvoiceLine {
  name: string;
  unit: string;
  qty: number;
  price: number;
  /** Thành tiền chưa thuế (âm với dòng chiết khấu) */
  net: number;
  rate: VatRate;
  vat: number;
  /** Mặt hàng trong kho (tự nhận theo tên / tên gọi khác nếu trống) */
  itemId?: string;
}

export interface Invoice {
  id: string;
  direction: 'in' | 'out';
  /** Ký hiệu đầy đủ, ví dụ "1C26TAA" */
  series: string;
  number: string;
  date: string;
  partyTaxCode: string;
  partyName: string;
  net: number;
  vat: number;
  total: number;
  /** Thuế suất chung; 'multi' khi các dòng khác thuế suất (xem lines) */
  rate: VatRate | 'multi';
  category: PurchaseCategory | SaleCategory;
  /** Phân loại chi phí (an_uong, xang…) — chọn TK 642x */
  expenseType?: string;
  /** Tag người dùng chọn ở sổ thu chi (an_uong, vat_tu…); 'khac' = đã bỏ tag */
  tag?: string;
  /** Ghi đè TK Nợ (chi phí / trả trước) */
  account?: string;
  /** Hoá đơn đầu vào: thuế GTGT được khấu trừ? */
  deductible: boolean;
  /** Chi phí không được trừ khi tính thuế TNDN */
  citNonDeductible?: boolean;
  /** 'pending' = chờ kế toán xử lý (chụp từ điện thoại) — chưa sinh bút toán */
  status: 'ok' | 'pending';
  lines: InvoiceLine[];
  /** MST của chính công ty ghi trên hoá đơn (người mua với HĐ vào, người bán với HĐ ra) — kiểm tra sai MST */
  ownTaxCode?: string;
  pdfUrl?: string;
  xmlUrl?: string;
  note?: string;
}

export interface Payment {
  id: string;
  date: string;
  invoiceId: string;
  amount: number;
  /** 1111 tiền mặt / 1121 ngân hàng */
  cashAccount: string;
  /** ID TK ở sổ Thu chi (task 2) */
  ledgerAccountId?: string;
  note?: string;
}

// ---------- TSCĐ, trả trước ----------
export type AssetGroup = 'nha_cua' | 'may_moc' | 'phuong_tien' | 'thiet_bi_van_phong' | 'phan_mem' | 'khac';

export interface FixedAsset {
  id: string;
  name: string;
  group: AssetGroup;
  intangible: boolean;
  cost: number;
  /** Ngày đưa vào sử dụng */
  inServiceDate: string;
  /** Số tháng khấu hao */
  months: number;
  /** Khấu hao luỹ kế tại ngày bắt đầu ghi sổ (tài sản có trước) */
  accumulatedOpening: number;
  /** TK chi phí khấu hao: 6422 / 6421 / 154 */
  expenseAccount: string;
  /** invoice: từ hoá đơn (đã ghi Nợ 211) · opening: số dư đầu kỳ · contribution: góp vốn bằng tài sản · cash: mua trả tiền ngay không hoá đơn trong sổ */
  acquisition: 'invoice' | 'opening' | 'contribution' | 'cash';
  sourceInvoiceId?: string;
  /** Góp vốn bằng tài sản: ID dòng Gop_von */
  contributionId?: string;
  cashAccount?: string;
  /** Xe ô tô chở người dưới 9 chỗ (giới hạn 1,6 tỷ khi tính chi phí được trừ) */
  passengerCar?: boolean;
  status: 'active' | 'disposed' | 'lost';
  disposalDate?: string;
  note?: string;
}

export interface Prepaid {
  id: string;
  name: string;
  amount: number;
  startDate: string;
  months: number;
  expenseAccount: string;
  sourceInvoiceId?: string;
  /** Đã phân bổ trước ngày bắt đầu ghi sổ */
  allocatedOpening: number;
  citNonDeductible?: boolean;
}

// ---------- thu chi khác ----------
export type OtherType =
  | 'tinh_luong' // Nợ 642x / Có 334 (không có tiền)
  | 'trich_bh' // Nợ 642x / Có 3383
  | 'tra_luong' // Nợ 334 / Có tiền
  | 'nop_bh' // Nợ 3383 / Có tiền
  | 'le_phi' // Nợ 6422 / Có 3339 (lệ phí môn bài…)
  | 'nop_thue' // Nợ 333x / Có tiền
  | 'chi_phi' // Nợ 642x / Có tiền (không có hoá đơn)
  | 'phi_ngan_hang' // Nợ 6422 / Có 112
  | 'lai_tien_gui' // Nợ 112 / Có 515
  | 'vay' // Nợ tiền / Có 3411
  | 'tra_no_vay' // Nợ 3411 / Có tiền
  | 'tra_lai_vay' // Nợ 635 / Có tiền
  | 'tam_ung' // Nợ 141 / Có tiền
  | 'thu_khac' // Nợ tiền / Có 711
  | 'chi_khac' // Nợ 811 / Có tiền (phạt, bồi thường…)
  | 'chuyen_tien' // Nợ TK tiền nhận / Có TK tiền chuyển
  | 'tu_nhap'; // kế toán tự chọn TK Nợ / Có

export interface OtherTx {
  id: string;
  date: string;
  type: OtherType;
  amount: number;
  memo: string;
  /** TK tiền (1111 / 1121) */
  cashAccount: string;
  /** chuyển tiền: TK tiền nhận */
  toCashAccount?: string;
  /** TK chi phí / TK thuế / TK tự chọn */
  account?: string;
  /** tu_nhap: TK Nợ và Có */
  debitAccount?: string;
  creditAccount?: string;
  party?: string;
  citNonDeductible?: boolean;
  ledgerAccountId?: string;
  /** ID giao dịch bên sổ Thu chi (task 2) nếu được đưa sang */
  ledgerTxId?: string;
  docUrl?: string;
  /** Tag người dùng chọn ở sổ thu chi */
  tag?: string;
}

// ---------- kho ----------
export interface Item {
  id: string;
  name: string;
  unit: string;
  aliases: string[];
}

export interface StockMove {
  id: string;
  date: string;
  itemId: string;
  dir: 'in' | 'out';
  qty: number;
  /** Giá trị (chỉ với nhập / tồn đầu kỳ) */
  value: number;
  /** opening = tồn đầu kỳ */
  kind: 'opening' | 'adjust';
  note?: string;
}

// ---------- số dư đầu kỳ ----------
export interface OpeningBalance {
  account: string;
  debit: number;
  credit: number;
  party?: string;
}

// ---------- tài khoản tiền (task6.md §3) ----------
/**
 * Nơi tiền thật nằm: tiền mặt, tài khoản ngân hàng của công ty, hoặc tài khoản ngân hàng cá nhân (giám đốc / chủ)
 * dùng thu / chi hộ công ty. Mỗi khoản thu / chi trỏ tới đây qua trường `ledgerAccountId` của Payment / OtherTx.
 */
/** File đính kèm một khoản thu chi (hoá đơn / chứng từ, hợp đồng / giấy tờ liên quan). */
export interface CashFile {
  id: string;
  /** ID gốc của khoản thu chi (CashTxInput.id) */
  tx: string;
  kind: 'invoice' | 'contract';
  /** Link Drive (webViewLink) */
  url: string;
  /** Tên file trên Drive */
  name?: string;
  /** Loại giấy tờ (hop_dong, phu_luc_hop_dong, hoa_don…) */
  docType?: string;
  /** ISO time */
  addedAt?: string;
  /** Link chứng từ cũ (docUrl / pdfUrl của bản ghi), không có bản ghi trong cashFiles */
  legacy?: boolean;
}

export interface CashAccount {
  id: string;
  owner: 'company' | 'personal';
  kind: 'bank' | 'cash';
  /** Mã ngắn ngân hàng (banks.ts) hoặc tên tự gõ */
  bank?: string;
  number?: string;
  holder?: string;
  /** Tên gợi nhớ ("VCB •3456") */
  label?: string;
  /** Số dư lúc bắt đầu ghi sổ (để tính số dư theo tài khoản) */
  openingBalance?: number;
  openingDate?: string;
  /** Ẩn khỏi danh sách chọn, vẫn giữ lịch sử */
  archived?: boolean;
}

// ---------- cả sổ ----------
export interface Book {
  company: CompanySettings;
  shareholders: Shareholder[];
  contributions: Contribution[];
  invoices: Invoice[];
  payments: Payment[];
  assets: FixedAsset[];
  prepaids: Prepaid[];
  others: OtherTx[];
  items: Item[];
  stockMoves: StockMove[];
  opening: OpeningBalance[];
  /** Bút toán kế toán nhập / sửa tay (tu_sinh = FALSE ở tab But_toan) */
  manualEntries: JournalEntry[];
  /** Tài khoản tiền do người dùng thêm (không gồm Tiền mặt mặc định) */
  cashAccounts?: CashAccount[];
  /** File đính kèm khoản thu chi (sổ JSON) — xem cash-files.ts */
  cashFiles?: CashFile[];
}

export function emptyBook(company: Partial<CompanySettings> = {}): Book {
  return {
    company: defaultCompany(company),
    shareholders: [],
    contributions: [],
    invoices: [],
    payments: [],
    assets: [],
    prepaids: [],
    others: [],
    items: [],
    stockMoves: [],
    opening: [],
    manualEntries: [],
  };
}

export function defaultCompany(c: Partial<CompanySettings> = {}): CompanySettings {
  return {
    name: '',
    taxCode: '',
    address: '',
    charterCapital: 0,
    foundedDate: '',
    regime: 'tt133',
    entity: 'tnhh',
    singleMember: false,
    service: true,
    trade: false,
    status: 'new',
    startDate: '',
    fiscalStartMonth: 1,
    parValue: 10_000,
    citRate: 0.2,
    defaultVat: DEFAULT_VAT_RATE,
    lockedThrough: '',
    templateSet: '',
    expenseMap: {},
    lossCarryforward: {},
    holidays: [],
    ...c,
  };
}
