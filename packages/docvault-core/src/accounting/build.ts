// Sinh toàn bộ bút toán của sổ từ các tab nghiệp vụ, rồi các bút toán cuối kỳ:
//   tháng: khấu hao, phân bổ trả trước, giá vốn (bình quân cuối tháng)
//   quý  : khấu trừ thuế GTGT (Nợ 33311 / Có 133, bằng số nhỏ hơn)
//   năm  : thuế TNDN (Nợ 821 / Có 3334), kết chuyển 5–8 → 911 → 4212; đầu năm sau chuyển 4212 → 4211.
// Bút toán kế toán sửa tay (auto = false) cùng ID với bút toán tự sinh thì thay thế bút toán tự sinh đó.
import { applyLosses, computeCit, type CitResult, eligibleLosses, type LossLot } from './cit.ts';
import { inventoryCosting, type StockIssue } from './inventory.ts';
import { JournalIndex, compactLines, cr, dr, entryProblem, splitKey } from './journal.ts';
import { addDays, fiscalYear, fiscalYearOf, monthEnd, monthStart, quarterOfDate, quarterPeriod, yearOf } from './period.ts';
import { TAB, invoiceLabel, postAssetCash, postAssetDisposal, postContribution, postOther, postPayment, postPurchase, postSale } from './posting.ts';
import { rulesFor } from './rules.ts';
import { accumulatedAt, depreciationSchedule, prepaidSchedule } from './schedule.ts';
import type { Book, Invoice, JournalEntry } from './types.ts';

export interface Issue {
  level: 'error' | 'warning';
  code: string;
  message: string;
  source?: { tab: string; id: string };
  date?: string;
}

export interface BuildResult {
  entries: JournalEntry[];
  issues: Issue[];
  /** Thuế TNDN đã ghi cho từng năm tài chính đã kết thúc (nhãn năm → kết quả) */
  cit: Record<string, CitResult>;
  index: JournalIndex;
  /** Ngày cuối cùng đã sinh bút toán cuối kỳ */
  through: string;
}

export function invoiceKey(inv: Pick<Invoice, 'direction' | 'partyTaxCode' | 'series' | 'number'> & { id?: string }, ownTaxCode = ''): string {
  // Hoá đơn nhập từ ảnh / PDF có thể chưa có số: không khoá theo số (mọi HĐ trống số sẽ "trùng" nhau) mà theo ID.
  // Trùng kiểu này được cảnh báo riêng (cùng ngày + tổng + đối tác) ở invoiceWarnings.
  if (!String(inv.number || '').trim() && inv.id) return [inv.direction, 'id', inv.id].join('|');
  const seller = inv.direction === 'in' ? inv.partyTaxCode : ownTaxCode;
  return [inv.direction, (seller || '').trim().toUpperCase(), (inv.series || '').trim().toUpperCase(), String(inv.number || '').replace(/^0+/, '')].join('|');
}

/** Kiểm tra số liệu một hoá đơn trước khi định khoản. */
export function invoiceProblem(inv: Invoice): string | null {
  if (!/^\d{8}$/.test(inv.date)) return 'ngày hoá đơn không hợp lệ';
  for (const v of [inv.net, inv.vat, inv.total]) if (!Number.isSafeInteger(v)) return 'số tiền phải là số nguyên VND';
  if (inv.net + inv.vat !== inv.total) return `tiền hàng ${inv.net} + thuế ${inv.vat} ≠ tổng ${inv.total}`;
  if (inv.total < 0) return 'tổng tiền âm (hoá đơn điều chỉnh giảm chưa hỗ trợ — nhập bút toán tay)';
  return null;
}

export function buildJournal(book: Book, opts: { through: string }): BuildResult {
  const c = book.company;
  const start = c.startDate || '19000101';
  const through = monthEnd(opts.through);
  const issues: Issue[] = [];
  const auto: JournalEntry[] = [];
  const push = (e: JournalEntry | null) => {
    if (!e) return;
    const p = entryProblem(e);
    if (p) issues.push({ level: 'error', code: 'unbalanced', message: `${e.docNo || e.id}: ${p}`, source: e.source, date: e.date });
    else auto.push(e);
  };

  // ---------- nghiệp vụ ----------
  const seen = new Map<string, Invoice>();
  const invoices = new Map<string, Invoice>();
  for (const inv of book.invoices) {
    if (inv.status !== 'ok') continue;
    const tab = inv.direction === 'in' ? TAB.purchases : TAB.sales;
    const k = invoiceKey(inv, c.taxCode);
    if (seen.has(k)) {
      issues.push({ level: 'error', code: 'duplicate_invoice', message: `Hoá đơn ${invoiceLabel(inv)} của ${inv.partyName || inv.partyTaxCode} bị nhập hai lần.`, source: { tab, id: inv.id } });
      continue;
    }
    seen.set(k, inv);
    const p = invoiceProblem(inv);
    if (p) {
      issues.push({ level: 'error', code: 'invalid_invoice', message: `Hoá đơn ${invoiceLabel(inv)}: ${p}.`, source: { tab, id: inv.id }, date: inv.date });
      continue;
    }
    invoices.set(inv.id, inv);
    push(inv.direction === 'in' ? postPurchase(inv, book) : postSale(inv));
  }
  for (const p of book.payments) {
    const inv = invoices.get(p.invoiceId);
    if (!inv) {
      issues.push({ level: 'error', code: 'orphan_payment', message: `Thanh toán ${p.id} trỏ tới hoá đơn không có trong sổ.`, source: { tab: TAB.payments, id: p.id } });
      continue;
    }
    push(postPayment(p, inv));
  }
  for (const ct of book.contributions) push(postContribution(ct, book.shareholders.find((s) => s.id === ct.shareholderId), book));
  for (const t of book.others) {
    try {
      push(postOther(t, book));
    } catch (err) {
      issues.push({ level: 'error', code: 'invalid_other', message: (err as Error).message, source: { tab: TAB.others, id: t.id } });
    }
  }

  // ---------- TSCĐ: mua, khấu hao, ghi giảm ----------
  for (const a of book.assets) {
    push(postAssetCash(a));
    for (const r of depreciationSchedule(a, start)) {
      if (r.date > through || r.date < start || !r.amount) continue;
      push({
        id: `kh_${a.id}_${r.date.slice(0, 6)}`,
        date: r.date,
        docNo: `KH${r.date.slice(0, 6)}`,
        memo: `Khấu hao ${a.name} tháng ${r.date.slice(4, 6)}/${r.date.slice(0, 4)}`,
        source: { tab: TAB.assets, id: a.id },
        auto: true,
        tags: ['khau_hao'],
        lines: compactLines([dr(a.expenseAccount || '6422', r.amount, undefined, r.nd), cr(a.intangible ? '2143' : '2141', r.amount)]),
      });
    }
    if (a.status !== 'active' && a.disposalDate && a.disposalDate <= through) push(postAssetDisposal(a, accumulatedAt(a, start, a.disposalDate)));
  }

  // ---------- chi phí trả trước ----------
  for (const p of book.prepaids) {
    const inv = p.sourceInvoiceId ? invoices.get(p.sourceInvoiceId) : undefined;
    const pp = inv?.citNonDeductible ? { ...p, citNonDeductible: true } : p;
    for (const r of prepaidSchedule(pp, start)) {
      if (r.date > through || r.date < start || !r.amount) continue;
      push({
        id: `pb_${p.id}_${r.date.slice(0, 6)}`,
        date: r.date,
        docNo: `PB${r.date.slice(0, 6)}`,
        memo: `Phân bổ ${p.name} tháng ${r.date.slice(4, 6)}/${r.date.slice(0, 4)}`,
        source: { tab: TAB.prepaids, id: p.id },
        auto: true,
        tags: ['phan_bo'],
        lines: compactLines([dr(p.expenseAccount || '6422', r.amount, undefined, r.nd), cr('242', r.amount)]),
      });
    }
  }

  // ---------- giá vốn hàng bán (bình quân cuối tháng) ----------
  if (c.trade || book.items.length || book.invoices.some((i) => i.category === 'goods')) {
    const cost = inventoryCosting(book, through);
    const byMonth = new Map<string, number>();
    for (const m of cost.months) if (m.outValue) byMonth.set(m.month, (byMonth.get(m.month) ?? 0) + m.outValue);
    for (const [mo, v] of byMonth) {
      push({
        id: `gv_${mo.slice(0, 6)}`,
        date: monthEnd(mo),
        docNo: `GV${mo.slice(0, 6)}`,
        memo: `Giá vốn hàng bán tháng ${mo.slice(4, 6)}/${mo.slice(0, 4)} (bình quân cuối tháng)`,
        source: { tab: TAB.stock, id: `gv_${mo.slice(0, 6)}` },
        auto: true,
        tags: ['gia_von'],
        lines: [dr('632', v), cr('156', v)],
      });
    }
    issues.push(...cost.issues.map((i: StockIssue): Issue => ({ level: 'warning', code: `kho_${i.kind}`, message: i.message, source: i.source, date: i.date })));
  }

  // ---------- bút toán tay ----------
  const manual = new Map<string, JournalEntry>();
  for (const e of book.manualEntries) {
    const p = entryProblem(e);
    if (p) issues.push({ level: 'error', code: 'unbalanced', message: `Bút toán tay ${e.docNo || e.id}: ${p}`, source: { tab: TAB.journal, id: e.id }, date: e.date });
    else manual.set(e.id, { ...e, auto: false });
  }
  let entries = [...auto.filter((e) => !manual.has(e.id)), ...manual.values()];

  // ---------- cuối quý: khấu trừ thuế GTGT ----------
  const firstQ = quarterOfDate(start < '19000101' ? '19000101' : start);
  const fy0 = fiscalYearOf(start, c.fiscalStartMonth || 1);
  const periodEnds: { date: string; kind: 'vat' | 'year' }[] = [];
  for (let q = quarterPeriod(firstQ.year, firstQ.quarter); q.to <= through; ) {
    periodEnds.push({ date: q.to, kind: 'vat' });
    const n = quarterOfDate(addDays(q.to, 1));
    q = quarterPeriod(n.year, n.quarter);
  }
  for (let y = Number(fy0.label); ; y++) {
    const fy = fiscalYear(y, c.fiscalStartMonth || 1);
    if (fy.to > through) break;
    periodEnds.push({ date: fy.to, kind: 'year' });
  }
  // cùng ngày: khấu trừ GTGT trước, kết chuyển năm sau
  periodEnds.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'vat' ? -1 : 1));

  const lots: LossLot[] = Object.entries(c.lossCarryforward || {}).map(([y, v]) => ({ year: Number(y), remaining: Number(v) || 0 }));
  const cit: Record<string, CitResult> = {};
  const yearAuto = (e: JournalEntry) => !manual.has(e.id) && entries.push(e);

  // Mở năm khi bắt đầu sổ đúng đầu năm tài chính: lợi nhuận năm trước (4212 đầu kỳ) chuyển sang 4211.
  if (start === fy0.from) {
    const open4212 = book.opening.filter((o) => o.account === '4212').reduce((s, o) => s + o.debit - o.credit, 0);
    if (open4212) yearAuto(transfer421(start, open4212));
  }

  for (const pe of periodEnds) {
    const index = new JournalIndex(entries, book.opening);
    if (pe.kind === 'vat') {
      const out = -index.balance(['33311'], pe.date);
      const input = index.balance(['133'], pe.date);
      const amt = Math.min(out, input);
      if (amt > 0) {
        const in1332 = Math.max(0, index.balance(['1332'], pe.date));
        const from1332 = Math.min(amt, in1332);
        const q = quarterOfDate(pe.date);
        yearAuto({
          id: `kt_gtgt_${q.year}q${q.quarter}`,
          date: pe.date,
          docNo: `KTGTGT-Q${q.quarter}/${q.year}`,
          memo: `Khấu trừ thuế GTGT quý ${q.quarter}/${q.year}`,
          source: { tab: TAB.journal, id: `kt_gtgt_${q.year}q${q.quarter}` },
          auto: true,
          tags: ['khau_tru_gtgt'],
          lines: compactLines([dr('33311', amt), cr('1331', amt - from1332), cr('1332', from1332)]),
        });
      }
      continue;
    }
    // ----- năm -----
    const fy = fiscalYearOf(pe.date, c.fiscalStartMonth || 1);
    const from = fy.from < start ? start : fy.from;
    const rate = c.citRate || rulesFor(yearOf(pe.date)).citRate;
    const eligible = eligibleLosses(lots, Number(fy.label), rulesFor(yearOf(pe.date)).lossCarryYears);
    const r = computeCit(index, from, pe.date, rate, eligible);
    cit[fy.label] = r;
    applyLosses(eligible, r.lossUsed);
    if (r.lossCreated) lots.push({ year: Number(fy.label), remaining: r.lossCreated });
    if (r.tax > 0) {
      yearAuto({
        id: `tndn_${fy.label}`,
        date: pe.date,
        docNo: `TNDN-${fy.label}`,
        memo: `Chi phí thuế TNDN năm ${fy.label}`,
        source: { tab: TAB.journal, id: `tndn_${fy.label}` },
        auto: true,
        tags: ['thue_tndn'],
        lines: [dr('821', r.tax), cr('3334', r.tax)],
      });
    }
    // kết chuyển
    const idx2 = new JournalIndex(entries, book.opening);
    const bal = idx2.balancesAt(pe.date);
    const revLines = [];
    const expLines = [];
    let rev = 0;
    let exp = 0;
    for (const [k, v] of bal) {
      const { account } = splitKey(k);
      if (!v || !/^[5-8]/.test(account)) continue;
      if (v < 0) {
        revLines.push(dr(account, -v));
        rev += -v;
      } else {
        expLines.push(cr(account, v));
        exp += v;
      }
    }
    if (rev) yearAuto(closing(`kc_dt_${fy.label}`, pe.date, `Kết chuyển doanh thu, thu nhập năm ${fy.label}`, [...revLines, cr('911', rev)]));
    if (exp) yearAuto(closing(`kc_cp_${fy.label}`, pe.date, `Kết chuyển chi phí năm ${fy.label}`, [dr('911', exp), ...expLines]));
    const profit = rev - exp;
    if (profit) {
      yearAuto(
        closing(
          `kc_ln_${fy.label}`,
          pe.date,
          profit > 0 ? `Kết chuyển lãi năm ${fy.label}` : `Kết chuyển lỗ năm ${fy.label}`,
          profit > 0 ? [dr('911', profit), cr('4212', profit)] : [dr('4212', -profit), cr('911', -profit)],
        ),
      );
    }
    // đầu năm sau: 4212 → 4211
    const next = addDays(pe.date, 1);
    if (next <= through) {
      const b4212 = new JournalIndex(entries, book.opening).balance(['4212'], pe.date);
      if (b4212) yearAuto(transfer421(next, b4212));
    }
  }

  entries = entries.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return { entries, issues, cit, index: new JournalIndex(entries, book.opening), through };
}

function closing(id: string, date: string, memo: string, lines: JournalEntry['lines']): JournalEntry {
  return { id, date, docNo: `KC${date.slice(0, 4)}`, memo, source: { tab: TAB.journal, id }, auto: true, tags: ['ket_chuyen'], lines: compactLines(lines) };
}

/** net = số dư Nợ − Có của 4212 cần chuyển (dư Có → lãi). */
function transfer421(date: string, net: number): JournalEntry {
  const id = `kc_421_${date.slice(0, 4)}`;
  return {
    id,
    date,
    docNo: `KC421-${date.slice(0, 4)}`,
    memo: 'Chuyển lợi nhuận chưa phân phối năm trước (4212 → 4211)',
    source: { tab: TAB.journal, id },
    auto: true,
    tags: ['chuyen_421'],
    lines: net < 0 ? [dr('4212', -net), cr('4211', -net)] : [dr('4211', net), cr('4212', net)],
  };
}

/** Ngày bắt đầu ghi sổ hoặc ngày đầu tháng đầu tiên có chứng từ. */
export function firstActivity(book: Book): string {
  const dates = [book.company.startDate, ...book.invoices.map((i) => i.date), ...book.others.map((o) => o.date)].filter((d) => /^\d{8}$/.test(d || ''));
  return dates.length ? monthStart(dates.sort()[0]) : '';
}
