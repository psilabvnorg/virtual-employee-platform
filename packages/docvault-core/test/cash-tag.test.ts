import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookFromTables, cashJournal, cashRanges, cashTagLabel, cashTagOf, cashTxRecords, defaultCompany, filterByTag } from '../src/index.ts';

const company = defaultCompany({ name: 'A' });
const base = { id: 'x1', flow: 'Chi' as const, kind: 'inv' as const, date: '20261105', amount: 108000, memo: 'Mua ốc vít', vatRate: '8' };

test('tag được lưu vào hoá đơn, vật tư chọn loại chi phí văn phòng phẩm', () => {
  const r = cashTxRecords(company, { ...base, tag: 'vat_tu' });
  assert.equal(r.purchases[0].tag, 'vat_tu');
  assert.equal(r.purchases[0].expenseType, 'van_phong');
  const book = bookFromTables(company, { purchases: r.purchases, payments: r.payments });
  assert.equal(cashJournal(book)[0].tag, 'vat_tu');
});

test('cashTagOf: tag đã lưu → tên file → loại chi phí; bỏ tag thì không lấy lại từ tên file', () => {
  const files = [{ name: '20261105_oc_vit-xang-hoa_don.pdf' }];
  assert.equal(cashTagOf({ tag: 'an_uong' }, files), 'an_uong');
  assert.equal(cashTagOf({}, files), 'xang');
  assert.equal(cashTagOf({ expenseType: 'dich_vu' }), 'dich_vu');
  assert.equal(cashTagOf({ expenseType: 'khac' }), '');
  assert.equal(cashTagOf({ tag: 'khac', expenseType: 'xang' }, files), '');
  assert.equal(cashTagLabel('vat_tu'), 'Vật tư');
});

test('kỳ theo quý và lọc theo tag', () => {
  const rows = [{ date: '20261105', tag: 'xang' }, { date: '20260301', tag: '' }];
  assert.deepEqual(cashRanges(rows, '20261222').map((r) => r.id), ['all', 'month', 'q20264', 'q20261']);
  assert.equal(filterByTag(rows, '').length, 1);
  assert.equal(filterByTag(rows, 'all').length, 2);
});
