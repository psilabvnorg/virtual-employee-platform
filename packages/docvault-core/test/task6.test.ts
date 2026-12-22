// task6.md: sửa / xoá khoản thu chi, tài khoản tiền (công ty / cá nhân), xem theo tài khoản, rà soát sổ JSON.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  appendCashTx,
  assignUnassigned,
  bookExportName,
  bookWorkbook,
  buildJournal,
  CASH_ACCOUNT_ID,
  cashAccountList,
  cashAccountSummary,
  cashJournal,
  cashTxCurrent,
  cashTxWarnings,
  deleteCashTx,
  DriveClient,
  DriveLog,
  editCashTx,
  invoiceWarnings,
  JsonStore,
  MemoryPersist,
  saveCashAccount,
  unzip,
} from '../src/index.ts';
import { createFakeGoogle } from './fake-sheets.ts';

async function setup() {
  const g = createFakeGoogle();
  const drive = new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: g.fetch, retries: 0 });
  const root = await drive.ensureRoot('PSI_DOCS');
  return { g, drive, root };
}

async function device(drive: DriveClient, folderId: string) {
  const log = await DriveLog.open(drive, folderId);
  const store = await JsonStore.open({ persist: new MemoryPersist(), log, bookId: log.bookId, user: 'u' });
  return { store, log };
}

async function localStore() {
  const store = await JsonStore.open({ persist: new MemoryPersist(), user: 'u' });
  await store.initBook({ name: 'Cty T6', startDate: '20260101' });
  return store;
}

const company = (s: JsonStore) => s.bookSync().company;
const accounts = (s: JsonStore) => s.bookSync().cashAccounts ?? [];

test('sửa số tiền khoản có hoá đơn: thuế tính lại, thanh toán khớp hoá đơn, một commit', async () => {
  const s = await localStore();
  await appendCashTx(s, '', company(s), { id: 'x1', flow: 'Chi', kind: 'inv', date: '20261205', amount: 1_080_000, memo: 'Mua giấy', vatRate: '8', cashAccount: '1121' });
  await s.flush();
  const before = (s as unknown as { outbox: unknown[] }).outbox.length;
  await editCashTx(s, company(s), 'x1', { amount: 540_000 });
  await s.flush();
  assert.equal((s as unknown as { outbox: unknown[] }).outbox.length, before + 1, 'một commit');
  const b = s.bookSync();
  const inv = b.invoices.find((i) => i.id === 'hdv_x1')!;
  assert.equal(inv.total, 540_000);
  assert.equal(inv.vat, 40_000);
  assert.equal(b.payments.find((p) => p.id === 'pt_x1')!.amount, 540_000);
  const row = cashJournal(b).find((r) => r.base === 'x1')!;
  assert.equal(row.amount, 540_000);
  assert.equal(row.accountId, '', 'khoản 1121 cũ chưa gán vẫn chưa gán');
  const log = await s.readLog();
  assert.match(log[log.length - 1].detail, /1\.080\.000.*540\.000/);
  assert.ok(buildJournal(b, { through: '20261231' }).issues.every((i) => i.level !== 'error'));
});

test('sửa đổi loại thu ↔ chi, có hoá đơn ↔ không hoá đơn; xoá', async () => {
  const s = await localStore();
  await appendCashTx(s, '', company(s), { id: 'x2', flow: 'Chi', kind: 'inv', date: '20261205', amount: 200_000, memo: 'Ăn trưa', cashAccount: '1111' });
  await editCashTx(s, company(s), 'x2', { flow: 'Thu', kind: 'inv' });
  let b = s.bookSync();
  assert.ok(!b.invoices.some((i) => i.id === 'hdv_x2'));
  assert.ok(b.invoices.some((i) => i.id === 'hdr_x2'));
  assert.equal(b.payments.find((p) => p.id === 'pt_x2')!.invoiceId, 'hdr_x2');
  await editCashTx(s, company(s), 'x2', { flow: 'Chi', kind: 'chi_phi' });
  b = s.bookSync();
  assert.ok(!b.invoices.some((i) => i.id.endsWith('_x2')));
  assert.ok(!b.payments.some((p) => p.id === 'pt_x2'));
  assert.equal(b.others.find((o) => o.id === 'tck_x2')!.amount, 200_000);
  assert.equal(cashTxCurrent(s, 'x2')!.input.accountId, CASH_ACCOUNT_ID);
  await deleteCashTx(s, company(s), 'x2');
  assert.equal(cashJournal(s.bookSync()).length, 0);
});

test('không sửa / xoá được khi kỳ đã khoá; dòng không do chế độ đơn giản tạo thì không có base', async () => {
  const s = await localStore();
  await appendCashTx(s, '', company(s), { id: 'x3', flow: 'Thu', kind: 'thu_khac', date: '20261101', amount: 100_000, memo: 'Thu khác', cashAccount: '1111' });
  await s.append('', 'others', [{ id: 'oth1', date: '20261102', type: 'phi_ngan_hang', amount: 11_000, memo: 'Phí NH', cashAccount: '1121' }]);
  await s.setLock('', '20261130', 'chốt tháng 11');
  await assert.rejects(() => editCashTx(s, company(s), 'x3', { amount: 1 }), /khoá/);
  await assert.rejects(() => deleteCashTx(s, company(s), 'x3'), /khoá/);
  const rows = cashJournal(s.bookSync());
  assert.equal(rows.find((r) => r.sourceId === 'oth1')!.base, undefined);
  // đổi ngày sang kỳ đã khoá cũng bị chặn
  await appendCashTx(s, '', company(s), { id: 'x4', flow: 'Thu', kind: 'thu_khac', date: '20261205', amount: 100_000, memo: 'Thu', cashAccount: '1111' });
  await assert.rejects(() => editCashTx(s, company(s), 'x4', { date: '20261115' }), /khoá/);
});

test('giữ trường lạ khi sửa (bản app khác ghi thêm) — 1.2-C', async () => {
  const s = await localStore();
  await appendCashTx(s, '', company(s), { id: 'x5', flow: 'Chi', kind: 'chi_phi', date: '20261205', amount: 300_000, memo: 'Gửi xe', cashAccount: '1111' });
  const raw = s.rows('others').find((r) => r.id === 'tck_x5')!;
  await s.update('', 'others', { ...raw, futureField: 'giữ tôi' });
  await editCashTx(s, company(s), 'x5', { amount: 350_000 });
  const after = s.rows('others').find((r) => r.id === 'tck_x5')!;
  assert.equal(after.futureField, 'giữ tôi');
  assert.equal(after.amount, 350_000);
});

test('hai máy cùng sửa một khoản: sau đồng bộ hai máy giống nhau, hoá đơn khớp thanh toán — 1.2-D', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'b6');
  const a = await device(drive, log.folderId);
  await a.store.initBook({ name: 'Cty' });
  await appendCashTx(a.store, '', company(a.store), { id: 'k', flow: 'Chi', kind: 'inv', date: '20261205', amount: 1_000_000, memo: 'KS', cashAccount: '1121' });
  await a.store.sync();
  const b = await device(drive, log.folderId);
  await b.store.sync();
  await editCashTx(a.store, company(a.store), 'k', { amount: 2_000_000 });
  await editCashTx(b.store, company(b.store), 'k', { amount: 3_000_000, memo: 'Khách sạn' });
  await a.store.sync();
  await b.store.sync();
  await a.store.sync();
  const ba = a.store.bookSync();
  assert.deepEqual(ba, b.store.bookSync());
  const inv = ba.invoices.find((i) => i.id === 'hdv_k')!;
  const pay = ba.payments.find((p) => p.id === 'pt_k')!;
  assert.equal(inv.total, pay.amount);
});

test('tài khoản tiền: thêm (không trùng), chọn khi nhập, cá nhân định khoản 3388, cảnh báo, xem theo tài khoản', async () => {
  const s = await localStore();
  const vcb = await saveCashAccount(s, { owner: 'company', kind: 'bank', bank: 'VCB', number: '0071 000 123 456', holder: 'CTY T6' });
  assert.equal(vcb.label, 'Vietcombank •3456');
  const again = await saveCashAccount(s, { owner: 'company', kind: 'bank', bank: 'VCB', number: '0071000123456' });
  assert.equal(again.id, vcb.id, 'không tạo trùng');
  const tcb = await saveCashAccount(s, { owner: 'personal', kind: 'bank', bank: 'TCB', number: '19037788', label: 'TCB giám đốc' });
  await assert.rejects(() => saveCashAccount(s, { kind: 'bank', bank: 'VCB', number: '12' }), /Số tài khoản/);
  assert.deepEqual(cashAccountList(s.bookSync()).map((a) => a.id), [CASH_ACCOUNT_ID, vcb.id, tcb.id]);

  const c = company(s);
  await appendCashTx(s, '', c, { id: 'a1', flow: 'Thu', kind: 'inv', date: '20261201', amount: 5_000_000, memo: 'Bán hàng', accountId: vcb.id }, 'web', accounts(s));
  await appendCashTx(s, '', c, { id: 'a2', flow: 'Chi', kind: 'inv', date: '20261202', amount: 6_000_000, memo: 'Mua máy in', accountId: tcb.id }, 'web', accounts(s));
  await appendCashTx(s, '', c, { id: 'a3', flow: 'Chi', kind: 'chi_phi', date: '20261203', amount: 100_000, memo: 'Gửi xe', accountId: CASH_ACCOUNT_ID }, 'web', accounts(s));
  await appendCashTx(s, '', c, { id: 'a4', flow: 'Thu', kind: 'thu_khac', date: '20261204', amount: 70_000, memo: 'Cũ', cashAccount: '1121' }, 'web', accounts(s));
  const b = s.bookSync();
  assert.equal(b.payments.find((p) => p.id === 'pt_a2')!.cashAccount, '3388');
  const j = buildJournal(b, { through: '20261231' });
  const e = j.entries.find((x) => x.source.id === 'pt_a2')!;
  assert.ok(e.lines.some((l) => l.account === '3388' && l.credit === 6_000_000), 'chi từ TK cá nhân: Có 3388');
  assert.equal(j.index.balance(['111', '112'], '20261231'), 5_000_000 - 100_000 + 70_000, 'tiền công ty không gồm TK cá nhân');
  assert.equal(cashTxWarnings({ flow: 'Chi', kind: 'inv', amount: 6_000_000, date: '20261202', accountId: tcb.id }, accounts(s)).length, 1);
  assert.equal(cashTxWarnings({ flow: 'Chi', kind: 'inv', amount: 6_000_000, date: '20261202', accountId: vcb.id }, accounts(s)).length, 0);
  assert.ok(invoiceWarnings(b, b.invoices.find((i) => i.id === 'hdv_a2')!).some((w) => /cá nhân/.test(w)));

  const all = cashJournal(b);
  const sum = cashAccountSummary(b, all, all);
  const by = Object.fromEntries(sum.map((x) => [x.id, x]));
  assert.equal(by[vcb.id].thu, 5_000_000);
  assert.equal(by[tcb.id].chi, 6_000_000);
  assert.equal(by[tcb.id].balance, -6_000_000);
  assert.equal(by[CASH_ACCOUNT_ID].balance, -100_000);
  assert.equal(by[''].thu, 70_000, 'khoản 1121 cũ → chưa gán');

  // sửa: đổi tài khoản
  await editCashTx(s, company(s), 'a2', { accountId: vcb.id }, accounts(s));
  assert.equal(s.bookSync().payments.find((p) => p.id === 'pt_a2')!.cashAccount, '1121');
  // gán hàng loạt khoản chưa gán
  assert.equal(await assignUnassigned(s, s.bookSync(), vcb.id), 1);
  assert.ok(!cashAccountSummary(s.bookSync(), cashJournal(s.bookSync()), []).some((x) => x.id === ''));
});

test('tài khoản tiền đồng bộ sang máy khác', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'b7');
  const a = await device(drive, log.folderId);
  await a.store.initBook({ name: 'Cty' });
  const acc = await saveCashAccount(a.store, { owner: 'personal', kind: 'bank', bank: 'MB', number: '0123456789' });
  await a.store.sync();
  const b = await device(drive, log.folderId);
  await b.store.sync();
  assert.deepEqual(b.store.bookSync().cashAccounts, [acc]);
});

test('máy mới mở từ snapshot: không liệt kê lại commit cũ (1.2-A); snapshot cũ của máy mình được dọn (1.2-B)', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'b8');
  const a = await device(drive, log.folderId);
  await a.store.initBook({ name: 'Cty' });
  for (let i = 0; i < 7; i++) {
    await a.store.append('', 'others', [{ id: `o${i}`, date: '20261201', type: 'chi_phi', amount: i + 1, memo: `m${i}`, cashAccount: '1111' }]);
    await a.store.sync();
    await new Promise((r) => setTimeout(r, 2));
    await a.store.createSnapshot();
  }
  assert.equal((await a.log.listSnapshots()).length, 5, 'giữ 5 snapshot mới nhất');
  const b = await device(drive, log.folderId);
  const sinceArgs: string[] = [];
  const orig = b.log.listCommits.bind(b.log);
  b.log.listCommits = (since = '') => {
    sinceArgs.push(since);
    return orig(since);
  };
  await b.store.sync();
  assert.ok(sinceArgs[0], 'máy mới liệt kê commit từ mốc của snapshot, không từ đầu');
  assert.deepEqual(b.store.bookSync(), a.store.bookSync());
});

test('sửa tài khoản: xoá được số dư đầu / chủ TK (không giữ giá trị cũ); đổi loại khoản mẫu vẫn là mẫu', async () => {
  const s = await localStore();
  const a = await saveCashAccount(s, { owner: 'company', kind: 'bank', bank: 'ACB', number: '12345678', holder: 'X', openingBalance: 1_000_000 });
  const b2 = await saveCashAccount(s, { ...a, holder: '', openingBalance: 0 });
  assert.equal(b2.id, a.id);
  const saved = accounts(s).find((x) => x.id === a.id)!;
  assert.equal(saved.holder, undefined);
  assert.equal(saved.openingBalance, undefined);

  await appendCashTx(s, '', company(s), { id: 'dm', flow: 'Chi', kind: 'inv', date: '20261205', amount: 100_000, memo: 'Mẫu', cashAccount: '1111' });
  for (const t of ['purchases', 'payments'] as const) {
    const r = s.rows(t).find((x) => String(x.id).endsWith('_dm'))!;
    await s.update('', t, { ...r, demo: true });
  }
  await editCashTx(s, company(s), 'dm', { kind: 'chi_phi' });
  assert.equal(s.rows('others').find((x) => x.id === 'tck_dm')!.demo, true);
});

test('xuất Excel: có ngân hàng, số TK (giữ số 0 đầu), chủ TK; sheet Theo tài khoản; lọc một tài khoản; không lộ ID nội bộ', async () => {
  const s = await localStore();
  const vcb = await saveCashAccount(s, { owner: 'company', kind: 'bank', bank: 'VCB', number: '0071000123456', holder: 'CTY T6', openingBalance: 1_000_000 });
  const tcb = await saveCashAccount(s, { owner: 'personal', kind: 'bank', bank: 'TCB', number: '19037788', holder: 'NGUYEN VAN A' });
  const add = (id: string, flow: 'Thu' | 'Chi', date: string, amount: number, memo: string, x: object) =>
    appendCashTx(s, '', company(s), { id, flow, kind: 'inv', date, amount, memo, ...x }, 'web', accounts(s));
  await add('e0', 'Thu', '20261101', 300_000, 'Tháng trước', { accountId: vcb.id });
  await add('e1', 'Thu', '20261201', 500_000, 'Khoản VCB', { accountId: vcb.id });
  await add('e2', 'Chi', '20261202', 200_000, 'Khoản TCB', { accountId: tcb.id });
  await add('e3', 'Chi', '20261203', 70_000, 'Khoản cũ', { cashAccount: '1121' });
  const book = s.bookSync();
  const all = async (o: object) => {
    const z = await unzip(bookWorkbook(book, { from: '20261201', to: '20261231', scope: 'cash', meta: { company: book.company }, ...o }));
    return [...z.entries()].filter(([k]) => /sheets\/|sharedStrings/.test(k)).map(([, v]) => new TextDecoder().decode(v)).join('\n');
  };
  const x = await all({});
  for (const t of ['Vietcombank', '0071000123456', 'CTY T6', 'Techcombank', '19037788', 'NGUYEN VAN A', 'Cá nhân', 'Ngân hàng (chưa gán)', '1300000', '1800000']) assert.ok(x.includes(t), t);
  const one = await all({ account: vcb.id });
  assert.ok(one.includes('Khoản VCB') && !one.includes('Khoản TCB') && !one.includes('19037788'));
  const oneFull = await all({ account: vcb.id, scope: 'full' });
  assert.ok(!oneFull.includes('Khoản TCB') && !oneFull.includes('19037788'), 'một tài khoản: không kèm sheet của cả sổ');
  assert.equal(bookExportName({ name: 'Cty' }, '20261201', '20261231', 'cong ty psi'), 'So_ke_toan_Cty_cong-ty-psi_20261201_20261231.xlsx');
  assert.equal(bookExportName({ name: '' }, 'a', 'b'), 'So_ke_toan_cong-ty_a_b.xlsx');
  const full = await all({ scope: 'full' });
  assert.ok(!full.includes(vcb.id) && !full.includes(tcb.id), 'không lộ tk_…');
});

test('Excel: cột thuế suất và VAT đầu ra / đầu vào theo hoá đơn; khoản không hoá đơn để trống', async () => {
  const s = await localStore();
  const add = (id: string, flow: 'Thu' | 'Chi', kind: 'inv' | 'chi_phi', amount: number, vatRate?: string) =>
    appendCashTx(s, '', company(s), { id, flow, kind, date: '20261210', amount, memo: id, cashAccount: '1111', ...(vatRate ? { vatRate } : {}) });
  await add('ban', 'Thu', 'inv', 1_100_000, '10');
  await add('mua', 'Chi', 'inv', 2_160_000, '8');
  await add('xe', 'Chi', 'chi_phi', 50_000);
  const book = s.bookSync();
  const z = await unzip(bookWorkbook(book, { from: '20261201', to: '20261231', scope: 'cash', meta: { company: book.company } }));
  const sheet = new TextDecoder().decode(z.get('xl/worksheets/sheet2.xml')!);
  const strings = [...z.entries()].filter(([k]) => /sheets\/|sharedStrings/.test(k)).map(([, v]) => new TextDecoder().decode(v)).join('\n');
  for (const t of ['Thuế suất GTGT', 'VAT đầu ra', 'VAT đầu vào', '10%', '8%']) assert.ok(strings.includes(t), t);
  assert.ok(sheet.includes('>100000<'), 'VAT đầu ra 10% của 1.100.000');
  assert.ok(sheet.includes('>160000<'), 'VAT đầu vào 8% của 2.160.000');
});

test('tag: sửa khoản giữ tag cũ, đổi tag đổi loại chi phí, bỏ tag được; Excel có cột Tag', async () => {
  const s = await localStore();
  await appendCashTx(s, '', company(s), { id: 't1', flow: 'Chi', kind: 'inv', date: '20261205', amount: 108_000, memo: 'Đổ xăng', vatRate: '8', tag: 'xang', cashAccount: '1111' });
  const inv = () => s.bookSync().invoices.find((i) => i.id === 'hdv_t1')!;
  await editCashTx(s, company(s), 't1', { amount: 216_000 });
  assert.equal(inv().tag, 'xang');
  await editCashTx(s, company(s), 't1', { tag: 'vat_tu' });
  assert.equal(inv().expenseType, 'van_phong');
  const book = s.bookSync();
  const z = await unzip(bookWorkbook(book, { from: '20261201', to: '20261231', scope: 'full', meta: { company: book.company } }));
  const text = [...z.entries()].filter(([k]) => /sheets\/|sharedStrings/.test(k)).map(([, v]) => new TextDecoder().decode(v)).join('\n');
  assert.ok(text.includes('>Tag<') && text.includes('>Vật tư<'));
  assert.ok(!text.includes('>vat_tu<'));
  await editCashTx(s, company(s), 't1', { tag: '' });
  assert.equal(cashJournal(s.bookSync()).find((r) => r.base === 't1')!.tag, '');
  assert.equal(inv().expenseType, 'khac');
});
