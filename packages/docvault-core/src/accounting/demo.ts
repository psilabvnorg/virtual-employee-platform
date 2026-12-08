// Dữ liệu mẫu để làm quen (task5.md mục 6.8): ~30 khoản thu chi, 4 hoá đơn vào + 4 hoá đơn ra có dòng hàng, vốn góp,
// TSCĐ, chi phí trả trước, kho, một bút toán tay. Ngày tháng tính lùi từ hôm nay (3 tháng gần nhất) để Tổng quan và
// báo cáo luôn có số "tháng này". Cùng (company, today, seed) → cùng bộ dữ liệu.
// Bản ghi mẫu: ID bắt đầu bằng "demo_" và có `demo: true`. Không tạo số dư đầu kỳ, khoá sổ hay bản chốt báo cáo.
import { type CashTxInput, cashTxRecords } from './cashbook.ts';
import { addDays, monthStart } from './period.ts';
import { invoiceRow } from './sheets.ts';
import type { CompanySettings, Contribution, FixedAsset, Invoice, InvoiceLine, Item, JournalEntry, Prepaid, Shareholder, VatRate } from './types.ts';

export const DEMO_PREFIX = 'demo_';
export const DEMO_COMPANY_NAME = 'Công ty mẫu (sửa ở Thiết lập)';
export const DEMO_ATTACH_HINT = 'Ví dụ: bấm 📎 để gắn ảnh / PDF chứng từ';

export const isDemoId = (id: unknown) => typeof id === 'string' && id.startsWith(DEMO_PREFIX);

export interface DemoRecord {
  /** Bảng của sổ JSON */
  t: 'shareholders' | 'contributions' | 'purchases' | 'sales' | 'payments' | 'assets' | 'prepaids' | 'others' | 'items' | 'stock' | 'manualEntries';
  id: string;
  data: Record<string, unknown>;
}

const days = (a: string, b: string) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(4, 6) - 1, +b.slice(6, 8)) - Date.UTC(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6, 8))) / 86_400_000);

/** Bộ sinh số giả ngẫu nhiên có seed (mulberry32). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const vatOf = (net: number, rate: VatRate) => (/^\d+$/.test(rate) ? Math.round((net * Number(rate)) / 100) : 0);

/**
 * Bản ghi mẫu cho sổ. `today` = yyyymmdd. Ngày luôn nằm sau ngày bắt đầu ghi sổ và sau kỳ đã khoá (nếu có).
 * Công ty nên có ngày bắt đầu ghi sổ trước ~3 tháng (sổ mới do app tạo đã như vậy).
 */
export function demoRecords(company: CompanySettings, today: string, seed = 20261208): DemoRecord[] {
  const r = rng(seed);
  const round = (n: number, step = 10_000) => Math.round(n / step) * step;
  let from = monthStart(addDays(monthStart(today), -32)); // ngày 01 của tháng cách đây 2 tháng → 3 tháng gần nhất
  if (company.startDate && company.startDate > from) from = company.startDate;
  if (company.lockedThrough && company.lockedThrough >= from) from = addDays(company.lockedThrough, 1);
  if (from > today) from = today;
  const span = Math.max(0, days(from, today));
  const at = (f: number) => addDays(from, Math.min(span, Math.max(0, Math.round(f * span))));
  const out: DemoRecord[] = [];
  const put = (t: DemoRecord['t'], data: Record<string, unknown>) => out.push({ t, id: String(data.id), data: { ...data, demo: true } });
  let n = 0;
  const id = (p: string) => `${DEMO_PREFIX}${p}${String(++n).padStart(3, '0')}`;

  // ---------- vốn góp ----------
  const tnhh = company.entity !== 'cp';
  const par = company.parValue || 10_000;
  const members: Shareholder[] = [
    { id: `${DEMO_PREFIX}tv1`, name: 'Nguyễn Văn An (mẫu)', type: 'individual', idNumber: '001090000001', address: 'Hà Nội', committedShares: tnhh ? 0 : 300_000_000 / par, committedAmount: 300_000_000, deadline: '', paidOpening: 0 },
    { id: `${DEMO_PREFIX}tv2`, name: 'Trần Thị Bình (mẫu)', type: 'individual', idNumber: '001090000002', address: 'Hà Nội', committedShares: tnhh ? 0 : 200_000_000 / par, committedAmount: 200_000_000, deadline: '', paidOpening: 0 },
  ];
  members.forEach((m) => put('shareholders', m as unknown as Record<string, unknown>));
  const contrib = (f: number, m: Shareholder, amount: number): Contribution => ({ id: id('gv'), date: at(f), shareholderId: m.id, amount, shares: tnhh ? 0 : amount / par, method: 'bank', cashAccount: '1121', note: 'Góp vốn (dữ liệu mẫu)' });
  put('contributions', contrib(0, members[0], 300_000_000) as unknown as Record<string, unknown>);
  put('contributions', contrib(0.02, members[1], 200_000_000) as unknown as Record<string, unknown>);

  // ---------- hoá đơn ----------
  const invoice = (direction: 'in' | 'out', f: number, party: [string, string], category: Invoice['category'], lines: InvoiceLine[], extra: Partial<Invoice> = {}): Invoice => {
    const net = lines.reduce((s, l) => s + l.net, 0);
    const vat = lines.reduce((s, l) => s + l.vat, 0);
    const rates = [...new Set(lines.map((l) => l.rate))];
    const k = ++n;
    return {
      id: `${DEMO_PREFIX}${direction === 'in' ? 'hdv' : 'hdr'}${String(k).padStart(3, '0')}`,
      direction,
      series: direction === 'in' ? '1C26TMA' : '1C26TMB',
      number: String(1000 + k),
      date: at(f),
      partyTaxCode: party[0],
      partyName: party[1],
      net,
      vat,
      total: net + vat,
      rate: rates.length === 1 ? rates[0] : 'multi',
      category,
      deductible: direction === 'in',
      citNonDeductible: false,
      status: 'ok',
      lines,
      ...extra,
    };
  };
  const line = (name: string, unit: string, qty: number, price: number, rate: VatRate, itemId?: string): InvoiceLine => {
    const net = qty * price;
    return { name, unit, qty, price, net, rate, vat: vatOf(net, rate), ...(itemId ? { itemId } : {}) };
  };
  const addInvoice = (inv: Invoice, paid: { f: number; cash?: string } | null) => {
    put(inv.direction === 'in' ? 'purchases' : 'sales', { ...invoiceRow(inv), lines: inv.lines });
    if (paid) put('payments', { id: id('pt'), date: at(paid.f), invoiceId: inv.id, amount: inv.total, cashAccount: paid.cash ?? '1121' });
    return inv;
  };

  // TSCĐ: máy tính 30 triệu, khấu hao 3 năm
  const pc = addInvoice(invoice('in', 0.04, ['0312345601', 'Cty TNHH Máy tính Minh Phát (mẫu)'], 'asset', [line('Máy tính xách tay', 'chiếc', 1, 30_000_000, '10')], { note: 'Máy tính văn phòng' }), { f: 0.05 });
  const asset: FixedAsset = { id: id('ts'), name: 'Máy tính xách tay', group: 'thiet_bi_van_phong', intangible: false, cost: pc.net, inServiceDate: pc.date, months: 36, accumulatedOpening: 0, expenseAccount: '6422', acquisition: 'invoice', sourceInvoiceId: pc.id, status: 'active' };
  put('assets', asset as unknown as Record<string, unknown>);

  // Trả trước: thuê văn phòng 12 tháng
  const rent = addInvoice(invoice('in', 0.03, ['0312345602', 'Cty CP Toà nhà Sao Mai (mẫu)'], 'prepaid', [line('Thuê văn phòng 12 tháng', 'tháng', 12, 5_000_000, '10')], { expenseType: 'thue_tai_san', note: 'Thuê văn phòng trả trước 12 tháng' }), { f: 0.03 });
  const prepaid: Prepaid = { id: id('tt'), name: 'Thuê văn phòng 12 tháng', amount: rent.net, startDate: rent.date, months: 12, expenseAccount: '6422', sourceInvoiceId: rent.id, allocatedOpening: 0, citNonDeductible: false };
  put('prepaids', prepaid as unknown as Record<string, unknown>);

  // Kho: 3 mặt hàng, nhập / xuất theo hoá đơn
  const items: Item[] = [
    { id: `${DEMO_PREFIX}mh1`, name: 'Máy lọc nước RO A1', unit: 'chiếc', aliases: [] },
    { id: `${DEMO_PREFIX}mh2`, name: 'Lõi lọc thô 10 inch', unit: 'chiếc', aliases: [] },
    { id: `${DEMO_PREFIX}mh3`, name: 'Bình nóng lạnh 30L', unit: 'chiếc', aliases: [] },
  ];
  items.forEach((it) => put('items', it as unknown as Record<string, unknown>));
  const [A1, LOI, BNL] = items;
  const supplier: [string, string] = ['0312345603', 'Cty TNHH Thiết bị nước Hưng Thịnh (mẫu)'];
  const supplier2: [string, string] = ['0312345604', 'Cty CP Điện gia dụng Phương Nam (mẫu)'];
  addInvoice(invoice('in', 0.08, supplier, 'goods', [line(A1.name, 'chiếc', 10, 3_200_000, '10', A1.id), line(LOI.name, 'chiếc', 50, 60_000, '10', LOI.id)]), { f: 0.1 });
  addInvoice(invoice('in', 0.35, supplier2, 'goods', [line(BNL.name, 'chiếc', 6, 2_400_000, '10', BNL.id)]), { f: 0.36 });
  addInvoice(invoice('in', 0.6, supplier, 'goods', [line(A1.name, 'chiếc', 5, 3_150_000, '10', A1.id), line(LOI.name, 'chiếc', 40, 60_000, '10', LOI.id)]), { f: 0.62 });
  addInvoice(invoice('in', 0.86, supplier2, 'goods', [line(BNL.name, 'chiếc', 4, 2_450_000, '10', BNL.id)]), null); // còn nợ

  const k1: [string, string] = ['0312345611', 'Cty TNHH Nhà hàng Hoa Sen (mẫu)'];
  const k2: [string, string] = ['0312345612', 'Trường mầm non Ánh Dương (mẫu)'];
  const k3: [string, string] = ['', 'Khách lẻ'];
  addInvoice(invoice('out', 0.2, k1, 'goods', [line(A1.name, 'chiếc', 4, 4_500_000, '10', A1.id), line(LOI.name, 'chiếc', 20, 120_000, '10', LOI.id)]), { f: 0.22 });
  addInvoice(invoice('out', 0.45, k2, 'goods', [line(BNL.name, 'chiếc', 3, 3_400_000, '10', BNL.id), line(A1.name, 'chiếc', 2, 4_500_000, '10', A1.id)]), { f: 0.5 });
  addInvoice(invoice('out', 0.7, k3, 'goods', [line(A1.name, 'chiếc', 3, 4_600_000, '10', A1.id), line(LOI.name, 'chiếc', 25, 120_000, '10', LOI.id), line(BNL.name, 'chiếc', 2, 3_400_000, '10', BNL.id)]), { f: 0.7, cash: '1111' });
  addInvoice(invoice('out', 0.92, k1, 'goods', [line(A1.name, 'chiếc', 2, 4_500_000, '10', A1.id)]), null); // còn nợ

  // ---------- thu chi đơn giản (giống nhập ở Nhật ký thu chi / điện thoại) ----------
  const cash = (f: number, flow: CashTxInput['flow'], kind: CashTxInput['kind'], amount: number, memo: string, extra: Partial<CashTxInput> = {}) => {
    const key = `${String(++n).padStart(3, '0')}`;
    const rec = cashTxRecords(company, { id: `${DEMO_PREFIX.slice(0, -1)}${key}`, flow, kind, date: at(f), amount, memo, cashAccount: '1121', ...extra });
    // cashTxRecords tạo ID "hdv_<id>", "pt_<id>"… → đổi thành tiền tố demo_ cho dễ nhận / xoá
    const fix = (x: Record<string, unknown>) => {
      const y: Record<string, unknown> = { ...x, id: `${DEMO_PREFIX}${String(x.id)}` };
      if (typeof y.invoiceId === 'string') y.invoiceId = `${DEMO_PREFIX}${y.invoiceId}`;
      return y;
    };
    rec.purchases.forEach((x) => put('purchases', { ...fix(x), lines: [] }));
    rec.sales.forEach((x) => put('sales', { ...fix(x), lines: [] }));
    rec.payments.forEach((x) => put('payments', fix(x)));
    rec.others.forEach((x) => put('others', fix(x as unknown as Record<string, unknown>)));
  };
  for (let m = 0; m < 3; m++) {
    const base = m / 3;
    const step = 1 / 3;
    cash(base + step * 0.1, 'Chi', 'inv', round(900_000 + r() * 600_000, 1_000), `Tiền điện tháng ${m + 1} (mẫu)`, { party: 'Điện lực (mẫu)', vatRate: '8', expenseType: 'dich_vu' });
    cash(base + step * 0.25, 'Chi', 'inv', round(500_000 + r() * 700_000, 1_000), 'Văn phòng phẩm (mẫu)', { party: 'Nhà sách Tiền Phong (mẫu)', vatRate: '10', expenseType: 'van_phong', ...(m === 0 ? { memo: `Văn phòng phẩm (mẫu) — ${DEMO_ATTACH_HINT}` } : {}) });
    cash(base + step * 0.45, 'Thu', 'inv', round(6_000_000 + r() * 9_000_000), 'Lắp đặt, bảo trì máy lọc nước (mẫu)', { party: 'Khách lẻ', vatRate: '8', category: 'service' });
    cash(base + step * 0.95, 'Chi', 'luong', 24_000_000 + m * 500_000, `Trả lương tháng ${m + 1} (mẫu)`);
    cash(base + step * 0.98, 'Thu', 'lai_tien_gui', round(80_000 + r() * 60_000, 1_000), 'Lãi tiền gửi không kỳ hạn (mẫu)');
  }
  cash(0.4, 'Chi', 'nop_thue', 1_000_000, 'Nộp lệ phí môn bài (mẫu)', { party: 'Kho bạc Nhà nước' });
  cash(0.55, 'Chi', 'chi_phi', 350_000, 'Gửi xe, phí cầu đường (mẫu)', { cashAccount: '1111' });
  cash(0.8, 'Chi', 'chi_phi', 1_200_000, 'Tiếp khách (mẫu)', { cashAccount: '1111' });

  // ---------- bút toán tay ----------
  const d = at(1);
  const je: JournalEntry = {
    id: `${DEMO_PREFIX}bt1`,
    date: d,
    docNo: 'BT-MAU1',
    memo: 'Trích trước chi phí dịch vụ kế toán tháng này (bút toán điều chỉnh mẫu)',
    lines: [
      { account: '6422', debit: 2_000_000, credit: 0 },
      { account: '3388', debit: 0, credit: 2_000_000 },
    ],
    source: { tab: 'But_toan', id: `${DEMO_PREFIX}bt1` },
    auto: false,
  };
  put('manualEntries', je as unknown as Record<string, unknown>);
  return out;
}
