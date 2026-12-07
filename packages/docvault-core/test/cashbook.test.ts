import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AccountingClient,
  CASHBOOK_FILE_NAME,
  DriveClient,
  appendCashTx,
  buildJournal,
  cashJournal,
  cashTotals,
  cashTxRecords,
  defaultCompany,
  defaultVatOf,
  ensureCashBook,
  resetCashBook,
  loadConfig,
  accountingSettingsOf,
  vatIncluded,
} from '../src/index.ts';
import { createFakeGoogle } from './fake-sheets.ts';

async function setup() {
  const g = createFakeGoogle();
  const drive = new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: g.fetch, retries: 0 });
  const acc = new AccountingClient(drive, { sheetsApiBase: g.sheetsApiBase });
  acc.user = 'mobile';
  const root = await drive.ensureRoot('PSI_DOCS');
  return { g, drive, acc, root };
}

test('vatIncluded tách thuế từ số tiền đã gồm VAT', () => {
  assert.equal(vatIncluded(1_100_000, '10'), 100_000);
  assert.equal(vatIncluded(1_080_000, '8'), 80_000);
  assert.equal(vatIncluded(500_000, 'KCT'), 0);
  assert.equal(vatIncluded(500_000, '0'), 0);
});

test('ensureCashBook: tạo PSI_DOCS/So_thu_chi một lần, máy khác (web / điện thoại) dùng lại đúng file', async () => {
  const { drive, acc, root } = await setup();
  const a = await ensureCashBook(acc, drive, root.id);
  assert.equal(a.created, true);
  assert.equal(a.folderId, root.id);
  const meta = await drive.getFile(a.spreadsheetId, 'id,name,parents');
  assert.equal(meta.name, CASHBOOK_FILE_NAME);
  assert.equal(accountingSettingsOf(await loadConfig(drive, root.id))?.spreadsheetId, a.spreadsheetId);
  // "máy thứ hai": client mới, cùng tài khoản Google
  const b = await ensureCashBook(acc, drive, root.id);
  assert.equal(b.created, false);
  assert.equal(b.spreadsheetId, a.spreadsheetId);
});

test('appendCashTx: có hoá đơn → hoá đơn + thanh toán; không hoá đơn → thu chi khác; gửi lại không ghi trùng', async () => {
  const { drive, acc, root } = await setup();
  const { spreadsheetId: sid } = await ensureCashBook(acc, drive, root.id);
  const company = await acc.readCompany(sid);
  const chi = { id: 'm1', flow: 'Chi' as const, kind: 'inv' as const, date: '20261206', amount: 1_080_000, memo: 'Mua mực in', party: 'Cửa hàng A', cashAccount: '1121', vatRate: '8', docUrl: 'https://drive/x' };
  await appendCashTx(acc, sid, company, chi, 'mobile');
  await appendCashTx(acc, sid, company, chi, 'mobile'); // gửi lại sau khi rớt mạng
  await appendCashTx(acc, sid, company, { id: 'm2', flow: 'Thu', kind: 'thu_khac', date: '20261206', amount: 500_000, memo: 'Thanh lý giấy vụn', cashAccount: '1111' });
  await appendCashTx(acc, sid, company, { id: 'm3', flow: 'Chi', kind: 'luong', date: '20261207', amount: 9_000_000, memo: 'Lương tháng 11', cashAccount: '1121' });

  const book = await acc.readBook(sid);
  assert.equal(book.invoices.length, 1);
  assert.deepEqual([book.invoices[0].net, book.invoices[0].vat, book.invoices[0].total], [1_000_000, 80_000, 1_080_000]);
  assert.equal(book.payments.length, 1);
  assert.equal(book.others.length, 2);

  const rows = cashJournal(book);
  assert.equal(rows.length, 3); // hoá đơn đã trả chỉ hiện 1 dòng
  assert.equal(rows.find((r) => r.memo === 'Mua mực in')?.docUrl, 'https://drive/x');
  assert.deepEqual(cashTotals(rows), { thu: 500_000, chi: 10_080_000 });

  // chế độ đầy đủ dùng ngay dữ liệu này: bút toán cân, VAT đầu vào 1331, lương vào 6422
  const j = buildJournal(book, { through: '20261231' });
  const lines = j.entries.flatMap((e) => e.lines);
  assert.equal(lines.reduce((s, l) => s + l.debit, 0), lines.reduce((s, l) => s + l.credit, 0));
  assert.ok(lines.some((l) => l.account === '1331' && l.debit === 80_000));
  assert.ok(lines.some((l) => l.account === '6422' && l.debit === 9_000_000));
});

test('cashTxRecords từ chối số tiền 0 / thiếu nội dung', () => {
  const company = defaultCompany({});
  assert.throws(() => cashTxRecords(company, { id: 'x', flow: 'Chi', kind: 'chi_phi', date: '20261206', amount: 0, memo: 'a', cashAccount: '1111' }));
  assert.throws(() => cashTxRecords(company, { id: 'x', flow: 'Chi', kind: 'chi_phi', date: '20261206', amount: 10, memo: ' ', cashAccount: '1111' }));
});

test('thuế suất mặc định 8% khi chưa chỉnh; chỉnh ở Thiết lập thì theo Thiết lập', () => {
  assert.equal(defaultVatOf(defaultCompany({})), '8');
  assert.equal(defaultVatOf(null), '8');
  const base = { id: 'v', flow: 'Chi' as const, kind: 'inv' as const, date: '20261207', amount: 1_080_000, memo: 'x', cashAccount: '1121' };
  assert.equal(cashTxRecords(defaultCompany({}), base).purchases[0].vat, 80_000);
  assert.equal(cashTxRecords(defaultCompany({ defaultVat: '10' }), { ...base, amount: 1_100_000 }).purchases[0].vat, 100_000);
});

test('ensureCashBook: sổ dựng dở (file có trên Drive nhưng chưa có tab — vd. Sheets API lúc đó chưa bật) được dựng lại', async () => {
  const { drive, acc, root } = await setup();
  const file = await drive.createFile({
    name: CASHBOOK_FILE_NAME,
    mimeType: 'application/vnd.google-apps.spreadsheet',
    parents: [root.id],
    appProperties: { docvaultAccounting: '1' },
  });
  const s = await ensureCashBook(acc, drive, root.id);
  assert.equal(s.spreadsheetId, file.id);
  assert.equal(s.created, false);
  const company = await acc.readCompany(s.spreadsheetId);
  assert.equal(defaultVatOf(company), '8');
  await appendCashTx(acc, s.spreadsheetId, company, { id: 'r1', flow: 'Thu', kind: 'thu_khac', date: '20261207', amount: 500_000, memo: 'Thu', cashAccount: '1111' }, 'mobile');
  assert.equal(cashJournal(await acc.readBook(s.spreadsheetId)).length, 1);
});

test('resetCashBook: sổ cũ vào Thùng rác, sổ mới trống, giữ thông tin công ty, máy khác theo file mới', async () => {
  const { drive, acc, root } = await setup();
  const a = await ensureCashBook(acc, drive, root.id);
  const c0 = await acc.readCompany(a.spreadsheetId);
  await acc.saveCompany(a.spreadsheetId, { ...c0, name: 'Cty ABC', defaultVat: '10' });
  await appendCashTx(acc, a.spreadsheetId, await acc.readCompany(a.spreadsheetId), { id: 'x1', flow: 'Chi', kind: 'chi_phi', date: '20261207', amount: 200_000, memo: 'Test', cashAccount: '1111' }, 'mobile');
  const r = await resetCashBook(acc, drive, root.id);
  assert.equal(r.trashedId, a.spreadsheetId);
  assert.notEqual(r.spreadsheetId, a.spreadsheetId);
  assert.equal(await drive.alive(a.spreadsheetId), false);
  assert.equal(cashJournal(await acc.readBook(r.spreadsheetId)).length, 0);
  const c1 = await acc.readCompany(r.spreadsheetId);
  assert.equal(c1.name, 'Cty ABC');
  assert.equal(defaultVatOf(c1), '10');
  const b = await ensureCashBook(acc, drive, root.id);
  assert.equal(b.spreadsheetId, r.spreadsheetId);
});
