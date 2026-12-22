import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CONFIG_FILE,
  DriveClient,
  DriveError,
  addTag,
  buildSearchQuery,
  loadConfig,
  mergeConfigs,
  parseConfig,
  qstr,
  searchDocs,
  tagsFor,
  withTag,
} from '../src/index.ts';
import { createFakeDrive, parseQ } from './fake-drive.ts';

const pdf = new TextEncoder().encode('%PDF-1.4\n%fake\n%%EOF\n');
const client = (fake: ReturnType<typeof createFakeDrive>, token = 'good', refresh?: () => Promise<string>) =>
  new DriveClient({ getToken: () => token, refreshToken: refresh, apiBase: 'https://fake.test', fetch: fake.fetch, retries: 0 });

test('qstr escape dấu nháy và gạch chéo', () => {
  assert.equal(qstr("Tom's \\ file"), "'Tom\\'s \\\\ file'");
  const pred = parseQ(`name=${qstr("Tom's")} and trashed=false`);
  assert.equal(pred({ name: "Tom's", trashed: false } as never), true);
});

test('thư mục gốc: tạo mới gắn docvaultRoot=1, lần sau tìm lại được kể cả khi bị đổi tên', async () => {
  const fake = createFakeDrive();
  const drive = client(fake);
  assert.deepEqual(await drive.findRoots(), []);
  const root = await drive.ensureRoot('PSI_DOCS');
  assert.equal(fake.files.get(root.id)!.appProperties!.docvaultRoot, '1');
  assert.deepEqual(fake.files.get(root.id)!.parents, ['root']);
  fake.files.get(root.id)!.name = 'Tài liệu của tôi'; // người dùng đổi tên trên Drive
  assert.equal((await drive.ensureRoot('PSI_DOCS')).id, root.id);
  // Thư mục cùng tên nhưng người dùng tự tạo (không có appProperties) thì app không nhận.
  await drive.createFolder('PSI_DOCS', 'root');
  assert.equal((await drive.findRoots()).length, 1);
  // "Tạo thư mục gốc mới": thư mục mới nhất được dùng.
  const second = await drive.createRoot('PSI_DOCS_2027');
  assert.equal((await drive.ensureRoot()).id, second.id);
});

test('uploadDoc: tạo đúng cây thư mục, không tạo trùng, trùng tên thì _2, ghi appProperties', async () => {
  const fake = createFakeDrive();
  const drive = client(fake);
  const root = await drive.createRoot('PSI_DOCS');
  const cache = new Map<string, string>();
  const meta = { category: 'hop_dong_va_hoa_don', docType: 'hoa_don', name: 'Buffet Sen', type: 'an_uong', date: '20261124' } as const;

  const a = await drive.uploadDoc({ rootId: root.id, meta, pdf, cache });
  assert.equal(a.path, 'Hop_dong_va_hoa_don/2026/Q4/20261124_buffet_sen-an_uong-hoa_don.pdf');
  assert.equal(fake.pathOf(a.id), 'PSI_DOCS/Hop_dong_va_hoa_don/2026/Q4/20261124_buffet_sen-an_uong-hoa_don.pdf');
  const f = fake.files.get(a.id)!;
  assert.equal(f.mimeType, 'application/pdf');
  assert.deepEqual(f.content, pdf);
  assert.equal(f.appProperties!.dvQuarter, 'Q4');
  assert.equal(f.appProperties!.docvault, '1');

  const b = await drive.uploadDoc({ rootId: root.id, meta, pdf });
  assert.equal(b.name, '20261124_buffet_sen-an_uong-hoa_don_2.pdf');
  const c = await drive.uploadDoc({ rootId: root.id, meta, pdf, cache });
  assert.equal(c.name, '20261124_buffet_sen-an_uong-hoa_don_3.pdf');
  const hd = await drive.uploadDoc({ rootId: root.id, meta: { ...meta, docType: 'hop_dong' }, pdf, cache });
  assert.equal(hd.folderId, a.folderId, 'hợp đồng và hoá đơn cùng quý nằm chung thư mục');

  const folders = [...fake.files.values()].filter((x) => x.mimeType.endsWith('folder'));
  assert.deepEqual(folders.map((x) => x.name).sort(), ['2026', 'Hop_dong_va_hoa_don', 'PSI_DOCS', 'Q4']);

  // File trong thùng rác không tính là trùng tên
  fake.files.get(a.id)!.trashed = true;
  const d = await drive.uploadDoc({ rootId: root.id, meta, pdf, cache });
  assert.equal(d.name, '20261124_buffet_sen-an_uong-hoa_don.pdf');

  const cert = await drive.uploadDoc({ rootId: root.id, meta: { category: 'chung_chi', name: 'Bằng ĐH FTU', type: 'bang_diem', date: '20260507' }, pdf });
  assert.equal(cert.path, 'Chung_chi/20260507_bang_dh_ftu-bang_diem-chung_chi.pdf');
});

test('token hết hạn: làm mới một lần rồi gọi lại; lỗi Drive có status', async () => {
  const fake = createFakeDrive();
  let refreshed = 0;
  const drive = client(fake, 'expired', async () => {
    refreshed++;
    return 'good';
  });
  // getToken vẫn trả token cũ, nên mỗi yêu cầu đều phải làm mới — đủ để kiểm tra luồng 401 → refresh.
  await drive.createRoot('X');
  assert.equal(refreshed, 1);
  const noRefresh = client(fake, 'expired');
  await assert.rejects(noRefresh.findRoots(), (e: unknown) => e instanceof DriveError && e.status === 401);
  await assert.rejects(client(fake).getFile('khong-co'), (e: unknown) => e instanceof DriveError && e.status === 404);
  assert.equal(await client(fake).alive('khong-co'), false);
});

test('tag tự thêm lưu trong _docvault_config.json, gộp không mất tag của máy khác', async () => {
  const fake = createFakeDrive();
  const drive = client(fake);
  const root = await drive.createRoot('PSI_DOCS');
  assert.deepEqual(tagsFor('hop_dong_va_hoa_don', await loadConfig(drive, root.id)).map((t) => t.id), ['an_uong', 'xang', 'thue_tai_san', 'lao_dong', 'dich_vu', 'vat_tu']);

  const { tag } = await addTag(drive, root.id, 'hop_dong_va_hoa_don', 'Văn phòng phẩm');
  assert.equal(tag.id, 'van_phong_pham');
  // Máy thứ hai (web) thêm tag khác: đọc lại trước khi ghi nên tag của máy đầu vẫn còn.
  await addTag(drive, root.id, 'hop_dong_va_hoa_don', 'Sửa xe');
  await addTag(drive, root.id, 'hop_dong_va_hoa_don', 'van phong pham'); // trùng id → không thêm
  await addTag(drive, root.id, 'chung_chi', 'Chứng chỉ IELTS');
  const files = [...fake.files.values()].filter((f) => f.name === CONFIG_FILE);
  assert.equal(files.length, 1, 'chỉ một file cấu hình');
  const cfg = await loadConfig(drive, root.id);
  const ids = tagsFor('hop_dong_va_hoa_don', cfg).map((t) => t.id);
  assert.deepEqual(ids, ['an_uong', 'xang', 'thue_tai_san', 'lao_dong', 'dich_vu', 'vat_tu', 'van_phong_pham', 'sua_xe']);
  assert.equal(tagsFor('hop_dong_va_hoa_don', cfg).find((t) => t.id === 'sua_xe')!.label.vi, 'Sửa xe');
  assert.deepEqual(tagsFor('chung_chi', cfg).filter((t) => t.custom).map((t) => t.id), ['chung_chi_ielts']);
});

test('cấu hình hỏng / gộp cấu hình', () => {
  assert.deepEqual(parseConfig('rác').customTags, {});
  assert.deepEqual(parseConfig({ customTags: { khong_ton_tai: [{ label: 'x' }], khac: 'sai' } }).customTags, {});
  const keep = parseConfig({ customTags: {}, soThuChi: { spreadsheetId: 'abc' } });
  assert.deepEqual(keep.soThuChi, { spreadsheetId: 'abc' }, 'giữ khoá lạ cho tính năng sau');
  const a = withTag(parseConfig({}), 'khac', 'A').config;
  const b = withTag(parseConfig({}), 'khac', 'B').config;
  assert.deepEqual(mergeConfigs(a, b).customTags.khac!.map((t) => t.id), ['a', 'b']);
  assert.throws(() => withTag(parseConfig({}), 'khac', '  !!  '));
});

test('tìm kiếm qua appProperties và tên file', async () => {
  const fake = createFakeDrive();
  const drive = client(fake);
  const root = await drive.createRoot('PSI_DOCS');
  const up = (meta: Record<string, string>) => drive.uploadDoc({ rootId: root.id, meta: meta as never, pdf });
  await up({ category: 'hop_dong_va_hoa_don', docType: 'hoa_don', name: 'Buffet Sen', type: 'an_uong', date: '20261124' });
  await up({ category: 'hop_dong_va_hoa_don', docType: 'hop_dong', name: 'Buffet Sen', type: 'an_uong', date: '20261124' });
  await up({ category: 'hop_dong_va_hoa_don', docType: 'hoa_don', name: 'Mẹc trắng 30B50112', type: 'xang', date: '20260215' });
  await up({ category: 'chung_chi', name: 'Bằng ĐH FTU', type: 'bang_diem', date: '20250507' });
  // File không do Doc Vault tạo (không có appProperties) không xuất hiện.
  await drive.uploadFile({ name: 'ghi-chu.pdf', parentId: root.id, data: pdf, mimeType: 'application/pdf' });

  const names = async (f: Parameters<typeof searchDocs>[1]) => (await searchDocs(drive, f)).map((h) => h.name);
  assert.equal((await names({})).length, 4);
  assert.deepEqual(await names({ category: 'chung_chi' }), ['20250507_bang_dh_ftu-bang_diem-chung_chi.pdf']);
  assert.deepEqual(await names({ year: 2026, quarter: 1 }), ['20260215_mec_trang_30b50112-xang-hoa_don.pdf']);
  assert.deepEqual((await names({ docType: 'hoa_don' })).length, 2);
  assert.deepEqual(await names({ type: 'Xăng' }), ['20260215_mec_trang_30b50112-xang-hoa_don.pdf']);
  assert.deepEqual(await names({ text: 'buffet sen', docType: 'hop_dong' }), ['20261124_buffet_sen-an_uong-hop_dong.pdf']);
  assert.deepEqual(await names({ text: 'MẸC' }), ['20260215_mec_trang_30b50112-xang-hoa_don.pdf']);
  assert.deepEqual(await names({ text: 'không có' }), []);
  const hits = await searchDocs(drive, {});
  assert.deepEqual(hits.map((h) => h.meta!.date), ['20261124', '20261124', '20260215', '20250507'], 'mới nhất trước');
  assert.match(buildSearchQuery({ quarter: 'Q3' }), /value='Q3'/);
});
