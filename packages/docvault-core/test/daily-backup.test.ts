// Bản sao đầu ngày (yesterday.json): mỗi ngày ghi một lần khi mở app, chỉ giữ một file; khôi phục / hoàn tác bằng
// một commit mới, đồng bộ sang máy khác.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAILY_FILE, DriveClient, DriveLog, JsonStore, MemoryPersist } from '../src/index.ts';
import { createFakeGoogle } from './fake-sheets.ts';

async function setup() {
  const g = createFakeGoogle();
  const drive = new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: g.fetch, retries: 0 });
  const root = await drive.ensureRoot('PSI_DOCS');
  return { drive, root };
}

async function device(drive: DriveClient, folderId: string, now: () => number, user: string) {
  const log = await DriveLog.open(drive, folderId);
  const store = await JsonStore.open({ persist: new MemoryPersist(), log, bookId: log.bookId, user, now });
  return store;
}

/** Giờ Việt Nam → ms */
const vn = (y: number, m: number, d: number, h: number) => Date.UTC(y, m - 1, d, h - 7);
const other = (id: string, amount: number) => ({ id, date: '20261220', type: 'chi_phi', amount, memo: id, cashAccount: '1111' });
const others = (s: JsonStore) =>
  s
    .bookSync()
    .others.map((o) => `${o.id}:${o.amount}`)
    .sort();

test('bản sao đầu ngày: ghi một lần mỗi ngày, khôi phục về đầu ngày, hoàn tác, máy khác thấy theo', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'bd1');
  let t = vn(2026, 12, 25, 10);
  const now = () => t;
  const web = await device(drive, log.folderId, now, 'web');
  const mob = await device(drive, log.folderId, now, 'mobile');
  const dailyFiles = () => drive.listAll(`${JSON.stringify(log.folderId).replace(/"/g, "'")} in parents and name='${DAILY_FILE}' and trashed=false`);

  // 25/12: lập sổ, nhập 2 khoản. Sổ đã có thay đổi trong ngày → chưa chụp (bản chụp lúc này không phải "đầu ngày").
  await web.initBook({ name: 'Cty D' });
  await web.append('', 'others', [other('o1', 100), other('o2', 200)]);
  await web.sync();
  assert.equal(await log.findDaily(), null);
  assert.equal(await web.previewRestore(), null);

  // 26/12 8h: điện thoại mở app → chụp bản sao của ngày 26. Web mở sau → đã có, không ghi nữa.
  t = vn(2026, 12, 26, 8);
  await mob.sync();
  assert.equal((await log.findDaily())?.day, '20261226');
  await web.sync();
  assert.equal((await dailyFiles()).length, 1);

  // điện thoại nhập sai: xoá o1, sửa o2, thêm o3
  t += 3_600_000;
  await mob.remove('', 'others', (v) => v.id === 'o1');
  await mob.update('', 'others', other('o2', 999));
  await mob.append('', 'others', [other('o3', 5)]);
  await mob.sync();
  await web.sync();
  assert.deepEqual(others(web), ['o2:999', 'o3:5']);

  const p = await web.previewRestore();
  assert.ok(p);
  assert.equal(p.day, '20261226');
  assert.deepEqual([p.added, p.removed, p.changed], [1, 1, 1]);
  assert.deepEqual(p.tables.map((x) => x.table), ['others']);

  // khôi phục trên web → cả hai máy về như đầu ngày
  t += 60_000;
  const r = await web.restoreDaily();
  assert.ok(r);
  assert.deepEqual(others(web), ['o1:100', 'o2:200']);
  await mob.sync();
  assert.deepEqual(others(mob), ['o1:100', 'o2:200']);
  assert.equal(mob.bookSync().company.name, 'Cty D');
  assert.ok((await mob.readLog()).some((l) => l.action === 'Khôi phục dữ liệu'));
  // khôi phục lần nữa: không còn gì để đổi
  assert.deepEqual(await web.previewRestore().then((x) => [x!.added, x!.removed, x!.changed]), [0, 0, 0]);

  // hoàn tác → về lại trạng thái trước khi khôi phục
  t += 60_000;
  await web.undoRestore(r.before);
  await web.sync();
  await mob.sync();
  assert.deepEqual(others(mob), ['o2:999', 'o3:5']);

  // 27/12: điện thoại offline sửa từ 7h rồi mới đồng bộ → giữ bản sao ngày 26, không ghi đè bằng dữ liệu đã sửa
  t = vn(2026, 12, 27, 7);
  await mob.append('', 'others', [other('o4', 1)]);
  await mob.flush();
  await mob.sync();
  await web.sync();
  assert.equal((await log.findDaily())?.day, '20261226');

  // 28/12: mở app → bản sao mới ghi đè vào đúng file cũ
  t = vn(2026, 12, 28, 9);
  await web.sync();
  assert.equal((await log.findDaily())?.day, '20261228');
  assert.equal((await dailyFiles()).length, 1);
  assert.deepEqual(await web.previewRestore().then((x) => [x!.added, x!.removed, x!.changed]), [0, 0, 0]);
});

test('bản sao đầu ngày: khôi phục lấy lại dữ liệu đã "Xoá toàn bộ"', async () => {
  const { drive, root } = await setup();
  const log = await DriveLog.create(drive, root.id, 'bd2');
  let t = vn(2026, 12, 25, 10);
  const web = await device(drive, log.folderId, () => t, 'web');
  await web.initBook({ name: 'Cty E' });
  await web.append('', 'others', [other('a', 1), other('b', 2)]);
  await web.sync();
  t = vn(2026, 12, 26, 8);
  await web.sync();
  t += 60_000;
  await web.truncateAll();
  await web.sync();
  assert.deepEqual(others(web), []);
  t += 60_000;
  await web.restoreDaily();
  assert.deepEqual(others(web), ['a:1', 'b:2']);
  // máy mới mở sổ cũng thấy dữ liệu đã lấy lại
  const fresh = await device(drive, log.folderId, () => t, 'new');
  await fresh.sync();
  assert.deepEqual(others(fresh), ['a:1', 'b:2']);
});
