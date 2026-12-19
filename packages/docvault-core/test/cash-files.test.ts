// File đính kèm khoản thu chi (bảng cashFiles): nhiều hoá đơn + hợp đồng một khoản, đồng bộ giữa các máy, tương thích
// với link chứng từ cũ (docUrl / pdfUrl).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addCashFile,
  appendCashTx,
  bookWorkbook,
  cashJournal,
  cashTxFiles,
  deleteCashTx,
  DriveClient,
  DriveLog,
  editCashTx,
  JsonStore,
  MemoryPersist,
  removeCashFile,
  unzip,
} from '../src/index.ts';
import { createFakeGoogle } from './fake-sheets.ts';

async function localStore() {
  const store = await JsonStore.open({ persist: new MemoryPersist(), user: 'u' });
  await store.initBook({ name: 'Cty F', startDate: '20260101' });
  return store;
}
const company = (s: JsonStore) => s.bookSync().company;

test('dữ liệu cũ: link chứng từ trên bản ghi là file hoá đơn đầu tiên; xoá được', async () => {
  const s = await localStore();
  await appendCashTx(s, '', company(s), { id: 'o1', flow: 'Chi', kind: 'chi_phi', date: '20261205', amount: 300_000, memo: 'Taxi', cashAccount: '1111', docUrl: 'https://d/old' });
  let files = cashTxFiles(s, 'o1');
  assert.deepEqual(files.map((f) => [f.kind, f.url, !!f.legacy]), [['invoice', 'https://d/old', true]]);
  await removeCashFile(s, 'o1', files[0].id);
  assert.equal(s.rows('others').find((r) => r.id === 'tck_o1')!.docUrl, undefined, 'bỏ link cũ');
  assert.deepEqual(cashTxFiles(s, 'o1'), []);
});

test('nhiều hoá đơn + hợp đồng: hoá đơn đầu ghi vào link cũ, xoá link đó thì chuyển sang hoá đơn còn lại', async () => {
  const s = await localStore();
  await appendCashTx(s, '', company(s), { id: 'h1', flow: 'Chi', kind: 'inv', date: '20261205', amount: 1_100_000, memo: 'Thuê xe', vatRate: '10', cashAccount: '1111' });
  const a = await addCashFile(s, 'h1', { kind: 'invoice', url: 'https://d/inv1', name: 'hd1.pdf', addedAt: '2026-12-05T01:00:00Z' });
  const b = await addCashFile(s, 'h1', { kind: 'invoice', url: 'https://d/inv2', name: 'hd2.pdf', addedAt: '2026-12-05T02:00:00Z' });
  const c = await addCashFile(s, 'h1', { kind: 'contract', url: 'https://d/ct', name: 'hop_dong.pdf', docType: 'hop_dong', addedAt: '2026-12-05T00:00:00Z' });
  const inv = () => s.rows('purchases').find((r) => r.id === 'hdv_h1')!;
  assert.equal(inv().pdfUrl, 'https://d/inv1', 'hoá đơn đầu tiên = link cũ (máy bản cũ / Excel vẫn thấy)');
  assert.deepEqual(cashTxFiles(s, 'h1').map((f) => f.id), [a.id, b.id, c.id], 'hoá đơn trước, hợp đồng sau; không lặp link cũ');
  // gửi lại cùng id: không trùng
  await addCashFile(s, 'h1', { id: a.id, kind: 'invoice', url: 'https://d/inv1' });
  assert.equal(s.rows('cashFiles').length, 3);
  await removeCashFile(s, 'h1', a.id);
  assert.equal(inv().pdfUrl, 'https://d/inv2');
  await removeCashFile(s, 'h1', b.id);
  assert.equal(inv().pdfUrl, undefined);
  assert.deepEqual(cashTxFiles(s, 'h1').map((f) => f.kind), ['contract']);
  // sửa khoản / đổi loại: file vẫn theo khoản (theo ID gốc)
  await editCashTx(s, company(s), 'h1', { amount: 990_000 });
  await editCashTx(s, company(s), 'h1', { kind: 'chi_phi' });
  assert.deepEqual(cashTxFiles(s, 'h1').map((f) => f.url), ['https://d/ct']);
  const row = cashJournal(s.bookSync()).find((r) => r.base === 'h1')!;
  assert.deepEqual(row.files!.map((f) => f.kind), ['contract']);
  // xoá khoản: bản ghi file đi theo
  await deleteCashTx(s, company(s), 'h1');
  assert.equal(s.rows('cashFiles').length, 0);
});

test('hai máy cùng thêm file vào một khoản: đồng bộ giữ cả hai; xoá trên một máy thì máy kia mất theo', async () => {
  const g = createFakeGoogle();
  const drive = new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: g.fetch, retries: 0 });
  const root = await drive.ensureRoot('PSI_DOCS');
  const log = await DriveLog.create(drive, root.id, 'bf');
  const dev = async () => {
    const l = await DriveLog.open(drive, log.folderId);
    return JsonStore.open({ persist: new MemoryPersist(), log: l, bookId: l.bookId, user: 'u' });
  };
  const a = await dev();
  await a.initBook({ name: 'Cty' });
  await appendCashTx(a, '', company(a), { id: 'k', flow: 'Chi', kind: 'inv', date: '20261205', amount: 500_000, memo: 'Mua', cashAccount: '1111' });
  await a.sync();
  const b = await dev();
  await b.sync();
  const fa = await addCashFile(a, 'k', { kind: 'invoice', url: 'https://d/a' });
  const fb = await addCashFile(b, 'k', { kind: 'contract', url: 'https://d/b' });
  await a.sync();
  await b.sync();
  await a.sync();
  assert.deepEqual(new Set(cashTxFiles(a, 'k').map((f) => f.id)), new Set([fa.id, fb.id]));
  assert.deepEqual(a.bookSync(), b.bookSync());
  await removeCashFile(b, 'k', fb.id);
  await b.sync();
  await a.sync();
  assert.deepEqual(cashTxFiles(a, 'k').map((f) => f.id), [fa.id]);
});

test('Excel: cột Hợp đồng, Số file và sheet "File đính kèm"', async () => {
  const s = await localStore();
  await appendCashTx(s, '', company(s), { id: 'x', flow: 'Chi', kind: 'chi_phi', date: '20261210', amount: 200_000, memo: 'Sửa xe', cashAccount: '1111' });
  await addCashFile(s, 'x', { kind: 'invoice', url: 'https://d/i', name: 'bien_lai.pdf' });
  await addCashFile(s, 'x', { kind: 'contract', url: 'https://d/c', name: 'hop_dong_sua_xe.pdf' });
  const b = s.bookSync();
  const z = await unzip(bookWorkbook(b, { from: '20261201', to: '20261231', scope: 'cash', meta: { company: b.company } }));
  const xml = [...z.entries()].filter(([k]) => /sheets\/|sharedStrings|workbook\.xml/.test(k)).map(([, v]) => new TextDecoder().decode(v)).join('\n');
  for (const t of ['Mở hợp đồng', 'https://d/c', 'File đính kèm', 'hop_dong_sua_xe.pdf', 'bien_lai.pdf']) assert.ok(xml.includes(t), t);
});

test('khoản đã sửa ở chế độ đầy đủ (thêm lần thanh toán): vẫn thêm / bỏ được file, không đụng link cũ', async () => {
  const s = await localStore();
  await appendCashTx(s, '', company(s), { id: 'p2', flow: 'Chi', kind: 'inv', date: '20261205', amount: 1_000_000, memo: 'Trả 2 lần', cashAccount: '1111' });
  const pay = s.rows('payments').find((r) => r.id === 'pt_p2')!;
  await s.update('', 'payments', { ...pay, amount: 600_000 });
  await s.append('', 'payments', [{ id: 'pt_p2_b', date: '20261210', invoiceId: 'hdv_p2', amount: 400_000, cashAccount: '1111' }]);
  const f = await addCashFile(s, 'p2', { kind: 'invoice', url: 'https://d/x' });
  assert.equal(s.rows('cashFiles').length, 1, 'file vẫn được ghi');
  assert.equal(s.rows('purchases').find((r) => r.id === 'hdv_p2')!.pdfUrl, undefined, 'không sửa bản ghi kế toán');
  await removeCashFile(s, 'p2', f.id);
  assert.equal(s.rows('cashFiles').length, 0);
});
