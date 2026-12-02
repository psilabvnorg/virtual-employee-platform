'use strict';
// Kiểm thử đồng bộ Google Drive theo quy tắc lưu trữ chung với app Doc Vault (docvault-core),
// chạy với máy chủ Google giả lập (test/mock-google.js) và Chromium thật (xuất PDF hợp đồng).
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mockGoogle = require('./mock-google');
const tax = require('../server/taxonomy');

const PORT = 3985;
const GPORT = 3986;
const BASE = `http://localhost:${PORT}`;
const G = `http://localhost:${GPORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdo-gdrive-'));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const FOLDER = 'application/vnd.google-apps.folder';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 1. Quy tắc tên file / thư mục (không cần máy chủ) ----------
function unitTests() {
  assert.equal(tax.defaultTagFor('Lao động'), 'lao_dong');
  assert.equal(tax.defaultTagFor('Cho thuê xe'), 'thue_tai_san');
  assert.equal(tax.defaultTagFor('Thuê tài sản'), 'thue_tai_san');
  assert.equal(tax.defaultTagFor('Mua bán'), '');

  const both = [
    { side: 'A', signed_at: '2026-11-24T03:00:00.000Z' },
    { side: 'B', signed_at: '2026-11-24T20:00:00.000Z' }, // 25/11 giờ Việt Nam
  ];
  const c = { kind: 'electronic', doc_type: 'hop_dong', type_tag: '', category: 'Thuê xe', doc_name: '', partner_name: 'Buffet Sen', title: 'HĐ thuê xe' };
  assert.equal(tax.contractDocMeta(c, both.slice(0, 1)), null, 'chưa ký đủ 2 bên thì chưa lên Drive');
  assert.equal(tax.completedAt(both), '2026-11-24T20:00:00.000Z');
  const meta = tax.contractDocMeta(c, both);
  assert.deepEqual(meta, { category: 'hop_dong_va_hoa_don', docType: 'hop_dong', type: 'thue_tai_san', name: 'Buffet Sen', date: '20261125' }, 'ngày = ngày ký xong (giờ VN)');
  assert.deepEqual(tax.placement(meta), { segments: ['Hop_dong_va_hoa_don', '2026', 'Q4'], name: '20261125_buffet_sen-thue_tai_san-hop_dong.pdf' });
  // Phụ lục, tag riêng, tên gợi nhớ riêng
  assert.equal(
    tax.placement(tax.contractDocMeta({ ...c, doc_type: 'phu_luc_hop_dong', type_tag: 'an_uong', doc_name: 'buffet sen' }, both)).name,
    '20261125_buffet_sen-an_uong-phu_luc_hop_dong.pdf'
  );
  // Bản scan: ngày ký, không có thì ngày tải lên
  const scan = { kind: 'scan', doc_type: 'hop_dong', type_tag: '', category: 'Khác', doc_name: '', partner_name: '', title: 'Biên bản', sign_date: '2026-02-10', created_at: '2026-05-01T00:00:00Z' };
  assert.equal(tax.placement(tax.contractDocMeta(scan)).name, '20260210_bien_ban-khac-hop_dong.pdf');
  assert.deepEqual(tax.placement(tax.contractDocMeta({ ...scan, sign_date: null })).segments, ['Hop_dong_va_hoa_don', '2026', 'Q2']);
  // Hoá đơn: thiếu tag / tên thì lấy theo hợp đồng liên kết, không có hợp đồng thì theo đối tác
  const inv = { file_path: 'x', type_tag: '', doc_name: '', partner_name: 'Cây xăng 30', number: 'HD01', issue_date: '2026-07-01' };
  assert.equal(tax.placement(tax.invoiceDocMeta(inv, c)).name, '20260701_buffet_sen-thue_tai_san-hoa_don.pdf');
  assert.equal(tax.placement(tax.invoiceDocMeta({ ...inv, type_tag: 'xang' }, null)).name, '20260701_cay_xang_30-xang-hoa_don.pdf');
  assert.equal(tax.invoiceDocMeta({ ...inv, file_path: null }, c), null, 'hoá đơn chưa có tệp thì không lên Drive');
  assert.equal(tax.stripDupSuffix('a-b-hoa_don_12.pdf'), 'a-b-hoa_don.pdf');
  assert.equal(tax.stripDupSuffix('a-b-hoa_don.pdf'), 'a-b-hoa_don.pdf');
  console.log('✔ Quy tắc tên file, thư mục đều đúng.');
}

// ---------- 2. Đồng bộ thật với Google giả lập ----------
let cookie = '';
async function call(method, url, body, { anon = false } = {}) {
  const opt = { method, headers: anon ? {} : { cookie } };
  if (body instanceof FormData) opt.body = body;
  else if (body !== undefined) {
    opt.headers['content-type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  const res = await fetch(BASE + '/api' + url, opt);
  const set = res.headers.get('set-cookie');
  if (set && !anon) cookie = set.split(';')[0];
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, data: type.includes('json') ? await res.json().catch(() => null) : Buffer.from(await res.arrayBuffer()) };
}
const gstate = async () => (await fetch(`${G}/_state`)).json();
const seed = async (f) => (await (await fetch(`${G}/_seed`, { method: 'POST', body: JSON.stringify(f) })).json()).id;
async function pathOf(fileId) {
  const { files } = await gstate();
  const byId = new Map(files.map((f) => [f.id, f]));
  const parts = [];
  for (let f = byId.get(fileId); f; f = byId.get(f.parents[0])) parts.unshift(f.name);
  return parts.join('/');
}
const fileIdOf = (url) => /\/d\/([^/]+)\//.exec(url)[1];
const fileOfItem = async (key) => (await gstate()).files.find((f) => f.appProperties && f.appProperties.hopdong === key && !f.trashed);
// Kết nối Google như trình duyệt: mở trang đồng ý → Google chuyển về callback → callback chuyển về phần mềm.
async function connect() {
  const { data } = await call('POST', '/gdrive/connect');
  const consent = await fetch(data.url, { redirect: 'manual' });
  const callback = consent.headers.get('location');
  assert.ok(callback.startsWith(`${BASE}/api/gdrive/callback?`), 'Google chuyển về đúng redirect URI');
  const done = await fetch(callback, { redirect: 'manual' });
  return decodeURIComponent(done.headers.get('location'));
}
async function waitSync(minTime) {
  for (let i = 0; i < 100; i++) {
    const { data } = await call('GET', '/gdrive');
    if (!data.syncing && data.lastSyncAt && data.lastSyncAt > minTime) return data;
    await sleep(200);
  }
  throw new Error('quá thời gian chờ đồng bộ tự động');
}
const pdfForm = (fields, name = 'scan.pdf') => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set('file', new Blob(['%PDF-1.4\n%scan\n']), name);
  return fd;
};

async function main() {
  let r = await call('POST', '/auth/register', { email: 'xe@test.vn', password: 'matkhau123', company_name: 'Công ty Xe Chở Hàng' });
  assert.equal(r.status, 200);

  r = await call('GET', '/gdrive');
  assert.equal(r.data.configured, false);
  assert.equal(r.data.connected, false);
  assert.equal(r.data.rootName, 'PSI_DOCS', 'thư mục gốc mặc định dùng chung với app điện thoại');
  assert.equal(r.data.mode, undefined, 'không còn 3 cách xếp thư mục');
  assert.equal(r.data.redirectUri, `${BASE}/api/gdrive/callback`);
  r = await call('POST', '/gdrive/connect');
  assert.equal(r.status, 400, 'chưa có Client ID thì không kết nối được');
  r = await call('PUT', '/gdrive/credentials', { client_id: 'khong-hop-le', client_secret: 'x' });
  assert.equal(r.status, 400);
  r = await call('GET', '/gdrive/token');
  assert.equal(r.status, 400, 'chưa kết nối thì không lấy được token cho trình duyệt');

  // Client Secret sai: Google từ chối, phần mềm báo lỗi rõ ràng.
  r = await call('PUT', '/gdrive/credentials', { client_id: '123-abc.apps.googleusercontent.com', client_secret: 'secret-sai' });
  assert.equal(r.data.configured, true);
  let back = await connect();
  assert.ok(back.startsWith('/#/settings?gdrive=error') && back.includes('invalid_client'), back);

  // App Doc Vault trên điện thoại đã tạo sẵn thư mục gốc và đã tải lên một hợp đồng có đúng tên mà
  // hợp đồng điện tử bên dưới sẽ có khi ký xong hôm nay → web phải dùng lại thư mục và thêm hậu tố _2.
  const today = tax.ymd(new Date().toISOString());
  const year = today.slice(0, 4);
  const quarter = `Q${tax.core.quarterOf(today)}`;
  const expectedC1 = `${today}_cong_ty_b-thue_tai_san-hop_dong.pdf`;
  const mobileRoot = await seed({ name: 'PSI_DOCS', mimeType: FOLDER, appProperties: { docvaultRoot: '1' } });
  const mCat = await seed({ name: 'Hop_dong_va_hoa_don', mimeType: FOLDER, parents: [mobileRoot] });
  const mYear = await seed({ name: year, mimeType: FOLDER, parents: [mCat] });
  const mQ = await seed({ name: quarter, mimeType: FOLDER, parents: [mYear] });
  const mobileFile = await seed({ name: expectedC1, mimeType: 'application/pdf', parents: [mQ], content: '%PDF-mobile', appProperties: { docvault: '1' } });
  // Thư mục trùng tên do người dùng tự tạo (không có appProperties): phần mềm không được nhận nhầm.
  await seed({ name: 'PSI_DOCS', mimeType: FOLDER });

  // Sửa secret (giữ nguyên Client ID) rồi kết nối lại.
  r = await call('PUT', '/gdrive/credentials', { client_id: '123-abc.apps.googleusercontent.com', client_secret: 'secret-dung' });
  r = await call('PUT', '/gdrive/options', { root_name: 'PSI_DOCS', auto_sync: false });
  back = await connect();
  assert.equal(back, '/#/settings?gdrive=connected');
  r = await call('GET', '/gdrive');
  assert.equal(r.data.connected, true);
  assert.equal(r.data.email, 'chu.xe@gmail.com');
  assert.equal(r.data.rootUrl, `https://drive.google.com/drive/folders/${mobileRoot}`, 'dùng lại thư mục gốc do app điện thoại tạo');
  assert.equal(JSON.stringify(r.data).includes('secret-dung'), false, 'không trả Client Secret về trình duyệt');
  const dbText = ['app.db', 'app.db-wal'].map((n) => { try { return fs.readFileSync(path.join(dataDir, n), 'latin1'); } catch { return ''; } }).join('');
  assert.ok(!dbText.includes('secret-dung') && !dbText.includes('rt_good'), 'Client Secret và refresh token được mã hoá trong CSDL');

  // Token cho trang "Lưu tài liệu" (trình duyệt tải thẳng lên Drive bằng docvault-core)
  r = await call('GET', '/gdrive/token');
  assert.equal(r.status, 200);
  assert.ok(r.data.accessToken.startsWith('at_'));
  assert.equal(r.data.rootId, mobileRoot);
  assert.equal(r.data.apiBase, G);

  // Ba tài liệu: hợp đồng điện tử (chưa ký), bản scan HĐLĐ, hoá đơn gắn với hợp đồng điện tử.
  r = await call('POST', '/contracts', { title: 'Cho thuê xe tải', number: '01/2026/HĐ', content: '# HỢP ĐỒNG CHO THUÊ XE\nBên B: **Công ty B**', sign_date: '2026-03-15', department: 'Kinh doanh', category: 'Cho thuê xe', partner_name: 'Công ty B' });
  const c1 = r.data.id;
  assert.equal((await call('GET', `/contracts/${c1}`)).data.type_tag, 'thue_tai_san', 'tag mặc định theo loại hợp đồng');
  r = await call('POST', '/contracts/upload', pdfForm({ sign_date: '2019-06-01', category: 'Lao động', department: 'Nhân sự', doc_name: 'Nguyễn Văn A' }, 'HĐLĐ cũ.pdf'));
  const c2 = r.data.id;
  r = await call('POST', '/invoices', pdfForm({ number: 'HD001', issue_date: '2026-03-20', amount: '1000000', contract_id: String(c1) }, 'hoa-don.pdf'));
  const i1 = r.data.id;

  r = await call('POST', '/gdrive/sync');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.lastResult, { created: 2, updated: 0, moved: 0, removed: 0, unchanged: 0, failed: 0 }, 'hợp đồng chưa ký đủ thì chưa lên Drive');
  assert.equal((await call('GET', `/contracts/${c1}`)).data.drive_url, '');
  const link2 = (await call('GET', `/contracts/${c2}`)).data.drive_url;
  assert.ok(link2.startsWith('https://drive.google.com/file/d/'));
  assert.equal(await pathOf(fileIdOf(link2)), 'PSI_DOCS/Hop_dong_va_hoa_don/2019/Q2/20190601_nguyen_van_a-lao_dong-hop_dong.pdf');
  let inv = await fileOfItem(`invoice:${i1}`);
  assert.equal(await pathOf(inv.id), 'PSI_DOCS/Hop_dong_va_hoa_don/2026/Q1/20260320_cong_ty_b-thue_tai_san-hoa_don.pdf', 'hoá đơn lấy tên + tag của hợp đồng');
  assert.equal(inv.mimeType, 'application/pdf');
  assert.deepEqual(
    { ...inv.appProperties },
    { docvault: '1', dvCategory: 'hop_dong_va_hoa_don', dvDocType: 'hoa_don', dvType: 'thue_tai_san', dvName: 'cong_ty_b', dvDate: '20260320', dvYear: '2026', dvQuarter: 'Q1', hopdong: `invoice:${i1}` },
    'metadata ghi vào appProperties để app điện thoại tìm được'
  );
  let st = await gstate();
  assert.equal(st.files.filter((f) => f.name === 'Hop_dong_va_hoa_don').length, 1, 'dùng lại thư mục category do app điện thoại tạo');

  // Ký đủ 2 bên: bên A ký trong phần mềm, đối tác ký qua liên kết → hợp đồng lên Drive dạng PDF.
  r = await call('POST', '/signatures', { kind: 'signature', name: 'Chữ ký', image: PNG });
  r = await call('POST', `/contracts/${c1}/sign`, { signature_id: r.data.id, signer_name: 'Nguyễn Văn A' });
  r = await call('POST', '/gdrive/sync');
  assert.equal(r.data.lastResult.created, 0, 'mới một bên ký: vẫn chưa lên Drive');
  r = await call('POST', `/contracts/${c1}/send`, { partner_email: 'b@test.vn' });
  r = await call('POST', `/share/${r.data.token}/sign`, { signer_name: 'Lê Thị B', signer_title: 'Giám đốc', signature_img: PNG, agree: true }, { anon: true });
  assert.equal(r.data.status, 'completed');
  r = await call('POST', '/gdrive/sync');
  assert.equal(r.data.lastResult.created, 1, JSON.stringify(r.data));
  const d1 = (await call('GET', `/contracts/${c1}`)).data;
  assert.ok(d1.completed_at);
  assert.equal(d1.drive_name, expectedC1);
  const id1 = fileIdOf(d1.drive_url);
  assert.equal(await pathOf(id1), `PSI_DOCS/Hop_dong_va_hoa_don/${year}/${quarter}/${expectedC1.replace(/\.pdf$/, '_2.pdf')}`, 'trùng tên với tệp của app điện thoại → _2; ngày = ngày ký xong');
  st = await gstate();
  const f1 = st.files.find((f) => f.id === id1);
  assert.equal(f1.mimeType, 'application/pdf', 'hợp đồng điện tử là PDF, không còn là Google Docs');
  assert.equal(f1.appProperties.dvDocType, 'hop_dong');
  assert.equal(st.files.find((f) => f.id === mobileFile).trashed, false, 'không đụng tới tệp của app điện thoại');
  const pdf1 = await (await fetch(`${G}/_content?id=${id1}`)).arrayBuffer();
  assert.equal(Buffer.from(pdf1).subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf1.byteLength > 3000, 'PDF do Chromium dựng');
  r = await call('GET', `/contracts/${c1}/pdf`);
  assert.equal(r.status, 200);
  assert.match(r.type, /application\/pdf/);
  assert.equal(r.data.subarray(0, 5).toString(), '%PDF-');

  // Đồng bộ lại khi không có thay đổi: không tạo thêm gì.
  const countBefore = st.files.length;
  r = await call('POST', '/gdrive/sync');
  assert.equal(r.data.lastResult.unchanged, 3);
  assert.equal((await gstate()).files.length, countBefore);

  // Đổi tên gợi nhớ → đổi tên tệp sẵn có (giữ nguyên ID).
  r = await call('PUT', `/contracts/${c2}`, { title: 'HĐLĐ cũ', sign_date: '2019-06-01', category: 'Lao động', department: 'Nhân sự', doc_name: 'Trần Thị B' });
  // Đổi type tag của hoá đơn → đổi tên tệp hoá đơn.
  const fd = new FormData();
  for (const [k, v] of Object.entries({ number: 'HD001', issue_date: '2026-03-20', amount: '1000000', contract_id: String(c1), type_tag: 'Xăng' })) fd.set(k, v);
  r = await call('PUT', `/invoices/${i1}`, fd);
  r = await call('POST', '/gdrive/sync');
  assert.equal(r.data.lastResult.moved, 2, JSON.stringify(r.data.lastResult));
  assert.equal(await pathOf(fileIdOf(link2)), 'PSI_DOCS/Hop_dong_va_hoa_don/2019/Q2/20190601_tran_thi_b-lao_dong-hop_dong.pdf');
  assert.equal(await pathOf(inv.id), 'PSI_DOCS/Hop_dong_va_hoa_don/2026/Q1/20260320_cong_ty_b-xang-hoa_don.pdf');
  assert.equal((await fileOfItem(`invoice:${i1}`)).appProperties.dvType, 'xang', 'appProperties cập nhật theo');

  // Phụ lục hợp đồng: tạo từ hợp đồng gốc, tự là loại "phu_luc_hop_dong".
  r = await call('POST', '/contracts', { parent_id: c1, title: 'Phụ lục 01', content: 'Sửa điều 2', category: 'Cho thuê xe', partner_name: 'Công ty B' });
  const a1 = r.data.id;
  const appendix = (await call('GET', `/contracts/${a1}`)).data;
  assert.equal(appendix.doc_type, 'phu_luc_hop_dong');
  assert.equal(appendix.parent.id, c1);
  assert.deepEqual((await call('GET', `/contracts/${c1}`)).data.appendices.map((x) => x.id), [a1]);
  r = await call('POST', '/contracts', { parent_id: 999999, title: 'x', content: 'y' });
  assert.equal(r.status, 400);

  // Xoá hoá đơn → tệp vào thùng rác.
  r = await call('DELETE', `/invoices/${i1}`);
  r = await call('POST', '/gdrive/sync');
  assert.equal(r.data.lastResult.removed, 1);
  assert.equal((await gstate()).files.find((f) => f.id === inv.id).trashed, true);

  // Người dùng lỡ xoá hẳn một tệp trên Drive → lượt đồng bộ thủ công tải lại.
  await fetch(`${G}/_delete?id=${fileIdOf(link2)}`);
  r = await call('POST', '/gdrive/sync');
  assert.equal(r.data.lastResult.created + r.data.lastResult.updated, 1);
  const link2b = (await call('GET', `/contracts/${c2}`)).data.drive_url;
  assert.equal(await pathOf(fileIdOf(link2b)), 'PSI_DOCS/Hop_dong_va_hoa_don/2019/Q2/20190601_tran_thi_b-lao_dong-hop_dong.pdf');

  // Xoá cả thư mục gốc trên Drive → tạo thư mục gốc mới (gắn docvaultRoot=1) và tải lại toàn bộ.
  await fetch(`${G}/_delete?id=${mobileRoot}`);
  r = await call('POST', '/gdrive/sync');
  assert.equal(r.data.lastResult.created, 2, JSON.stringify(r.data.lastResult));
  const newRoot = /folders\/(.+)$/.exec(r.data.rootUrl)[1];
  assert.notEqual(newRoot, mobileRoot);
  const rootFile = (await gstate()).files.find((f) => f.id === newRoot);
  assert.equal(rootFile.name, 'PSI_DOCS');
  assert.equal(rootFile.appProperties.docvaultRoot, '1', 'app điện thoại tìm lại được thư mục gốc mới');

  // Tự động đồng bộ sau khi thêm bản scan.
  r = await call('PUT', '/gdrive/options', { root_name: 'PSI_DOCS', auto_sync: true });
  const t0 = new Date().toISOString();
  r = await call('POST', '/contracts/upload', pdfForm({ sign_date: '2026-09-09', category: 'Vận chuyển hàng hoá', department: 'Kinh doanh', partner_name: 'Gỗ Đông Á' }, 'van-chuyen.pdf'));
  const auto = await waitSync(t0);
  assert.equal(auto.lastResult.created, 1, 'tự đồng bộ tài liệu mới');
  assert.equal(auto.syncedCount, 3);
  assert.equal(await pathOf(fileIdOf((await call('GET', `/contracts/${r.data.id}`)).data.drive_url)), 'PSI_DOCS/Hop_dong_va_hoa_don/2026/Q3/20260909_go_dong_a-khac-hop_dong.pdf');

  // Đổi tên thư mục gốc → đổi ngay trên Drive.
  r = await call('PUT', '/gdrive/options', { root_name: 'Kho tài liệu', auto_sync: false });
  assert.equal((await gstate()).files.find((f) => f.id === newRoot).name, 'Kho tài liệu');

  // Ngắt kết nối: thu hồi quyền với Google, giữ nguyên tệp trên Drive.
  r = await call('POST', '/gdrive/disconnect');
  assert.equal(r.data.connected, false);
  assert.ok((await gstate()).revoked.includes('rt_good'));
  r = await call('POST', '/gdrive/sync');
  assert.equal(r.status, 400);
  // Kết nối lại cùng tài khoản Google: không tạo tệp trùng.
  await connect();
  r = await call('POST', '/gdrive/sync');
  assert.equal(r.data.lastResult.created, 0);
  assert.equal(r.data.lastResult.unchanged, 3);

  // Quyền bị thu hồi phía Google: báo cần kết nối lại.
  await fetch(`${G}/_set`, { method: 'POST', body: JSON.stringify({ failRefresh: true }) });
  r = await call('PUT', '/gdrive/credentials', { client_id: '999-xyz.apps.googleusercontent.com', client_secret: 'secret-dung' });
  assert.equal(r.data.connected, false, 'đổi OAuth client thì phải kết nối lại');

  r = await call('GET', '/gdrive/callback?state=gia&code=x');
  console.log('✔ Kiểm thử Google Drive đều đạt.');
}

unitTests();
(async () => {
  const google = await mockGoogle.start(GPORT);
  const env = {
    ...process.env, PORT: String(PORT), DATA_DIR: dataDir, NODE_NO_WARNINGS: '1',
    GOOGLE_AUTH_URL: `${G}/auth`, GOOGLE_TOKEN_URL: `${G}/token`, GOOGLE_REVOKE_URL: `${G}/revoke`, GOOGLE_API_URL: G,
  };
  delete env.GOOGLE_CLIENT_ID;
  delete env.GOOGLE_CLIENT_SECRET;
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  server.stdout.once('data', () => {
    main()
      .catch((err) => {
        console.error(err);
        process.exitCode = 1;
      })
      .finally(() => {
        server.kill();
        google.close();
        google.closeAllConnections();
        setTimeout(() => fs.rmSync(dataDir, { recursive: true, force: true }), 300);
      });
  });
})();
