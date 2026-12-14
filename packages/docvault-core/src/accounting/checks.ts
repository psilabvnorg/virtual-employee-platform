// Kiểm tra tự động (task3.md mục 4.6 và 2.3, 2.6): bất biến của sổ, cảnh báo theo quy định thuế, việc cần làm.
import { type BuildResult, type Issue, invoiceKey } from './build.ts';
import { inventoryCosting } from './inventory.ts';
import { entryProblem } from './journal.ts';
import { formatYmd, monthEnd, prevDay } from './period.ts';
import { PERSONAL_CASH_CODE, TAB, invoiceLabel } from './posting.ts';
import { applyTemplate } from './reports/statements.ts';
import { rulesFor } from './rules.ts';
import { depreciationSchedule } from './schedule.ts';
import { shareholderRegister } from './shareholders.ts';
import { cashLimitHit } from './tax.ts';
import { templateSetFor } from './templates/index.ts';
import type { Book, Invoice } from './types.ts';

export interface InvariantResult {
  name: string;
  ok: boolean;
  detail: string;
}

/** Bất biến phải đúng với MỌI bộ dữ liệu (dùng trong kiểm thử và ở bước khoá sổ). */
export function invariants(book: Book, build: BuildResult, from: string, to: string): InvariantResult[] {
  const { index } = build;
  const out: InvariantResult[] = [];
  const bad = build.entries.map((e) => [e, entryProblem(e)] as const).filter(([, p]) => p);
  out.push({ name: 'Mọi bút toán cân', ok: !bad.length, detail: bad.length ? `${bad.length} bút toán lỗi, ví dụ ${bad[0][0].docNo}: ${bad[0][1]}` : `${build.entries.length} bút toán` });

  const openNet = book.opening.reduce((s, o) => s + o.debit - o.credit, 0);
  out.push({ name: 'Số dư đầu kỳ cân (Nợ = Có)', ok: openNet === 0, detail: openNet ? `chênh ${openNet}` : 'cân' });

  let closeNet = 0;
  for (const v of index.balancesAt(to).values()) closeNet += v;
  out.push({ name: 'Bảng cân đối tài khoản cân', ok: closeNet === 0, detail: closeNet ? `chênh ${closeNet}` : 'cân ở cả số dư đầu, phát sinh, cuối kỳ' });

  const set = templateSetFor(book.company);
  const bs = applyTemplate(set.reports.balance, index, [{ id: 'end', label: '', from, to }]);
  const v = (code: string) => bs.rows.find((r) => r.code === code)?.values[0] ?? 0;
  out.push({ name: 'Tổng tài sản = Tổng nguồn vốn', ok: v('200') === v('500'), detail: `${v('200')} / ${v('500')}` });

  const cf = applyTemplate(set.reports.cashflow, index, [{ id: 'cur', label: '', from, to }]);
  const c = (code: string) => cf.rows.find((r) => r.code === code)?.values[0] ?? 0;
  out.push({ name: 'Tiền cuối kỳ B03 = số dư 111 + 112 trên B01', ok: c('70') === c('_cash'), detail: `${c('70')} / ${c('_cash')}` });

  const inc = applyTemplate(set.reports.income, index, [{ id: 'cur', label: '', from, to }]);
  const profit = inc.rows.find((r) => r.code === '60')?.values[0] ?? 0;
  // thay đổi của 421 (gồm phần chưa kết chuyển) trong kỳ = lãi sau thuế, trừ chuyển nội bộ 4212→4211 (không đổi tổng)
  const d421 = -(index.balance(['421'], to, true) - index.balance(['421'], prevDay(from), true));
  out.push({ name: 'Lãi sau thuế B02 = thay đổi của TK 421', ok: profit === d421, detail: `${profit} / ${d421}` });

  const start = book.company.startDate || '19000101';
  const wrong = book.assets.filter((a) => a.status === 'active').filter((a) => {
    const rows = depreciationSchedule(a, start);
    const last = rows[rows.length - 1];
    return last && last.accumulated !== a.cost;
  });
  out.push({ name: 'Tổng khấu hao từng tài sản = nguyên giá', ok: !wrong.length, detail: wrong.length ? wrong.map((a) => a.name).join(', ') : `${book.assets.length} tài sản` });

  if (book.company.trade || book.invoices.some((i) => i.category === 'goods')) {
    const cost = inventoryCosting(book, monthEnd(to));
    const last = new Map<string, number>();
    for (const m of cost.months) if (m.month <= to) last.set(m.itemId, m.closeValue);
    const stock = [...last.values()].reduce((s, x) => s + x, 0);
    const b156 = index.balance(['156'], monthEnd(to));
    out.push({ name: 'Tồn kho cuối kỳ (nhập – xuất – tồn) = số dư TK 156', ok: stock === b156, detail: `${stock} / ${b156}` });
  }

  const reg = shareholderRegister(book, to);
  const b4111 = -index.balance(['4111'], to);
  out.push({ name: 'Vốn đã góp (sổ cổ đông) = số dư TK 4111', ok: reg.totalPaid === b4111, detail: `${reg.totalPaid} / ${b4111}` });
  return out;
}

/** Trả hoá đơn từ ngưỡng trở lên bằng TK ngân hàng cá nhân (task6.md 3.3). */
export const PERSONAL_PAY_WARNING = (limit: number) =>
  `Hoá đơn từ ${limit.toLocaleString('vi-VN')} đ trở lên trả từ tài khoản cá nhân: có thể không được khấu trừ thuế GTGT và không được tính vào chi phí được trừ — nên trả từ tài khoản công ty.`;

/** Cảnh báo theo quy định thuế lúc nhập hoá đơn (để kế toán quyết định, không chặn). */
export function invoiceWarnings(book: Book, inv: Invoice): string[] {
  const w: string[] = [];
  const c = book.company;
  if (inv.direction === 'in' && inv.deductible && cashLimitHit(book, inv)) {
    w.push(`Hoá đơn từ ${rulesFor(Number(inv.date.slice(0, 4))).cashVatLimit.toLocaleString('vi-VN')} đ trở lên trả bằng tiền mặt: thuế GTGT không được khấu trừ.`);
  }
  if (inv.direction === 'in' && inv.total >= rulesFor(Number(inv.date.slice(0, 4))).cashVatLimit && book.payments.some((p) => p.invoiceId === inv.id && p.cashAccount === PERSONAL_CASH_CODE)) {
    w.push(PERSONAL_PAY_WARNING(rulesFor(Number(inv.date.slice(0, 4))).cashVatLimit));
  }
  if (inv.ownTaxCode && c.taxCode && inv.ownTaxCode.replace(/\D/g, '') !== c.taxCode.replace(/\D/g, '')) {
    w.push(`MST ${inv.direction === 'in' ? 'người mua' : 'người bán'} trên hoá đơn (${inv.ownTaxCode}) khác MST công ty (${c.taxCode}).`);
  }
  if (c.lockedThrough && inv.date <= c.lockedThrough) w.push(`Ngày hoá đơn ${formatYmd(inv.date)} nằm trong kỳ đã khoá (tới ${formatYmd(c.lockedThrough)}).`);
  if (c.startDate && inv.date < c.startDate) w.push(`Ngày hoá đơn trước ngày bắt đầu ghi sổ (${formatYmd(c.startDate)}).`);
  if (inv.direction === 'in' && inv.category === 'asset' && inv.net < rulesFor(Number(inv.date.slice(0, 4))).fixedAssetMin) {
    w.push('Nguyên giá dưới 30 triệu: nên ghi chi phí trả trước (242) và phân bổ dần thay vì TSCĐ.');
  }
  const dup = book.invoices.find((x) => x.id !== inv.id && invoiceKey(x, c.taxCode) === invoiceKey(inv, c.taxCode));
  if (dup) w.push(`Hoá đơn ${invoiceLabel(inv)} đã có trong sổ.`);
  else {
    // Thiếu ký hiệu / số / MST thì khoá trùng không bắt được: so thêm cùng ngày + cùng tổng + cùng bên bán / mua.
    const same = (a: string | undefined, b: string | undefined) => !a || !b || a.trim().toLowerCase() === b.trim().toLowerCase();
    const near = book.invoices.find(
      (x) =>
        x.id !== inv.id &&
        x.direction === inv.direction &&
        x.date === inv.date &&
        x.total === inv.total &&
        inv.total > 0 &&
        same(x.partyTaxCode, inv.partyTaxCode) &&
        same(x.partyName, inv.partyName),
    );
    if (near) w.push(`Có thể trùng: đã có hoá đơn ${invoiceLabel(near)} cùng ngày, cùng tổng tiền${near.partyName ? ` của ${near.partyName}` : ''}.`);
  }
  if (inv.status === 'ok' && !String(inv.number || '').trim()) w.push('Chưa có số hoá đơn — nên bổ sung ký hiệu, số khi có.');
  if (inv.status === 'ok' && inv.direction === 'in' && inv.deductible && inv.vat > 0 && !inv.partyTaxCode) {
    w.push('Thiếu MST người bán: thuế GTGT đầu vào chỉ được khấu trừ khi hoá đơn ghi đủ MST — bổ sung trước khi kê khai.');
  }
  return w;
}

export interface TodoItem {
  kind: 'unpaid_in' | 'unpaid_out' | 'capital' | 'deadline' | 'unlocked' | 'pending' | 'issue' | 'asset_missing';
  text: string;
  amount?: number;
  date?: string;
  source?: { tab: string; id: string };
}

/** Còn phải trả / phải thu của từng hoá đơn. */
export function invoiceOutstanding(book: Book, inv: Invoice, asOf = '99991231'): number {
  const paid = book.payments.filter((p) => p.invoiceId === inv.id && p.date <= asOf).reduce((s, p) => s + p.amount, 0);
  return inv.total - paid;
}

/** Việc cần làm ở Tổng quan. */
export function todoList(book: Book, build: BuildResult, today: string): TodoItem[] {
  const out: TodoItem[] = [];
  for (const inv of book.invoices) {
    if (inv.status === 'pending') {
      out.push({ kind: 'pending', text: `Hoá đơn chờ xử lý: ${inv.partyName || inv.note || inv.id}`, date: inv.date, source: { tab: inv.direction === 'in' ? TAB.purchases : TAB.sales, id: inv.id } });
      continue;
    }
    const left = invoiceOutstanding(book, inv);
    if (left > 0) {
      out.push({
        kind: inv.direction === 'in' ? 'unpaid_in' : 'unpaid_out',
        text: `${inv.direction === 'in' ? 'Chưa trả' : 'Chưa thu'} HĐ ${invoiceLabel(inv)} — ${inv.partyName}`,
        amount: left,
        date: inv.date,
        source: { tab: inv.direction === 'in' ? TAB.purchases : TAB.sales, id: inv.id },
      });
    }
    if (inv.direction === 'in' && inv.category === 'asset' && !book.assets.some((a) => a.sourceInvoiceId === inv.id)) {
      out.push({ kind: 'asset_missing', text: `HĐ ${invoiceLabel(inv)} phân loại TSCĐ nhưng chưa tạo tài sản (chưa có bảng khấu hao).`, source: { tab: TAB.purchases, id: inv.id } });
    }
    if (inv.direction === 'in' && inv.category === 'prepaid' && !book.prepaids.some((p) => p.sourceInvoiceId === inv.id)) {
      out.push({ kind: 'asset_missing', text: `HĐ ${invoiceLabel(inv)} phân loại trả trước nhưng chưa có lịch phân bổ.`, source: { tab: TAB.purchases, id: inv.id } });
    }
  }
  const reg = shareholderRegister(book, today, today);
  for (const r of reg.rows) if (r.remaining > 0) out.push({ kind: 'capital', text: `${r.name} còn phải góp${r.overdue ? ' (quá hạn)' : ''}`, amount: r.remaining, date: r.deadline });
  if (book.company.lockedThrough < prevDay(`${today.slice(0, 6)}01`)) {
    out.push({ kind: 'unlocked', text: `Kỳ chưa khoá: từ ${formatYmd(book.company.lockedThrough ? book.company.lockedThrough : book.company.startDate)} tới ${formatYmd(prevDay(`${today.slice(0, 6)}01`))}` });
  }
  for (const i of build.issues) out.push({ kind: 'issue', text: i.message, date: i.date, source: i.source });
  return out;
}

