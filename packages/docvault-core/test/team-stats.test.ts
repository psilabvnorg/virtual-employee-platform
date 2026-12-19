// Dashboard phân quyền: người nhập từng khoản (RecordRow.by) qua đồng bộ, snapshot; dữ liệu cũ → không rõ.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendCashTx, DriveClient, DriveLog, editCashTx, JsonStore, MemoryPersist, teamDashboard, teamPeriod, userKey } from '../src/index.ts';
import { createFakeGoogle } from './fake-sheets.ts';

const company = (s: JsonStore) => s.bookSync().company;

test('mỗi người nhập bao nhiêu khoản, thu / chi; đồng bộ qua máy khác và máy mới (snapshot)', async () => {
  const g = createFakeGoogle();
  const drive = new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: g.fetch, retries: 0 });
  const root = await drive.ensureRoot('PSI_DOCS');
  const log = await DriveLog.create(drive, root.id, 'bt');
  const dev = async (user: string) => {
    const l = await DriveLog.open(drive, log.folderId);
    return JsonStore.open({ persist: new MemoryPersist(), log: l, bookId: l.bookId, user });
  };
  const chu = await dev('Chu@Cty.vn');
  await chu.initBook({ name: 'Cty', startDate: '20260101' });
  await appendCashTx(chu, '', company(chu), { id: 'a1', flow: 'Thu', kind: 'thu_khac', date: '20261203', amount: 5_000_000, memo: 'Thu nợ', cashAccount: '1111' });
  await chu.sync();
  const nv = await dev('nv1@gmail.com');
  await nv.sync();
  await appendCashTx(nv, '', company(nv), { id: 'b1', flow: 'Chi', kind: 'chi_phi', date: '20261205', amount: 300_000, memo: 'Taxi', cashAccount: '1111' });
  await appendCashTx(nv, '', company(nv), { id: 'b2', flow: 'Chi', kind: 'inv', date: '20261206', amount: 1_100_000, memo: 'Mua giấy', vatRate: '10', cashAccount: '1111' });
  await appendCashTx(nv, '', company(nv), { id: 'b3', flow: 'Chi', kind: 'chi_phi', date: '20261105', amount: 50_000, memo: 'Gửi xe T11', cashAccount: '1111' });
  await nv.sync();
  await chu.sync();

  const dec = teamPeriod('month', '20261219');
  assert.deepEqual(dec, { from: '20261201', to: '20261231' });
  const d = teamDashboard(chu, dec);
  const row = (u: string) => d.users.find((x) => x.user === u)!;
  assert.deepEqual([row('chu@cty.vn').entries, row('chu@cty.vn').thu], [1, 5_000_000]);
  assert.deepEqual([row('nv1@gmail.com').entries, row('nv1@gmail.com').chi, row('nv1@gmail.com').lastEntry], [2, 1_400_000, '20261206']);
  assert.deepEqual(d.total, { entries: 3, thu: 5_000_000, chi: 1_400_000 });
  assert.equal(d.users[0].user, 'nv1@gmail.com', 'nhiều khoản nhất đứng đầu');
  assert.ok(d.recent.length >= 3 && d.recent.every((l, i) => i === 0 || d.recent[i - 1].at >= l.at), 'hoạt động mới nhất trước');
  const one = teamDashboard(chu, { ...dec, recent: 1 });
  assert.equal(one.recent.length, 1);
  assert.equal(one.recentTotal, d.recentTotal);
  assert.deepEqual(one.recent[0], d.recent[0], 'chỉ lấy dòng mới nhất');
  assert.equal(teamDashboard(chu, teamPeriod('all', '20261219')).users.find((x) => x.user === 'nv1@gmail.com')!.entries, 3);

  // chủ sửa khoản của nhân viên → người ghi cuối là chủ
  await editCashTx(chu, company(chu), 'b1', { amount: 350_000 });
  assert.equal(teamDashboard(chu, dec).users.find((x) => x.user === 'chu@cty.vn')!.entries, 2);

  // máy mới mở từ snapshot: vẫn biết ai nhập
  await chu.sync();
  await chu.createSnapshot();
  const moi = await dev('ketoan@gmail.com');
  await moi.sync();
  assert.deepEqual(teamDashboard(moi, dec).total, teamDashboard(chu, dec).total);
  assert.equal(teamDashboard(moi, dec).users.find((x) => x.user === 'nv1@gmail.com')!.entries, 1);
});

test('dữ liệu cũ / app bản cũ (không có người ghi) → nhóm "không rõ" đứng cuối', async () => {
  const s = await JsonStore.open({ persist: new MemoryPersist(), user: 'mobile' });
  await s.initBook({ name: 'Cty', startDate: '20260101' });
  await appendCashTx(s, '', company(s), { id: 'x', flow: 'Chi', kind: 'chi_phi', date: '20261210', amount: 100_000, memo: 'Cũ', cashAccount: '1111' });
  s.user = 'Ke.Toan@Gmail.com';
  await appendCashTx(s, '', company(s), { id: 'y', flow: 'Chi', kind: 'chi_phi', date: '20261211', amount: 200_000, memo: 'Mới', cashAccount: '1111' });
  const d = teamDashboard(s, teamPeriod('month', '20261219'));
  assert.deepEqual(d.users.map((u) => [u.user, u.entries]), [['ke.toan@gmail.com', 1], ['', 1]]);
  assert.equal(userKey(' A@B.CO '), 'a@b.co');
  assert.equal(userKey('Cty TNHH ABC'), '');
});
