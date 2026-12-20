import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchCash } from '../src/index.ts';

const row = (id: string, memo: string, amount: number, party = '', docNo = '') => ({ id, memo, amount, party, docNo, type: 'Trả tiền hoá đơn' });
const rows = [row('a', 'Xăng méc', 1_000_000), row('b', 'Xăng méc', 900_000), row('c', 'Tiền điện T11', 1_900_000, 'Điện lực Đống Đa', 'HD0042')];
const ids = (q: string) => searchCash(rows, q).map((r) => r.id).join('');

test('tìm thu chi theo tên: không cần dấu, theo đối tác, số hoá đơn', () => {
  assert.equal(ids('xang'), 'ab');
  assert.equal(ids('XĂNG'), 'ab');
  assert.equal(ids('dong da'), 'c');
  assert.equal(ids('hd0042'), 'c');
  assert.equal(ids('  '), 'abc');
  assert.equal(ids('khong co'), '');
});

test('tìm thu chi theo số tiền: có / không dấu ngăn nghìn, gõ dở, kèm tên', () => {
  for (const q of ['1000000', '1.000.000', '1,000,000', '1 000 000', '1.000.000đ', '1.000.000 ₫', '1.0']) assert.equal(ids(q), 'a', q);
  assert.equal(ids('900'), 'b', 'khớp từ đầu số tiền, không lấy 1.900.000');
  assert.equal(ids('xang 900'), 'b');
  assert.equal(ids('t11'), 'c');
});
