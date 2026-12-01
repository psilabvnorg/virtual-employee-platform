// Kiểm thử trang "Thu chi" trên web (bản lite) bằng Chromium thật, với Google Drive + Sheets giả lập
// (packages/docvault-core/test/fake-sheets.ts — có tính công thức, nên kiểm được số dư sau khi sửa tay trong Sheets).
// Chạy: node --experimental-strip-types --no-warnings test/ledger.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { createFakeGoogle } from '../../packages/docvault-core/test/fake-sheets.ts';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = 3987;
const BASE = `http://localhost:${PORT}`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.map': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const g = createFakeGoogle();

// Web tĩnh + Google giả lập cùng origin (không vướng CORS): /__g → Drive, /__s → Sheets.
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
const shotsDir = process.env.LEDGER_SHOTS;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  // Đã "đăng nhập Google" sẵn: token giả trong sessionStorage (bản lite dùng Google Identity Services).
  await page.goto(`${BASE}/`);
  await page.evaluate(() => {
    sessionStorage.setItem('hdo-lite-token', JSON.stringify({ token: 'good', exp: Date.now() + 3600e3 }));
    localStorage.setItem('hdo-lite-drive', '1');
  });
  const waitText = (text, timeout = 15000) => page.waitForFunction((t) => document.querySelector('#view')?.innerText.includes(t), { timeout }, text);
  const toast = () => page.$$eval('.toast', (els) => els.map((e) => e.textContent).join(' | '));

  // 1. Chưa có sổ → tạo sổ trong <gốc>/So_thu_chi
  await page.goto(`${BASE}/#/ledger`);
  await waitText('Tạo sổ thu chi');
  await page.waitForSelector('[data-act=create]:not([disabled])');
  await page.click('[data-act=create]');
  await waitText('Chưa có tài khoản nào');
  const sheetFile = [...g.drive.files.values()].find((f) => f.mimeType === 'application/vnd.google-apps.spreadsheet');
  assert.ok(sheetFile, 'đã tạo file Google Sheets');
  assert.equal(g.drive.pathOf(sheetFile.id), 'PSI_DOCS/So_thu_chi/So_thu_chi');
  const cfgFile = [...g.drive.files.values()].find((f) => f.name === '_docvault_config.json');
  assert.equal(JSON.parse(Buffer.from(cfgFile.content).toString()).ledger.spreadsheetId, sheetFile.id, 'vị trí sổ ghi vào _docvault_config.json cho app điện thoại');
  const sid = sheetFile.id;

  // 2. Thêm TK
  await page.click('[data-act=add-first]');
  await page.waitForSelector('[data-el=acc]');
  await page.type('[data-el=acc] input[name=name]', 'Tiền mặt');
  await page.type('[data-el=acc] input[name=opening]', '5000000');
  assert.equal(await page.$eval('[data-el=acc] input[name=opening]', (i) => i.value), '5.000.000');
  await page.click('[data-el=acc] button[type=submit]');
  await waitText('Thêm khoản thu / chi · Tiền mặt');
  assert.match(page.url(), /#\/ledger\/tk_[0-9a-f]+$/);
  assert.match(await page.$eval('#view', (v) => v.innerText), /5\.000\.000 ₫/);

  // 3. Khoản chi có ảnh hoá đơn (1 ảnh → ghép PDF → tải lên Drive → HYPERLINK trong Sheets)
  const png = path.join(fs.mkdtempSync(path.join(process.env.TMPDIR || process.env.TEMP || '/tmp', 'ledger-')), 'hoa-don.png');
  fs.writeFileSync(png, PNG);
  await page.type('[data-el=tx-form] input[name=amount]', '350000');
  await page.type('[data-el=tx-form] input[name=reason]', 'Ăn trưa khách');
  await page.select('[data-el=tx-form] select[name=category]', 'an_uong');
  await (await page.$('[data-el=tx-form] input[name=receipt]')).uploadFile(png);
  await page.click('[data-el=tx-form] button[type=submit]');
  await waitText('Ăn trưa khách');
  await waitText('4.650.000 ₫');
  const receipt = [...g.drive.files.values()].find((f) => f.appProperties?.thuchi_id);
  assert.ok(receipt, `đã tải hoá đơn (${await toast()})`);
  assert.match(g.drive.pathOf(receipt.id), /^PSI_DOCS\/Hop_dong_va_hoa_don\/\d{4}\/Q[1-4]\/\d{8}_an_trua_khach-an_uong-hoa_don\.pdf$/);
  assert.equal(Buffer.from(receipt.content.slice(0, 5)).toString(), '%PDF-');
  const tab = g.books.get(sid).sheets.find((s) => s.title === 'Tiền mặt');
  assert.match(tab.rows[1][5].f, /^=HYPERLINK\("https:\/\/drive\.google\.com\/file\/d\/.+","\d{8}_an_trua_khach-an_uong-hoa_don"\)$/);
  assert.equal(tab.rows[1][9].v, 'web');

  // 4. Khoản thu không hoá đơn
  await page.click('[data-kind=thu]');
  await page.type('[data-el=tx-form] input[name=amount]', '1000000');
  await page.type('[data-el=tx-form] input[name=reason]', 'Khách trả cọc');
  await page.click('[data-el=tx-form] button[type=submit]');
  await waitText('5.650.000 ₫');

  // 5. Người dùng sửa tay trong Google Sheets → tải lại trang thấy số dư mới
  g.user.set(sid, 'Tiền mặt', 'C2', 400_000);
  g.user.set(sid, 'Tiền mặt', 'A4', 46357);
  g.user.set(sid, 'Tiền mặt', 'B4', 'Chi');
  g.user.set(sid, 'Tiền mặt', 'C4', 100_000);
  g.user.set(sid, 'Tiền mặt', 'D4', 'Gửi xe');
  await page.reload();
  await waitText('5.500.000 ₫');
  await waitText('(gõ trong Sheets)');
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'web-ledger.png'), fullPage: true });

  assert.deepEqual(errors, [], 'không có lỗi JS trên trang');
  console.log('ledger web: OK');
} finally {
  await browser.close();
  server.close();
}
