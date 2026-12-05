// Lưu chuyển tiền tệ theo phương pháp trực tiếp: mỗi bút toán có TK 111/112 được gắn một mã dòng tiền.
// Mã đặt sẵn lúc định khoản (posting.ts: thanh toán hoá đơn, góp vốn, thu chi khác…); bút toán tay thì đoán theo
// TK đối ứng lớn nhất. Chuyển tiền giữa các TK tiền không phải dòng tiền (lưu chuyển thuần = 0).
import { isCashAccount } from '../chart.ts';
import type { JournalIndex } from '../journal.ts';
import type { JournalEntry } from '../types.ts';

/** Mã dòng tiền theo TK đối ứng (khi bút toán không có sẵn mã). */
export function classifyCashFlow(counter: string, inflow: boolean): string {
  const s = (p: string) => counter.startsWith(p);
  if (s('511') || s('131') || s('3331')) return inflow ? '01' : '02';
  if (s('331') || s('15') || s('133') || s('6421') || s('6422') || s('642') || s('632')) return inflow ? '06' : '02';
  if (s('334')) return inflow ? '06' : '03';
  if (s('635')) return inflow ? '06' : '04';
  if (s('3334')) return inflow ? '06' : '05';
  if (s('21') || s('241') || s('242')) return inflow ? '22' : '21';
  if (s('711')) return inflow ? '22' : '07';
  if (s('515')) return '25';
  if (s('228') || s('128') || s('1288')) return inflow ? '24' : '23';
  if (s('411')) return inflow ? '31' : '32';
  if (s('341')) return inflow ? '33' : '34';
  if (s('421')) return '35';
  return inflow ? '06' : '07';
}

export interface CashFlowResult {
  /** mã → số tiền (thu dương, chi âm) */
  byCode: Map<string, number>;
  /** mã → bút toán tạo nên */
  entries: Map<string, JournalEntry[]>;
}

export function cashFlowOf(e: JournalEntry): { code: string; amount: number } | null {
  let net = 0;
  for (const l of e.lines) if (isCashAccount(l.account)) net += l.debit - l.credit;
  if (!net) return null;
  if (e.cf && e.cf !== 'noi_bo') return { code: e.cf, amount: net };
  const counter = e.lines.filter((l) => !isCashAccount(l.account)).sort((a, b) => b.debit + b.credit - (a.debit + a.credit))[0];
  return { code: counter ? classifyCashFlow(counter.account, net > 0) : '06', amount: net };
}

export function cashFlowDirect(index: JournalIndex, from: string, to: string): CashFlowResult {
  const byCode = new Map<string, number>();
  const entries = new Map<string, JournalEntry[]>();
  for (const e of index.entries) {
    if (e.date < from || e.date > to) continue;
    const f = cashFlowOf(e);
    if (!f) continue;
    byCode.set(f.code, (byCode.get(f.code) ?? 0) + f.amount);
    const list = entries.get(f.code) ?? [];
    list.push(e);
    entries.set(f.code, list);
  }
  return { byCode, entries };
}
