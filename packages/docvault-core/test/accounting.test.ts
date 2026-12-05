import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type Book,
  type FixedAsset,
  type JournalEntry,
  type Period,
  annualDeadline,
  buildJournal,
  buildXlsx,
  citAnnual,
  citProvisional,
  citProvisionalDeadline,
  crc32,
  depreciationSchedule,
  drillDown,
  financialStatements,
  fiscalYear,
  inventoryCosting,
  invariants,
  invoiceWarnings,
  monthPeriod,
  parseEInvoiceXml,
  parseVatRate,
  prepaidSchedule,
  quarterPeriod,
  shareholderRegister,
  statementsWorkbook,
  taxCalendar,
  todoList,
  vatDeadline,
  vatReturn,
} from '../src/index.ts';
import { datasetA, datasetB, inv, line, goodsInv, pay } from './accounting-fixtures.ts';

const val = (r: { rows: { code: string; values: number[] }[] }, code: string, col = 0) => {
  const row = r.rows.find((x) => x.code === code);
  assert.ok(row, `thiếu chỉ tiêu ${code}`);
  return row.values[col];
};

function assertInvariants(book: Book, from: string, to: string) {
  const b = buildJournal(book, { through: to });
  const errors = b.issues.filter((i) => i.level === 'error');
  assert.deepEqual(errors, [], 'không có lỗi khi sinh bút toán');
  for (const r of invariants(book, b, from, to)) assert.ok(r.ok, `${r.name}: ${r.detail}`);
  return b;
}

const YEAR_2026: Period = fiscalYear(2026);

// ---------- A: TNHH dịch vụ mới thành lập ----------
test('A (TNHH dịch vụ, TT133): B02 năm 2026 khớp tính tay', () => {
  const book = datasetA();
  const b = assertInvariants(book, YEAR_2026.from, YEAR_2026.to);
  const fs = financialStatements(book, b.index, YEAR_2026);
  const i = fs.income;
  assert.equal(i.id, 'B02-DNN');
  assert.equal(val(i, '01'), 950_000_000);
  assert.equal(val(i, '02'), 0);
  assert.equal(val(i, '11'), 0);
  assert.equal(val(i, '21'), 2_700_000);
  // 6422: KH 19.247.316 + trả trước 24tr + thuê 120tr + ăn uống 4tr + VPP 6,6tr (gồm thuế không khấu trừ) + xăng 2tr
  //       + tiếp khách 3tr + lương 240tr + BH 48tr + phí NH 770k = 467.617.316; 6421 quảng cáo 20tr
  assert.equal(val(i, '24'), 487_617_316);
  assert.equal(val(i, '30'), 465_082_684);
  assert.equal(val(i, '32'), 500_000);
  assert.equal(val(i, '50'), 464_582_684);
  // TNDN: (464.582.684 + không được trừ 3.500.000) × 20% = 93.616.536,8 → 93.616.537
  assert.equal(val(i, '51'), 93_616_537);
  assert.equal(val(i, '60'), 370_966_147);
  assert.equal(b.cit['2026'].nonDeductible, 3_500_000);
});

test('A: B01a cuối năm 2026 khớp tính tay, tổng tài sản = nguồn vốn', () => {
  const book = datasetA();
  const b = buildJournal(book, { through: '20261231' });
  const bs = financialStatements(book, b.index, YEAR_2026).balance;
  assert.equal(bs.id, 'B01a-DNN');
  assert.equal(val(bs, '110'), 1_263_830_000);
  assert.equal(val(bs, '131'), 160_000_000);
  assert.equal(val(bs, '151'), 60_000_000);
  assert.equal(val(bs, '152'), -19_247_316);
  assert.equal(val(bs, '181'), 0);
  assert.equal(val(bs, '182'), 0);
  assert.equal(val(bs, '200'), 1_464_582_684);
  assert.equal(val(bs, '311'), 22_000_000);
  assert.equal(val(bs, '313'), 99_616_537);
  assert.equal(val(bs, '314'), 60_000_000);
  assert.equal(val(bs, '315'), 12_000_000);
  assert.equal(val(bs, '411'), 900_000_000);
  assert.equal(val(bs, '417'), 370_966_147);
  assert.equal(val(bs, '500'), 1_464_582_684);
  // số đầu năm của công ty mới thành lập = 0
  assert.equal(val(bs, '200', 1), 0);
  assert.ok(bs.checks.every((c) => c.ok));
  assert.match(bs.rows.find((r) => r.code === '411')!.label, /Vốn đầu tư của chủ sở hữu/);
});

test('A: B03 trực tiếp khớp tính tay, tiền cuối kỳ khớp B01a', () => {
  const book = datasetA();
  const b = buildJournal(book, { through: '20261231' });
  const cf = financialStatements(book, b.index, YEAR_2026).cashflow;
  assert.equal(val(cf, '01'), 878_400_000);
  assert.equal(val(cf, '02'), -175_530_000);
  assert.equal(val(cf, '03'), -180_000_000);
  assert.equal(val(cf, '05'), -5_000_000);
  assert.equal(val(cf, '07'), -90_740_000);
  assert.equal(val(cf, '20'), 427_130_000);
  assert.equal(val(cf, '21'), -66_000_000);
  assert.equal(val(cf, '25'), 2_700_000);
  assert.equal(val(cf, '31'), 900_000_000);
  assert.equal(val(cf, '50'), 1_263_830_000);
  assert.equal(val(cf, '60'), 0);
  assert.equal(val(cf, '70'), 1_263_830_000);
  assert.ok(cf.checks.every((c) => c.ok));
});

test('A: tờ khai 01/GTGT từng quý khớp tính tay; bút toán khấu trừ khớp tờ khai', () => {
  const book = datasetA();
  const q1 = vatReturn(book, 2026, 1).c;
  assert.equal(q1['22'], 0);
  assert.equal(q1['23'], 118_000_000);
  assert.equal(q1['24'], 11_720_000);
  assert.equal(q1['25'], 11_720_000);
  assert.equal(q1['32'], 250_000_000);
  assert.equal(q1['33'], 25_000_000);
  assert.equal(q1['40'], 13_280_000);
  const q2 = vatReturn(book, 2026, 2);
  assert.equal(q2.c['23'], 36_000_000);
  assert.equal(q2.c['24'], 3_600_000);
  assert.equal(q2.c['25'], 3_000_000);
  assert.equal(q2.c['32'], 200_000_000);
  assert.equal(q2.c['33'], 18_400_000);
  assert.equal(q2.c['40'], 15_400_000);
  assert.equal(q2.c.giam_8_dt, 80_000_000);
  assert.equal(q2.excluded.length, 1);
  assert.equal(vatReturn(book, 2026, 3).c['40'], 25_560_000);
  const q4 = vatReturn(book, 2026, 4).c;
  assert.equal(q4['26'], 50_000_000);
  assert.equal(q4['34'], 210_000_000);
  assert.equal(q4['40'], 11_000_000);
  assert.equal(q4['43'], 0);
  // 33311 cuối năm = số phải nộp Q4 chưa nộp; 133 = số còn được khấu trừ chuyển kỳ sau
  const b = buildJournal(book, { through: '20261231' });
  assert.equal(-b.index.balance(['33311'], '20261231'), 11_000_000);
  assert.equal(b.index.balance(['133'], '20261231'), q4['43']);
});

test('A: thuế TNDN tạm nộp quý và quyết toán năm', () => {
  const book = datasetA();
  const b = buildJournal(book, { through: '20261231' });
  const a = citAnnual(book, b, 2026);
  assert.equal(a.result.profitBeforeTax, 464_582_684);
  assert.equal(a.result.taxable, 468_082_684);
  assert.equal(a.result.tax, 93_616_537);
  assert.equal(a.provisionalPaid, 5_000_000);
  assert.equal(a.minProvisional, Math.round(93_616_537 * 0.8));
  assert.equal(a.payable, 88_616_537);
  assert.equal(a.nonDeductibleItems.reduce((s, x) => s + x.amount, 0), 3_500_000);
  assert.equal(a.deadline, '20270331');
  const q3 = citProvisional(book, b, 2026, 3);
  assert.ok(q3.ytd.tax > 0);
  assert.equal(q3.paid, 5_000_000);
});

test('A: sổ thành viên — % sở hữu, còn phải góp, quá hạn 90 ngày', () => {
  const book = datasetA();
  const reg = shareholderRegister(book, '20261231');
  assert.equal(reg.totalCommitted, 1_000_000_000);
  assert.equal(reg.totalPaid, 900_000_000);
  const m2 = reg.rows.find((r) => r.id === 'm2')!;
  assert.equal(m2.remaining, 100_000_000);
  assert.equal(m2.deadline, '20260405');
  assert.ok(m2.overdue);
  assert.equal(+m2.pctPaid.toFixed(4), 0.3333);
  assert.equal(m2.pctCommitted, 0.4);
  assert.ok(reg.warnings.some((w) => w.includes('Trần Thị Hai')));
});

test('A: bấm từ chỉ tiêu xuống bút toán', () => {
  const book = datasetA();
  const b = buildJournal(book, { through: '20261231' });
  const fs = financialStatements(book, b.index, YEAR_2026);
  const row = fs.income.rows.find((r) => r.code === '01')!;
  const entries = drillDown(b.index, row, YEAR_2026.from, YEAR_2026.to, 'income');
  assert.equal(entries.length, 8);
  assert.ok(entries.every((e) => e.source.tab === 'Hoa_don_ra'));
  const cfRow = fs.cashflow.rows.find((r) => r.code === '03')!;
  assert.equal(drillDown(b.index, cfRow, YEAR_2026.from, YEAR_2026.to, 'cashflow').length, 3);
});

test('A: F01 cân ở cả 3 cột, kết chuyển cuối năm đưa 5–8 về 0', () => {
  const book = datasetA();
  const b = buildJournal(book, { through: '20261231' });
  const fs = financialStatements(book, b.index, YEAR_2026);
  assert.ok(fs.trial.balanced.open && fs.trial.balanced.movement && fs.trial.balanced.close);
  for (const acc of ['511', '515', '642', '811', '821', '911']) assert.equal(b.index.balance([acc], '20261231'), 0, acc);
  // năm sau: 4212 → 4211
  const b2 = buildJournal(book, { through: '20270131' });
  assert.equal(-b2.index.balance(['4211'], '20270101'), 370_966_147);
  assert.equal(b2.index.balance(['4212'], '20270101'), 0);
});

test('A: báo cáo giữa năm (Q2) vẫn cân nhờ kết chuyển tạm', () => {
  const book = datasetA();
  const q2 = quarterPeriod(2026, 2);
  assertInvariants(book, q2.from, q2.to);
  assertInvariants(book, monthPeriod(2026, 8).from, monthPeriod(2026, 8).to);
});

test('A: việc cần làm và cảnh báo hoá đơn', () => {
  const book = datasetA();
  const b = buildJournal(book, { through: '20261231' });
  const todo = todoList(book, b, '20261231');
  assert.ok(todo.some((t) => t.kind === 'unpaid_out' && t.amount === 110_000_000));
  assert.ok(todo.some((t) => t.kind === 'unpaid_in' && t.amount === 22_000_000));
  assert.ok(todo.some((t) => t.kind === 'capital'));
  const cashBig = inv('in', '20260610', ['0300000003', 'VPP Z'], 6_000_000, '10', 'expense');
  book.invoices.push(cashBig);
  book.payments.push(pay(cashBig, '20260610', undefined, '1111'));
  assert.ok(invoiceWarnings(book, cashBig).some((w) => w.includes('tiền mặt')));
  const dup = { ...book.invoices[0], id: 'x' };
  assert.ok(invoiceWarnings(book, dup).some((w) => w.includes('đã có')));
  book.invoices.push(dup);
  assert.ok(buildJournal(book, { through: '20261231' }).issues.some((i) => i.code === 'duplicate_invoice'));
});

// ---------- B: cổ phần thương mại đang hoạt động ----------
test('B (CP thương mại, đang hoạt động): giá vốn bình quân cuối tháng khớp tính tay', () => {
  const book = datasetB();
  const cost = inventoryCosting(book, '20260630');
  assert.deepEqual(cost.issues, []);
  const jan = cost.months.find((m) => m.itemId === 'giay' && m.month === '20260101')!;
  assert.equal(jan.outValue, 58_125_000);
  assert.equal(jan.closeValue, 19_375_000);
  const apr = cost.months.find((m) => m.itemId === 'giay' && m.month === '20260401')!;
  assert.equal(apr.inQty, 400); // "Giay A4 DA" gộp vào "Giấy A4 Double A"
  assert.equal(apr.outValue, 48_812_500);
  assert.equal(apr.closeValue, 9_762_500);
  const pen = cost.months.find((m) => m.name === 'Bút bi TL' && m.month === '20260201')!;
  assert.equal(pen.outValue, 7_500_000);
});

test('B: BCTC 6 tháng đầu 2026 khớp tính tay, mọi bất biến đạt', () => {
  const book = datasetB();
  const h1: Period = { from: '20260101', to: '20260630', label: '6T/2026', kind: 'custom' };
  const b = assertInvariants(book, h1.from, h1.to);
  const fs = financialStatements(book, b.index, h1);
  assert.equal(val(fs.income, '01'), 157_500_000);
  assert.equal(val(fs.income, '11'), 114_437_500);
  assert.equal(val(fs.income, '22'), 2_500_000);
  assert.equal(val(fs.income, '23'), 2_500_000);
  assert.equal(val(fs.income, '24'), 82_999_998);
  assert.equal(val(fs.income, '60'), -42_437_498);
  assert.equal(val(fs.balance, '141'), 12_262_500);
  assert.equal(val(fs.balance, '316'), 50_000_000);
  assert.equal(val(fs.balance, '200', 1), 720_000_000); // đầu năm: 800tr tài sản − 80tr hao mòn
  assert.equal(val(fs.balance, '200'), val(fs.balance, '500'));
  assert.match(fs.balance.rows.find((r) => r.code === '411')!.label, /Vốn góp của chủ sở hữu/);
  // 4212 đầu kỳ (lãi 2025) đã chuyển sang 4211 ngày bắt đầu sổ
  assert.equal(-b.index.balance(['4211'], '20260101'), 75_000_000);
});

test('B: sổ cổ đông với chuyển nhượng cổ phần (không sinh bút toán tiền)', () => {
  const book = datasetB();
  const reg = shareholderRegister(book, '20260630');
  const sh2 = reg.rows.find((r) => r.id === 'sh2')!;
  const sh3 = reg.rows.find((r) => r.id === 'sh3')!;
  assert.equal(sh2.committedShares, 15_000);
  assert.equal(sh2.paid, 150_000_000);
  assert.equal(sh3.paidShares, 5_000);
  assert.equal(reg.totalPaid, 600_000_000);
  assert.equal(+sh3.pctPaid.toFixed(4), 0.0833);
  const b = buildJournal(book, { through: '20260630' });
  assert.ok(!b.entries.some((e) => e.source.id === 'cn_1'));
});

test('B: bán vượt tồn / không nhận ra mặt hàng → cần xử lý, không đoán giá vốn', () => {
  const book = datasetB();
  book.invoices.push(goodsInv('out', '20260515', ['0500000009', 'Khách lạ'], [line('Ghế xoay', 'cái', 2, 1_500_000, '10')]));
  book.invoices.push(goodsInv('out', '20260520', ['0500000009', 'Khách lạ'], [line('Bút bi TL', 'cái', 900, 8_000, '8')]));
  const cost = inventoryCosting(book, '20260630');
  assert.ok(cost.issues.some((i) => i.kind === 'unknown_item'));
  assert.ok(cost.issues.some((i) => i.kind === 'oversold'));
  const may = cost.months.find((m) => m.name === 'Bút bi TL' && m.month === '20260501')!;
  assert.ok(may.blocked);
  assert.equal(may.outValue, 0);
});

// ---------- C, D: TT 132 ----------
test('C (TT132 dịch vụ) và D (TT132 thương mại): bộ mẫu -DNSN, bất biến đạt, lãi lỗ như TT133', () => {
  for (const [mk, period] of [
    [datasetA, YEAR_2026],
    [datasetB, { from: '20260101', to: '20260630', label: '6T', kind: 'custom' } as Period],
  ] as const) {
    const book = mk('tt132');
    const b = assertInvariants(book, period.from, period.to);
    const fs = financialStatements(book, b.index, period);
    assert.equal(fs.balance.id, 'B01-DNSN');
    assert.equal(fs.income.id, 'B02-DNSN');
    assert.equal(fs.cashflow.submit, false);
    const ref = financialStatements(mk('tt133'), buildJournal(mk('tt133'), { through: period.to }).index, period);
    assert.equal(val(fs.income, '60'), val(ref.income, '60'));
    assert.equal(val(fs.balance, '200'), val(ref.balance, '200'));
    assert.equal(val(fs.balance, '200'), val(fs.balance, '500'));
  }
});

// ---------- khấu hao, trả trước ----------
test('khấu hao: đưa vào sử dụng giữa tháng tính theo ngày, tổng = nguyên giá, tháng cuối nhận phần lẻ', () => {
  const a: FixedAsset = { id: 'a', name: 'Xe', group: 'phuong_tien', intangible: false, cost: 100_000_001, inServiceDate: '20260115', months: 7, accumulatedOpening: 0, expenseAccount: '6422', acquisition: 'invoice', status: 'active' };
  const rows = depreciationSchedule(a, '20260101');
  // tháng = round(100.000.001/7) = 14.285.714; tháng 1: round(14.285.714 × 17/31) = 7.834.101
  assert.equal(rows[0].amount, 7_834_101);
  assert.equal(rows[1].amount, 14_285_714);
  assert.equal(rows.length, 8);
  assert.equal(rows[rows.length - 1].accumulated, 100_000_001);
  const full = depreciationSchedule({ ...a, inServiceDate: '20260101', cost: 10_000_000, months: 3 }, '20260101');
  assert.deepEqual(full.map((r) => r.amount), [3_333_333, 3_333_333, 3_333_334]);
  // ô tô dưới 9 chỗ nguyên giá 2 tỷ: phần khấu hao trên 1,6 tỷ không được trừ (20%)
  const car = depreciationSchedule({ ...a, cost: 2_000_000_000, months: 100, inServiceDate: '20260101', passengerCar: true }, '20260101');
  assert.equal(car[0].nd, 4_000_000);
  // thanh lý ngày 16/03: tháng 3 tính 15/31
  const sold = depreciationSchedule({ ...a, inServiceDate: '20260101', cost: 31_000_000, months: 10, status: 'disposed', disposalDate: '20260316' }, '20260101');
  assert.equal(sold.length, 3);
  assert.equal(sold[2].amount, Math.round((3_100_000 * 15) / 31));
});

test('thanh lý TSCĐ: Nợ 214 + Nợ 811 / Có 211, thu tiền bán qua 711', () => {
  const book = datasetA();
  const a = book.assets[0];
  a.status = 'disposed';
  a.disposalDate = '20260701';
  book.invoices.push(inv('out', '20260701', ['0400000001', 'Khách hàng 1'], 40_000_000, '10', 'asset_disposal'));
  const b = assertInvariants(book, '20260101', '20261231');
  const gs = b.entries.find((e) => e.id === `bt_gs_${a.id}`)!;
  const acc = gs.lines.find((l) => l.account === '2141')!.debit;
  assert.equal(acc, 913_979 + 5 * 1_666_667);
  assert.equal(gs.lines.find((l) => l.account === '811')!.debit, 60_000_000 - acc);
  assert.equal(b.index.balance(['211'], '20261231'), 0);
  assert.equal(b.index.balance(['214'], '20261231'), 0);
  assert.equal(-b.index.movement(['711'], '20260101', '20261231').credit, -40_000_000);
});

test('chi phí trả trước: chia đều, tháng cuối nhận phần lẻ; có trước khi ghi sổ thì phân bổ phần còn lại', () => {
  const p = { id: 'p', name: 'x', amount: 10_000_000, startDate: '20260101', months: 3, expenseAccount: '6422', allocatedOpening: 0 };
  assert.deepEqual(prepaidSchedule(p, '20260101').map((r) => r.amount), [3_333_333, 3_333_333, 3_333_334]);
  const old = prepaidSchedule({ ...p, startDate: '20251101', months: 4, amount: 4_000_000, allocatedOpening: 2_000_000 }, '20260101');
  assert.deepEqual(old.map((r) => [r.date, r.amount]), [['20260131', 1_000_000], ['20260228', 1_000_000]]);
});

// ---------- bút toán tay ----------
test('bút toán tay cùng ID thay thế bút toán tự sinh; bút toán không cân bị báo lỗi, không ghi', () => {
  const book = datasetA();
  const auto = buildJournal(book, { through: '20261231' }).entries.find((e) => e.source.tab === 'Hoa_don_vao' && e.lines.some((l) => l.account === '6421'))!;
  const edited: JournalEntry = { ...auto, auto: false, lines: auto.lines.map((l) => (l.account === '6421' ? { ...l, account: '6422' } : l)) };
  const bad: JournalEntry = { id: 'tay_1', date: '20261231', docNo: 'TAY1', memo: 'lệch', lines: [{ account: '6422', debit: 100, credit: 0 }, { account: '1111', debit: 0, credit: 90 }], source: { tab: 'But_toan', id: 'tay_1' }, auto: false };
  book.manualEntries = [edited, bad];
  const b = buildJournal(book, { through: '20261231' });
  assert.equal(b.index.movement(['6421'], '20260101', '20261231').debit, 0);
  assert.ok(b.issues.some((i) => i.code === 'unbalanced' && i.message.includes('TAY1')));
  assert.ok(!b.entries.some((e) => e.id === 'tay_1'));
});

// ---------- lỗ chuyển ----------
test('chuyển lỗ: lỗ năm trước trừ vào thu nhập năm sau (tối đa 5 năm)', () => {
  const book = datasetA();
  book.company.lossCarryforward = { '2024': 100_000_000, '2020': 999_000_000 };
  const b = buildJournal(book, { through: '20261231' });
  assert.equal(b.cit['2026'].lossUsed, 100_000_000);
  assert.equal(b.cit['2026'].tax, Math.round(368_082_684 * 0.2));
});

// ---------- lịch nộp ----------
test('lịch nộp: hạn rơi vào ngày nghỉ lùi sang ngày làm việc kế tiếp', () => {
  // 30/4 và 1/5 là ngày lễ, 2–3/5/2026 là T7, CN → 04/05/2026
  assert.equal(vatDeadline(2026, 1), '20260504');
  assert.equal(citProvisionalDeadline(2026, 1), '20260504');
  // 31/01/2027 là Chủ nhật → 01/02/2027
  assert.equal(vatDeadline(2026, 4), '20270201');
  assert.equal(annualDeadline(2026), '20270331');
  assert.equal(vatDeadline(2026, 3, ['20261030']), '20261102'); // 31/10/2026 là T7; ngày nghỉ cấu hình
  const cal = taxCalendar({ company: datasetA().company }, 2026);
  assert.ok(cal.some((d) => d.kind === 'license' && d.date === '20260130'));
  assert.ok(cal.every((d) => d.date.startsWith('2026')));
});

// ---------- XML hoá đơn ----------
const XML_STD = `<?xml version="1.0" encoding="UTF-8"?>
<HDon><DLHDon Id="data"><TTChung><PBan>2.0.0</PBan><THDon>HÓA ĐƠN GIÁ TRỊ GIA TĂNG</THDon><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon><SHDon>123</SHDon><NLap>2026-03-15</NLap><DVTTe>VND</DVTTe><TGia>1</TGia></TTChung>
<NDHDon><NBan><Ten>CÔNG TY TNHH BÁN HÀNG &amp; DỊCH VỤ</Ten><MST>0300000001</MST><DChi>Q1, TP.HCM</DChi></NBan><NMua><Ten>Công ty TNHH Dịch vụ Mẫu A</Ten><MST>0100000001</MST><DChi>Hà Nội</DChi></NMua>
<DSHHDVu>
<HHDVu><TChat>1</TChat><STT>1</STT><THHDVu>Giấy A4 Double A</THHDVu><DVTinh>Ram</DVTinh><SLuong>10</SLuong><DGia>95000</DGia><ThTien>950000</ThTien><TSuat>10%</TSuat></HHDVu>
<HHDVu><TChat>1</TChat><STT>2</STT><THHDVu>Sách</THHDVu><DVTinh>Cuốn</DVTinh><SLuong>2</SLuong><DGia>50000</DGia><ThTien>100000</ThTien><TSuat>KCT</TSuat></HHDVu>
<HHDVu><TChat>3</TChat><STT>3</STT><THHDVu>Chiết khấu thương mại</THHDVu><ThTien>50000</ThTien><TSuat>10%</TSuat></HHDVu>
<HHDVu><TChat>4</TChat><THHDVu>Ghi chú: giao tại kho</THHDVu></HHDVu>
</DSHHDVu>
<TToan><THTTLTSuat><LTSuat><TSuat>10%</TSuat><ThTien>900000</ThTien><TThue>90000</TThue></LTSuat><LTSuat><TSuat>KCT</TSuat><ThTien>100000</ThTien><TThue>0</TThue></LTSuat></THTTLTSuat>
<TgTCThue>1000000</TgTCThue><TgTThue>90000</TgTThue><TgTTTBSo>1090000</TgTTTBSo><TgTTTBChu>Một triệu không trăm chín mươi nghìn đồng</TgTTTBChu></TToan></NDHDon></DLHDon>
<MCCQT>00ABCDEF</MCCQT><DSCKS><NBan><Signature/></NBan></DSCKS></HDon>`;

const XML_WRAPPED = `<TDiep><TTChung><MNGui>V0100</MNGui></TTChung><DLieu><inv:HDon xmlns:inv="urn:x"><inv:DLHDon><inv:TTChung><inv:KHMSHDon>1</inv:KHMSHDon><inv:KHHDon>K26TYY</inv:KHHDon><inv:SHDon>00000045</inv:SHDon><inv:NLap>2026-12-01T10:00:00</inv:NLap><inv:DVTTe>USD</inv:DVTTe><inv:TGia>25000</inv:TGia></inv:TTChung>
<inv:NDHDon><inv:NBan><inv:Ten><![CDATA[Global Co <VN>]]></inv:Ten><inv:MST>0300000099</inv:MST></inv:NBan><inv:NMua><inv:Ten>Mẫu B</inv:Ten><inv:MST>0200000002</inv:MST></inv:NMua>
<inv:DSHHDVu><inv:HHDVu><inv:TChat>1</inv:TChat><inv:THHDVu>Dịch vụ tư vấn</inv:THHDVu><inv:SLuong>1</inv:SLuong><inv:DGia>100</inv:DGia><inv:ThTien>100</inv:ThTien><inv:TSuat>8%</inv:TSuat></inv:HHDVu></inv:DSHHDVu>
<inv:TToan><inv:TgTCThue>100</inv:TgTCThue><inv:TgTThue>8</inv:TgTThue><inv:TgTTTBSo>108</inv:TgTTTBSo></inv:TToan></inv:NDHDon></inv:DLHDon></inv:HDon></DLieu></TDiep>`;

test('đọc XML hoá đơn điện tử TT78: dòng hàng, chiết khấu, KCT, ghi chú, tổng theo thuế suất', () => {
  const p = parseEInvoiceXml(XML_STD);
  assert.equal(p.series, '1C26TAA');
  assert.equal(p.number, '123');
  assert.equal(p.date, '20260315');
  assert.equal(p.sellerName, 'CÔNG TY TNHH BÁN HÀNG & DỊCH VỤ');
  assert.equal(p.buyerTaxCode, '0100000001');
  assert.equal(p.lines.length, 3);
  assert.equal(p.lines[2].net, -50_000);
  assert.equal(p.net, 1_000_000);
  assert.equal(p.vat, 90_000);
  assert.equal(p.total, 1_090_000);
  assert.equal(p.rate, 'multi');
  assert.equal(p.lines[0].vat + p.lines[2].vat, 90_000);
  assert.equal(p.taxAuthorityCode, '00ABCDEF');
  assert.deepEqual(p.warnings.filter((w) => !w.includes('thành tiền')), []);
});

test('đọc XML hoá đơn: bọc TDiep, có namespace, CDATA, ngoại tệ quy đổi theo tỉ giá', () => {
  const p = parseEInvoiceXml(XML_WRAPPED);
  assert.equal(p.series, '1K26TYY');
  assert.equal(p.number, '00000045');
  assert.equal(p.date, '20261201');
  assert.equal(p.sellerName, 'Global Co <VN>');
  assert.equal(p.net, 2_500_000);
  assert.equal(p.vat, 200_000);
  assert.equal(p.total, 2_700_000);
  assert.equal(p.rate, '8');
  assert.ok(p.warnings.some((w) => w.includes('USD')));
  assert.throws(() => parseEInvoiceXml('<root/>'), /DLHDon/);
  assert.equal(parseVatRate('KKKNT'), 'KKKNT');
  assert.equal(parseVatRate('KHAC:5%'), '5');
  assert.equal(parseVatRate('0.1'), '10');
});

// ---------- Excel ----------
test('xuất Excel: file .xlsx hợp lệ (ZIP, đúng CRC) chứa đủ các sheet BCTC', () => {
  assert.equal(crc32(new TextEncoder().encode('hello')), 0x3610a686);
  const book = datasetA();
  const b = buildJournal(book, { through: '20261231' });
  const bytes = statementsWorkbook(financialStatements(book, b.index, YEAR_2026), { company: book.company, status: 'Bản nháp' });
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const text = new TextDecoder().decode(bytes);
  for (const s of ['B01a-DNN', 'B02-DNN', 'B03-DNN', 'F01-DNN', 'B09-DNN']) assert.ok(text.includes(`name="${s}"`), s);
  assert.ok(text.includes('BÁO CÁO TÌNH HÌNH TÀI CHÍNH'));
  assert.ok(buildXlsx([{ name: 'a/b:c', rows: [['x', 1]] }]).length > 100);
});

test('dán bảng kê hoá đơn từ Excel (cổng hoá đơn điện tử)', async () => {
  const { parseInvoiceListing } = await import('../src/index.ts');
  const text = [
    'DANH SÁCH HÓA ĐƠN',
    'STT\tKý hiệu mẫu số\tKý hiệu hóa đơn\tSố hóa đơn\tNgày lập\tMST người bán\tTên người bán\tTổng tiền chưa thuế\tTổng tiền thuế\tTổng tiền thanh toán',
    '1\t1\tC26TAA\t123\t15/03/2026\t0300000001\tCty X\t1.000.000\t100.000\t1.100.000',
    '2\t1\tC26TBB\t45\t20/03/2026\t0300000002\tCty Y\t500000\t40000\t540000',
    'Tổng\t\t\t\t\t\t\t1500000\t140000\t1640000',
  ].join('\n');
  const r = parseInvoiceListing(text, 'in');
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows[0], { series: '1C26TAA', number: '123', date: '20260315', partyTaxCode: '0300000001', partyName: 'Cty X', net: 1_000_000, vat: 100_000, total: 1_100_000 });
  assert.equal(r.rows[1].total, 540_000);
});
