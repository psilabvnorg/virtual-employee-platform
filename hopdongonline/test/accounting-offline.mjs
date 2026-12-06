// Kiểm thử trang "Kế toán" ở chế độ offline (không Google): lần đầu tự vào dùng thử (sổ trong trình duyệt, công ty mẫu),
// "Lưu ra Desktop" chép sang thư mục trên máy → sổ là file Desktop/HopDongOnline/Ke_toan/So_ke_toan.xlsx.
// Chromium headless không bấm được hộp chọn thư mục, nên "Desktop" là thư mục trong OPFS — cùng API
// FileSystemDirectoryHandle như thư mục người dùng chọn bằng showDirectoryPicker.
// Chạy: node test/accounting-offline.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = 3989;
const SAMPLE = 'Công ty mẫu (sửa ở Thiết lập)';
const STORE = ['Desktop', 'HopDongOnline']; // thư mục kho sau khi "Lưu ra Desktop"
const BASE = `http://localhost:${PORT}`;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.map': 'application/json' };

const XML_IN = `<?xml version="1.0" encoding="UTF-8"?>
<HDon><DLHDon Id="data"><TTChung><PBan>2.0.0</PBan><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon><SHDon>123</SHDon><NLap>2026-03-15</NLap><DVTTe>VND</DVTTe><TGia>1</TGia></TTChung>
<NDHDon><NBan><Ten>CÔNG TY TNHH BÁN HÀNG &amp; DỊCH VỤ</Ten><MST>0300000001</MST></NBan><NMua><Ten>Công ty TNHH Mẫu A</Ten><MST>0100000001</MST></NMua>
<DSHHDVu><HHDVu><TChat>1</TChat><STT>1</STT><THHDVu>Giấy A4</THHDVu><DVTinh>Ram</DVTinh><SLuong>10</SLuong><DGia>100000</DGia><ThTien>1000000</ThTien><TSuat>10%</TSuat></HHDVu></DSHHDVu>
<TToan><TgTCThue>1000000</TgTCThue><TgTThue>100000</TgTThue><TgTTTBSo>1100000</TgTTTBSo></TToan></NDHDon></DLHDon><MCCQT>00ABCDEF</MCCQT></HDon>`;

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
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || process.env.TEMP || '/tmp', 'acc-off-'));
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 950 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (process.env.DEBUG) page.on('console', (m) => console.log('[page]', m.type(), m.text()));
  page.on('dialog', (d) => d.accept());
  const waitText = (text, timeout = 15000, sel = '#view') =>
    page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((el) => el.innerText.includes(t)), { timeout }, text, sel).catch(async (err) => {
      const toasts = await page.$$eval('.toast', (els) => els.map((e) => e.textContent).join(' | '));
      const modalText = await page.$$eval('.modal', (els) => els.map((e) => e.innerText.slice(-400)).join(' | '));
      throw new Error(`Không thấy "${text}" (${err.message}). Toast: ${toasts}. Modal: ${modalText}`);
    });
  const toastOk = (text) => waitText(text, 15000, '.toast');
  const setVal = (sel, value) =>
    page.$eval(sel, (el, v) => {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  const click = async (sel) => {
    await page.waitForSelector(sel, { visible: true });
    await page.click(sel);
  };
  /** Đọc file trong thư mục (OPFS) theo đường dẫn tương đối; trả mảng byte hoặc null. */
  const readOpfs = (p) =>
    page.evaluate(async (p) => {
      let d = await navigator.storage.getDirectory();
      const segs = p.split('/');
      const name = segs.pop();
      try {
        for (const s of segs) d = await d.getDirectoryHandle(s);
        return [...new Uint8Array(await (await (await d.getFileHandle(name)).getFile()).arrayBuffer())];
      } catch {
        return null;
      }
    }, [...STORE, p].join('/'));
  const listOpfs = () =>
    page.evaluate(async (store) => {
      const out = [];
      const walk = async (d, pre) => {
        for await (const h of d.values()) {
          const p = pre ? `${pre}/${h.name}` : h.name;
          if (h.kind === 'directory') await walk(h, p);
          else out.push(p);
        }
      };
      let d = await navigator.storage.getDirectory();
      for (const s of store) d = await d.getDirectoryHandle(s);
      await walk(d, '');
      return out.sort();
    }, STORE);
  /** Đọc sổ .xlsx bằng chính bộ đọc của app: { tab: rows } */
  const readBookXlsx = async () => {
    const bytes = await readOpfs('Ke_toan/So_ke_toan.xlsx');
    assert.ok(bytes, 'có file Ke_toan/So_ke_toan.xlsx');
    return page.evaluate(async (b) => Object.fromEntries((await DocVault.readXlsx(new Uint8Array(b))).map((s) => [s.name, s.rows])), bytes);
  };
  const dataRows = (book, tab) => (book[tab] || []).slice(1).filter((r) => r && r.some((v) => v !== ''));

  // ---------- 0. lần đầu, chưa kết nối Drive: tự vào dùng thử, tự tạo sổ với công ty mẫu (không phải điền gì) ----------
  await page.goto(`${BASE}/`);
  await page.goto(`${BASE}/?embed=acc#/acc`);
  await waitText('Dùng thử', 20000, '[data-el=sub]');
  await waitText(SAMPLE, 15000, '[data-el=sub]');
  assert.match(await page.$eval('[data-el=sub]', (e) => e.innerText), /Đang dùng thông tin công ty mẫu/);
  assert.ok(await page.$('.acc-nav a[href="#/acc/stock"]'), 'công ty mẫu bật cả thương mại → có tab Kho');
  const trialBook = await page.evaluate(async () => {
    const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('ke-toan-dung-thu')).getDirectoryHandle('Ke_toan');
    return (await (await d.getFileHandle('So_ke_toan.xlsx')).getFile()).size;
  });
  assert.ok(trialBook > 0, 'sổ dùng thử nằm trong trình duyệt');
  // nhập một thành viên trong lúc dùng thử — phải còn sau khi lưu ra Desktop
  await page.goto(`${BASE}/?embed=acc#/acc/capital`);
  await waitText('Chưa có thành viên nào');
  await click('[data-act=sh]');
  await page.waitForSelector('[data-el=sh]');
  await page.type('[data-el=sh] input[name=name]', 'Nguyễn Văn A');
  await page.type('[data-el=sh] input[name=committedAmount]', '500000000');
  await page.click('[data-el=sh] button[type=submit]');
  await waitText('Nguyễn Văn A');

  // ---------- 1. "Lưu ra Desktop…" (thay hộp chọn thư mục): tạo Desktop/HopDongOnline, chép dữ liệu dùng thử ----------
  await page.evaluate(async () => {
    await accUseFolder(await (await navigator.storage.getDirectory()).getDirectoryHandle('Desktop', { create: true }));
  });
  await page.goto(`${BASE}/?embed=acc#/acc/setup`);
  await waitText('Offline · sổ là file', 15000, '[data-el=sub]');
  assert.match(await page.$eval('[data-el=sub]', (e) => e.innerText), /HopDongOnline\/Ke_toan\/So_ke_toan\.xlsx/);
  assert.match(await page.$eval('#view', (v) => v.innerText), /Bản offline không chia sẻ qua app được/);
  const files = await listOpfs();
  assert.ok(files.includes('Ke_toan/So_ke_toan.xlsx'), files.join(', '));
  assert.ok(files.includes('_docvault_config.json'), 'vị trí sổ ghi vào _docvault_config.json');
  assert.ok(files.includes('.docvault-local.json'), 'metadata offline');
  let book = await readBookXlsx();
  for (const t of ['_Cong_ty', 'Co_dong', 'Gop_von', 'Hoa_don_vao', 'Hoa_don_ra', 'Thanh_toan', 'But_toan', 'Nhat_ky']) assert.ok(book[t], `có tab ${t}`);
  assert.ok(book._Cong_ty.some((r) => r[1] === SAMPLE), 'tên công ty mẫu trong file Excel');
  assert.equal(dataRows(book, 'Co_dong').length, 1, 'thành viên nhập lúc dùng thử đã chép sang');

  // ---------- 2. thành viên & góp vốn ----------
  await page.goto(`${BASE}/?embed=acc#/acc/capital`);
  await waitText('Nguyễn Văn A');
  await click('[data-act=contrib]');
  await page.waitForSelector('[data-el=g]');
  await setVal('[data-el=g] input[name=date]', '2026-01-10');
  await page.type('[data-el=g] input[name=amount]', '300000000');
  await page.click('[data-el=g] button[type=submit]');
  await waitText('Chuyển khoản');
  assert.match(await page.$eval('#view', (v) => v.innerText), /Đã góp \(khớp TK 4111: 300\.000\.000 ₫\)/);

  // ---------- 3. hoá đơn XML: chứng từ thành file trong thư mục, link mở được ----------
  const xmlPath = path.join(tmp, 'hd123.xml');
  fs.writeFileSync(xmlPath, XML_IN);
  await page.goto(`${BASE}/?embed=acc#/acc/in`);
  await waitText('Chưa có hoá đơn đầu vào');
  await click('.acc-more > summary');
  await click('[data-act=xml]');
  await (await page.waitForSelector('[data-el=drop] input[type=file]')).uploadFile(xmlPath);
  await page.waitForSelector('.acc-review tr[data-i="0"]');
  await setVal('.acc-review tr[data-i="0"] select[data-k=category]', 'goods');
  await setVal('.acc-review tr[data-i="0"] select[data-k=pay]', '1121');
  await page.waitForSelector('.acc-review tr[data-i="0"] input[data-k=payDate]');
  await setVal('.acc-review tr[data-i="0"] input[data-k=payDate]', '2026-03-16');
  await click('.modal [data-act=save]');
  await toastOk('Đã ghi 1 hoá đơn');
  await waitText('CÔNG TY TNHH BÁN HÀNG & DỊCH VỤ');
  const xmlRel = (await listOpfs()).find((p) => /^Ke_toan\/2026\/Q1\/Hoa_don_vao\/.+\.xml$/.test(p));
  assert.ok(xmlRel, 'file XML trong Ke_toan/2026/Q1/Hoa_don_vao');
  assert.equal(Buffer.from(await readOpfs(xmlRel)).toString('utf8'), XML_IN);
  book = await readBookXlsx();
  assert.equal(dataRows(book, 'Hoa_don_vao').length, 1);
  assert.equal(dataRows(book, 'Thanh_toan').length, 1);
  const link = await page.$eval('a[href^="#/local-file/"]', (a) => a.getAttribute('href'));
  assert.equal(decodeURI(link.slice('#/local-file/'.length)), xmlRel);
  const popup = new Promise((r) => browser.once('targetcreated', r));
  await page.click('a[href^="#/local-file/"]');
  const target = await popup;
  await new Promise((r) => setTimeout(r, 500));
  assert.match(target.url(), /^blob:|^about:blank/, 'mở chứng từ trong tab mới');
  const popupPage = await target.page();
  if (popupPage) await popupPage.close();
  await page.bringToFront();

  // ---------- 4. "sửa trong Excel": đổi tên công ty trong file, bấm Tải lại ----------
  await page.evaluate(async () => {
    let d = await navigator.storage.getDirectory();
    for (const s of ['Desktop', 'HopDongOnline', 'Ke_toan']) d = await d.getDirectoryHandle(s);
    const fh = await d.getFileHandle('So_ke_toan.xlsx');
    const sheets = await DocVault.readXlsx(new Uint8Array(await (await fh.getFile()).arrayBuffer()));
    const co = sheets.find((s) => s.name === '_Cong_ty');
    co.rows.find((r) => r[1] === 'Công ty mẫu (sửa ở Thiết lập)')[1] = 'Công ty sửa trong Excel';
    await new Promise((r) => setTimeout(r, 20)); // để thời điểm sửa khác
    const w = await fh.createWritable();
    await w.write(DocVault.buildXlsx(sheets.map((s) => ({ name: s.name, rows: s.rows }))));
    await w.close();
  });
  await page.goto(`${BASE}/?embed=acc#/acc`);
  await click('[data-act=reload]');
  await waitText('Công ty sửa trong Excel', 15000, '[data-el=sub]');

  // ---------- 5. Excel đang mở file (có ~$So_ke_toan.xlsx): báo đóng Excel, sổ không đổi ----------
  await page.evaluate(async () => {
    let d = await navigator.storage.getDirectory();
    for (const s of ['Desktop', 'HopDongOnline', 'Ke_toan']) d = await d.getDirectoryHandle(s);
    const w = await (await d.getFileHandle('~$So_ke_toan.xlsx', { create: true })).createWritable();
    await w.write('lock');
    await w.close();
  });
  await page.goto(`${BASE}/?embed=acc#/acc/capital`);
  await waitText('Nguyễn Văn A');
  await click('[data-act=contrib]');
  await page.waitForSelector('[data-el=g]');
  await setVal('[data-el=g] input[name=date]', '2026-02-10');
  await page.type('[data-el=g] input[name=amount]', '100000000');
  await page.click('[data-el=g] button[type=submit]');
  await toastOk('đang mở trong Excel');
  book = await readBookXlsx();
  assert.equal(dataRows(book, 'Gop_von').length, 1, 'không ghi khi Excel đang mở');
  // đóng Excel → ghi lại được
  await page.evaluate(async () => {
    let d = await navigator.storage.getDirectory();
    for (const s of ['Desktop', 'HopDongOnline', 'Ke_toan']) d = await d.getDirectoryHandle(s);
    await d.removeEntry('~$So_ke_toan.xlsx');
  });
  await page.click('[data-el=g] button[type=submit]');
  await waitText('100.000.000');
  book = await readBookXlsx();
  assert.equal(dataRows(book, 'Gop_von').length, 2);

  // ---------- 6. báo cáo chạy trên sổ offline ----------
  await page.goto(`${BASE}/?embed=acc#/acc/reports?p=q:2026:1`);
  await waitText('BÁO CÁO TÌNH HÌNH TÀI CHÍNH');

  assert.deepEqual(errors, [], 'không có lỗi JS trên trang');
  console.log('accounting offline web: OK');
} finally {
  await browser.close();
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
