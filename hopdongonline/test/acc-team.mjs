// Nhân viên & phân quyền (Thiết lập): chủ mời / đổi quyền / thu hồi Gmail nhân viên trên thư mục gốc (permission Drive);
// nhân viên thấy "Sổ công ty được chia sẻ cho bạn", bấm Dùng → Kế toán mở sổ trong thư mục công ty, không có nút xoá dữ liệu cả sổ.
// Chạy: node --experimental-strip-types --no-warnings test/acc-team.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { createFakeGoogle } from '../../packages/docvault-core/test/fake-sheets.ts';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = 3993;
const BASE = `http://localhost:${PORT}`;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.map': 'application/json' };

const g = createFakeGoogle();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, BASE);
  if (url.pathname.startsWith('/__g/') || url.pathname.startsWith('/__s/')) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const target = (url.pathname.startsWith('/__s/') ? 'https://sheets.fake.test' : 'https://fake.test') + url.pathname.slice(4) + url.search;
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => ['authorization', 'content-type'].includes(k)));
    const init = { method: req.method, headers };
    if (body.length) init.body = /multipart/.test(headers['content-type'] || '') ? new Blob([body]) : body.toString('utf8');
    const r = await g.fetch(target, init);
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/octet-stream' });
    res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  if (url.pathname === '/js/config.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(`window.HDO_CONFIG = { mode: 'lite', googleClientId: 'test-client', driveApiBase: '${BASE}/__g', sheetsApiBase: '${BASE}/__s' };`);
    return;
  }
  const file = path.join(PUB, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
  if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, r));

const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const waitText = (text, sel = '#view', timeout = 20000) =>
    page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((el) => el.innerText.includes(t)), { timeout }, text, sel);
  const team = '[data-el=team]';

  // 1. chủ: đăng nhập, trang Thiết lập có thẻ Nhân viên & phân quyền
  await page.goto(`${BASE}/?embed=settings#/settings`);
  await page.evaluate(() => {
    localStorage.setItem('hdo-lite-token', JSON.stringify({ token: 'good', exp: Date.now() + 3600e3 }));
    localStorage.setItem('hdo-lite-drive', '1');
  });
  await page.reload();
  await waitText('là của bạn', team);
  const rootId = await page.evaluate(() => JSON.parse(localStorage.getItem('hdo-lite-root')).id);
  const perms = () => g.drive.files.get(rootId).permissions ?? [];

  // 2. mời nhân viên "Nhập liệu"
  await page.type(`${team} [data-el=invite] input[name=email]`, 'NV1@gmail.com');
  await page.click(`${team} [data-el=invite] button[type=submit]`);
  await waitText('nv1@gmail.com', `${team} [data-el=members]`);
  assert.deepEqual(perms().map((p) => [p.emailAddress, p.role]), [['nv1@gmail.com', 'writer']]);
  assert.equal(g.drive.files.get(rootId).writersCanShare, false, 'nhân viên không chia sẻ tiếp được');
  // mời xong: hiện khung link mời để copy gửi Zalo; email mời của Google cũng chứa link
  await page.waitForSelector(`${team} [data-el=join-link]`, { timeout: 20000 });
  const joinLink = await page.$eval(`${team} [data-el=join-url]`, (i) => i.value);
  assert.match(joinLink, new RegExp(`\\?join=${rootId}&n=`));
  assert.match(await page.$eval(`${team} [data-el=join-link]`, (e) => e.innerText), /nv1@gmail\.com/);
  // nút 🔗 cạnh thành viên: lấy lại link cho người đã mời trước đó
  await page.evaluate(() => document.querySelector('[data-el=team] [data-el=invite-link]').replaceChildren());
  await page.click(`${team} [data-link="nv1@gmail.com"]`);
  assert.equal(await page.$eval(`${team} [data-el=join-url]`, (i) => i.value), joinLink);

  // 3. đổi sang "Chỉ xem", rồi thu hồi
  await page.select(`${team} select[data-role]`, 'reader');
  await page.waitForFunction(() => document.querySelector('[data-el=team] select[data-role]')?.value === 'reader' && !document.querySelector('[data-el=team] select[data-role]').disabled);
  assert.equal(perms()[0].role, 'reader');
  await page.click(`${team} [data-rm]`);
  await page.waitForFunction(() => !document.querySelector('[data-el=team] [data-rm]'));
  assert.equal(perms().length, 0);

  // chủ thấy nút Xoá toàn bộ dữ liệu (để bước 5 kiểm tra nhân viên không thấy là có nghĩa)
  await page.goto(`${BASE}/?embed=acc#/acc/setup`);
  await page.waitForSelector('[data-act=truncate]', { timeout: 20000 });

  // dashboard phân quyền: có sổ rồi → thống kê theo người (dữ liệu mẫu do chủ tạo), lọc kỳ "Tất cả"
  await page.evaluate(async () => {
    await ACC.book.store.transaction('Chi tiền', 'Taxi', (st) => st.append('', 'others', [{ id: 'dash_x', date: DocVault.todayVn(), type: 'chi_phi', amount: 123_000, memo: 'Taxi', cashAccount: '1111' }]));
    await ACC.book.store.sync();
  });
  await page.goto(`${BASE}/?embed=settings#/settings`);
  await page.waitForSelector(`${team} [data-el=dash-users]`, { timeout: 20000 });
  await page.select(`${team} [data-el=dash-period]`, 'all');
  const dash = await page.$$eval(`${team} [data-el=dash-users] tbody tr`, (trs) => trs.map((tr) => [...tr.cells].map((c) => c.innerText.trim())));
  const me = dash.find((r) => r[0].includes('me@example.com'));
  assert.ok(me && Number(me[2]) > 0, `chủ có khoản đã nhập: ${JSON.stringify(dash)}`);
  assert.equal(me[1], 'Chủ sở hữu');
  assert.match(await page.$eval(`${team} [data-el=dash-recent]`, (e) => e.innerText), /Chi tiền/);

  // 4. nhân viên: có thư mục công ty người khác chia sẻ → bấm Dùng
  const t = new Date().toISOString();
  g.drive.files.set('co1', {
    id: 'co1', name: 'PSI_DOCS Cty A', mimeType: 'application/vnd.google-apps.folder', parents: ['root'], trashed: false,
    appProperties: { docvaultRoot: '1' }, createdTime: t, modifiedTime: t, ownedByMe: false, owners: [{ emailAddress: 'chu@ctya.vn', displayName: 'Chủ Cty A' }],
  });
  await page.goto(`${BASE}/?embed=settings#/settings`);
  await page.reload(); // cùng URL với bước trước: goto chỉ đổi hash, không tải lại
  await waitText('Chủ Cty A', team);
  await Promise.all([page.waitForNavigation(), page.click(`${team} [data-use=co1]`)]);
  await waitText('Đang dùng sổ công ty', team);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hdo-lite-root')).id), 'co1');
  assert.equal(await page.$(`${team} [data-el=invite]`), null, 'nhân viên không mời được người khác');

  // 5. Kế toán mở sổ trong thư mục công ty; nhật ký ghi Gmail người nhập; không có nút xoá dữ liệu cả sổ
  await page.goto(`${BASE}/?embed=acc#/acc/setup`);
  await waitText('Nhân viên — nhập liệu');
  await page.waitForSelector('[data-el=share]', { timeout: 20000 });
  const bookFolder = [...g.drive.files.values()].find((f) => f.appProperties?.dvKind === 'book' && g.drive.pathOf(f.id).startsWith('PSI_DOCS Cty A/'));
  assert.ok(bookFolder, 'sổ nằm trong thư mục công ty');
  assert.equal(await page.$('[data-act=truncate]'), null, 'nhân viên không có nút Xoá toàn bộ dữ liệu');
  assert.equal(await page.evaluate(() => ACC.email), 'me@example.com');

  // 6. về thư mục của mình
  await page.goto(`${BASE}/?embed=settings#/settings`);
  await waitText('Về thư mục của tôi', team);
  await Promise.all([page.waitForNavigation(), page.click(`${team} [data-act=use-mine]`)]);
  await waitText('là của bạn', team);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hdo-lite-root')).id), rootId);

  // 6b. link mời: Gmail chưa được mời → báo rõ, không đổi sổ, không tạo thư mục
  const rootsBefore = [...g.drive.files.values()].filter((f) => f.appProperties?.docvaultRoot === '1').length;
  await page.goto(`${BASE}/?join=khong_duoc_moi_123&n=Cty%20X`);
  await waitText('chưa được mời', '[data-el=join]');
  assert.ok(await page.$('[data-act=join-other]'), 'có nút đăng nhập bằng Gmail khác');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hdo-lite-root')).id), rootId);
  assert.equal([...g.drive.files.values()].filter((f) => f.appProperties?.docvaultRoot === '1').length, rootsBefore);

  // 6c. link mời có quyền (chỉ xem) → vào thẳng Kế toán của sổ công ty B, sổ B được nhớ trong danh sách
  g.drive.files.set('co2_folder_id', {
    id: 'co2_folder_id', name: 'PSI_DOCS Cty B', mimeType: 'application/vnd.google-apps.folder', parents: ['root'], trashed: false, readOnly: true,
    appProperties: { docvaultRoot: '1' }, createdTime: t, modifiedTime: t, ownedByMe: false, owners: [{ emailAddress: 'chu@ctyb.vn', displayName: 'Chủ Cty B' }],
  });
  await page.goto(`${BASE}/?join=co2_folder_id&n=Cty%20B&from=Ch%E1%BB%A7%20B`);
  await page.waitForFunction(() => location.search.includes('embed=acc'), { timeout: 20000 });
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hdo-lite-root')).id), 'co2_folder_id');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('hdo-lite-joined')).map((r) => [r.id, r.canEdit])), [['co2_folder_id', false], ['co1', true]]);

  // 6d. Thiết lập: sổ đã tham gia hiện để đổi qua lại; dán link mời vào ô để mở sổ khác
  await page.goto(`${BASE}/?embed=settings#/settings`);
  await waitText('PSI_DOCS Cty A', team);
  await page.type(`${team} [data-el=join-form] input[name=link]`, 'xin chào');
  await page.click(`${team} [data-el=join-form] button[type=submit]`);
  await waitText('Không đọc được link mời', 'body');
  await page.$eval(`${team} [data-el=join-form] input[name=link]`, (i) => (i.value = ''));
  await page.type(`${team} [data-el=join-form] input[name=link]`, `https://drive.google.com/drive/folders/${rootId}`);
  await Promise.all([page.waitForNavigation(), page.click(`${team} [data-el=join-form] button[type=submit]`)]);
  await waitText('là của bạn', team);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hdo-lite-root')).id), rootId);

  // 7. token Google hết hạn (~1 giờ) mà thẻ Drive vẫn "Đã kết nối": thẻ phân quyền có nút Đăng nhập lại (không báo lỗi trơn)
  await page.evaluate(() => localStorage.setItem('hdo-lite-token', JSON.stringify({ token: 'good', exp: Date.now() - 1000 })));
  await page.reload();
  await waitText('Phiên đăng nhập Google đã hết hạn', team);
  assert.ok(await page.$(`${team} [data-act=relogin]`));
  assert.match(await page.$eval('[data-el=drive]', (e) => e.innerText), /Đã kết nối/);
  // đăng nhập lại (ở tab khác) → trang tự vẽ lại, thẻ phân quyền hiện lại
  await page.evaluate(() => {
    localStorage.setItem('hdo-lite-token', JSON.stringify({ token: 'good', exp: Date.now() + 3600e3 }));
    liteAfterLogin();
  });
  await waitText('là của bạn', team);

  assert.deepEqual(errors, []);
  console.log('acc team web: OK');
} finally {
  await browser.close();
  server.close();
}
