// Bảng khấu hao TSCĐ (đường thẳng, theo TT 45/2013) và bảng phân bổ chi phí trả trước.
//
// Quy tắc làm tròn (làm tròn MỘT lần, tại đây):
//   - Khấu hao tháng = round(nguyên giá / số tháng) (round = làm tròn tới đồng, .5 lên).
//   - Tháng đưa vào sử dụng giữa tháng: round(khấu hao tháng × số ngày còn lại kể cả ngày bắt đầu / số ngày của tháng).
//   - Tháng cuối nhận phần còn lại để tổng khấu hao = đúng nguyên giá (đưa vào giữa tháng thì có thêm tháng thứ n+1).
//   - Ghi giảm giữa tháng: tháng đó khấu hao round(khấu hao tháng × (ngày ghi giảm − 1) / số ngày của tháng), rồi dừng.
import { addMonths, dayOf, daysInMonth, monthDiff, monthEnd, monthOf, monthStart, yearOf } from './period.ts';
import { rulesFor } from './rules.ts';
import type { FixedAsset, Prepaid } from './types.ts';

export interface ScheduleRow {
  /** Ngày cuối tháng (ngày ghi bút toán) */
  date: string;
  amount: number;
  /** Luỹ kế sau tháng này (kể cả luỹ kế đầu kỳ) */
  accumulated: number;
  /** Giá trị còn lại sau tháng này */
  remaining: number;
  /** Phần không được trừ khi tính thuế TNDN */
  nd: number;
}

function evenSplit(total: number, months: number, firstFraction = 1): number[] {
  if (total <= 0 || months <= 0) return [];
  const m = Math.round(total / months);
  const first = firstFraction < 1 ? Math.round(m * firstFraction) : m;
  const count = firstFraction < 1 ? months + 1 : months;
  const out: number[] = [];
  let cum = 0;
  for (let i = 0; i < count; i++) {
    let amt = i === 0 ? first : m;
    if (i === count - 1 || cum + amt > total) amt = total - cum;
    out.push(amt);
    cum += amt;
    if (cum >= total) break;
  }
  return out;
}

/**
 * Bảng khấu hao từ tháng bắt đầu tính (tháng đưa vào sử dụng, hoặc tháng bắt đầu ghi sổ với tài sản có trước).
 * bookStart: ngày bắt đầu ghi sổ của công ty.
 */
export function depreciationSchedule(asset: FixedAsset, bookStart: string): ScheduleRow[] {
  const cost = asset.cost;
  if (!(cost > 0) || !(asset.months > 0) || !/^\d{8}$/.test(asset.inServiceDate)) return [];
  let startMonth: string;
  let amounts: number[];
  let accumulated = 0;
  if (asset.inServiceDate < bookStart || asset.acquisition === 'opening') {
    // Có trước khi dùng app: phân bổ phần còn lại đều cho số tháng còn lại, từ tháng bắt đầu ghi sổ.
    accumulated = Math.max(0, asset.accumulatedOpening || 0);
    startMonth = monthStart(asset.inServiceDate > bookStart ? asset.inServiceDate : bookStart);
    const elapsed = Math.max(0, monthDiff(asset.inServiceDate, startMonth));
    amounts = evenSplit(cost - accumulated, Math.max(1, asset.months - elapsed));
  } else {
    startMonth = monthStart(asset.inServiceDate);
    const y = yearOf(asset.inServiceDate);
    const m = monthOf(asset.inServiceDate);
    const dim = daysInMonth(y, m);
    const fraction = (dim - dayOf(asset.inServiceDate) + 1) / dim;
    amounts = evenSplit(cost, asset.months, fraction);
  }

  const cap = rulesFor(yearOf(startMonth)).carCostCap;
  const ndRatio = asset.passengerCar && cost > cap ? (cost - cap) / cost : 0;
  const end = asset.status !== 'active' && asset.disposalDate ? asset.disposalDate : '';
  const rows: ScheduleRow[] = [];
  for (let i = 0; i < amounts.length; i++) {
    const month = addMonths(startMonth, i);
    let amount = amounts[i];
    if (end) {
      if (month > end) break;
      if (monthStart(end) === month) {
        const dim = daysInMonth(yearOf(end), monthOf(end));
        amount = Math.min(amount, Math.round((amounts[i] * (dayOf(end) - 1)) / dim));
      }
    }
    accumulated += amount;
    rows.push({ date: monthEnd(month), amount, accumulated, remaining: cost - accumulated, nd: ndRatio ? Math.round(amount * ndRatio) : 0 });
    if (end && monthStart(end) === month) break;
  }
  return rows;
}

/** Khấu hao luỹ kế tới hết ngày d (kể cả luỹ kế đầu kỳ). */
export function accumulatedAt(asset: FixedAsset, bookStart: string, d: string): number {
  let acc = asset.inServiceDate < bookStart || asset.acquisition === 'opening' ? Math.max(0, asset.accumulatedOpening || 0) : 0;
  for (const r of depreciationSchedule(asset, bookStart)) if (r.date <= d) acc = r.accumulated;
  return acc;
}

/** Bảng phân bổ chi phí trả trước: chia đều theo tháng từ tháng bắt đầu, tháng cuối nhận phần lẻ. */
export function prepaidSchedule(p: Prepaid, bookStart: string): ScheduleRow[] {
  if (!(p.amount > 0) || !(p.months > 0) || !/^\d{8}$/.test(p.startDate)) return [];
  const before = p.startDate < bookStart;
  const startMonth = monthStart(before ? bookStart : p.startDate);
  const done = before ? Math.max(0, p.allocatedOpening || 0) : 0;
  const elapsed = before ? Math.max(0, monthDiff(p.startDate, bookStart)) : 0;
  const amounts = evenSplit(p.amount - done, Math.max(1, p.months - elapsed));
  let accumulated = done;
  return amounts.map((amount, i) => {
    accumulated += amount;
    return { date: monthEnd(addMonths(startMonth, i)), amount, accumulated, remaining: p.amount - accumulated, nd: p.citNonDeductible ? amount : 0 };
  });
}

/** Kiểm tra số năm khấu hao theo khung gợi ý (trả về thông báo, null nếu ổn). */
export function checkUsefulLife(group: string, months: number, ranges: Record<string, { min: number; max: number; label: string }>): string | null {
  const r = ranges[group];
  if (!r) return null;
  const years = months / 12;
  if (years < r.min || years > r.max) return `${r.label}: khung khấu hao ${r.min}–${r.max} năm (đang chọn ${+years.toFixed(1)} năm).`;
  return null;
}
