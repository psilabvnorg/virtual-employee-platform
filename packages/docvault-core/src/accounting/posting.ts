// Quy tắc định khoản tự động (task3.md mục 4.3): mỗi dòng nghiệp vụ → một (hoặc vài) bút toán.
// Người dùng không cần biết Nợ / Có; kế toán xem / sửa được bút toán (bút toán sửa tay có auto = false).
import { expenseAccountFor } from './chart.ts';
import { AccountingError, compactLines, cr, dr } from './journal.ts';
import type { Book, Contribution, FixedAsset, Invoice, JournalEntry, JournalLine, OtherTx, Payment, Shareholder } from './types.ts';

export const TAB = {
  company: '_Cong_ty',
  shareholders: 'Co_dong',
  contributions: 'Gop_von',
  purchases: 'Hoa_don_vao',
  sales: 'Hoa_don_ra',
  lines: 'Hoa_don_dong',
  payments: 'Thanh_toan',
  assets: 'TSCD',
  prepaids: 'Tra_truoc',
  others: 'Thu_chi_khac',
  journal: 'But_toan',
  opening: 'So_du_dau_ky',
  log: 'Nhat_ky',
  txlog: 'Nhat_ky_giao_dich',
  items: 'Mat_hang',
  stock: 'Kho_phat_sinh',
} as const;

const entry = (e: Omit<JournalEntry, 'auto' | 'lines'> & { lines: JournalLine[] }): JournalEntry => ({ ...e, lines: compactLines(e.lines), auto: true });

export const invoiceParty = (inv: Pick<Invoice, 'partyTaxCode' | 'partyName'>) => (inv.partyTaxCode || inv.partyName || 'Khách lẻ').trim();
export const invoiceLabel = (inv: Pick<Invoice, 'series' | 'number'>) =>
  inv.series || inv.number ? `${inv.series ? `${inv.series}-` : ''}${inv.number || '?'}` : '(chưa có số)';
export const isCashCode = (a: string) => /^11[12]/.test(a);

/**
 * TK ghi nhận tiền qua tài khoản ngân hàng CÁ NHÂN (giám đốc / chủ thu, chi hộ công ty — task6.md 3.3): tiền không
 * vào quỹ / ngân hàng công ty mà thành khoản công ty nợ chủ (Có 3388) hoặc chủ giữ tiền của công ty (Nợ 3388).
 */
export const PERSONAL_CASH_CODE = '3388';
const cashOr = (a: string | undefined, fallback = '1121') => (a && (isCashCode(a) || a === PERSONAL_CASH_CODE) ? a : fallback);

/** TK Nợ của hoá đơn đầu vào theo phân loại. */
export function purchaseDebitAccount(inv: Invoice, book: Pick<Book, 'company'>, asset?: FixedAsset): string {
  if (inv.account) return inv.account;
  switch (inv.category) {
    case 'goods':
      return '156';
    case 'asset':
      return asset?.intangible ? '2113' : '2111';
    case 'prepaid':
      return '242';
    default:
      return expenseAccountFor(inv.expenseType, book.company.expenseMap);
  }
}

export function salesCreditAccount(inv: Invoice): string {
  if (inv.account) return inv.account;
  switch (inv.category) {
    case 'goods':
      return '5111';
    case 'service':
      return '5113';
    case 'asset_disposal':
      return '711';
    default:
      return '5118';
  }
}

/** Hoá đơn đầu vào: Nợ 156/642x/211/242 (+ Nợ 133 nếu được khấu trừ) / Có 331. */
export function postPurchase(inv: Invoice, book: Pick<Book, 'company' | 'assets'>): JournalEntry {
  const party = invoiceParty(inv);
  const asset = book.assets.find((a) => a.sourceInvoiceId === inv.id);
  const debitAcc = purchaseDebitAccount(inv, book, asset);
  const vatAcc = inv.category === 'asset' ? '1332' : '1331';
  const cost = inv.net + (inv.deductible ? 0 : inv.vat);
  const expenseNow = /^6/.test(debitAcc) || /^8/.test(debitAcc);
  return entry({
    id: `bt_${inv.id}`,
    date: inv.date,
    docNo: invoiceLabel(inv),
    memo: `Mua của ${inv.partyName || party}${inv.note ? ` — ${inv.note}` : ''}`,
    source: { tab: TAB.purchases, id: inv.id },
    lines: [dr(debitAcc, cost, undefined, expenseNow && inv.citNonDeductible ? cost : 0), ...(inv.deductible ? [dr(vatAcc, inv.vat)] : []), cr('331', inv.total, party)],
  });
}

/** Hoá đơn đầu ra: Nợ 131 / Có 511x (hoặc 711 khi thanh lý TSCĐ) + Có 33311. */
export function postSale(inv: Invoice): JournalEntry {
  const party = invoiceParty(inv);
  return entry({
    id: `bt_${inv.id}`,
    date: inv.date,
    docNo: invoiceLabel(inv),
    memo: `Bán cho ${inv.partyName || party}${inv.note ? ` — ${inv.note}` : ''}`,
    source: { tab: TAB.sales, id: inv.id },
    lines: [dr('131', inv.total, party), cr(salesCreditAccount(inv), inv.net), cr('33311', inv.vat)],
  });
}

/** Mã dòng tiền B03 cho thanh toán hoá đơn. */
export function paymentCashFlowCode(inv: Invoice): string {
  if (inv.direction === 'out') return inv.category === 'asset_disposal' ? '22' : '01';
  return inv.category === 'asset' ? '21' : '02';
}

/** Trả tiền NCC: Nợ 331 / Có 111·112. Thu tiền khách: Nợ 111·112 / Có 131. */
export function postPayment(p: Payment, inv: Invoice): JournalEntry {
  const party = invoiceParty(inv);
  const cash = cashOr(p.cashAccount);
  const lines = inv.direction === 'in' ? [dr('331', p.amount, party), cr(cash, p.amount)] : [dr(cash, p.amount), cr('131', p.amount, party)];
  return entry({
    id: `bt_${p.id}`,
    date: p.date,
    docNo: invoiceLabel(inv),
    memo: `${inv.direction === 'in' ? 'Trả tiền' : 'Thu tiền'} HĐ ${invoiceLabel(inv)} — ${inv.partyName || party}${p.note ? ` — ${p.note}` : ''}`,
    source: { tab: TAB.payments, id: p.id },
    cf: paymentCashFlowCode(inv),
    lines,
  });
}

/** Góp vốn: Nợ 111·112 (hoặc 211 khi góp bằng tài sản) / Có 4111. Chuyển nhượng giữa cổ đông: không có bút toán. */
export function postContribution(c: Contribution, sh: Shareholder | undefined, book: Pick<Book, 'assets'>): JournalEntry | null {
  if (c.method === 'transfer' || !(c.amount > 0)) return null;
  const party = sh?.idNumber || sh?.name || c.shareholderId;
  let debit: string;
  if (c.method === 'asset') {
    const asset = book.assets.find((a) => a.acquisition === 'contribution' && a.contributionId === c.id);
    debit = asset?.intangible ? '2113' : '2111';
  } else debit = c.method === 'cash' ? cashOr(c.cashAccount, '1111') : cashOr(c.cashAccount, '1121');
  return entry({
    id: `bt_${c.id}`,
    date: c.date,
    docNo: `GV-${c.id.slice(-6)}`,
    memo: `Nhận góp vốn của ${sh?.name ?? c.shareholderId}${c.method === 'asset' ? ' (bằng tài sản)' : ''}`,
    source: { tab: TAB.contributions, id: c.id },
    cf: c.method === 'asset' ? undefined : '31',
    lines: [dr(debit, c.amount), cr('4111', c.amount, party)],
  });
}

/** TSCĐ mua trả tiền ngay (không qua hoá đơn trong sổ): Nợ 211 / Có 111·112. */
export function postAssetCash(a: FixedAsset): JournalEntry | null {
  if (a.acquisition !== 'cash' || !(a.cost > 0)) return null;
  return entry({
    id: `bt_${a.id}`,
    date: a.inServiceDate,
    docNo: `TS-${a.id.slice(-6)}`,
    memo: `Mua TSCĐ ${a.name}`,
    source: { tab: TAB.assets, id: a.id },
    cf: '21',
    lines: [dr(a.intangible ? '2113' : '2111', a.cost), cr(cashOr(a.cashAccount), a.cost)],
  });
}

/** Ghi giảm TSCĐ (thanh lý / nhượng bán / mất): Nợ 214 + Nợ 811 (giá trị còn lại) / Có 211. */
export function postAssetDisposal(a: FixedAsset, accumulated: number): JournalEntry | null {
  if (a.status === 'active' || !a.disposalDate) return null;
  const nbv = a.cost - accumulated;
  return entry({
    id: `bt_gs_${a.id}`,
    date: a.disposalDate,
    docNo: `GS-${a.id.slice(-6)}`,
    memo: `${a.status === 'lost' ? 'Ghi giảm (hỏng / mất)' : 'Thanh lý, nhượng bán'} TSCĐ ${a.name}`,
    source: { tab: TAB.assets, id: a.id },
    lines: [dr(a.intangible ? '2143' : '2141', accumulated), dr('811', nbv), cr(a.intangible ? '2113' : '2111', a.cost)],
  });
}

// ---------- thu chi khác ----------
export interface OtherTypeInfo {
  label: string;
  /** Có liên quan tới tiền không (tính_lương, trích BH, lệ phí là bút toán dồn tích) */
  cash: boolean;
  cf?: string;
  /** Mặc định không được trừ khi tính TNDN */
  nd?: boolean;
}

export const OTHER_TYPES: Readonly<Record<OtherTx['type'], OtherTypeInfo>> = {
  tinh_luong: { label: 'Tính lương phải trả (tổng)', cash: false },
  trich_bh: { label: 'Trích BHXH, BHYT, BHTN, KPCĐ (phần công ty)', cash: false },
  tra_luong: { label: 'Trả lương', cash: true, cf: '03' },
  nop_bh: { label: 'Nộp bảo hiểm', cash: true, cf: '07' },
  le_phi: { label: 'Lệ phí môn bài / phí, lệ phí phải nộp', cash: false },
  nop_thue: { label: 'Nộp thuế', cash: true, cf: '07' },
  chi_phi: { label: 'Chi phí không có hoá đơn', cash: true, cf: '02', nd: true },
  phi_ngan_hang: { label: 'Phí ngân hàng', cash: true, cf: '02' },
  lai_tien_gui: { label: 'Lãi tiền gửi', cash: true, cf: '25' },
  vay: { label: 'Nhận tiền vay', cash: true, cf: '33' },
  tra_no_vay: { label: 'Trả nợ gốc vay', cash: true, cf: '34' },
  tra_lai_vay: { label: 'Trả lãi vay', cash: true, cf: '04' },
  tam_ung: { label: 'Tạm ứng cho nhân viên', cash: true, cf: '07' },
  thu_khac: { label: 'Thu nhập khác', cash: true, cf: '06' },
  chi_khac: { label: 'Chi phí khác (phạt, bồi thường…)', cash: true, cf: '07', nd: true },
  chuyen_tien: { label: 'Chuyển tiền giữa các tài khoản (rút / nộp tiền)', cash: true, cf: 'noi_bo' },
  tu_nhap: { label: 'Kế toán tự định khoản', cash: false },
};

export function postOther(t: OtherTx, book: Pick<Book, 'company'>): JournalEntry {
  const cash = cashOr(t.cashAccount, t.type === 'phi_ngan_hang' || t.type === 'lai_tien_gui' ? '1121' : '1111');
  const amt = t.amount;
  const exp = t.account && /^6|^8/.test(t.account) ? t.account : expenseAccountFor(null, book.company.expenseMap);
  const nd = t.citNonDeductible ?? OTHER_TYPES[t.type]?.nd ?? false;
  const ndOf = (account: string) => (nd && /^[68]/.test(account) ? amt : 0);
  let lines: JournalLine[];
  let cf = OTHER_TYPES[t.type]?.cf;
  const tags: string[] = [];
  switch (t.type) {
    case 'tinh_luong':
      lines = [dr(exp, amt), cr('334', amt)];
      break;
    case 'trich_bh':
      lines = [dr(exp, amt), cr('3383', amt)];
      break;
    case 'tra_luong':
      lines = [dr('334', amt), cr(cash, amt)];
      break;
    case 'nop_bh':
      lines = [dr('3383', amt), cr(cash, amt)];
      break;
    case 'le_phi':
      lines = [dr('6422', amt), cr(t.account && /^333/.test(t.account) ? t.account : '3339', amt)];
      break;
    case 'nop_thue': {
      const tax = t.account && /^333/.test(t.account) ? t.account : '33311';
      if (tax === '3334') cf = '05';
      lines = [dr(tax, amt), cr(cash, amt)];
      break;
    }
    case 'chi_phi':
      lines = [dr(exp, amt, t.party, ndOf(exp)), cr(cash, amt)];
      break;
    case 'phi_ngan_hang':
      lines = [dr(t.account && /^6/.test(t.account) ? t.account : '6422', amt, undefined, ndOf('6422')), cr(cash, amt)];
      break;
    case 'lai_tien_gui':
      lines = [dr(cash, amt), cr('515', amt)];
      break;
    case 'vay':
      lines = [dr(cash, amt), cr('3411', amt, t.party)];
      break;
    case 'tra_no_vay':
      lines = [dr('3411', amt, t.party), cr(cash, amt)];
      break;
    case 'tra_lai_vay':
      lines = [dr('635', amt, undefined, ndOf('635')), cr(cash, amt)];
      tags.push('lai_vay');
      break;
    case 'tam_ung':
      lines = [dr('141', amt, t.party), cr(cash, amt)];
      break;
    case 'thu_khac':
      lines = [dr(cash, amt), cr('711', amt)];
      break;
    case 'chi_khac':
      lines = [dr('811', amt, undefined, ndOf('811')), cr(cash, amt)];
      break;
    case 'chuyen_tien':
      lines = [dr(cashOr(t.toCashAccount, cash === '1111' ? '1121' : '1111'), amt), cr(cash, amt)];
      break;
    case 'tu_nhap':
      if (!t.debitAccount || !t.creditAccount) throw new AccountingError('invalid', `Thu chi khác "${t.memo}": thiếu TK Nợ / Có.`);
      lines = [dr(t.debitAccount, amt, /^(131|331|141|3411|1388|3388)/.test(t.debitAccount) ? t.party : undefined, ndOf(t.debitAccount)), cr(t.creditAccount, amt, /^(131|331|141|3411|1388|3388)/.test(t.creditAccount) ? t.party : undefined)];
      cf = undefined;
      break;
    default:
      throw new AccountingError('invalid', `Loại thu chi "${String(t.type)}" không hỗ trợ.`);
  }
  return entry({
    id: `bt_${t.id}`,
    date: t.date,
    docNo: `TC-${t.id.slice(-6)}`,
    memo: t.memo || OTHER_TYPES[t.type]?.label || t.type,
    source: { tab: TAB.others, id: t.id },
    cf,
    tags: tags.length ? tags : undefined,
    lines,
  });
}
