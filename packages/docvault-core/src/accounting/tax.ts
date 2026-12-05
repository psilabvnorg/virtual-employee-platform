// Số liệu kê khai thuế: GTGT quý (01/GTGT, phương pháp khấu trừ), TNDN tạm nộp quý và quyết toán năm, lịch nộp.
// App tính sẵn số để kế toán điền vào HTKK / iHTKK — phần mềm KHÔNG tự nộp.
// ⚠ Mã chỉ tiêu và thời hạn theo quy định hiện hành cần kế toán xác nhận (task3.md mục 0).
import type { BuildResult } from './build.ts';
import { computeCit, eligibleLosses, type CitResult, type LossLot } from './cit.ts';
import type { JournalIndex } from './journal.ts';
import { addDays, daysInMonth, fiscalYear, formatYmd, quarterPeriod, weekday, ymd } from './period.ts';
import { invoiceLabel } from './posting.ts';
import { rulesFor } from './rules.ts';
import type { Book, Invoice, VatRate } from './types.ts';

// ---------- thuế GTGT ----------
export interface VatListRow {
  invoice: Invoice;
  rate: VatRate;
  net: number;
  vat: number;
}

/** Tách hoá đơn theo thuế suất: theo dòng hàng nếu hoá đơn nhiều thuế suất, không thì theo thuế suất chung. */
export function vatBreakdown(inv: Invoice): { rate: VatRate; net: number; vat: number }[] {
  if (inv.rate !== 'multi' || !inv.lines.length) return [{ rate: inv.rate === 'multi' ? '10' : inv.rate, net: inv.net, vat: inv.vat }];
  const m = new Map<VatRate, { net: number; vat: number }>();
  for (const l of inv.lines) {
    const x = m.get(l.rate) ?? { net: 0, vat: 0 };
    x.net += l.net;
    x.vat += l.vat;
    m.set(l.rate, x);
  }
  return [...m].map(([rate, v]) => ({ rate, ...v }));
}

export interface VatReturn {
  year: number;
  quarter: number;
  from: string;
  to: string;
  /** Chỉ tiêu theo mã trên tờ khai 01/GTGT */
  c: Record<string, number>;
  purchases: VatListRow[];
  sales: VatListRow[];
  /** Hoá đơn đầu vào không được khấu trừ (kèm lý do) */
  excluded: { invoice: Invoice; reason: string }[];
  deadline: string;
}

const inQuarter = (d: string, from: string, to: string) => d >= from && d <= to;

/**
 * Tờ khai 01/GTGT quý. [22] (còn được khấu trừ kỳ trước) lấy theo chuỗi các quý từ ngày bắt đầu ghi sổ,
 * quý đầu tiên = số dư Nợ TK 133 đầu kỳ.
 */
export function vatReturn(book: Book, year: number, quarter: number): VatReturn {
  const start = book.company.startDate || '19000101';
  const firstQ = { year: Number(start.slice(0, 4)), quarter: Math.ceil(Number(start.slice(4, 6)) / 3) };
  let carry = book.opening.filter((o) => o.account.startsWith('133')).reduce((s, o) => s + o.debit - o.credit, 0);
  let y = firstQ.year;
  let q = firstQ.quarter;
  let result: VatReturn | null = null;
  for (let guard = 0; guard < 400; guard++) {
    const r = vatReturnOne(book, y, q, Math.max(0, carry));
    if (y === year && q === quarter) {
      result = r;
      break;
    }
    if (y > year || (y === year && q > quarter)) break;
    carry = r.c['43'];
    q++;
    if (q > 4) {
      q = 1;
      y++;
    }
  }
  return result ?? vatReturnOne(book, year, quarter, 0);
}

function vatReturnOne(book: Book, year: number, quarter: number, carry: number): VatReturn {
  const p = quarterPeriod(year, quarter);
  const ok = book.invoices.filter((i) => i.status === 'ok' && inQuarter(i.date, p.from, p.to) && i.net + i.vat === i.total);
  const purchases: VatListRow[] = [];
  const sales: VatListRow[] = [];
  const excluded: { invoice: Invoice; reason: string }[] = [];
  for (const inv of ok) {
    for (const b of vatBreakdown(inv)) (inv.direction === 'in' ? purchases : sales).push({ invoice: inv, ...b });
    if (inv.direction === 'in' && !inv.deductible && inv.vat) excluded.push({ invoice: inv, reason: cashLimitHit(book, inv) ? 'Thanh toán bằng tiền mặt từ ngưỡng quy định' : 'Đánh dấu không được khấu trừ' });
  }
  const sum = (rows: VatListRow[], f: (r: VatListRow) => boolean, k: 'net' | 'vat') => rows.filter(f).reduce((s, r) => s + r[k], 0);
  const c: Record<string, number> = {};
  c['22'] = carry;
  c['23'] = sum(purchases, () => true, 'net');
  c['24'] = sum(purchases, () => true, 'vat');
  c['25'] = sum(purchases, (r) => r.invoice.deductible, 'vat');
  c['26'] = sum(sales, (r) => r.rate === 'KCT', 'net');
  c['29'] = sum(sales, (r) => r.rate === '0', 'net');
  c['30'] = sum(sales, (r) => r.rate === '5', 'net');
  c['31'] = sum(sales, (r) => r.rate === '5', 'vat');
  // Thuế suất 8% (giảm thuế theo nghị định) kê khai cùng nhóm 10% trên tờ khai, chi tiết ở phụ lục giảm thuế.
  c['32'] = sum(sales, (r) => r.rate === '10' || r.rate === '8', 'net');
  c['33'] = sum(sales, (r) => r.rate === '10' || r.rate === '8', 'vat');
  c['32a'] = sum(sales, (r) => r.rate === 'KKKNT', 'net');
  c['27'] = c['29'] + c['30'] + c['32'] + c['32a'];
  c['28'] = c['31'] + c['33'];
  c['34'] = c['26'] + c['27'];
  c['35'] = c['28'];
  c['36'] = c['35'] - c['25'];
  c['37'] = 0;
  c['38'] = 0;
  c['39a'] = 0;
  const x = c['36'] - c['22'] + c['37'] - c['38'] - c['39a'];
  c['40a'] = Math.max(0, x);
  c['40b'] = 0;
  c['40'] = c['40a'] - c['40b'];
  c['41'] = Math.max(0, -x);
  c['42'] = 0;
  c['43'] = c['41'] - c['42'];
  // phụ lục giảm thuế 8%: doanh thu và số thuế được giảm (2% doanh thu)
  c['giam_8_dt'] = sum(sales, (r) => r.rate === '8', 'net');
  c['giam_8_thue'] = Math.round(c['giam_8_dt'] * 0.02);
  return { year, quarter, from: p.from, to: p.to, c, purchases, sales, excluded, deadline: vatDeadline(year, quarter, book.company.holidays) };
}

export const VAT_LABELS: readonly [string, string][] = [
  ['22', 'Thuế GTGT còn được khấu trừ kỳ trước chuyển sang'],
  ['23', 'Giá trị hàng hoá, dịch vụ mua vào'],
  ['24', 'Thuế GTGT của hàng hoá, dịch vụ mua vào'],
  ['25', 'Tổng số thuế GTGT được khấu trừ kỳ này'],
  ['26', 'Hàng hoá, dịch vụ bán ra không chịu thuế GTGT'],
  ['27', 'Hàng hoá, dịch vụ bán ra chịu thuế GTGT ([27]=[29]+[30]+[32]+[32a])'],
  ['28', 'Thuế GTGT của hàng hoá, dịch vụ bán ra ([28]=[31]+[33])'],
  ['29', 'Hàng hoá, dịch vụ bán ra chịu thuế suất 0%'],
  ['30', 'Hàng hoá, dịch vụ bán ra chịu thuế suất 5% — doanh thu'],
  ['31', 'Hàng hoá, dịch vụ bán ra chịu thuế suất 5% — thuế'],
  ['32', 'Hàng hoá, dịch vụ bán ra chịu thuế suất 10% (gồm 8% giảm thuế) — doanh thu'],
  ['33', 'Hàng hoá, dịch vụ bán ra chịu thuế suất 10% (gồm 8% giảm thuế) — thuế'],
  ['32a', 'Hàng hoá, dịch vụ bán ra không phải kê khai, tính nộp thuế GTGT'],
  ['34', 'Tổng doanh thu hàng hoá, dịch vụ bán ra ([34]=[26]+[27])'],
  ['35', 'Tổng số thuế GTGT của hàng hoá, dịch vụ bán ra ([35]=[28])'],
  ['36', 'Thuế GTGT phát sinh trong kỳ ([36]=[35]-[25])'],
  ['37', 'Điều chỉnh giảm thuế GTGT còn được khấu trừ của các kỳ trước'],
  ['38', 'Điều chỉnh tăng thuế GTGT còn được khấu trừ của các kỳ trước'],
  ['39a', 'Thuế GTGT nhận bàn giao / đã nộp vãng lai được trừ'],
  ['40a', 'Thuế GTGT phải nộp của hoạt động SXKD trong kỳ'],
  ['40b', 'Thuế GTGT mua vào của dự án đầu tư được bù trừ'],
  ['40', 'Thuế GTGT còn phải nộp trong kỳ ([40]=[40a]-[40b])'],
  ['41', 'Thuế GTGT chưa khấu trừ hết kỳ này'],
  ['42', 'Thuế GTGT đề nghị hoàn'],
  ['43', 'Thuế GTGT còn được khấu trừ chuyển kỳ sau ([43]=[41]-[42])'],
];

/** Hoá đơn đầu vào có tổng từ ngưỡng (đã gồm thuế) và có lần thanh toán bằng tiền mặt (1111). */
export function cashLimitHit(book: Book, inv: Invoice): boolean {
  if (inv.direction !== 'in') return false;
  const limit = rulesFor(Number(inv.date.slice(0, 4))).cashVatLimit;
  return inv.total >= limit && book.payments.some((p) => p.invoiceId === inv.id && p.cashAccount.startsWith('111'));
}

// ---------- thuế TNDN ----------
export interface CitProvisional {
  year: number;
  quarter: number;
  /** Luỹ kế từ đầu năm tới hết quý */
  ytd: CitResult;
  /** Đã nộp (Nợ 3334 đối ứng tiền) từ đầu năm tới hạn nộp quý */
  paid: number;
  /** Số tạm nộp còn thiếu tới quý này */
  due: number;
  deadline: string;
}

/** Lỗ được chuyển của các năm trước năm `year` (gồm cả lỗ nhập tay trước khi dùng app). */
export function lossLotsBefore(book: Book, build: BuildResult, year: number): LossLot[] {
  const lots: LossLot[] = Object.entries(book.company.lossCarryforward || {}).map(([y, v]) => ({ year: Number(y), remaining: Number(v) || 0 }));
  for (const [label, r] of Object.entries(build.cit).sort()) {
    if (Number(label) >= year) continue;
    let left = r.lossUsed;
    for (const l of lots.filter((x) => x.year < Number(label)).sort((a, b) => a.year - b.year)) {
      const u = Math.min(left, l.remaining);
      l.remaining -= u;
      left -= u;
    }
    if (r.lossCreated) lots.push({ year: Number(label), remaining: r.lossCreated });
  }
  return eligibleLosses(lots, year, rulesFor(year).lossCarryYears);
}

export function citProvisional(book: Book, build: BuildResult, year: number, quarter: number): CitProvisional {
  const fy = fiscalYear(year, book.company.fiscalStartMonth || 1);
  const q = quarterPeriod(year, quarter);
  const from = fy.from < book.company.startDate ? book.company.startDate : fy.from;
  const rate = book.company.citRate || rulesFor(year).citRate;
  const ytd = computeCit(build.index, from, q.to, rate, lossLotsBefore(book, build, year));
  const deadline = citProvisionalDeadline(year, quarter, book.company.holidays);
  const paid = taxPaid(build.index, '3334', fy.from, deadline);
  return { year, quarter, ytd, paid, due: Math.max(0, ytd.tax - paid), deadline };
}

/** Tiền đã nộp vào một TK thuế (Nợ 333x / Có 111·112) trong [from, to]. */
export function taxPaid(index: JournalIndex, account: string, from: string, to: string): number {
  let s = 0;
  for (const e of index.entries) {
    if (e.date < from || e.date > to) continue;
    const cash = e.lines.some((l) => /^11[12]/.test(l.account) && l.credit);
    if (!cash) continue;
    for (const l of e.lines) if (l.account.startsWith(account)) s += l.debit;
  }
  return s;
}

export interface CitAnnual {
  year: number;
  from: string;
  to: string;
  result: CitResult;
  /** Đã tạm nộp trong năm (tới hạn quyết toán) */
  provisionalPaid: number;
  /** Tạm nộp tối thiểu (80% số quyết toán) */
  minProvisional: number;
  /** Thiếu so với mức tạm nộp tối thiểu → có thể bị tính tiền chậm nộp */
  shortfall: number;
  /** Còn phải nộp khi quyết toán */
  payable: number;
  deadline: string;
  /** Chi tiết chi phí không được trừ */
  nonDeductibleItems: { date: string; memo: string; account: string; amount: number }[];
}

export function citAnnual(book: Book, build: BuildResult, year: number): CitAnnual {
  const fy = fiscalYear(year, book.company.fiscalStartMonth || 1);
  const from = fy.from < book.company.startDate ? book.company.startDate : fy.from;
  const rate = book.company.citRate || rulesFor(year).citRate;
  const result = build.cit[String(year)] ?? computeCit(build.index, from, fy.to, rate, lossLotsBefore(book, build, year));
  const deadline = annualDeadline(year, book.company.fiscalStartMonth || 1, book.company.holidays);
  // tạm nộp của năm: nộp từ đầu năm tới trước hạn quý 4 (ngày 30 tháng đầu năm sau)
  const q4 = citProvisionalDeadline(year, 4, book.company.holidays);
  const provisionalPaid = taxPaid(build.index, '3334', fy.from, q4);
  const minProvisional = Math.round(result.tax * rulesFor(year).provisionalMinRatio);
  const items: CitAnnual['nonDeductibleItems'] = [];
  for (const e of build.index.entries) {
    if (e.date < from || e.date > fy.to || e.tags?.includes('ket_chuyen')) continue;
    for (const l of e.lines) if (l.nd && /^[68]/.test(l.account) && !l.account.startsWith('821')) items.push({ date: e.date, memo: e.memo, account: l.account, amount: l.nd });
  }
  return {
    year,
    from,
    to: fy.to,
    result,
    provisionalPaid,
    minProvisional,
    shortfall: Math.max(0, minProvisional - provisionalPaid),
    payable: Math.max(0, result.tax - provisionalPaid),
    deadline,
    nonDeductibleItems: items,
  };
}

// ---------- lịch nộp ----------
/** Ngày lễ dương lịch cố định (ngày nghỉ âm lịch như Tết, Giỗ tổ: thêm vào cấu hình `holidays` theo năm). */
const FIXED_HOLIDAYS = ['0101', '0430', '0501', '0902'];

export function isWorkingDay(d: string, holidays: readonly string[] = []): boolean {
  const w = weekday(d);
  return w !== 0 && w !== 6 && !FIXED_HOLIDAYS.includes(d.slice(4)) && !holidays.includes(d);
}

/** Hạn rơi vào ngày nghỉ thì lùi sang ngày làm việc kế tiếp. */
export function nextWorkingDay(d: string, holidays: readonly string[] = []): string {
  let x = d;
  while (!isWorkingDay(x, holidays)) x = addDays(x, 1);
  return x;
}

const firstMonthAfterQuarter = (year: number, quarter: number) => (quarter === 4 ? { y: year + 1, m: 1 } : { y: year, m: quarter * 3 + 1 });

/** Tờ khai GTGT quý: ngày cuối cùng của tháng đầu quý sau. */
export function vatDeadline(year: number, quarter: number, holidays: readonly string[] = []): string {
  const { y, m } = firstMonthAfterQuarter(year, quarter);
  return nextWorkingDay(ymd(y, m, daysInMonth(y, m)), holidays);
}

/** Tạm nộp TNDN quý: ngày 30 tháng đầu quý sau. */
export function citProvisionalDeadline(year: number, quarter: number, holidays: readonly string[] = []): string {
  const { y, m } = firstMonthAfterQuarter(year, quarter);
  return nextWorkingDay(ymd(y, m, Math.min(30, daysInMonth(y, m))), holidays);
}

/** BCTC năm + quyết toán TNDN: ngày cuối cùng của tháng thứ 3 sau khi kết thúc năm tài chính. */
export function annualDeadline(year: number, fiscalStartMonth = 1, holidays: readonly string[] = []): string {
  const end = fiscalYear(year, fiscalStartMonth).to;
  const idx = Number(end.slice(0, 4)) * 12 + Number(end.slice(4, 6)) - 1 + 3;
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return nextWorkingDay(ymd(y, m, daysInMonth(y, m)), holidays);
}

export interface Deadline {
  date: string;
  /** Hạn gốc trước khi lùi vì ngày nghỉ */
  nominal: string;
  title: string;
  period: string;
  kind: 'vat' | 'cit_q' | 'annual' | 'license';
}

/** Các hạn nộp của một năm dương lịch (để hiện ở Tổng quan và nhắc trước). */
export function taxCalendar(book: Pick<Book, 'company'>, year: number): Deadline[] {
  const h = book.company.holidays || [];
  const out: Deadline[] = [];
  // Quý 4 năm trước có hạn vào năm nay
  for (const [yy, q] of [[year - 1, 4], [year, 1], [year, 2], [year, 3]] as const) {
    const { y, m } = firstMonthAfterQuarter(yy, q);
    out.push({ date: vatDeadline(yy, q, h), nominal: ymd(y, m, daysInMonth(y, m)), title: 'Nộp tờ khai thuế GTGT (01/GTGT)', period: `Q${q}/${yy}`, kind: 'vat' });
    out.push({ date: citProvisionalDeadline(yy, q, h), nominal: ymd(y, m, Math.min(30, daysInMonth(y, m))), title: 'Tạm nộp thuế TNDN', period: `Q${q}/${yy}`, kind: 'cit_q' });
  }
  const fs = book.company.fiscalStartMonth || 1;
  out.push({ date: annualDeadline(year - 1, fs, h), nominal: annualDeadline(year - 1, fs, []), title: 'Nộp BCTC năm và quyết toán thuế TNDN (03/TNDN)', period: String(year - 1), kind: 'annual' });
  const lic = ymd(year, 1, 30);
  out.push({ date: nextWorkingDay(lic, h), nominal: lic, title: 'Nộp lệ phí môn bài', period: String(year), kind: 'license' });
  return out.filter((d) => d.date.startsWith(String(year))).sort((a, b) => a.date.localeCompare(b.date));
}

/** Hạn sắp tới trong `days` ngày kể từ hôm nay. */
export function upcomingDeadlines(book: Pick<Book, 'company'>, today: string, days = 45): Deadline[] {
  const y = Number(today.slice(0, 4));
  const until = addDays(today, days);
  return [...taxCalendar(book, y), ...taxCalendar(book, y + 1)].filter((d) => d.date >= today && d.date <= until);
}

/** Bảng kê hoá đơn mua vào / bán ra của quý (đối chiếu tờ khai). */
export function invoiceListing(rows: VatListRow[]): { stt: number; label: string; date: string; party: string; taxCode: string; rate: string; net: number; vat: number }[] {
  return rows.map((r, i) => ({
    stt: i + 1,
    label: invoiceLabel(r.invoice),
    date: formatYmd(r.invoice.date),
    party: r.invoice.partyName,
    taxCode: r.invoice.partyTaxCode,
    rate: /^\d+$/.test(r.rate) ? `${r.rate}%` : r.rate,
    net: r.net,
    vat: r.vat,
  }));
}

