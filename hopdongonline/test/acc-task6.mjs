// task6.md trên web (chế độ đơn giản, sổ dùng thử trong trình duyệt): thêm tài khoản ngân hàng cá nhân ngay trong form
// ＋ Chi, ghi khoản chi vào tài khoản đó (định khoản 3388, cảnh báo), sửa số tiền, lọc theo tài khoản, xoá.
// Chạy: node test/acc-task6.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = 3991;
const BASE = `http://localhost:${PORT}`;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.map': 'application/json' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  if (url.pathname === '/js/config.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(`window.HDO_CONFIG = { mode: 'lite', googleClientId: 'test-client' };`);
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
  await page.setViewport({ width: 1400, height: 950 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.DEBUG) page.on('console', (m) => console.log('[page]', m.type(), m.text()));
  page.on('dialog', (d) => d.accept());
  const waitText = (text, sel = '#view', timeout = 15000) =>
    page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((el) => el.innerText.includes(t)), { timeout }, text, sel).catch(async (err) => {
      const toasts = await page.$$eval('.toast', (els) => els.map((e) => e.textContent).join(' | '));
      const modalText = await page.$$eval('.modal', (els) => els.map((e) => e.innerText.slice(-400)).join(' | '));
      throw new Error(`Không thấy "${text}" trong ${sel} (${err.message}). Toast: ${toasts}. Modal: ${modalText}`);
    });
  const setVal = (sel, value) =>
    page.$eval(sel, (el, v) => {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  const clickText = (sel, text) =>
    page.evaluate((s, t) => {
      const el = [...document.querySelectorAll(s)].find((x) => x.innerText.includes(t));
      if (!el) throw new Error(`không có ${s} "${t}"`);
      el.click();
    }, sel, text);
  const book = () =>
    page.evaluate(() => {
      const b = ACC.book.store.bookSync();
      return { payments: b.payments, invoices: b.invoices.map((i) => ({ id: i.id, total: i.total, vat: i.vat })), accounts: b.cashAccounts || [] };
    });

  await page.goto(`${BASE}/?embed=acc#/acc`);
  await waitText('Tổng', '[data-el=accts]', 20000);
  await waitText('Tiền mặt', '[data-el=accts]');

  // ---------- ＋ Chi → xoá dữ liệu mẫu → thêm TK cá nhân ngay trong form ----------
  await page.click('[data-act=chi]');
  await clickText('.modal button', 'Xoá rồi nhập');
  await waitText('Thêm khoản chi', '.modal');
  await page.click('.modal [data-act=add-acct]');
  await waitText('Thêm tài khoản tiền', '.modal');
  await page.click('.modal [data-owner=personal]');
  await setVal('.modal [data-el=acct] [name=bank]', 'Techcombank');
  await setVal('.modal [data-el=acct] [name=number]', '1903 7788');
  await page.click('.modal [data-el=acct] button[type=submit]');
  await waitText('Techcombank •7788 · Cá nhân', '.modal [data-el=accts]');
  let b = await book();
  assert.equal(b.accounts.length, 1);
  assert.deepEqual({ owner: b.accounts[0].owner, bank: b.accounts[0].bank, number: b.accounts[0].number }, { owner: 'personal', bank: 'TCB', number: '19037788' });
  const sel = await page.$eval('.modal [data-el=accts] .acc-acct.sel', (e) => e.innerText);
  assert.match(sel, /Techcombank/, 'tài khoản vừa thêm được chọn luôn');

  await setVal('.modal [data-el=tx] [name=amount]', '6.000.000');
  await setVal('.modal [data-el=tx] [name=memo]', 'Mua máy in');
  await waitText('tài khoản cá nhân', '.modal [data-el=warn]');
  await page.click('.modal [data-el=tx] button[type=submit]');
  await waitText('Đã ghi khoản chi', '.toast');
  await waitText('Mua máy in', '[data-el=list]');
  b = await book();
  assert.equal(b.payments.length, 1);
  assert.equal(b.payments[0].cashAccount, '3388');
  assert.equal(b.payments[0].ledgerAccountId, b.accounts[0].id);
  assert.equal(await page.evaluate(() => localStorage.getItem('hdo-acc-last-account-Chi')), b.accounts[0].id, 'nhớ tài khoản cho lần sau');

  // ---------- lần sau: chọn sẵn tài khoản vừa dùng ----------
  await page.click('[data-act=chi]');
  await waitText('Thêm khoản chi', '.modal');
  assert.match(await page.$eval('.modal [data-el=accts] .acc-acct.sel', (e) => e.innerText), /Techcombank/);
  await page.click('.modal .x');

  // ---------- sửa số tiền: bấm vào dòng ----------
  await page.click('[data-el=list] tr[data-edit]');
  await waitText('Sửa khoản chi', '.modal');
  assert.equal(await page.$eval('.modal [name=amount]', (e) => e.value), '6.000.000');
  await setVal('.modal [data-el=tx] [name=amount]', '5.500.000');
  await page.click('.modal [data-el=tx] button[type=submit]');
  await waitText('Đã lưu thay đổi', '.toast');
  await waitText('5.500.000', '[data-el=list]');
  b = await book();
  assert.equal(b.payments[0].amount, 5_500_000);
  assert.equal(b.invoices[0].total, 5_500_000);
  assert.equal(b.payments[0].ledgerAccountId, b.accounts[0].id, 'sửa số tiền giữ tài khoản');

  // ---------- file đính kèm: thêm hoá đơn + hợp đồng khi sửa, danh sách file, bỏ một file ----------
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-files-'));
  const pdfPath = (n) => {
    const f = path.join(tmpDir, n);
    fs.writeFileSync(f, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
    return f;
  };
  await page.click('[data-el=list] tr[data-edit]');
  await waitText('Thêm hợp đồng / giấy tờ liên quan', '.modal');
  await (await page.$('.modal [data-el=pages] input[type=file]')).uploadFile(pdfPath('hoa_don_may_in.pdf'));
  await (await page.$('.modal [data-el=cpages] input[type=file]')).uploadFile(pdfPath('hop_dong_may_in.pdf'));
  await page.waitForSelector('.modal [data-el=cmeta]:not(.hidden)');
  await setVal('.modal [name=cName]', 'hop dong may in');
  await page.click('.modal [data-el=tx] button[type=submit]');
  await page.waitForFunction(() => ACC.book.store.rows('cashFiles').length === 2 && !document.querySelector('.modal'), { timeout: 20000 }).catch(async (e) => {
    console.log('TOASTS', await page.$$eval('.toast', (x) => x.map((t) => t.innerText)));
    throw e;
  });
  const files = await page.evaluate(() => ACC.book.store.rows('cashFiles'));
  assert.deepEqual(files.map((f) => f.kind).sort(), ['contract', 'invoice']);
  const ct = files.find((f) => f.kind === 'contract');
  assert.match(ct.name, /hop_dong_may_in-.*-hop_dong\.pdf$/, ct.name);
  b = await book();
  const inv0 = await page.evaluate(() => ACC.book.store.rows('purchases')[0].pdfUrl);
  assert.equal(inv0, files.find((f) => f.kind === 'invoice').url, 'hoá đơn đầu tiên ghi vào link cũ (máy bản cũ vẫn thấy)');
  await waitText('Hợp đồng', '[data-el=list]');
  await page.click('[data-el=list] tr[data-edit]');
  await page.waitForFunction(() => document.querySelectorAll('.modal .acc-files li').length === 2);
  await page.click('.modal .acc-files li:last-child [data-rm]');
  await page.waitForFunction(() => document.querySelectorAll('.modal .acc-files li').length === 1);
  assert.deepEqual(await page.evaluate(() => ACC.book.store.rows('cashFiles').map((f) => f.kind)), ['invoice']);
  await page.click('.modal .x');

  // ---------- chọn 2 file PDF cùng lúc: cả hai được lưu, mỗi file một đính kèm; "Bỏ chọn" bỏ đúng file ----------
  await page.click('[data-el=list] tr[data-edit]');
  await waitText('Thêm hoá đơn / chứng từ', '.modal');
  const pick = await page.$('.modal [data-el=pages] input[type=file]');
  await pick.uploadFile(pdfPath('a.pdf'), pdfPath('b.pdf'));
  await pick.uploadFile(pdfPath('c.pdf')); // chọn thêm lần nữa: cộng vào, không thay
  await page.waitForFunction(() => document.querySelectorAll('.modal [data-el=pages] .pdf-done').length === 3);
  await page.click('.modal [data-el=pages] [data-unpdf="2"]');
  await page.waitForFunction(() => document.querySelectorAll('.modal [data-el=pages] .pdf-done').length === 2);
  await page.click('.modal [data-el=tx] button[type=submit]');
  await page.waitForFunction(() => ACC.book.store.rows('cashFiles').length === 3 && !document.querySelector('.modal'), { timeout: 20000 });
  const added = await page.evaluate(() => ACC.book.store.rows('cashFiles').slice(1).map((f) => [f.kind, f.url, f.name]));
  assert.deepEqual(added.map((x) => x[0]), ['invoice', 'invoice']);
  assert.equal(new Set(added.map((x) => x[1])).size, 2, 'hai file Drive khác nhau');
  assert.equal(new Set(added.map((x) => x[2])).size, 2, `tên không trùng: ${JSON.stringify(added.map((x) => x[2]))}`);

  // ---------- lọc theo tài khoản + số dư ----------
  await clickText('[data-el=accts] .acc-acct', 'Tiền mặt');
  await waitText('Chưa có khoản thu chi nào ở tài khoản này', '[data-el=list]');
  await clickText('[data-el=accts] .acc-acct', 'Techcombank');
  await waitText('Mua máy in', '[data-el=list]');
  await waitText('-5.500.000', '[data-el=sum]');
  await waitText('Số dư Techcombank', '[data-el=stats]');

  // ---------- Xuất Excel: chọn sẵn tài khoản đang lọc ----------
  await page.click('[data-act=export]');
  await waitText('Xuất Excel', '.modal');
  assert.equal(await page.$eval('.modal [name=account]', (e) => e.value), b.accounts[0].id);
  assert.ok(await page.$eval('.modal [name=scope][value=full]', (e) => e.disabled), 'một tài khoản: không chọn được Toàn bộ sổ');
  await page.click('.modal [data-el=exp] button[type=submit]');
  await waitText('_Techcombank-7788-ca-nhan_', '.toast');

  if (process.env.SHOT) {
    await page.click('[data-act=chi]');
    await waitText('Thêm khoản chi', '.modal');
    await page.screenshot({ path: `${process.env.SHOT}/web-modal.png` });
    await page.click('.modal .x');
    await page.screenshot({ path: `${process.env.SHOT}/web-list.png`, fullPage: true });
  }

  // ---------- xoá ----------
  await page.click('[data-el=list] tr[data-edit]');
  await waitText('Sửa khoản chi', '.modal');
  await page.click('.modal [data-act=del]');
  await waitText('Đã xoá khoản thu chi', '.toast');
  b = await book();
  assert.equal(b.payments.length, 0);
  assert.equal(b.invoices.length, 0);

  assert.deepEqual(errors, []);
  console.log('acc task6 web: OK');
} finally {
  await browser.close();
  server.close();
}
