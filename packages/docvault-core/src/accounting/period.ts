// Ngày, tháng, quý, năm tài chính trên chuỗi "yyyymmdd" (không dùng múi giờ — mọi ngày là ngày lịch Việt Nam).

const pad = (n: number) => String(n).padStart(2, '0');

export function ymd(y: number, m: number, d: number): string {
  return `${y}${pad(m)}${pad(d)}`;
}

export const yearOf = (d: string) => Number(d.slice(0, 4));
export const monthOf = (d: string) => Number(d.slice(4, 6));
export const dayOf = (d: string) => Number(d.slice(6, 8));

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthStart(d: string): string {
  return `${d.slice(0, 6)}01`;
}

export function monthEnd(d: string): string {
  return ymd(yearOf(d), monthOf(d), daysInMonth(yearOf(d), monthOf(d)));
}

/** Cộng n tháng vào ngày đầu tháng của d (kết quả là ngày 01). */
export function addMonths(d: string, n: number): string {
  const idx = yearOf(d) * 12 + monthOf(d) - 1 + n;
  return ymd(Math.floor(idx / 12), (idx % 12) + 1, 1);
}

export function addDays(d: string, n: number): string {
  const t = new Date(Date.UTC(yearOf(d), monthOf(d) - 1, dayOf(d) + n));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function prevDay(d: string): string {
  return addDays(d, -1);
}

/** Số tháng từ tháng của a tới tháng của b (b − a). */
export function monthDiff(a: string, b: string): number {
  return yearOf(b) * 12 + monthOf(b) - (yearOf(a) * 12 + monthOf(a));
}

/** Thứ trong tuần: 0 = Chủ nhật … 6 = Thứ bảy. */
export function weekday(d: string): number {
  return new Date(Date.UTC(yearOf(d), monthOf(d) - 1, dayOf(d))).getUTCDay();
}

export interface Period {
  from: string;
  to: string;
  /** "T03/2026", "Q1/2026", "2026" */
  label: string;
  kind: 'month' | 'quarter' | 'year' | 'custom';
}

export function monthPeriod(y: number, m: number): Period {
  return { from: ymd(y, m, 1), to: ymd(y, m, daysInMonth(y, m)), label: `T${pad(m)}/${y}`, kind: 'month' };
}

/** Quý theo năm dương lịch (kê khai thuế GTGT luôn theo quý dương lịch). */
export function quarterPeriod(y: number, q: number): Period {
  const m1 = (q - 1) * 3 + 1;
  return { from: ymd(y, m1, 1), to: ymd(y, m1 + 2, daysInMonth(y, m1 + 2)), label: `Q${q}/${y}`, kind: 'quarter' };
}

export function quarterOfDate(d: string): { year: number; quarter: number } {
  return { year: yearOf(d), quarter: Math.ceil(monthOf(d) / 3) };
}

/** Năm tài chính chứa ngày d (fiscalStartMonth = 1 → năm dương lịch). Nhãn là năm kết thúc. */
export function fiscalYearOf(d: string, fiscalStartMonth = 1): Period {
  const y = yearOf(d);
  const startYear = monthOf(d) >= fiscalStartMonth ? y : y - 1;
  return fiscalYear(fiscalStartMonth === 1 ? startYear : startYear + 1, fiscalStartMonth);
}

/** Năm tài chính có nhãn `label` (năm kết thúc). */
export function fiscalYear(label: number, fiscalStartMonth = 1): Period {
  if (fiscalStartMonth === 1) return { from: ymd(label, 1, 1), to: ymd(label, 12, 31), label: String(label), kind: 'year' };
  const from = ymd(label - 1, fiscalStartMonth, 1);
  return { from, to: prevDay(addMonths(from, 12)), label: String(label), kind: 'year' };
}

/** Kỳ liền trước cùng độ dài. */
export function previousPeriod(p: Period): Period {
  if (p.kind === 'month') {
    const s = addMonths(p.from, -1);
    return monthPeriod(yearOf(s), monthOf(s));
  }
  if (p.kind === 'quarter') {
    const s = addMonths(p.from, -3);
    return quarterPeriod(yearOf(s), Math.ceil(monthOf(s) / 3));
  }
  if (p.kind === 'year') {
    const n = monthDiff(p.from, p.to) + 1;
    const from = addMonths(p.from, -n);
    return { from, to: prevDay(p.from), label: String(Number(p.label) - 1), kind: 'year' };
  }
  const days = Math.round((Date.UTC(yearOf(p.to), monthOf(p.to) - 1, dayOf(p.to)) - Date.UTC(yearOf(p.from), monthOf(p.from) - 1, dayOf(p.from))) / 86_400_000);
  const to = prevDay(p.from);
  return { from: addDays(to, -days), to, label: 'Kỳ trước', kind: 'custom' };
}

/** Các tháng (ngày 01) từ tháng của a tới tháng của b. */
export function monthsBetween(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = monthStart(a); d <= b; d = addMonths(d, 1)) out.push(d);
  return out;
}

export function formatYmd(d: string): string {
  return d && d.length === 8 ? `${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}` : '';
}

/** Ngày hôm nay theo giờ Việt Nam. */
export function todayVn(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}${get('month')}${get('day')}`;
}
