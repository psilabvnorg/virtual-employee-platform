// Bút toán: kiểm tra bất biến (cân, số nguyên) và tính số dư / phát sinh theo tài khoản, đối tượng.
import { isResultAccount } from './chart.ts';
import type { JournalEntry, JournalLine, OpeningBalance } from './types.ts';

export type AccountingErrorCode = 'unbalanced' | 'invalid' | 'structure' | 'locked' | 'not_found' | 'duplicate';

export class AccountingError extends Error {
  code: AccountingErrorCode;
  constructor(code: AccountingErrorCode, message: string) {
    super(message);
    this.name = 'AccountingError';
    this.code = code;
  }
}

export const dr = (account: string, amount: number, party?: string, nd?: number): JournalLine => {
  const l: JournalLine = { account, debit: amount, credit: 0 };
  if (party) l.party = party;
  if (nd) l.nd = nd;
  return l;
};
export const cr = (account: string, amount: number, party?: string): JournalLine => {
  const l: JournalLine = { account, debit: 0, credit: amount };
  if (party) l.party = party;
  return l;
};

/** Lỗi của một bút toán (null = hợp lệ): cân Nợ = Có, số nguyên không âm, mỗi dòng chỉ một bên. */
export function entryProblem(e: Pick<JournalEntry, 'lines' | 'date'>): string | null {
  if (!/^\d{8}$/.test(e.date)) return 'Ngày bút toán không hợp lệ.';
  if (!e.lines.length) return 'Bút toán không có dòng nào.';
  let d = 0;
  let c = 0;
  for (const l of e.lines) {
    if (!/^\d{3,6}$/.test(l.account)) return `Tài khoản "${l.account}" không hợp lệ.`;
    for (const v of [l.debit, l.credit]) if (!Number.isSafeInteger(v) || v < 0) return 'Số tiền phải là số nguyên VND không âm.';
    if (l.debit && l.credit) return 'Một dòng chỉ ghi Nợ hoặc Có.';
    d += l.debit;
    c += l.credit;
  }
  if (d !== c) return `Bút toán không cân: Nợ ${d} ≠ Có ${c}.`;
  return null;
}

export function assertBalanced(e: JournalEntry): JournalEntry {
  const p = entryProblem(e);
  if (p) throw new AccountingError(p.includes('không cân') ? 'unbalanced' : 'invalid', `${e.docNo || e.id}: ${p}`);
  return e;
}

/** Bỏ dòng 0 đồng, gộp dòng trùng (cùng TK, đối tượng, bên). */
export function compactLines(lines: JournalLine[]): JournalLine[] {
  const out: JournalLine[] = [];
  for (const l of lines) {
    if (!l.debit && !l.credit) continue;
    const same = out.find((x) => x.account === l.account && (x.party ?? '') === (l.party ?? '') && !!x.debit === !!l.debit);
    if (same) {
      same.debit += l.debit;
      same.credit += l.credit;
      if (l.nd) same.nd = (same.nd ?? 0) + l.nd;
    } else out.push({ ...l });
  }
  return out;
}

const key = (account: string, party?: string) => `${account}|${party ?? ''}`;
export const splitKey = (k: string) => {
  const i = k.indexOf('|');
  return { account: k.slice(0, i), party: k.slice(i + 1) };
};

const matches = (account: string, prefixes: readonly string[]) => prefixes.some((p) => account.startsWith(p));

/** "511#lai_vay" → tiền tố 511, chỉ tính bút toán có tag lai_vay. */
export function parseAccountArg(arg: string): { prefix: string; tag?: string } {
  const [prefix, tag] = arg.split('#');
  return tag ? { prefix, tag } : { prefix };
}

/**
 * Chỉ mục bút toán để tính số dư / phát sinh nhanh. Số dư đầu kỳ (OpeningBalance) coi như phát sinh trước mọi ngày.
 * Số dư "net" = Nợ − Có (dương = dư Nợ).
 */
export class JournalIndex {
  readonly entries: JournalEntry[];
  readonly opening: OpeningBalance[];
  private cache = new Map<string, Map<string, number>>();

  constructor(entries: JournalEntry[], opening: OpeningBalance[] = []) {
    this.entries = [...entries].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    this.opening = opening;
  }

  /**
   * Số dư chi tiết (TK|đối tượng → net) tới hết ngày asOf. asOf rỗng/"0" = chỉ số dư đầu kỳ.
   * virtualClose: dồn số dư các TK loại 5–9 vào 4212 (bảng cân đối giữa năm, khi chưa kết chuyển).
   */
  balancesAt(asOf: string, virtualClose = false): Map<string, number> {
    const ck = `${asOf}|${virtualClose}`;
    const hit = this.cache.get(ck);
    if (hit) return hit;
    const m = new Map<string, number>();
    const add = (account: string, party: string | undefined, v: number) => {
      if (!v) return;
      const k = virtualClose && isResultAccount(account) ? key('4212') : key(account, party);
      m.set(k, (m.get(k) ?? 0) + v);
    };
    for (const o of this.opening) add(o.account, o.party, o.debit - o.credit);
    for (const e of this.entries) {
      if (e.date > asOf) break;
      for (const l of e.lines) add(l.account, l.party, l.debit - l.credit);
    }
    this.cache.set(ck, m);
    return m;
  }

  /** Số dư net (Nợ − Có) của các tiền tố TK. */
  balance(prefixes: readonly string[], asOf: string, virtualClose = false): number {
    let s = 0;
    for (const [k, v] of this.balancesAt(asOf, virtualClose)) if (matches(splitKey(k).account, prefixes)) s += v;
    return s;
  }

  /** Tổng các số dư chi tiết dư Nợ (side=debit) hoặc dư Có (side=credit, trả về số dương). */
  detailSide(prefixes: readonly string[], asOf: string, side: 'debit' | 'credit', virtualClose = false): number {
    let s = 0;
    for (const [k, v] of this.balancesAt(asOf, virtualClose)) {
      if (!matches(splitKey(k).account, prefixes)) continue;
      if (side === 'debit' && v > 0) s += v;
      if (side === 'credit' && v < 0) s -= v;
    }
    return s;
  }

  /** Phát sinh Nợ / Có trong [from, to]. excludeTag: bỏ bút toán có tag (mặc định bỏ kết chuyển). */
  movement(prefixes: readonly string[], from: string, to: string, opts: { tag?: string; excludeTag?: string | null } = {}): { debit: number; credit: number } {
    const exclude = opts.excludeTag === undefined ? 'ket_chuyen' : opts.excludeTag;
    let debit = 0;
    let credit = 0;
    for (const e of this.entries) {
      if (e.date < from) continue;
      if (e.date > to) break;
      if (exclude && e.tags?.includes(exclude)) continue;
      if (opts.tag && !e.tags?.includes(opts.tag)) continue;
      for (const l of e.lines) {
        if (!matches(l.account, prefixes)) continue;
        debit += l.debit;
        credit += l.credit;
      }
    }
    return { debit, credit };
  }

  /** Bút toán có dòng thuộc các tiền tố, trong [from, to] — để bấm từ chỉ tiêu xuống bút toán. */
  entriesFor(prefixes: readonly string[], from: string, to: string, opts: { tag?: string; excludeTag?: string | null } = {}): JournalEntry[] {
    const exclude = opts.excludeTag === undefined ? null : opts.excludeTag;
    return this.entries.filter(
      (e) =>
        e.date >= from &&
        e.date <= to &&
        !(exclude && e.tags?.includes(exclude)) &&
        !(opts.tag && !e.tags?.includes(opts.tag)) &&
        e.lines.some((l) => matches(l.account, prefixes)),
    );
  }

  /** Tất cả cặp TK|đối tượng từng xuất hiện. */
  keys(): string[] {
    const s = new Set<string>();
    for (const o of this.opening) s.add(key(o.account, o.party));
    for (const e of this.entries) for (const l of e.lines) s.add(key(l.account, l.party));
    return [...s];
  }
}

export { key as balanceKey };
