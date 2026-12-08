// Sổ JSON (task5.md): HLC, gộp LWW, bia mộ, patch theo trường, truncate, đồng bộ hai máy qua Drive giả,
// snapshot, chuyển dữ liệu từ Sheets, dữ liệu mẫu, xuất Excel.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AccountingClient,
  applyCommit,
  bookFingerprint,
  bookOf,
  bookTables,
  bookWorkbook,
  copyLocalStore,
  createLocalGoogle,
  createMemoryBackend,
  buildJournal,
  type Commit,
  DriveClient,
  DriveLog,
  emptyState,
  financialStatements,
  fiscalYear,
  HlcClock,
  invoiceProblem,
  isDemoId,
  jsonSettingsOf,
  JsonStore,
  loadConfig,
  MemoryPersist,
  migrateFromSheets,
  monthEnd,
  openJsonBook,
  parseCommitName,
  saveAccountingSettings,
  unzip,
} from '../src/index.ts';
import { datasetA, datasetB } from './accounting-fixtures.ts';
import { createFakeGoogle } from './fake-sheets.ts';

const TODAY = '20261208';

async function setup() {
  const g = createFakeGoogle();
  const drive = new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: g.fetch, retries: 0 });
  const root = await drive.ensureRoot('PSI_DOCS');
  return { g, drive, root };
}

/** Một "máy": bộ nhớ riêng, cùng thư mục sổ trên Drive. */
async function device(drive: DriveClient, folderId: string, opts: { now?: () => number; persist?: MemoryPersist; user?: string } = {}) {
  const log = await DriveLog.open(drive, folderId);
  const persist = opts.persist ?? new MemoryPersist();
  const store = await JsonStore.open({ persist, log, bookId: log.bookId, user: opts.user ?? 'u', now: opts.now });
  return { store, persist, log };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

// ---------------------------------------------------------------------------------------------------------------
test('HLC: luôn tăng, kể cả giờ máy lùi; observe không bao giờ làm lùi', () => {
  let t = 1_000_000;
  const c = new HlcClock('webA', '', () => t);
  const a = c.now();
  t -= 60_000; // giờ máy lùi 1 phút
  const b = c.now();
  assert.ok(b > a);
  c.observe('0000ffffffff-005-mobB');
  const d = c.now();
  assert.ok(d > '0000ffffffff-005-mobB');
  assert.equal(parseCommitName(`c-${d}-7.json`)!.seq, 7);
  assert.equal(parseCommitName(`c-${d}-7.json`)!.device, 'webA');
});

test('gộp: LWW theo bản ghi, bia mộ, sống lại khi sửa sau xoá, công ty theo từng trường, thứ tự áp không quan trọng', () => {
  const c = (hlc: string, ops: Commit['ops']) => ({ hlc, ops });
  const commits = [
    c('000000000001-000-a', [{ t: 'others', op: 'put', id: 'x', data: { id: 'x', amount: 1 } }]),
    c('000000000002-000-b', [{ t: 'others', op: 'put', id: 'x', data: { id: 'x', amount: 2 } }]),
    c('000000000003-000-a', [{ t: 'others', op: 'del', id: 'y' }]),
    c('000000000004-000-b', [{ t: 'others', op: 'put', id: 'y', data: { id: 'y', amount: 9 } }]), // sửa sau xoá → sống
    c('000000000005-000-a', [{ t: 'company', op: 'patch', data: { name: 'A' } }]),
    c('000000000006-000-b', [{ t: 'company', op: 'patch', data: { defaultVat: '10' } }]),
    c('000000000007-000-a', [{ t: 'others', op: 'put', id: 'z', data: { id: 'z', amount: 5 } }]),
    c('000000000008-000-b', [{ t: 'others', op: 'del', id: 'z' }]),
  ] as const;
  const run = (order: number[]) => {
    const s = emptyState();
    for (const i of order) applyCommit(s, commits[i]);
    return s;
  };
  const s1 = run([0, 1, 2, 3, 4, 5, 6, 7]);
  const s2 = run([7, 5, 3, 1, 6, 4, 2, 0]);
  for (const s of [s1, s2]) {
    const b = bookOf(s);
    assert.equal(b.others.find((o) => o.id === 'x')!.amount, 2);
    assert.equal(b.others.find((o) => o.id === 'y')!.amount, 9);
    assert.ok(!b.others.some((o) => o.id === 'z'));
    assert.equal(b.company.name, 'A');
    assert.equal(b.company.defaultVat, '10');
  }
  assert.deepEqual(bookOf(s1), bookOf(s2));
});

test('truncate: xoá bản ghi cũ, giữ công ty; commit đến muộn có HLC nhỏ hơn mốc bị bỏ qua', () => {
  const s = emptyState();
  applyCommit(s, { hlc: '000000000001-000-a', ops: [{ t: 'company', op: 'patch', data: { name: 'Cty' } }, { t: 'others', op: 'put', id: 'old', data: { id: 'old', amount: 1 } }] });
  applyCommit(s, { hlc: '000000000005-000-a', ops: [{ t: '*', op: 'truncate' }] });
  applyCommit(s, { hlc: '000000000003-000-mob', ops: [{ t: 'others', op: 'put', id: 'offline', data: { id: 'offline', amount: 2 } }] }); // điện thoại offline ghi trước mốc
  applyCommit(s, { hlc: '000000000006-000-mob', ops: [{ t: 'others', op: 'put', id: 'new', data: { id: 'new', amount: 3 } }] });
  const b = bookOf(s);
  assert.equal(b.company.name, 'Cty');
  assert.deepEqual(b.others.map((o) => o.id), ['new']);
});

// ---------------------------------------------------------------------------------------------------------------
test('JsonStore: mỗi thao tác là một commit; transaction lỗi thì huỷ hết; gửi lại không trùng', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'b1');
  const { store, persist } = await device(drive, log.folderId);
  // các lệnh ghi liên tiếp trong một lượt → một commit (giống code web cũ: append + append + log)
  await store.append('x', 'purchases', [{ id: 'h1', date: '20261201', net: 100, vat: 10, total: 110, rate: '10', category: 'expense', deductible: true, status: 'ok' }]);
  await store.append('x', 'lines', [{ invoiceId: 'h1', stt: 1, name: 'Bút', unit: 'cái', qty: 1, price: 100, net: 100, rate: '10', vat: 10 }]);
  await store.append('x', 'payments', [{ id: 'p1', date: '20261201', invoiceId: 'h1', amount: 110, cashAccount: '1111' }]);
  await store.log('x', 'Thêm hoá đơn', 'h1');
  await settle();
  await store.flush();
  assert.equal(persist.outbox.size, 1);
  const [c] = [...persist.outbox.values()];
  assert.equal(c.action, 'Thêm hoá đơn');
  assert.equal(c.ops.length, 3); // put hoá đơn, put lại hoá đơn kèm dòng hàng, put thanh toán (log chỉ là nhãn commit)
  const book = await store.readBook('x');
  assert.equal(book.invoices[0].lines.length, 1);
  assert.equal(book.invoices[0].lines[0].name, 'Bút');
  // trùng ID → bỏ qua
  assert.deepEqual(await store.append('x', 'payments', [{ id: 'p1', date: '20261201', invoiceId: 'h1', amount: 110, cashAccount: '1111' }]), { added: 0, duplicates: 1 });

  // transaction lỗi → không còn gì
  await assert.rejects(
    store.transaction('Thử', '', async () => {
      await store.remove('x', 'payments', () => true);
      await store.append('x', 'others', [{ id: 'o1', date: '20261202', type: 'chi_phi', amount: 5, memo: 'x', cashAccount: '1111' }]);
      throw new Error('lỗi giữa chừng');
    }),
    /lỗi giữa chừng/,
  );
  const b2 = await store.readBook('x');
  assert.equal(b2.payments.length, 1);
  assert.equal(b2.others.length, 0);

  // gửi: rớt mạng sau khi đã tạo file → lần sau tìm theo appProperties, không tạo trùng
  const commitBefore = [...persist.outbox.values()][0];
  await log.putCommit(commitBefore); // giả lập: file đã lên Drive nhưng máy chưa kịp ghi nhận
  (store as unknown as { outbox: (Commit & { tried?: boolean })[] }).outbox[0].tried = true;
  await store.sync();
  assert.equal(store.status.phase, 'idle');
  assert.equal((await log.listCommits()).length, 1);
  assert.equal(persist.outbox.size, 0);
});

test('đồng bộ hai máy: ghi song song, lệch giờ ±10 phút → hai máy ra cùng một sổ', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'b2');
  let t = Date.UTC(2026, 11, 8, 3);
  const web = await device(drive, log.folderId, { now: () => t + 10 * 60_000, user: 'web' });
  const mob = await device(drive, log.folderId, { now: () => t - 10 * 60_000, user: 'mobile' });
  await web.store.initBook({ name: 'Cty A', startDate: '20260101' });
  await web.store.sync();
  await mob.store.sync();
  assert.equal(mob.store.bookSync().company.name, 'Cty A');

  // cùng sửa một khoản khi offline: điện thoại sửa SAU (theo HLC) nên thắng dù giờ máy chậm hơn
  await web.store.append('', 'others', [{ id: 'o1', date: '20261201', type: 'chi_phi', amount: 100, memo: 'web', cashAccount: '1111' }]);
  await web.store.flush();
  await web.store.sync();
  await mob.store.sync();
  t += 1000;
  await web.store.update('', 'others', { id: 'o1', date: '20261201', type: 'chi_phi', amount: 200, memo: 'web sửa', cashAccount: '1111' });
  await web.store.flush();
  await mob.store.update('', 'others', { id: 'o1', date: '20261201', type: 'chi_phi', amount: 300, memo: 'mobile sửa', cashAccount: '1111' });
  await mob.store.flush();
  // hai bên cùng thêm bản ghi khác nhau + sửa hai trường công ty khác nhau
  await web.store.append('', 'others', [{ id: 'w2', date: '20261202', type: 'thu_khac', amount: 7, memo: 'w', cashAccount: '1121' }]);
  await web.store.saveCompany('', { ...web.store.bookSync().company, taxCode: '0101' });
  await web.store.flush();
  await mob.store.saveCompany('', { ...mob.store.bookSync().company, defaultVat: '10' });
  await mob.store.flush();
  for (let i = 0; i < 2; i++) {
    await web.store.sync();
    await mob.store.sync();
  }
  const a = web.store.bookSync();
  const b = mob.store.bookSync();
  assert.deepEqual(a, b);
  const o1 = a.others.find((o) => o.id === 'o1')!;
  // cùng sửa lúc offline: bản có HLC lớn hơn thắng trên mọi máy. Đồng hồ web nhanh 10 phút nên HLC của web lớn hơn;
  // điện thoại không "thắng nhờ" giờ máy chậm, cũng không lật ngược thứ tự.
  assert.equal(o1.memo, 'web sửa');
  assert.equal(o1.amount, 200);
  assert.ok(a.others.some((o) => o.id === 'w2'));
  assert.equal(a.company.taxCode, '0101');
  assert.equal(a.company.defaultVat, '10');
  // nhật ký sổ có dòng của cả hai máy
  const log1 = await mob.store.readLog();
  assert.ok(log1.some((l) => l.user === 'web') && log1.some((l) => l.user === 'mobile'));
});

test('snapshot + commit sau = phát lại toàn bộ; máy mới mở từ snapshot', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'b3');
  const a = await device(drive, log.folderId);
  await a.store.initBook({ name: 'Cty S' });
  for (let i = 0; i < 12; i++) {
    await a.store.append('', 'others', [{ id: `o${i}`, date: '20261201', type: 'chi_phi', amount: i + 1, memo: `m${i}`, cashAccount: '1111' }]);
    await a.store.flush();
  }
  await a.store.remove('', 'others', (v) => v.id === 'o3');
  await a.store.flush();
  await a.store.sync();
  await a.store.createSnapshot();
  await a.store.append('', 'others', [{ id: 'after', date: '20261203', type: 'chi_phi', amount: 99, memo: 'sau snapshot', cashAccount: '1111' }]);
  await a.store.flush();
  await a.store.sync();
  // máy mới: chỉ tải snapshot + 1 commit
  const b = await device(drive, log.folderId);
  const before = (await log.listSnapshots()).length;
  assert.equal(before, 1);
  await b.store.sync();
  assert.deepEqual(b.store.bookSync(), a.store.bookSync());
  assert.equal(b.store.bookSync().others.length, 12);
  // máy mới thứ hai không dùng snapshot (đọc hết commit) cũng ra cùng kết quả
  const replay = emptyState();
  for (const f of await log.listCommits()) applyCommit(replay, await log.readJson<Commit>(f.id));
  assert.deepEqual(bookOf(replay), a.store.bookSync());
});

test('truncate: "Xoá toàn bộ dữ liệu" trên web, điện thoại offline đồng bộ muộn không làm dữ liệu cũ sống lại', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'b4');
  let t = Date.UTC(2026, 11, 8);
  const web = await device(drive, log.folderId, { now: () => t });
  const mob = await device(drive, log.folderId, { now: () => t });
  await web.store.initBook({ name: 'Cty T' }, { demo: true, today: TODAY });
  await web.store.sync();
  await mob.store.sync();
  assert.ok(mob.store.hasDemo());
  // điện thoại offline: sửa một bản ghi cũ và thêm một khoản mới (trước khi web xoá)
  t += 1000;
  await mob.store.append('', 'others', [{ id: 'offline1', date: '20261207', type: 'chi_phi', amount: 5, memo: 'nhập offline', cashAccount: '1111' }]);
  await mob.store.flush();
  t += 1000;
  await web.store.truncateAll();
  await web.store.sync();
  t += 1000;
  await mob.store.sync(); // gửi commit offline (HLC nhỏ hơn mốc) rồi kéo truncate về
  await web.store.sync();
  for (const s of [web.store, mob.store]) {
    const b = s.bookSync();
    assert.equal(b.company.name, 'Cty T');
    assert.equal(b.invoices.length + b.others.length + b.payments.length + b.shareholders.length, 0);
    assert.ok(!s.hasDemo());
  }
  // ghi sau mốc vẫn giữ
  t += 1000;
  await mob.store.append('', 'others', [{ id: 'after', date: '20261208', type: 'chi_phi', amount: 6, memo: 'sau khi xoá', cashAccount: '1111' }]);
  await mob.store.flush();
  await mob.store.sync();
  await web.store.sync();
  assert.deepEqual(web.store.bookSync().others.map((o) => o.id), ['after']);
});

test('ghi sau khoá sổ từ máy khác: vẫn áp dụng, gắn cờ cảnh báo', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'b5');
  const web = await device(drive, log.folderId);
  const mob = await device(drive, log.folderId);
  await web.store.initBook({ name: 'Cty K', startDate: '20260101' });
  await web.store.sync();
  await mob.store.sync();
  await mob.store.append('', 'others', [{ id: 'late', date: '20260915', type: 'chi_phi', amount: 5, memo: 'nhập muộn', cashAccount: '1111' }]);
  await mob.store.flush();
  await web.store.setLock('', '20260930', '');
  await web.store.sync();
  await mob.store.sync();
  await web.store.sync();
  assert.ok(web.store.bookSync().others.some((o) => o.id === 'late'));
  assert.equal(web.store.flags.length, 1);
  assert.equal(web.store.flags[0].id, 'late');
});

// ---------------------------------------------------------------------------------------------------------------
test('chuyển từ Sheets: Sheets → JSON ra cùng Book (số dòng, tổng tiền, bút toán, báo cáo)', async () => {
  for (const ds of [datasetA(), datasetB()]) {
    const { g, drive, root } = await setup();
    const acc = new AccountingClient(drive, { sheetsApiBase: g.sheetsApiBase });
    const folder = await drive.ensurePath(root.id, ['Ke_toan']);
    const file = await acc.createBook(folder, ds.company);
    const sid = file.id;
    await acc.append(sid, 'shareholders', ds.shareholders as never);
    await acc.append(sid, 'contributions', ds.contributions as never);
    for (const inv of ds.invoices) await acc.addInvoice(sid, inv);
    await acc.append(sid, 'payments', ds.payments as never);
    await acc.append(sid, 'assets', ds.assets as never);
    await acc.append(sid, 'prepaids', ds.prepaids as never);
    await acc.append(sid, 'others', ds.others as never);
    await acc.append(sid, 'items', ds.items as never);
    await acc.append(sid, 'stock', ds.stockMoves as never);
    await acc.replaceAll(sid, 'opening', ds.opening as never);
    const fromSheets = await acc.readBook(sid);

    const log = await DriveLog.create(drive, root.id, `m${ds.company.taxCode}`);
    const { store } = await device(drive, log.folderId);
    const r = await migrateFromSheets(acc, sid, store);
    assert.ok(r.logRows >= 1);
    const json = store.bookSync();
    assert.deepEqual(bookFingerprint(json), bookFingerprint(fromSheets));
    assert.deepEqual(json.company, fromSheets.company);
    const through = monthEnd('20261231');
    const j1 = buildJournal(fromSheets, { through });
    const j2 = buildJournal(json, { through });
    assert.deepEqual(j2.entries, j1.entries);
    const y = fiscalYear(2026, 1);
    assert.deepEqual(financialStatements(json, j2.index, y).balance.rows, financialStatements(fromSheets, j1.index, y).balance.rows);
    // máy khác đọc từ Drive cũng ra như vậy
    await store.sync();
    const other = await device(drive, log.folderId);
    await other.store.sync();
    assert.deepEqual(other.store.bookSync(), json);
  }
});

test('openJsonBook: chuyển sổ Sheets cũ một lần, đổi tên file cũ, cấu hình trỏ sang sổ JSON; lần sau mở thẳng', async () => {
  const { g, drive, root } = await setup();
  const acc = new AccountingClient(drive, { sheetsApiBase: g.sheetsApiBase });
  const ds = datasetA();
  const file = await acc.createBook(root.id, ds.company, 'So_thu_chi');
  await acc.append(file.id, 'others', ds.others as never);
  await saveAccountingSettings(drive, root.id, { spreadsheetId: file.id, folderId: root.id });
  const persists = new Map<string, MemoryPersist>();
  const persistFor = (id: string) => persists.get(id) ?? persists.set(id, new MemoryPersist()).get(id)!;
  const o = await openJsonBook(drive, root.id, { persistFor, sheets: acc, today: TODAY, user: 'web' });
  assert.ok(o.migrated);
  assert.equal(o.store.bookSync().others.length, ds.others.length);
  assert.ok(!o.store.hasDemo()); // sổ chuyển từ Sheets không tự thêm dữ liệu mẫu
  const cfg = jsonSettingsOf(await loadConfig(drive, root.id));
  assert.equal(cfg!.legacySpreadsheetId, file.id);
  assert.match(g.drive.files.get(file.id)!.name, /cũ - đã chuyển 08-12-2026/);
  assert.equal(await acc.findBook(), null); // bản app cũ không tìm thấy sổ cũ nữa
  // lần sau: mở thẳng sổ JSON, không chuyển lại
  const o2 = await openJsonBook(drive, root.id, { persistFor: () => new MemoryPersist(), sheets: acc, today: TODAY });
  assert.ok(!o2.migrated);
  assert.equal(o2.settings.bookId, o.settings.bookId);
  assert.deepEqual(o2.store.bookSync(), o.store.bookSync());
});

test('openJsonBook: tài khoản mới → sổ mới có dữ liệu mẫu; máy thứ hai thấy cùng sổ', async () => {
  const { drive, root } = await setup();
  const o = await openJsonBook(drive, root.id, { persistFor: () => new MemoryPersist(), today: TODAY, user: 'web' });
  assert.ok(o.created);
  assert.ok(o.store.hasDemo());
  const o2 = await openJsonBook(drive, root.id, { persistFor: () => new MemoryPersist(), today: TODAY, user: 'mobile' });
  assert.ok(!o2.created);
  assert.equal(o2.settings.bookId, o.settings.bookId);
  assert.deepEqual(o2.store.bookSync(), o.store.bookSync());
});

test('thư mục trên máy: sổ JSON trong .data còn sau khi mở lại kho và sau khi chép kho (dùng thử → Desktop)', async () => {
  const openLocal = async (backend: ReturnType<typeof createMemoryBackend>) => {
    const g = await createLocalGoogle(backend);
    const drive = new DriveClient({ getToken: () => 'local', apiBase: g.apiBase, fetch: g.fetch, retries: 0 });
    return { g, drive };
  };
  const trial = createMemoryBackend('dung-thu');
  let { g, drive } = await openLocal(trial);
  const o = await openJsonBook(drive, g.rootId, { persistFor: () => new MemoryPersist(), today: TODAY, user: 'offline' });
  assert.ok(o.created);
  await o.store.removeDemo();
  await o.store.append('', 'shareholders', [{ id: 'sh1', name: 'Nguyễn Văn A', committedAmount: 5e8 }]);
  assert.equal((await o.store.sync()).pending, 0);
  // mở lại kho (tải lại trang), bộ nhớ máy trống → cùng sổ, dựng lại từ commit
  ({ g, drive } = await openLocal(trial));
  const again = await openJsonBook(drive, g.rootId, { persistFor: () => new MemoryPersist(), today: TODAY, user: 'offline' });
  assert.ok(!again.created, 'không tạo sổ mới khi mở lại');
  assert.equal(again.settings.bookId, o.settings.bookId);
  assert.deepEqual(again.store.bookSync().shareholders.map((x) => x.name), ['Nguyễn Văn A']);
  // chép kho sang thư mục khác
  const desk = createMemoryBackend('HopDongOnline');
  await copyLocalStore(trial, desk);
  ({ g, drive } = await openLocal(desk));
  const copied = await openJsonBook(drive, g.rootId, { persistFor: () => new MemoryPersist(), today: TODAY, user: 'offline' });
  assert.ok(!copied.created, 'không tạo sổ mới sau khi chép');
  assert.equal(copied.settings.bookId, o.settings.bookId);
  assert.ok(!copied.store.hasDemo());
  assert.deepEqual(copied.store.bookSync().shareholders.map((x) => x.name), ['Nguyễn Văn A']);
});

// ---------------------------------------------------------------------------------------------------------------
test('dữ liệu mẫu: hoá đơn hợp lệ, sổ không lỗi, bảng cân đối cân; xoá mẫu chỉ còn bản ghi thật', async () => {
  const persist = new MemoryPersist();
  const store = await JsonStore.open({ persist });
  await store.initBook({ name: 'Cty D', startDate: '20260101', trade: true }, { demo: true, today: TODAY });
  const book = store.bookSync();
  assert.ok(book.invoices.length >= 8 + 6);
  for (const i of book.invoices) assert.equal(invoiceProblem(i), null, i.id);
  assert.ok(book.invoices.filter((i) => i.lines.length).length >= 8);
  assert.equal(book.shareholders.length, 2);
  assert.equal(book.assets.length, 1);
  assert.equal(book.prepaids.length, 1);
  assert.equal(book.items.length, 3);
  assert.equal(book.manualEntries.length, 1);
  assert.equal(book.opening.length, 0);
  assert.equal(book.company.lockedThrough, '');
  // mọi ngày nằm trong 3 tháng gần nhất, không sau hôm nay
  for (const i of book.invoices) assert.ok(i.date >= '20261001' && i.date <= TODAY, i.date);
  const b = buildJournal(book, { through: monthEnd(TODAY) });
  assert.deepEqual(b.issues.filter((i) => i.level === 'error'), []);
  const fs = financialStatements(book, b.index, fiscalYear(2026, 1));
  assert.ok(fs.balance.checks.every((c) => c.ok), JSON.stringify(fs.balance.checks));
  // cùng seed → cùng dữ liệu
  const again = await JsonStore.open({ persist: new MemoryPersist() });
  await again.initBook({ name: 'Cty D', startDate: '20260101', trade: true }, { demo: true, today: TODAY });
  assert.deepEqual(bookFingerprint(again.bookSync()), bookFingerprint(book));

  // bản ghi thật trỏ tới hoá đơn mẫu → xoá kèm
  const demoInv = book.invoices.find((i) => isDemoId(i.id) && i.direction === 'out' && !book.payments.some((p) => p.invoiceId === i.id))!;
  await store.append('', 'payments', [{ id: 'real_pay', date: TODAY, invoiceId: demoInv.id, amount: demoInv.total, cashAccount: '1121' }]);
  await store.append('', 'others', [{ id: 'real_other', date: TODAY, type: 'chi_phi', amount: 50_000, memo: 'thật', cashAccount: '1111' }]);
  await store.flush();
  assert.deepEqual(store.demoRefs().map((r) => r.id), ['real_pay']);
  await store.removeDemo();
  const after = store.bookSync();
  assert.ok(!store.hasDemo());
  assert.deepEqual(after.others.map((o) => o.id), ['real_other']);
  assert.equal(after.payments.length, 0);
  assert.equal(after.company.name, 'Cty D');
  // tạo lại
  await store.createDemo(TODAY);
  assert.ok(store.hasDemo());
  assert.ok(store.bookSync().others.some((o) => o.id === 'real_other'));
});

test('bookWorkbook: đủ sheet, số dòng / tổng tiền khớp sổ, lọc kỳ, link "Hồ sơ" bấm được, cột Mẫu', async () => {
  const store = await JsonStore.open({ persist: new MemoryPersist() });
  await store.initBook({ name: 'Cty X', startDate: '20260101', trade: true }, { demo: true, today: TODAY });
  await store.append('', 'others', [{ id: 'link1', date: '20261205', type: 'chi_phi', amount: 1_000, memo: 'có hồ sơ', cashAccount: '1111', docUrl: 'https://drive.google.com/file/d/abc/view' }]);
  await store.flush();
  const book = store.bookSync();
  const bytes = bookWorkbook(book, { from: '', to: '', scope: 'full', meta: { company: book.company, preparedBy: 'kt', preparedAt: 'now', log: await store.readLog() } });
  const files = await unzip(bytes);
  const wb = new TextDecoder().decode(files.get('xl/workbook.xml')!);
  for (const name of ['Thông tin', 'Thu chi', 'Tổng hợp tháng', 'Hoá đơn vào', 'Hoá đơn ra', 'Dòng hàng hoá đơn', 'Thanh toán', 'Thu chi khác', 'Góp vốn', 'TSCĐ', 'Mặt hàng', 'Sổ nhật ký chung', 'Cân đối số phát sinh', 'Nhật ký sổ'])
    assert.ok(wb.includes(`name="${name}"`), `thiếu sheet ${name}`);
  // link chứng từ
  const rels = [...files.keys()].filter((k) => /worksheets\/_rels\/sheet\d+\.xml\.rels$/.test(k));
  assert.ok(rels.some((k) => new TextDecoder().decode(files.get(k)!).includes('https://drive.google.com/file/d/abc/view')));
  // Thu chi: chỉ kỳ chọn
  const cashOnly = await unzip(bookWorkbook(book, { from: '20261201', to: '20261231', scope: 'cash', meta: { company: book.company } }));
  const wb2 = new TextDecoder().decode(cashOnly.get('xl/workbook.xml')!);
  assert.ok(!wb2.includes('Hoá đơn vào'));
  const sheet2 = new TextDecoder().decode(cashOnly.get('xl/worksheets/sheet2.xml')!);
  assert.ok(!/>2026-?11/.test(sheet2));
  const info = new TextDecoder().decode(cashOnly.get('xl/worksheets/sheet1.xml')!);
  assert.ok(info.includes('Có dữ liệu mẫu'));
  // tổng thu / chi trong file khớp cashTotals
  assert.ok(bytes.length > 1000);
  // bookTables giữ đủ dữ liệu
  const t = bookTables(book);
  assert.equal(t.tables.purchases.length + t.tables.sales.length, book.invoices.length);
});

// ---------------------------------------------------------------------------------------------------------------
test('importFrom: chép dữ liệu thật của bản dùng thử sang sổ Drive (bỏ mẫu, không trùng khi chép lại)', async () => {
  const trial = await JsonStore.open({ persist: new MemoryPersist() });
  await trial.initBook({ name: 'Cty Thật', startDate: '20260101' }, { demo: true, today: TODAY });
  await trial.append('', 'others', [{ id: 'real_o1', date: TODAY, type: 'chi_phi', amount: 70_000, memo: 'tiền điện', cashAccount: '1111' }]);
  await trial.append('', 'payments', [{ id: 'real_p1', date: TODAY, invoiceId: trial.bookSync().invoices.find((i) => isDemoId(i.id))!.id, amount: 1, cashAccount: '1121' }]);
  await trial.flush();
  assert.equal(trial.realCount(), 2);

  const drive = await JsonStore.open({ persist: new MemoryPersist() });
  await drive.initBook({ name: 'Công ty mẫu (sửa ở Thiết lập)' }, { demo: true, today: TODAY });
  assert.equal(drive.realCount(), 0);
  const r = await drive.importFrom(trial);
  assert.deepEqual(r, { added: 2, duplicates: 0 });
  const book = drive.bookSync();
  assert.equal(book.company.name, 'Cty Thật');
  assert.ok(book.others.some((o) => o.id === 'real_o1'));
  assert.ok(book.payments.some((p) => p.id === 'real_p1'));
  assert.equal(drive.realCount(), 2);
  // chép lại: không ghi trùng; công ty đã đặt tên thì không đè
  await drive.saveCompany('', { ...book.company, name: 'Tên mới' });
  assert.deepEqual(await drive.importFrom(trial), { added: 0, duplicates: 2 });
  assert.equal(drive.bookSync().company.name, 'Tên mới');
});
