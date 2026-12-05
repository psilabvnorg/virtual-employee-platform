// Thuế TNDN: lợi nhuận kế toán ± chênh lệch (chi phí không được trừ) − lỗ được chuyển → thu nhập tính thuế × thuế suất.
// Làm tròn một lần: thuế = round(thu nhập tính thuế × thuế suất).
import type { JournalIndex } from './journal.ts';

export interface LossLot {
  /** Năm phát sinh lỗ */
  year: number;
  remaining: number;
}

export interface CitResult {
  from: string;
  to: string;
  /** Tổng lợi nhuận kế toán trước thuế */
  profitBeforeTax: number;
  /** Chi phí không được trừ (điều chỉnh tăng) */
  nonDeductible: number;
  /** Thu nhập sau điều chỉnh (trước chuyển lỗ) */
  adjustedIncome: number;
  /** Lỗ các năm trước được chuyển vào kỳ này */
  lossUsed: number;
  /** Thu nhập tính thuế */
  taxable: number;
  rate: number;
  tax: number;
  /** Lỗ phát sinh trong kỳ (để chuyển sang các năm sau) */
  lossCreated: number;
}

const REVENUE = ['511', '515', '711'];
const EXPENSE = ['632', '635', '642', '811'];

/** Lợi nhuận kế toán trước thuế trong [from, to] (không tính bút toán kết chuyển và chi phí thuế TNDN). */
export function profitBeforeTax(index: JournalIndex, from: string, to: string): number {
  const rev = index.movement(REVENUE, from, to);
  const exp = index.movement(EXPENSE, from, to);
  return rev.credit - rev.debit - (exp.debit - exp.credit);
}

/** Tổng phần chi phí không được trừ (dòng có nd) trong [from, to]. */
export function nonDeductibleTotal(index: JournalIndex, from: string, to: string): number {
  let s = 0;
  for (const e of index.entries) {
    if (e.date < from || e.date > to || e.tags?.includes('ket_chuyen')) continue;
    for (const l of e.lines) if (l.nd && /^[68]/.test(l.account) && !l.account.startsWith('821')) s += l.nd;
  }
  return s;
}

/**
 * Tính thuế TNDN cho kỳ [from, to]. `losses` là các khoản lỗ còn được chuyển (đã lọc theo thời hạn 5 năm);
 * hàm KHÔNG sửa `losses` — dùng applyLosses để trừ khi chốt năm.
 */
export function computeCit(index: JournalIndex, from: string, to: string, rate: number, losses: readonly LossLot[] = []): CitResult {
  const pbt = profitBeforeTax(index, from, to);
  const nd = nonDeductibleTotal(index, from, to);
  const adjusted = pbt + nd;
  let lossUsed = 0;
  if (adjusted > 0) {
    const available = losses.reduce((s, l) => s + Math.max(0, l.remaining), 0);
    lossUsed = Math.min(adjusted, available);
  }
  const taxable = Math.max(0, adjusted - lossUsed);
  return {
    from,
    to,
    profitBeforeTax: pbt,
    nonDeductible: nd,
    adjustedIncome: adjusted,
    lossUsed,
    taxable,
    rate,
    tax: Math.round(taxable * rate),
    lossCreated: adjusted < 0 ? -adjusted : 0,
  };
}

/** Lỗ còn được chuyển vào năm `year` (lỗ của tối đa `years` năm liền trước). */
export function eligibleLosses(lots: readonly LossLot[], year: number, years = 5): LossLot[] {
  return lots.filter((l) => l.year < year && l.year >= year - years && l.remaining > 0).sort((a, b) => a.year - b.year);
}

/** Trừ lỗ theo thứ tự năm cũ trước (sửa trực tiếp các lô). */
export function applyLosses(lots: LossLot[], amount: number): void {
  let left = amount;
  for (const l of lots.sort((a, b) => a.year - b.year)) {
    if (left <= 0) break;
    const use = Math.min(l.remaining, left);
    l.remaining -= use;
    left -= use;
  }
}
