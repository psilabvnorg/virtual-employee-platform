import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AccountingClient,
  AccountingError,
  DriveClient,
  TAB,
  accountingSettingsOf,
  buildJournal,
  financialStatements,
  fiscalYear,
  invariants,
  ledgerToOthers,
  loadConfig,
  reportValues,
  saveAccountingSettings,
  uploadInvoiceFile,
} from '../src/index.ts';
import { datasetA, datasetB } from './accounting-fixtures.ts';
import { createFakeGoogle } from './fake-sheets.ts';

async function setup() {
  const g = createFakeGoogle();
  const drive = new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: g.fetch, retries: 0 });
  const acc = new AccountingClient(drive, { sheetsApiBase: g.sheetsApiBase });
  acc.user = 'ke.toan@example.com';
  const root = await drive.ensureRoot('PSI_DOCS');
  const folder = await drive.ensurePath(root.id, ['Ke_toan']);
  return { g, drive, acc, root, folder };
}

/** Ghi cả một bộ dữ liệu vào Sheets như người dùng nhập dần trên web. */
async function writeBook(acc: AccountingClient, sid: string, book: ReturnType<typeof datasetA>) {
  await acc.append(sid, 'shareholders', book.shareholders as never);
  await acc.append(sid, 'contributions', book.contributions as never);
  for (const inv of book.invoices) await acc.addInvoice(sid, inv);
  await acc.append(sid, 'payments', book.payments as never);
  await acc.append(sid, 'assets', book.assets as never);
  await acc.append(sid, 'prepaids', book.prepaids as never);
  await acc.append(sid, 'others', book.others as never);
  await acc.append(sid, 'items', book.items as never);
  await acc.append(sid, 'stock', book.stockMoves as never);
  await acc.replaceAll(sid, 'opening', book.opening as never);
}

test('sổ kế toán: tạo file với đủ tab, ghi công ty, đọc lại', async () => {
  const { g, acc, folder } = await setup();
  const ds = datasetA();
  const file = await acc.createBook(folder, ds.company);
  const titles = g.books.get(file.id)!.sheets.map((s) => s.title);
  for (const t of Object.values(TAB)) assert.ok(titles.includes(t), `thiếu tab ${t}`);
  assert.equal(g.books.get(file.id)!.locale, 'vi_VN');
  const company = await acc.readCompany(file.id);
  assert.equal(company.name, ds.company.name);
  assert.equal(company.foundedDate, '20260105');
  assert.equal(company.charterCapital, 1_000_000_000);
  assert.equal(company.service, true);
  assert.equal(company.trade, false);
  assert.equal(company.regime, 'tt133');
  assert.equal((await acc.findBook(folder))!.id, file.id);
  // gọi lại setupBook không tạo trùng tab
  await acc.setupBook(file.id);
  assert.equal(g.books.get(file.id)!.sheets.length, titles.length);
  const log = await acc.readLog(file.id);
  assert.equal(log[0].action, 'Tạo sổ');
  assert.equal(log[0].user, 'ke.toan@example.com');
});

test('sổ kế toán: ghi bộ dữ liệu A, đọc lại cho ra cùng BCTC; chống trùng theo ID', async () => {
  const { acc, folder } = await setup();
  const ds = datasetA();
  const file = await acc.createBook(folder, ds.company);
  await writeBook(acc, file.id, ds);
  const again = await acc.append(file.id, 'payments', ds.payments as never);
  assert.equal(again.added, 0);
  assert.equal(again.duplicates, ds.payments.length);
  assert.equal((await acc.addInvoice(file.id, ds.invoices[0])).duplicate, true);

  const book = await acc.readBook(file.id);
  assert.equal(book.invoices.length, ds.invoices.length);
  assert.equal(book.invoices.find((i) => i.id === ds.invoices[0].id)!.category, 'asset');
  assert.equal(book.invoices.find((i) => i.expenseType === 'van_phong')!.deductible, false);
  const y = fiscalYear(2026);
  const a = buildJournal(ds, { through: y.to });
  const b = buildJournal(book, { through: y.to });
  assert.equal(b.entries.length, a.entries.length);
  const fa = financialStatements(ds, a.index, y);
  const fb = financialStatements(book, b.index, y);
  assert.deepEqual(fb.balance.rows.map((r) => r.values), fa.balance.rows.map((r) => r.values));
  assert.deepEqual(fb.income.rows.map((r) => r.values), fa.income.rows.map((r) => r.values));
  for (const r of invariants(book, b, y.from, y.to)) assert.ok(r.ok, r.name);
});

test('sổ kế toán: hàng hoá có dòng hàng, số dư đầu kỳ, kho (bộ dữ liệu B) đọc lại đúng', async () => {
  const { acc, folder } = await setup();
  const ds = datasetB();
  const file = await acc.createBook(folder, ds.company);
  await writeBook(acc, file.id, ds);
  const book = await acc.readBook(file.id);
  assert.equal(book.company.entity, 'cp');
  assert.equal(book.opening.length, ds.opening.length);
  assert.equal(book.items[0].aliases[0], 'Giay A4 DA');
  assert.equal(book.invoices.find((i) => i.lines.length)!.lines[0].qty > 0, true);
  assert.equal(book.contributions[0].method, 'transfer');
  const p = { from: '20260101', to: '20260630', label: 'H1', kind: 'custom' as const };
  const b = buildJournal(book, { through: p.to });
  for (const r of invariants(book, b, p.from, p.to)) assert.ok(r.ok, `${r.name}: ${r.detail}`);
  assert.equal(financialStatements(book, b.index, p).income.rows.find((r) => r.code === '11')!.values[0], 114_437_500);
});

test('sổ kế toán: sinh lại But_toan giữ bút toán tay; sửa / xoá theo ID', async () => {
  const { g, acc, folder } = await setup();
  const ds = datasetA();
  const file = await acc.createBook(folder, ds.company);
  await writeBook(acc, file.id, ds);
  const manual = { id: 'tay_1', date: '20261231', docNo: 'TAY1', memo: 'Điều chỉnh', lines: [{ account: '6422', debit: 1000, credit: 0 }, { account: '1111', debit: 0, credit: 1000 }], source: { tab: TAB.journal, id: 'tay_1' }, auto: false };
  await acc.saveManualEntry(file.id, manual);
  const n1 = await acc.writeJournal(file.id, buildJournal(await acc.readBook(file.id), { through: '20261231' }).entries);
  const n2 = await acc.writeJournal(file.id, buildJournal(await acc.readBook(file.id), { through: '20261231' }).entries);
  assert.equal(n1, n2);
  const rows = g.books.get(file.id)!.sheets.find((s) => s.title === TAB.journal)!.rows.filter((r) => r?.length);
  assert.equal(rows.length - 1, n2 + 2); // tiêu đề + dòng tự sinh + 2 dòng tay
  const book = await acc.readBook(file.id);
  assert.equal(book.manualEntries.length, 1);
  assert.equal(book.manualEntries[0].lines.length, 2);

  const inv = { ...book.invoices[0], note: 'đã sửa', net: 60_000_000 };
  await acc.updateInvoice(file.id, inv);
  assert.equal((await acc.readBook(file.id)).invoices.find((i) => i.id === inv.id)!.note, 'đã sửa');
  assert.equal(await acc.remove(file.id, 'payments', (v) => v.invoiceId === inv.id), 1);
  await assert.rejects(acc.update(file.id, 'payments', { id: 'khong-co' }), (e: unknown) => e instanceof AccountingError && e.code === 'not_found');
});

test('sổ kế toán: người dùng đổi thứ tự cột / xoá cột bắt buộc trong Sheets', async () => {
  const { g, acc, folder } = await setup();
  const ds = datasetA();
  const file = await acc.createBook(folder, ds.company);
  await acc.append(file.id, 'payments', ds.payments.slice(0, 2) as never);
  g.user.swapColumns(file.id, TAB.payments, 'B', 'D');
  const { rows } = await acc.readTable(file.id, 'payments');
  assert.equal(rows[0].values.amount, ds.payments[0].amount);
  assert.equal(rows[0].values.date, ds.payments[0].date);
  g.user.set(file.id, TAB.payments, 'B1', 'xxx');
  await assert.rejects(acc.readTable(file.id, 'payments'), (e: unknown) => e instanceof AccountingError && e.code === 'structure');
});

test('sổ kế toán: khoá / mở khoá kỳ ghi nhật ký, mở khoá bắt buộc có lý do', async () => {
  const { acc, folder } = await setup();
  const file = await acc.createBook(folder, datasetA().company);
  await acc.setLock(file.id, '20260331', '');
  assert.equal((await acc.readCompany(file.id)).lockedThrough, '20260331');
  await assert.rejects(acc.setLock(file.id, '20251231', ' '), /lý do/);
  await acc.setLock(file.id, '20251231', 'Bổ sung hoá đơn tháng 3');
  const log = await acc.readLog(file.id);
  assert.deepEqual(log.map((l) => l.action), ['Tạo sổ', 'Khoá kỳ', 'Mở khoá kỳ']);
  assert.match(log[2].detail, /Bổ sung hoá đơn/);
});

test('sổ kế toán: bản chốt BC_<kỳ> chỉ giá trị, chốt lại thì thay bản cũ', async () => {
  const { g, acc, folder } = await setup();
  const ds = datasetA();
  const file = await acc.createBook(folder, ds.company);
  const b = buildJournal(ds, { through: '20261231' });
  const fs = financialStatements(ds, b.index, fiscalYear(2026));
  await acc.writeSnapshot(file.id, 'BC_2026', reportValues(fs.balance));
  await acc.writeSnapshot(file.id, 'BC_2026', reportValues(fs.income));
  const tabs = g.books.get(file.id)!.sheets.filter((s) => s.title === 'BC_2026');
  assert.equal(tabs.length, 1);
  assert.equal(tabs[0].rows[0][1].v, 'B02-DNN');
  assert.ok(tabs[0].rows.every((r) => (r ?? []).every((c) => !c?.f)));
});

test('vai trò theo quyền Google: sửa được = kế toán, chỉ xem = giám đốc; chia sẻ quyền xem', async () => {
  const { g, acc, folder } = await setup();
  const file = await acc.createBook(folder, datasetA().company);
  assert.equal(await acc.role(file.id), 'accountant');
  await acc.shareWith([file.id, folder], 'giamdoc@example.com');
  assert.deepEqual(g.drive.files.get(file.id)!.permissions, [{ id: 'p1', type: 'user', role: 'reader', emailAddress: 'giamdoc@example.com' }]);
  await assert.rejects(acc.shareWith([file.id], 'khong-phai-email'), /Email/);
  g.drive.files.get(file.id)!.readOnly = true;
  assert.equal(await acc.role(file.id), 'director');
});

test('cấu hình chung + chứng từ hoá đơn lên Drive đúng thư mục kỳ', async () => {
  const { g, drive, root, folder, acc } = await setup();
  const file = await acc.createBook(folder, datasetA().company);
  await saveAccountingSettings(drive, root.id, { spreadsheetId: file.id, folderId: folder });
  assert.equal(accountingSettingsOf(await loadConfig(drive, root.id))!.spreadsheetId, file.id);
  const inv = datasetA().invoices[0];
  const up = await uploadInvoiceFile(drive, root.id, inv, new TextEncoder().encode('<HDon/>'), 'xml');
  assert.equal(g.drive.pathOf(up.id), `PSI_DOCS/Ke_toan/2026/Q1/Hoa_don_vao/20260115_1c26taa_${inv.number}_cty_may_tinh_x.xml`);
});

test('liên kết sổ Thu chi: giao dịch có phân loại → Thu_chi_khac, không đưa hai lần', () => {
  const link = { ledgerAccountId: 'tk_1', name: 'Tiền mặt', account: '1111' as const };
  const txs = [
    { id: 'a', date: '20261201', kind: 'chi' as const, amount: 300_000, reason: 'Ăn trưa', category: 'an_uong', receiptUrl: null, receiptName: '', recordedAt: null, source: 'mobile', row: 2 },
    { id: 'b', date: '20261202', kind: 'thu' as const, amount: 1_000_000, reason: 'Thu khác', category: 'khac', receiptUrl: null, receiptName: '', recordedAt: null, source: 'web', row: 3 },
    { id: 'c', date: '20261202', kind: 'chi' as const, amount: 5_000, reason: 'Không phân loại', category: '', receiptUrl: null, receiptName: '', recordedAt: null, source: 'web', row: 4 },
    { id: 'd', date: '20261203', kind: 'chi' as const, amount: 9_000, reason: 'Trả HĐ', category: 'khac', receiptUrl: null, receiptName: '', recordedAt: null, source: 'ke_toan', row: 5 },
  ];
  const out = ledgerToOthers(link, txs, [{ ledgerTxId: 'b' }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].type, 'chi_phi');
  assert.equal(out[0].cashAccount, '1111');
  assert.equal(out[0].ledgerTxId, 'a');
});
