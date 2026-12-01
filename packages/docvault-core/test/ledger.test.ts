import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ACCOUNTS_TITLE,
  DriveClient,
  LEDGER_PROP,
  LedgerClient,
  LedgerError,
  balanceAfterFormula,
  cellToYmd,
  colLetter,
  dateToSerial,
  formatVnd,
  formatVndInput,
  ledgerSettingsOf,
  loadConfig,
  parseHyperlink,
  parseVnd,
  saveLedgerSettings,
  serialToYmd,
  uniqueTitle,
  uploadReceipt,
  ymdToSerial,
} from '../src/index.ts';
import { createFakeGoogle } from './fake-sheets.ts';

function setup() {
  const g = createFakeGoogle();
  const drive = new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: g.fetch, retries: 0 });
  const ledger = new LedgerClient(drive, { sheetsApiBase: g.sheetsApiBase });
  return { g, drive, ledger };
}

async function withAccount(opening = 5_000_000) {
  const s = setup();
  const root = await s.drive.ensureRoot('PSI_DOCS');
  const folder = await s.drive.ensurePath(root.id, ['So_thu_chi']);
  const { file } = await s.ledger.ensureLedger(folder);
  const acc = await s.ledger.addAccount(file.id, { name: 'Tiền mặt', opening, startDate: '20261201' });
  return { ...s, root, folder, sid: file.id, acc };
}

let n = 0;
const tx = (kind: 'thu' | 'chi', amount: number, extra: Partial<Parameters<LedgerClient['addTransaction']>[2]> = {}) => ({
  id: `id-${++n}`,
  date: '20261201',
  kind,
  amount,
  reason: kind === 'thu' ? 'Thu tiền' : 'Ăn trưa khách',
  source: 'mobile',
  ...extra,
});

// ---------- tiền ----------
test('money: định dạng và đọc VND, chỉ nhận số nguyên dương', () => {
  assert.equal(formatVnd(1250000), '1.250.000');
  assert.equal(formatVnd(0), '0');
  assert.equal(formatVnd(-350000), '-350.000');
  assert.equal(parseVnd('1.250.000'), 1250000);
  assert.equal(parseVnd('1 250 000 đ'), 1250000);
  assert.equal(parseVnd('1,250,000'), 1250000);
  assert.equal(parseVnd(''), null);
  assert.equal(parseVnd('0'), null);
  assert.equal(parseVnd('abc'), null);
  assert.equal(parseVnd('9999999999999999999'), null);
  assert.equal(parseVnd(12.5), null);
  assert.equal(formatVndInput('0012a345'), '12.345');
  assert.equal(formatVndInput(''), '');
});

// ---------- tiện ích schema ----------
test('schema: cột, ngày serial, hyperlink, tên tab', () => {
  assert.deepEqual([0, 25, 26, 27, 701, 702].map(colLetter), ['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  assert.equal(ymdToSerial('19000101'), 2);
  assert.equal(ymdToSerial('20261201'), 46357);
  assert.equal(serialToYmd(46357.75), '20261201');
  assert.equal(cellToYmd(46357), '20261201');
  assert.equal(cellToYmd('01/12/2026'), '20261201');
  assert.equal(cellToYmd('2026-12-1'), '20261201');
  assert.equal(cellToYmd('hôm qua'), null);
  // 2026-12-01 05:00 UTC = 12:00 giờ Việt Nam
  assert.equal(dateToSerial(new Date(Date.UTC(2026, 11, 1, 5, 0, 0))), 46357.5);
  assert.deepEqual(parseHyperlink('=HYPERLINK("https://x/y?a=1","20261201_an-trua")'), { url: 'https://x/y?a=1', label: '20261201_an-trua' });
  assert.deepEqual(parseHyperlink('=hyperlink("u"; "say ""hi""")'), { url: 'u', label: 'say "hi"' });
  assert.equal(parseHyperlink('chữ thường'), null);
  assert.equal(uniqueTitle('Tiền mặt', ['tiền mặt', 'Tiền mặt (2)']), 'Tiền mặt (3)');
  assert.equal(uniqueTitle('a/b:c', []), 'a b c');
  assert.equal(uniqueTitle('_tai_khoan', []), '_tai_khoan (2)');
  assert.match(balanceAfterFormula("Sổ 'A'", 'tk_1', { id: 'A', opening: 'C' }, { amount: 'C', kind: 'B' }), /'Sổ ''A'''!C:C/);
});

// ---------- sổ ----------
test('tạo sổ: Sheets trong thư mục đã chọn, đánh dấu appProperties, tab _Tai_khoan, locale vi_VN; lần sau nhận lại sổ cũ', async () => {
  const { g, drive, ledger } = setup();
  const root = await drive.ensureRoot('PSI_DOCS');
  const folder = await drive.ensurePath(root.id, ['So_thu_chi']);
  const first = await ledger.ensureLedger(folder);
  assert.equal(first.created, true);
  const f = g.drive.files.get(first.file.id)!;
  assert.equal(f.name, 'So_thu_chi');
  assert.deepEqual(f.parents, [folder]);
  assert.equal(f.appProperties![LEDGER_PROP], '1');
  const book = g.books.get(first.file.id)!;
  assert.equal(book.locale, 'vi_VN');
  assert.equal(book.timeZone, 'Asia/Ho_Chi_Minh');
  assert.equal(book.sheets[0].title, ACCOUNTS_TITLE);
  assert.equal(book.sheets[0].protected, 1);
  assert.deepEqual(await ledger.listAccounts(first.file.id), []);

  f.name = 'Sổ của tôi'; // người dùng đổi tên file
  const again = await ledger.ensureLedger(folder);
  assert.equal(again.created, false);
  assert.equal(again.file.id, first.file.id);
  // Thư mục khác thì tạo sổ khác
  const other = await drive.ensurePath(root.id, ['Khac']);
  assert.equal((await ledger.ensureLedger(other)).created, true);
});

test('thêm TK: tab giao dịch có định dạng, kiểm tra dữ liệu, khoá dòng tiêu đề; dòng _Tai_khoan dùng công thức', async () => {
  const { g, ledger, sid, acc } = await withAccount();
  assert.match(acc.id, /^tk_[0-9a-f]{10}$/);
  assert.equal(acc.tabTitle, 'Tiền mặt');
  const tab = g.books.get(sid)!.sheets.find((s) => s.sheetId === acc.sheetId)!;
  assert.equal(tab.title, 'Tiền mặt');
  assert.equal(tab.validations, 3);
  assert.equal(tab.protected, 2);
  assert.equal(tab.rows[0].map((c) => c.v).join('|'), 'Ngày|Loại|Số tiền|Lý do|Phân loại|Hoá đơn|Số dư sau GD|ID|Thời điểm ghi|Nguồn');
  const accRow = g.books.get(sid)!.sheets[0].rows[1];
  assert.equal(accRow[4].f, "=SUMIFS('Tiền mặt'!$C:$C,'Tiền mặt'!$B:$B,\"Thu\")");
  assert.equal(accRow[6].f, '=N(INDEX(C:C,ROW()))+N(INDEX(E:E,ROW()))-N(INDEX(F:F,ROW()))');
  // Tạo tab + ghi dòng TK trong cùng một batchUpdate
  const last = g.batches[g.batches.length - 1] as Record<string, unknown>[];
  assert.ok(last.some((r) => r.addSheet) && last.some((r) => r.appendCells));

  const [listed] = await ledger.listAccounts(sid);
  assert.deepEqual(
    { id: listed.id, name: listed.name, opening: listed.opening, startDate: listed.startDate, balance: listed.balance, totalIn: listed.totalIn, totalOut: listed.totalOut, error: listed.error },
    { id: acc.id, name: 'Tiền mặt', opening: 5_000_000, startDate: '20261201', balance: 5_000_000, totalIn: 0, totalOut: 0, error: undefined },
  );

  // Trùng tên → tab "(2)", tên TK vẫn giữ nguyên
  const acc2 = await ledger.addAccount(sid, { name: 'tiền mặt', opening: 0, startDate: '20261201' });
  assert.equal(acc2.tabTitle, 'tiền mặt (2)');
  assert.equal((await ledger.listAccounts(sid)).length, 2);

  await assert.rejects(ledger.addAccount(sid, { name: '  ', opening: 0, startDate: '20261201' }), LedgerError);
  await assert.rejects(ledger.addAccount(sid, { name: 'X', opening: 1.5, startDate: '20261201' }), LedgerError);
  await assert.rejects(ledger.addAccount(sid, { name: 'X', opening: 0, startDate: '20261332' }), LedgerError);
});

test('thêm giao dịch: số dư cuối kỳ đọc từ công thức, số dư sau GD theo thứ tự dòng, hyperlink hoá đơn', async () => {
  const { g, ledger, sid, acc } = await withAccount(5_000_000);
  await ledger.addTransaction(sid, acc, tx('chi', 350_000, { category: 'an_uong', receipt: { url: 'https://drive.google.com/file/d/f9/view', name: '20261201_an_trua_khach-an_uong-hoa_don.pdf' } }));
  await ledger.addTransaction(sid, acc, tx('thu', 1_000_000, { date: '20261202' }));
  const [a] = await ledger.listAccounts(sid);
  assert.equal(a.totalIn, 1_000_000);
  assert.equal(a.totalOut, 350_000);
  assert.equal(a.balance, 5_650_000);

  assert.equal(g.user.get(sid, 'Tiền mặt', 'G2'), 4_650_000);
  assert.equal(g.user.get(sid, 'Tiền mặt', 'G3'), 5_650_000);
  assert.equal(g.user.get(sid, 'Tiền mặt', 'F2'), '20261201_an_trua_khach-an_uong-hoa_don');
  assert.equal(g.user.get(sid, 'Tiền mặt', 'A2'), 46357);

  const list = await ledger.listTransactions(sid, acc);
  assert.equal(list.length, 2);
  assert.equal(list[0].kind, 'thu'); // ngày 02/12 mới hơn
  assert.equal(list[1].receiptUrl, 'https://drive.google.com/file/d/f9/view');
  assert.equal(list[1].receiptName, '20261201_an_trua_khach-an_uong-hoa_don');
  assert.equal(list[1].category, 'an_uong');
  assert.equal(list[1].source, 'mobile');
  assert.equal(list[1].date, '20261201');
  assert.match(list[1].recordedAt!, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);
  assert.equal((await ledger.listTransactions(sid, acc, 1)).length, 1);

  await assert.rejects(ledger.addTransaction(sid, acc, tx('chi', 0)), LedgerError);
  await assert.rejects(ledger.addTransaction(sid, acc, tx('chi', 10.5)), LedgerError);
});

test('hàng đợi gửi lại cùng ID thì không ghi trùng', async () => {
  const { ledger, sid, acc } = await withAccount(0);
  const t = tx('chi', 50_000);
  assert.deepEqual(await ledger.addTransaction(sid, acc, t), { duplicate: false });
  assert.deepEqual(await ledger.addTransaction(sid, acc, t), { duplicate: true });
  assert.equal((await ledger.listTransactions(sid, acc)).length, 1);
  assert.equal((await ledger.listAccounts(sid))[0].balance, -50_000);
});

test('lý do bắt đầu bằng "=" được ghi nguyên là chữ, không thành công thức', async () => {
  const { g, ledger, sid, acc } = await withAccount(0);
  await ledger.addTransaction(sid, acc, tx('thu', 1000, { reason: '=1+1' }));
  const tab = g.books.get(sid)!.sheets.find((s) => s.sheetId === acc.sheetId)!;
  assert.deepEqual(tab.rows[1][3], { v: '=1+1' });
});

// ---------- người dùng sửa tay trong Google Sheets ----------
test('sửa tay trong Sheets: sửa số tiền, đổi Thu↔Chi, xoá dòng, thêm dòng gõ tay → số dư vẫn đúng', async () => {
  const { g, ledger, sid, acc } = await withAccount(1_000_000);
  await ledger.addTransaction(sid, acc, tx('chi', 100_000));
  await ledger.addTransaction(sid, acc, tx('chi', 200_000));
  await ledger.addTransaction(sid, acc, tx('thu', 50_000));
  const bal = async () => (await ledger.listAccounts(sid))[0].balance;
  assert.equal(await bal(), 750_000);

  g.user.set(sid, 'Tiền mặt', 'C2', 150_000); // sửa số tiền
  assert.equal(await bal(), 700_000);
  g.user.set(sid, 'Tiền mặt', 'B3', 'Thu'); // đổi chi → thu
  assert.equal(await bal(), 1_100_000);
  g.user.deleteRow(sid, 'Tiền mặt', 4); // xoá khoản thu 50.000
  assert.equal(await bal(), 1_050_000);
  // Dòng gõ tay: không có ID, ngày dạng chữ
  g.user.set(sid, 'Tiền mặt', 'A4', '05/12/2026');
  g.user.set(sid, 'Tiền mặt', 'B4', 'Chi');
  g.user.set(sid, 'Tiền mặt', 'C4', 50_000);
  g.user.set(sid, 'Tiền mặt', 'D4', 'Gửi xe');
  assert.equal(await bal(), 1_000_000);
  const list = await ledger.listTransactions(sid, acc);
  assert.equal(list[0].reason, 'Gửi xe');
  assert.equal(list[0].id, null);
  assert.equal(list[0].date, '20261205');
  g.user.set(sid, ACCOUNTS_TITLE, 'C2', 2_000_000); // sửa số dư đầu kỳ
  assert.equal(await bal(), 2_000_000);

  // Giao dịch app ghi sau đó nối vào sau dòng gõ tay
  await ledger.addTransaction(sid, acc, tx('chi', 1));
  assert.equal(await bal(), 1_999_999);
  assert.equal((await ledger.listTransactions(sid, acc)).length, 4);
});

test('sửa tay trong Sheets: đổi tên tab TK và tab _Tai_khoan → app vẫn tìm đúng qua sheetId', async () => {
  const { g, ledger, sid, acc } = await withAccount(0);
  await ledger.addTransaction(sid, acc, tx('thu', 10_000));
  g.user.renameSheet(sid, 'Tiền mặt', 'Két');
  g.user.renameSheet(sid, ACCOUNTS_TITLE, 'Tài khoản');
  const [a] = await ledger.listAccounts(sid);
  assert.equal(a.tabTitle, 'Két');
  assert.equal(a.name, 'Tiền mặt');
  assert.equal(a.balance, 10_000);
  await ledger.addTransaction(sid, a, tx('thu', 5_000));
  assert.equal((await ledger.listAccounts(sid))[0].balance, 15_000);
  assert.equal(g.user.get(sid, 'Két', 'G3'), 15_000);
  assert.equal((await ledger.listTransactions(sid, a)).length, 2);
});

test('sửa tay trong Sheets: đổi thứ tự cột → app ghi/đọc theo tên cột', async () => {
  const { g, ledger, sid, acc } = await withAccount(0);
  await ledger.addTransaction(sid, acc, tx('chi', 10_000, { reason: 'trước' }));
  g.user.swapColumns(sid, 'Tiền mặt', 'D', 'J'); // Lý do ↔ Nguồn
  await ledger.addTransaction(sid, acc, tx('chi', 20_000, { reason: 'sau', date: '20261203' }));
  const tab = g.books.get(sid)!.sheets.find((s) => s.sheetId === acc.sheetId)!;
  assert.equal(tab.rows[2][9].v, 'sau');
  assert.equal(tab.rows[2][3].v, 'mobile');
  const list = await ledger.listTransactions(sid, acc);
  assert.deepEqual(list.map((t) => t.reason), ['sau', 'trước']);
});

test('sửa tay trong Sheets: xoá cột bắt buộc, xoá tab, gõ đè công thức số dư → báo lỗi rõ ràng thay vì số sai', async () => {
  const { g, ledger, sid, acc } = await withAccount(0);
  const acc2 = await ledger.addAccount(sid, { name: 'VCB', opening: 0, startDate: '20261201' });

  g.user.set(sid, ACCOUNTS_TITLE, 'G2', 'không biết'); // gõ đè ô số dư thành chữ
  g.user.deleteSheet(sid, 'VCB');
  const [a1, a2] = await ledger.listAccounts(sid);
  assert.equal(a1.balance, null);
  assert.equal(a1.error, 'formula_error');
  assert.equal(a2.error, 'missing_tab');
  await assert.rejects(ledger.addTransaction(sid, acc2, tx('thu', 1)), (e: unknown) => e instanceof LedgerError && e.code === 'missing_tab');

  g.user.set(sid, 'Tiền mặt', 'C1', 'Tiền'); // đổi tên cột "Số tiền"
  await assert.rejects(ledger.addTransaction(sid, acc, tx('thu', 1)), (e: unknown) => e instanceof LedgerError && e.code === 'structure' && /Số tiền/.test(e.message));
});

// ---------- cấu hình + hoá đơn ----------
test('vị trí sổ lưu trong _docvault_config.json, giữ nguyên tag đã có', async () => {
  const { drive, root, folder, sid } = await withAccount();
  await drive.writeJson(root.id, '_docvault_config.json', { version: 1, customTags: { khac: [{ id: 'abc', label: 'Abc', addedAt: '' }] }, updatedAt: '' });
  await saveLedgerSettings(drive, root.id, { spreadsheetId: sid, folderId: folder });
  const cfg = await loadConfig(drive, root.id);
  assert.equal(ledgerSettingsOf(cfg)!.spreadsheetId, sid);
  assert.equal(cfg.customTags.khac![0].id, 'abc');
  assert.equal(ledgerSettingsOf({ version: 1, customTags: {}, updatedAt: '' }), null);
});

test('ảnh hoá đơn: tải vào Hop_dong_va_hoa_don/<năm>/<quý>/, tên theo quy tắc, appProperties trỏ về giao dịch', async () => {
  const { g, drive, root, acc } = await withAccount();
  const pdf = new TextEncoder().encode('%PDF-1.4\n%%EOF\n');
  const up = await uploadReceipt(drive, root.id, { id: 'tx-1', accountId: acc.id, date: '20261201', reason: 'Ăn trưa khách', category: 'an_uong', kind: 'chi' }, pdf);
  assert.equal(up.path, 'Hop_dong_va_hoa_don/2026/Q4/20261201_an_trua_khach-an_uong-hoa_don.pdf');
  const f = g.drive.files.get(up.id)!;
  assert.equal(f.appProperties!.thuchi_tk, acc.id);
  assert.equal(f.appProperties!.thuchi_id, 'tx-1');
  assert.equal(f.appProperties!.dvDocType, 'hoa_don');
});
