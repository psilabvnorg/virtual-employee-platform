// Dùng thử → Google Drive: ghi thu chi khi chưa kết nối Drive (sổ trong trình duyệt), kết nối Drive rồi mở lại Kế toán
// → sổ tự chuyển lên Drive, khoản đã ghi và file chứng từ được chép sang. Trang Thiết lập riêng (?embed=settings) hiện nơi lưu.
// Chạy: node --experimental-strip-types --no-warnings test/acc-trial-to-drive.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { createFakeGoogle } from '../../packages/docvault-core/test/fake-sheets.ts';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = 3991;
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

  // 1. chưa kết nối Drive → tự vào dùng thử; ghi một khoản chi kèm file chứng từ (trong trình duyệt)
  await page.goto(`${BASE}/?embed=acc#/acc`);
  await waitText('Dùng thử');
  assert.equal(await page.evaluate(() => localStorage.getItem('hdo-acc-mode')), 'trial');
  await page.evaluate(async () => {
    const { g, drive } = ACC.local;
    const folder = await drive.ensurePath(g.rootId, ['Ke_toan', '2026']);
    const f = await drive.uploadFile({ name: 'hoa_don_dien.pdf', parentId: folder, data: new Uint8Array([37, 80, 68, 70, 45]), mimeType: 'application/pdf' });
    await ACC.book.store.append('', 'others', [{ id: 'real_tien_dien', date: '20261205', type: 'chi_phi', amount: 700_000, memo: 'Tiền điện T11', cashAccount: '1111', docUrl: f.webViewLink }]);
    await ACC.book.store.sync();
  });
  const trialLink = await page.evaluate(() => ACC.book.store.rows('others').find((r) => r.id === 'real_tien_dien').docUrl);
  assert.match(trialLink, /^#\/local-file\//);
  assert.ok(![...g.drive.files.values()].some((f) => f.appProperties?.dvKind === 'book'), 'chưa có sổ trên Drive');

  // 2. trang Thiết lập riêng: thẻ nơi lưu nói đang dùng thử
  await page.goto(`${BASE}/?embed=settings#/settings`);
  const storeNow = (label, timeout = 20000) =>
    page.waitForFunction((l) => document.querySelector('[data-el=acc-store] .store-now b')?.textContent === l, { timeout }, label);
  await storeNow('Dùng thử');
  assert.equal(await page.$eval('.sidebar', (e) => getComputedStyle(e).display), 'none', 'trang Thiết lập nhúng không có menu riêng');

  // 3. kết nối Drive (giả lập token) → mở lại trang Thiết lập: sổ tự chuyển lên Drive
  await page.evaluate(() => {
    sessionStorage.setItem('hdo-lite-token', JSON.stringify({ token: 'good', exp: Date.now() + 3600e3 }));
    localStorage.setItem('hdo-lite-drive', '1');
  });
  await page.reload();
  await storeNow('Google Drive', 30000);
  await waitText('✓ Đang dùng', '[data-el=acc-store]');
  assert.equal(await page.evaluate(() => localStorage.getItem('hdo-acc-mode')), 'drive');

  // 4. Kế toán: sổ trên Drive có khoản đã ghi khi dùng thử, file chứng từ đã lên Drive
  await page.goto(`${BASE}/?embed=acc#/acc`);
  await waitText('Tiền điện T11', '#view', 30000);
  await page.waitForFunction(() => ACC.book && ACC.book.key.startsWith('drive|') && ACC.book.store.status.pending === 0, { timeout: 20000 });
  const row = await page.evaluate(() => ACC.book.store.rows('others').find((r) => r.id === 'real_tien_dien'));
  assert.equal(row.amount, 700_000);
  assert.match(row.docUrl, /^https:\/\//, `link chứng từ là link Drive: ${row.docUrl}`);
  const up = [...g.drive.files.values()].find((f) => f.name === 'hoa_don_dien.pdf');
  assert.ok(up, 'file chứng từ đã lên Drive');
  assert.equal(g.drive.pathOf(up.id), 'PSI_DOCS/Ke_toan/2026/hoa_don_dien.pdf');
  const companyName = await page.evaluate(() => ACC.book.store.bookSync().company.name);
  assert.ok(companyName, 'có tên công ty');

  // 5. mở lại lần nữa: không chép trùng
  await page.reload();
  await waitText('Tiền điện T11', '#view', 30000);
  const n = await page.evaluate(() => ACC.book.store.rows('others').filter((r) => r.id === 'real_tien_dien').length);
  assert.equal(n, 1);
  assert.equal([...g.drive.files.values()].filter((f) => f.name.startsWith('hoa_don_dien')).length, 1, 'file không tải lên lần hai');

  // 6. phiên Google hết hạn ở tab mới → màn "Phiên Google đã hết hạn"; đăng nhập ở tab khác (token mới trong
  //    localStorage) → tab này tự tải lại và hiện dữ liệu, không phải bấm gì.
  const p2 = await browser.newPage();
  p2.on('pageerror', (e) => errors.push(e.message));
  await p2.evaluate(() => 0);
  await page.evaluate(() => localStorage.setItem('hdo-lite-token', JSON.stringify({ token: 'good', exp: Date.now() - 1000 })));
  await p2.goto(`${BASE}/?embed=acc#/acc`);
  await p2.waitForSelector('[data-act=relogin]', { timeout: 20000 });
  await page.evaluate(() => localStorage.setItem('hdo-lite-token', JSON.stringify({ token: 'good', exp: Date.now() + 3600e3 })));
  await p2.waitForFunction(() => document.querySelector('#view').innerText.includes('Tiền điện T11'), { timeout: 30000 });
  // tab mới dùng lại token đã lưu (localStorage), không hỏi đăng nhập
  const p3 = await browser.newPage();
  p3.on('pageerror', (e) => errors.push(e.message));
  await p3.goto(`${BASE}/?embed=acc#/acc`);
  await p3.waitForFunction(() => typeof ACC !== 'undefined' && ACC.book && ACC.book.key.startsWith('drive|') && ACC.book.store.rows('others').some((r) => r.id === 'real_tien_dien'), { timeout: 30000 });
  assert.equal(await p3.$('[data-act=relogin]'), null);

  assert.deepEqual(errors, []);
  console.log('acc trial → drive: OK');
} finally {
  await browser.close();
  server.close();
}
