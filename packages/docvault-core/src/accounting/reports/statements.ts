// Báo cáo tài chính từ bút toán + mẫu biểu JSON: F01 (bảng cân đối TK), B01 (tình hình tài chính),
// B02 (kết quả kinh doanh), B03 (lưu chuyển tiền tệ), B09 (thuyết minh rút gọn); sổ cái, sổ công nợ.
import { type Regime, accountName, chartOf } from '../chart.ts';
import { type JournalIndex, splitKey } from '../journal.ts';
import { type Period, fiscalYearOf, formatYmd, prevDay, previousPeriod } from '../period.ts';
import { accumulatedAt } from '../schedule.ts';
import { shareholderRegister } from '../shareholders.ts';
import { type ReportTemplate, type TemplateSet, templateSetFor } from '../templates/index.ts';
import type { Book, JournalEntry } from '../types.ts';
import { cashFlowDirect } from './cashflow.ts';
import { evaluate, references } from './expr.ts';

// ---------- F01: bảng cân đối tài khoản ----------
export interface TrialRow {
  account: string;
  name: string;
  /** 1 = TK cấp 1 (3 số), 2 = chi tiết */
  level: number;
  openDr: number;
  openCr: number;
  movDr: number;
  movCr: number;
  closeDr: number;
  closeCr: number;
}

export interface TrialBalance {
  rows: TrialRow[];
  total: Omit<TrialRow, 'account' | 'name' | 'level'>;
  balanced: { open: boolean; movement: boolean; close: boolean };
}

/** Số dư hai bên theo chi tiết (đối tượng): dư Nợ cộng vào Nợ, dư Có cộng vào Có. */
function sides(bal: Map<string, number>, account: string): { dr: number; cr: number } {
  let dr = 0;
  let cr = 0;
  for (const [k, v] of bal) {
    if (splitKey(k).account !== account) continue;
    if (v > 0) dr += v;
    else cr -= v;
  }
  return { dr, cr };
}

export function trialBalance(index: JournalIndex, from: string, to: string, regime: Regime = 'tt133'): TrialRow[] {
  return trialBalanceFull(index, from, to, regime).rows;
}

export function trialBalanceFull(index: JournalIndex, from: string, to: string, regime: Regime = 'tt133'): TrialBalance {
  const open = index.balancesAt(prevDay(from));
  const close = index.balancesAt(to);
  // phát sinh theo đúng mã TK (không theo tiền tố), có cả bút toán kết chuyển
  const mov = new Map<string, { dr: number; cr: number }>();
  for (const e of index.entries) {
    if (e.date < from || e.date > to) continue;
    for (const l of e.lines) {
      const m = mov.get(l.account) ?? { dr: 0, cr: 0 };
      m.dr += l.debit;
      m.cr += l.credit;
      mov.set(l.account, m);
    }
  }
  const used = new Set(index.keys().map((k) => splitKey(k).account));
  const chart = chartOf(regime);
  const rows: TrialRow[] = [];
  const parents = new Map<string, TrialRow>();
  for (const acc of [...used].sort()) {
    const o = sides(open, acc);
    const c = sides(close, acc);
    const m = mov.get(acc) ?? { dr: 0, cr: 0 };
    if (!o.dr && !o.cr && !m.dr && !m.cr && !c.dr && !c.cr) continue;
    const row: TrialRow = { account: acc, name: accountName(acc, regime), level: 2, openDr: o.dr, openCr: o.cr, movDr: m.dr, movCr: m.cr, closeDr: c.dr, closeCr: c.cr };
    const p3 = acc.slice(0, 3);
    let parent = parents.get(p3);
    if (!parent) {
      parent = { account: p3, name: chart.find((x) => x.code === p3)?.name ?? accountName(p3, regime), level: 1, openDr: 0, openCr: 0, movDr: 0, movCr: 0, closeDr: 0, closeCr: 0 };
      parents.set(p3, parent);
    }
    for (const k of ['openDr', 'openCr', 'movDr', 'movCr', 'closeDr', 'closeCr'] as const) parent[k] += row[k];
    rows.push(row);
  }
  const out: TrialRow[] = [];
  for (const p of [...parents.values()].sort((a, b) => a.account.localeCompare(b.account))) {
    out.push(p);
    // TK cấp 1 dùng trực tiếp (vd. 131) đã nằm ở dòng cấp 1, không lặp lại
    out.push(...rows.filter((r) => r.account.startsWith(p.account) && r.account !== p.account));
  }
  const total = { openDr: 0, openCr: 0, movDr: 0, movCr: 0, closeDr: 0, closeCr: 0 };
  for (const p of parents.values()) for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += p[k];
  return {
    rows: out,
    total,
    balanced: { open: total.openDr === total.openCr, movement: total.movDr === total.movCr, close: total.closeDr === total.closeCr },
  };
}

// ---------- áp mẫu ----------
export interface ReportRow {
  code: string;
  label: string;
  values: number[];
  heading?: boolean;
  bold?: boolean;
  italic?: boolean;
  total?: boolean;
  hidden?: boolean;
  /** TK (tiền tố, có thể kèm #tag) để bấm xuống bút toán */
  accounts: string[];
  /** Mã dòng tiền (B03) để bấm xuống bút toán */
  cashFlow: string[];
}

export interface ReportResult {
  id: string;
  title: string;
  subtitle?: string;
  kind: ReportTemplate['kind'];
  submit: boolean;
  submitNote?: string;
  columns: { id: string; label: string; from: string; to: string }[];
  rows: ReportRow[];
  checks: { label: string; left: number; right: number; ok: boolean; column: number }[];
}

export interface Vocab {
  vonGop: string;
  owner: string;
  ownerCap: string;
  share: string;
}

export function vocabFor(entity: 'tnhh' | 'cp'): Vocab {
  return entity === 'cp'
    ? { vonGop: 'Vốn góp của chủ sở hữu', owner: 'cổ đông', ownerCap: 'Cổ đông', share: 'cổ phần' }
    : { vonGop: 'Vốn đầu tư của chủ sở hữu', owner: 'thành viên', ownerCap: 'Thành viên', share: 'phần vốn góp' };
}

export const fillVocab = (s: string, vars: Record<string, string>) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');

/** Toàn bộ TK liên quan tới một chỉ tiêu (kể cả qua các chỉ tiêu nó cộng lại). */
function collectRefs(t: ReportTemplate, code: string, seen = new Set<string>()): { accounts: string[]; cashFlow: string[] } {
  if (seen.has(code)) return { accounts: [], cashFlow: [] };
  seen.add(code);
  const row = t.rows.find((r) => r.code === code);
  if (!row?.expr) return { accounts: [], cashFlow: [] };
  const r = references(row.expr);
  const acc = [...r.accounts];
  const cf = [...r.cashFlow];
  for (const ref of r.refs) {
    const sub = collectRefs(t, ref, seen);
    acc.push(...sub.accounts);
    cf.push(...sub.cashFlow);
  }
  return { accounts: [...new Set(acc)], cashFlow: [...new Set(cf)] };
}

export function applyTemplate(t: ReportTemplate, index: JournalIndex, columns: { id: string; label: string; from: string; to: string }[], vars: Record<string, string> = {}): ReportResult {
  const values = columns.map((col) => {
    const cashFlow = t.kind === 'cashflow' ? cashFlowDirect(index, col.from, col.to).byCode : undefined;
    const memo = new Map<string, number>();
    const stack = new Set<string>();
    const ref = (code: string): number => {
      if (memo.has(code)) return memo.get(code)!;
      const row = t.rows.find((r) => r.code === code);
      if (!row?.expr) throw new Error(`${t.id}: chỉ tiêu [${code}] không có.`);
      if (stack.has(code)) throw new Error(`${t.id}: công thức vòng tròn ở [${code}].`);
      stack.add(code);
      const v = evaluate(row.expr, { index, from: col.from, to: col.to, virtualClose: !!t.virtualClose, cashFlow, ref });
      stack.delete(code);
      memo.set(code, v);
      return v;
    };
    return ref;
  });
  const rows: ReportRow[] = t.rows.map((r) => {
    const refs = r.code ? collectRefs(t, r.code) : { accounts: [], cashFlow: [] };
    return {
      code: r.code ?? '',
      label: fillVocab(r.label, vars),
      values: r.expr && r.code ? values.map((f) => f(r.code!)) : [],
      heading: r.heading,
      bold: r.bold,
      italic: r.italic,
      total: r.total,
      hidden: r.hidden,
      accounts: refs.accounts,
      cashFlow: refs.cashFlow,
    };
  });
  const checks = t.checks.flatMap((c) =>
    columns.map((_, i) => {
      const left = values[i](c.left);
      const right = values[i](c.right);
      return { label: c.label, left, right, ok: left === right, column: i };
    }),
  );
  return {
    id: t.id,
    title: t.title,
    subtitle: t.subtitle,
    kind: t.kind,
    submit: t.submit !== false,
    submitNote: t.submitNote,
    columns,
    rows,
    checks,
  };
}

// ---------- bộ báo cáo của một kỳ ----------
export interface FinancialStatements {
  period: Period;
  set: TemplateSet;
  balance: ReportResult;
  income: ReportResult;
  cashflow: ReportResult;
  trial: TrialBalance & { template: ReportTemplate };
  notes: NotesResult;
}

export function reportVars(book: Book, period: Period): Record<string, string> {
  const c = book.company;
  const v = vocabFor(c.entity);
  const fy = fiscalYearOf(period.to, c.fiscalStartMonth || 1);
  return {
    ...v,
    tenCongTy: c.name,
    mst: c.taxCode,
    loaiHinh: c.entity === 'cp' ? 'công ty cổ phần' : c.singleMember ? 'công ty TNHH một thành viên' : 'công ty TNHH hai thành viên trở lên',
    linhVuc: [c.service ? 'dịch vụ' : '', c.trade ? 'thương mại (mua bán hàng hoá)' : ''].filter(Boolean).join(', ') || 'dịch vụ',
    vonDieuLe: c.charterCapital.toLocaleString('vi-VN'),
    namTuNgay: formatYmd(fy.from),
    namDenNgay: formatYmd(fy.to),
    soCoDong: c.entity === 'cp' ? 'Sổ cổ đông' : 'Sổ thành viên',
  };
}

export function financialStatements(book: Book, index: JournalIndex, period: Period, opts: { compare?: Period } = {}): FinancialStatements {
  const set = templateSetFor(book.company);
  const vars = reportVars(book, period);
  const fy = fiscalYearOf(period.to, book.company.fiscalStartMonth || 1);
  const prev = opts.compare ?? previousPeriod(period);
  const beginTo = prevDay(fy.from < book.company.startDate ? book.company.startDate : fy.from);
  const balance = applyTemplate(set.reports.balance, index, [
    { id: 'end', label: `Số cuối kỳ (${formatYmd(period.to)})`, from: period.from, to: period.to },
    { id: 'begin', label: `Số đầu năm (${formatYmd(fy.from)})`, from: fy.from, to: beginTo },
  ], vars);
  const flowCols = [
    { id: 'current', label: `${period.label}`, from: period.from, to: period.to },
    { id: 'previous', label: `${prev.label}`, from: prev.from, to: prev.to },
  ];
  const income = applyTemplate(set.reports.income, index, flowCols, vars);
  const cashflow = applyTemplate(set.reports.cashflow, index, flowCols, vars);
  const trial = { ...trialBalanceFull(index, period.from, period.to, set.regime), template: set.reports.trial };
  return { period, set, balance, income, cashflow, trial, notes: notesData(book, index, period, set.reports.notes, vars) };
}

// ---------- B09: thuyết minh rút gọn ----------
export interface NotesResult {
  id: string;
  title: string;
  sections: { title: string; text?: string; table?: { head: string[]; rows: (string | number)[][] } }[];
}

export function notesData(book: Book, index: JournalIndex, period: Period, t: ReportTemplate, vars: Record<string, string>): NotesResult {
  const start = book.company.startDate || '19000101';
  const begin = prevDay(period.from);
  const tables: Record<string, { head: string[]; rows: (string | number)[][] }> = {
    fixed_assets: {
      head: ['Tài sản', 'Nguyên giá đầu kỳ', 'Tăng', 'Giảm', 'Nguyên giá cuối kỳ', 'Hao mòn luỹ kế cuối kỳ', 'Giá trị còn lại cuối kỳ'],
      rows: book.assets.map((a) => {
        const has = (d: string) => a.inServiceDate <= d && !(a.status !== 'active' && a.disposalDate && a.disposalDate <= d);
        const costOpen = has(begin) ? a.cost : 0;
        const costClose = has(period.to) ? a.cost : 0;
        const inc = !has(begin) && a.inServiceDate >= period.from && a.inServiceDate <= period.to ? a.cost : 0;
        const dec = costOpen + inc - costClose;
        const acc = costClose ? accumulatedAt(a, start, period.to) : 0;
        return [a.name, costOpen, inc, dec, costClose, acc, costClose - acc];
      }),
    },
    equity: (() => {
      const reg = shareholderRegister(book, period.to);
      return {
        head: [vars.ownerCap ?? 'Chủ sở hữu', 'Vốn cam kết', 'Đã góp', 'Còn phải góp', 'Tỉ lệ theo vốn thực góp (%)'],
        rows: [
          ...reg.rows.map((r) => [r.name, r.committed, r.paid, r.remaining, +(r.pctPaid * 100).toFixed(2)]),
          ['Số dư TK 4111 trên sổ', '', -index.balance(['4111'], period.to), '', ''],
        ],
      };
    })(),
  };
  return {
    id: t.id,
    title: t.title,
    sections: (t.sections ?? []).map((s) => ({ title: fillVocab(s.title, vars), text: s.text ? fillVocab(s.text, vars) : undefined, table: s.table ? tables[s.table] : undefined })),
  };
}

// ---------- sổ chi tiết ----------
export interface LedgerLine {
  entry: JournalEntry;
  account: string;
  party: string;
  debit: number;
  credit: number;
  counter: string;
  balance: number;
}

/** Sổ cái / sổ chi tiết một TK (tiền tố), tuỳ chọn theo đối tượng. */
export function accountLedger(index: JournalIndex, prefix: string, from: string, to: string, party?: string): { opening: number; lines: LedgerLine[]; closing: number } {
  let opening = 0;
  for (const [k, v] of index.balancesAt(prevDay(from))) {
    const s = splitKey(k);
    if (s.account.startsWith(prefix) && (party === undefined || s.party === party)) opening += v;
  }
  let bal = opening;
  const lines: LedgerLine[] = [];
  for (const e of index.entries) {
    if (e.date < from || e.date > to) continue;
    for (const l of e.lines) {
      if (!l.account.startsWith(prefix) || (party !== undefined && (l.party ?? '') !== party)) continue;
      bal += l.debit - l.credit;
      const counter = [...new Set(e.lines.filter((x) => (l.debit ? x.credit : x.debit) && !x.account.startsWith(prefix)).map((x) => x.account))].join(', ');
      lines.push({ entry: e, account: l.account, party: l.party ?? '', debit: l.debit, credit: l.credit, counter, balance: bal });
    }
  }
  return { opening, lines, closing: bal };
}

/** Công nợ theo đối tượng của 131 / 331 tại ngày `to`. */
export function partyBalances(index: JournalIndex, prefix: string, to: string): { party: string; balance: number }[] {
  const m = new Map<string, number>();
  for (const [k, v] of index.balancesAt(to)) {
    const s = splitKey(k);
    if (!s.account.startsWith(prefix) || !v) continue;
    m.set(s.party, (m.get(s.party) ?? 0) + v);
  }
  return [...m].filter(([, v]) => v).map(([party, balance]) => ({ party, balance })).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
}

/** Bút toán tạo nên một chỉ tiêu (bấm từ báo cáo). */
export function drillDown(index: JournalIndex, row: Pick<ReportRow, 'accounts' | 'cashFlow'>, from: string, to: string, kind: ReportResult['kind']): JournalEntry[] {
  if (row.cashFlow.length) {
    const cf = cashFlowDirect(index, from, to);
    return row.cashFlow.flatMap((c) => cf.entries.get(c) ?? []);
  }
  const prefixes = row.accounts.map((a) => a.split('#')[0]);
  const tag = row.accounts.find((a) => a.includes('#'))?.split('#')[1];
  // bảng cân đối: mọi bút toán tới cuối kỳ; báo cáo phát sinh: trong kỳ, bỏ kết chuyển
  return kind === 'balance'
    ? index.entriesFor(prefixes, '00000000', to)
    : index.entriesFor(prefixes, from, to, { tag, excludeTag: 'ket_chuyen' });
}
