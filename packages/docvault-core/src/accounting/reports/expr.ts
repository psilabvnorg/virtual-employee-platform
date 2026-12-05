// Bộ tính công thức chỉ tiêu trong mẫu biểu JSON.
//
//   NO(111,112)      số dư Nợ − Có cuối kỳ của các TK (theo tiền tố)        CO(...) = −NO(...)
//   NOCT(131)        tổng số dư chi tiết (theo đối tượng / TK lá) đang dư Nợ   COCT(...) dư Có
//   NODK / CODK      như NO / CO nhưng tại đầu kỳ (trước ngày `from`)
//   PSN / PSC        tổng phát sinh Nợ / Có trong kỳ (bỏ bút toán kết chuyển)
//   RN / RC          phát sinh thuần Nợ − Có / Có − Nợ trong kỳ
//   CF(01)           dòng tiền mã 01 trong kỳ (B03)
//   [110]            giá trị chỉ tiêu mã 110 của cùng báo cáo
//   511#lai_vay      chỉ tính bút toán có tag lai_vay
// Toán tử: + − và ngoặc, số nguyên.
import type { JournalIndex } from '../journal.ts';
import { parseAccountArg } from '../journal.ts';
import { prevDay } from '../period.ts';

export interface ExprContext {
  index: JournalIndex;
  from: string;
  to: string;
  virtualClose: boolean;
  cashFlow?: Map<string, number>;
  ref: (code: string) => number;
}

type Tok = { t: 'fn'; name: string; args: string[] } | { t: 'ref'; code: string } | { t: 'num'; v: number } | { t: 'op'; v: string };

const FNS = new Set(['NO', 'CO', 'NOCT', 'COCT', 'NODK', 'CODK', 'PSN', 'PSC', 'RN', 'RC', 'CF']);

export function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const s = src.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^\s+/.exec(s))) i += m[0].length;
    else if ((m = /^([A-Z]+)\(([^)]*)\)/.exec(s))) {
      if (!FNS.has(m[1])) throw new Error(`Hàm "${m[1]}" không có trong mẫu biểu.`);
      out.push({ t: 'fn', name: m[1], args: m[2].split(',').map((x) => x.trim()).filter(Boolean) });
      i += m[0].length;
    } else if ((m = /^\[([\w]+)\]/.exec(s))) {
      out.push({ t: 'ref', code: m[1] });
      i += m[0].length;
    } else if ((m = /^\d+/.exec(s))) {
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
    } else if ('+-()'.includes(s[0])) {
      out.push({ t: 'op', v: s[0] });
      i++;
    } else throw new Error(`Công thức không đọc được tại "${s.slice(0, 12)}".`);
  }
  return out;
}

function callFn(name: string, args: string[], ctx: ExprContext): number {
  const { index } = ctx;
  if (name === 'CF') return args.reduce((s, code) => s + (ctx.cashFlow?.get(code) ?? 0), 0);
  const parsed = args.map(parseAccountArg);
  const prefixes = parsed.map((p) => p.prefix);
  const begin = prevDay(ctx.from);
  switch (name) {
    case 'NO':
      return index.balance(prefixes, ctx.to, ctx.virtualClose);
    case 'CO':
      return -index.balance(prefixes, ctx.to, ctx.virtualClose);
    case 'NODK':
      return index.balance(prefixes, begin, ctx.virtualClose);
    case 'CODK':
      return -index.balance(prefixes, begin, ctx.virtualClose);
    case 'NOCT':
      return index.detailSide(prefixes, ctx.to, 'debit', ctx.virtualClose);
    case 'COCT':
      return index.detailSide(prefixes, ctx.to, 'credit', ctx.virtualClose);
  }
  // phát sinh: mỗi tham số có thể có tag riêng
  let debit = 0;
  let credit = 0;
  for (const p of parsed) {
    const m = index.movement([p.prefix], ctx.from, ctx.to, { tag: p.tag });
    debit += m.debit;
    credit += m.credit;
  }
  switch (name) {
    case 'PSN':
      return debit;
    case 'PSC':
      return credit;
    case 'RN':
      return debit - credit;
    case 'RC':
      return credit - debit;
  }
  throw new Error(`Hàm "${name}" không hỗ trợ.`);
}

export function evaluate(src: string, ctx: ExprContext): number {
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos];
  function expr(): number {
    let v = term();
    for (;;) {
      const t = peek();
      if (t?.t === 'op' && (t.v === '+' || t.v === '-')) {
        pos++;
        const r = term();
        v = t.v === '+' ? v + r : v - r;
      } else return v;
    }
  }
  function term(): number {
    const t = toks[pos++];
    if (!t) throw new Error('Công thức thiếu toán hạng.');
    if (t.t === 'op' && t.v === '-') return -term();
    if (t.t === 'op' && t.v === '(') {
      const v = expr();
      if (toks[pos++]?.t !== 'op') throw new Error('Thiếu dấu ")".');
      return v;
    }
    if (t.t === 'num') return t.v;
    if (t.t === 'ref') return ctx.ref(t.code);
    if (t.t === 'fn') return callFn(t.name, t.args, ctx);
    throw new Error('Công thức sai cú pháp.');
  }
  const v = expr();
  if (pos !== toks.length) throw new Error(`Công thức thừa ký tự: ${src}`);
  return v;
}

/** Các TK (tiền tố, có thể kèm #tag) mà công thức dùng trực tiếp, và các mã chỉ tiêu tham chiếu. */
export function references(src: string): { accounts: string[]; refs: string[]; cashFlow: string[] } {
  const accounts: string[] = [];
  const refs: string[] = [];
  const cashFlow: string[] = [];
  for (const t of tokenize(src)) {
    if (t.t === 'fn') (t.name === 'CF' ? cashFlow : accounts).push(...t.args);
    if (t.t === 'ref') refs.push(t.code);
  }
  return { accounts, refs, cashFlow };
}
