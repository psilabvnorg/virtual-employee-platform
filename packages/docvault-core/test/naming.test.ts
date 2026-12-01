import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildFileName,
  folderPath,
  fromAppProperties,
  isValidYmd,
  lastSegment,
  parseFileName,
  quarterOf,
  slugify,
  toAppProperties,
  toYmd,
  uniqueName,
} from '../src/index.ts';

test('slugify bỏ dấu tiếng Việt, viết thường, nối bằng _', () => {
  assert.equal(slugify('Buffet Sen'), 'buffet_sen');
  assert.equal(slugify('Mẹc trắng 30B-501.12'), 'mec_trang_30b_501_12');
  assert.equal(slugify('  Đường   Láng — ĐỐNG ĐA  '), 'duong_lang_dong_da');
  assert.equal(slugify('Ăn uống'), 'an_uong');
  assert.equal(slugify('Kiểu dáng công nghiệp'), 'kieu_dang_cong_nghiep');
  assert.equal(slugify(''), '');
  assert.equal(slugify(null), '');
  assert.equal(slugify('a'.repeat(80)).length, 60);
  assert.ok(!slugify('x-y').includes('-'), 'không bao giờ có "-" trong một phần của tên');
});

test('tên file đúng các ví dụ trong đặc tả', () => {
  const hd = { category: 'hop_dong_va_hoa_don', date: '20261124', name: 'buffet sen', type: 'an_uong' } as const;
  assert.equal(buildFileName({ ...hd, docType: 'hoa_don' }), '20261124_buffet_sen-an_uong-hoa_don.pdf');
  assert.equal(buildFileName({ ...hd, docType: 'hop_dong' }), '20261124_buffet_sen-an_uong-hop_dong.pdf');
  assert.equal(
    buildFileName({ category: 'hop_dong_va_hoa_don', docType: 'hoa_don', date: '20261125', name: 'mec trang 30b50112', type: 'Xăng' }),
    '20261125_mec_trang_30b50112-xang-hoa_don.pdf',
  );
  assert.equal(
    buildFileName({ category: 'chung_chi', date: '20260507', name: 'Bằng đại học FTU', type: 'bang_diem' }),
    '20260507_bang_dai_hoc_ftu-bang_diem-chung_chi.pdf',
  );
  assert.equal(
    buildFileName({ category: 'chung_chi', date: '20260507', name: 'bằng sáng chế xe thồ', type: 'kieu_dang_cong_nghiep' }),
    '20260507_bang_sang_che_xe_tho-kieu_dang_cong_nghiep-chung_chi.pdf',
  );
});

test('thiếu type → khac, thiếu name → xxx, thiếu loại giấy tờ → khac', () => {
  assert.equal(buildFileName({ category: 'hop_dong_va_hoa_don', docType: 'hoa_don', date: '20261124' }), '20261124_xxx-khac-hoa_don.pdf');
  assert.equal(buildFileName({ category: 'hop_dong_va_hoa_don', date: '20261124', name: '  ', type: '' }), '20261124_xxx-khac-khac.pdf');
  assert.equal(buildFileName({ category: 'khac', date: '20260101', docType: 'hoa_don' }), '20260101_xxx-khac-khac.pdf', 'docType bị bỏ qua ngoài HĐ & HĐ');
  assert.equal(lastSegment({ category: 'giay_to_tuy_than', date: '20260101' }), 'giay_to_tuy_than');
  assert.equal(buildFileName({ category: 'hop_dong_va_hoa_don', docType: 'cccd', type: 'lao_dong', name: 'Nguyễn Văn A', date: '20261201' }), '20261201_nguyen_van_a-lao_dong-cccd.pdf');
});

test('ngày không hợp lệ bị từ chối', () => {
  assert.throws(() => buildFileName({ category: 'khac', date: '2026-11-24' }));
  assert.throws(() => buildFileName({ category: 'khac', date: '20260230' }));
  assert.throws(() => buildFileName({ category: 'nope' as never, date: '20260101' }));
  assert.equal(isValidYmd('20240229'), true);
  assert.equal(isValidYmd('20250229'), false);
});

test('thư mục: HĐ & HĐ theo năm/quý của chính file, category khác để phẳng', () => {
  assert.deepEqual(folderPath({ category: 'hop_dong_va_hoa_don', date: '20261124' }), ['Hop_dong_va_hoa_don', '2026', 'Q4']);
  assert.deepEqual(folderPath({ category: 'hop_dong_va_hoa_don', date: '20260331' }), ['Hop_dong_va_hoa_don', '2026', 'Q1']);
  assert.deepEqual(folderPath({ category: 'hop_dong_va_hoa_don', date: '20260401' }), ['Hop_dong_va_hoa_don', '2026', 'Q2']);
  assert.deepEqual(folderPath({ category: 'chung_chi', date: '20261124' }), ['Chung_chi']);
  assert.deepEqual(folderPath({ category: 'giay_to_tuy_than', date: '20261124' }), ['Giay_to_tuy_than']);
  assert.deepEqual(folderPath({ category: 'khac', date: '20261124' }), ['Khac']);
  assert.deepEqual([1, 3, 4, 6, 7, 9, 10, 12].map((m) => quarterOf(`2026${String(m).padStart(2, '0')}15`)), [1, 1, 2, 2, 3, 3, 4, 4]);
});

test('trùng tên thì thêm _2, _3', () => {
  const n = '20261124_buffet_sen-an_uong-hoa_don.pdf';
  assert.equal(uniqueName(n, []), n);
  assert.equal(uniqueName(n, [n]), '20261124_buffet_sen-an_uong-hoa_don_2.pdf');
  assert.equal(uniqueName(n, [n, '20261124_buffet_sen-an_uong-hoa_don_2.pdf']), '20261124_buffet_sen-an_uong-hoa_don_3.pdf');
  assert.equal(uniqueName(n, new Set(['khac.pdf'])), n);
});

test('đọc ngược meta từ tên file và appProperties', () => {
  assert.deepEqual(parseFileName('20261124_buffet_sen-an_uong-hoa_don.pdf'), {
    category: 'hop_dong_va_hoa_don', docType: 'hoa_don', type: 'an_uong', name: 'buffet_sen', date: '20261124',
  });
  assert.deepEqual(parseFileName('20261124_buffet_sen-an_uong-phu_luc_hop_dong_2.pdf')?.docType, 'phu_luc_hop_dong');
  assert.equal(parseFileName('20260507_bang_dai_hoc_ftu-bang_diem-chung_chi.pdf')?.category, 'chung_chi');
  assert.equal(parseFileName('IMG_0001.pdf'), null);
  assert.equal(parseFileName('20261124_x-y-hop_dong_va_hoa_don.pdf'), null, 'HĐ & HĐ luôn kết thúc bằng loại giấy tờ');

  const meta = { category: 'hop_dong_va_hoa_don', docType: 'hop_dong', name: 'Buffet Sen', type: 'Ăn uống', date: '20261124' } as const;
  const props = toAppProperties(meta);
  assert.deepEqual(props, {
    docvault: '1', dvCategory: 'hop_dong_va_hoa_don', dvDocType: 'hop_dong', dvType: 'an_uong', dvName: 'buffet_sen', dvDate: '20261124', dvYear: '2026', dvQuarter: 'Q4',
  });
  for (const [k, v] of Object.entries(props)) assert.ok(new TextEncoder().encode(k + v).length <= 124, 'giới hạn 124 byte của Drive');
  assert.deepEqual(fromAppProperties(props), { category: 'hop_dong_va_hoa_don', docType: 'hop_dong', type: 'an_uong', name: 'buffet_sen', date: '20261124' });
  assert.equal(fromAppProperties({}), null);
  assert.equal(toAppProperties({ category: 'chung_chi', date: '20260507' }).dvDocType, undefined);
});

test('toYmd nhận Date, chuỗi ISO, chuỗi EXIF', () => {
  assert.equal(toYmd('2026-11-24'), '20261124');
  assert.equal(toYmd('20261124'), '20261124');
  assert.equal(toYmd('2026:11:24 08:15:00'), '20261124');
  assert.equal(toYmd(new Date(2026, 10, 24, 23, 59)), '20261124');
  // 2026-11-24T20:00Z là 25/11 ở Việt Nam (UTC+7)
  assert.equal(toYmd('2026-11-24T20:00:00Z', 'Asia/Ho_Chi_Minh'), '20261125');
  assert.equal(toYmd(new Date('2026-11-24T16:59:00Z'), 'Asia/Ho_Chi_Minh'), '20261124');
  assert.throws(() => toYmd('không phải ngày'));
});
