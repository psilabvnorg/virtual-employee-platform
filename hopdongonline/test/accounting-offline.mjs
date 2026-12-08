// Kiểm thử trang "Kế toán" ở chế độ offline (không Google): lần đầu tự vào dùng thử (sổ JSON trong trình duyệt, công ty mẫu
// + dữ liệu mẫu), "Lưu ra Desktop" chép sang thư mục trên máy → sổ là Desktop/HopDongOnline/.data/book-<id>/ (task5.md).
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
  /** Sổ đang mở trên trang (JsonStore của app). */
  const bookNow = () =>
    page.evaluate(() => {
      const b = ACC.book.store.bookSync();
      return { company: b.company.name, shareholders: b.shareholders.length, contributions: b.contributions.length, invoices: b.invoices.length, payments: b.payments.length, others: b.others.length, demo: ACC.book.store.hasDemo(), pending: ACC.book.store.status.pending };
    });
  const commitFiles = async () => (await listOpfs()).filter((p) => /^\.data\/book-[^/]+\/commits\/c-.+\.json$/.test(p));

  // ---------- 0. lần đầu, chưa kết nối Drive: tự vào dùng thử, tự tạo sổ với công ty mẫu + dữ liệu mẫu (không phải điền gì) ----------
  await page.goto(`${BASE}/`);
  await page.evaluate(() => localStorage.setItem('hdo-acc-full', '1')); // chế độ kế toán đầy đủ (mặc định là đơn giản)
  await page.goto(`${BASE}/?embed=acc#/acc`);
  await waitText('Dùng thử', 20000, '[data-el=sub]');
  await waitText(SAMPLE, 15000, '[data-el=sub]');
  await waitText('dữ liệu mẫu', 15000, '[data-el=demo]');
  assert.ok(await page.$('.acc-nav a[href="#/acc/stock"]'), 'công ty mẫu bật cả thương mại → có tab Kho');
  await page.waitForFunction(() => /Đã lưu trong trình duyệt/.test((document.querySelector('[data-el=sync]') || {}).textContent || ''), { timeout: 15000 });
  let b = await bookNow();
  assert.ok(b.demo && b.invoices >= 8 && b.shareholders === 2, `dữ liệu mẫu: ${JSON.stringify(b)}`);
  const trialFiles = await page.evaluate(async () => {
    const out = [];
    const walk = async (d, pre) => {
      for await (const h of d.values()) h.kind === 'directory' ? await walk(h, `${pre}${h.name}/`) : out.push(pre + h.name);
    };
    await walk(await (await navigator.storage.getDirectory()).getDirectoryHandle('ke-toan-dung-thu'), '');
    return out;
  });
  assert.ok(trialFiles.some((p) => /^\.data\/book-[^/]+\/book\.json$/.test(p)), `sổ JSON dùng thử nằm trong trình duyệt: ${trialFiles.join(', ')}`);
  assert.ok(!trialFiles.some((p) => /So_ke_toan\.xlsx$/.test(p)), 'không còn file So_ke_toan.xlsx');
  // Tổng quan có số liệu mẫu, Xoá dữ liệu mẫu ở thanh báo
  await click('[data-el=demo] [data-act=demo-del]');
  await toastOk('Đã xoá');
  await waitText(SAMPLE, 15000, '[data-el=sub]');
  b = await bookNow();
  assert.deepEqual([b.demo, b.invoices, b.shareholders, b.others], [false, 0, 0, 0], 'xoá hết dữ liệu mẫu');
  assert.equal(await page.$eval('[data-el=demo]', (e) => e.innerText.trim()), '');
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
  await waitText('Offline · sổ lưu trong thư mục', 15000, '[data-el=sub]');
  assert.match(await page.$eval('[data-el=sub]', (e) => e.innerText), /HopDongOnline\/\.data/);
  const setupText = await page.$eval('#view', (v) => v.innerText);
  assert.match(setupText, /Bản offline không chia sẻ qua app được/);
  assert.match(setupText, /Tạo dữ liệu mẫu/);
  assert.match(setupText, /Xoá toàn bộ dữ liệu/);
  assert.doesNotMatch(setupText, /Dựng lại tab thiếu|Làm lại sổ mới/);
  const chips = await page.$$eval('[data-el=sync]', (els) => els.map((e) => e.textContent));
  assert.ok(chips.length === 2 && chips.every((t) => /Đã lưu vào thư mục/.test(t)), `chấm đồng bộ ở đầu trang và Thiết lập: ${JSON.stringify(chips)}`);
  const files = await listOpfs();
  assert.ok(files.some((p) => /^\.data\/book-[^/]+\/book\.json$/.test(p)), files.join(', '));
  assert.ok(files.includes('_docvault_config.json'), 'vị trí sổ ghi vào _docvault_config.json');
  assert.ok(files.includes('.docvault-local.json'), 'metadata offline');
  b = await bookNow();
  assert.equal(b.company, SAMPLE);
  assert.equal(b.shareholders, 1, 'thành viên nhập lúc dùng thử đã chép sang');
  assert.equal(b.demo, false, 'dữ liệu mẫu đã xoá không quay lại');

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
  const xmlRel = (await listOpfs()).find((p) => /^(Hop_dong_va_hoa_don|Ke_toan)\/2026\/Q1\/(Hoa_don_vao\/)?.+\.xml$/.test(p));
  assert.ok(xmlRel, `file XML trong <thư mục chứng từ>/2026/Q1: ${(await listOpfs()).filter((p) => !p.startsWith(".data")).join(", ")}`);
  assert.equal(Buffer.from(await readOpfs(xmlRel)).toString('utf8'), XML_IN);
  b = await bookNow();
  assert.equal(b.invoices, 1);
  assert.equal(b.payments, 1);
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
  // mọi khoản đã ghi thành commit trong thư mục (hàng đợi trống)
  await page.waitForFunction(() => ACC.book.store.status.pending === 0, { timeout: 15000 });
  const nCommits = (await commitFiles()).length;
  assert.ok(nCommits >= 4, `có commit trong .data/book-*/commits (${nCommits})`);

  // ---------- 4. máy khác / xoá dữ liệu trình duyệt: IndexedDB trống → dựng lại sổ từ thư mục ----------
  await page.evaluate(async () => {
    accStopSync();
    const dbs = await indexedDB.databases();
    for (const d of dbs) if (d.name && d.name.startsWith('docvault-book-local-')) await new Promise((r) => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = r; });
  });
  await page.goto(`${BASE}/`);
  await page.goto(`${BASE}/?embed=acc#/acc/capital`);
  await waitText('Nguyễn Văn A');
  b = await bookNow();
  assert.deepEqual([b.company, b.shareholders, b.contributions, b.invoices, b.payments, b.demo], [SAMPLE, 1, 1, 1, 1, false], `dựng lại từ thư mục: ${JSON.stringify(b)}`);

  // ---------- 5. Xuất Excel: file đọc được, có các tab chính ----------
  await page.evaluate(() => {
    window.__dl = [];
    accDownload = (bytes, name) => window.__dl.push({ name, bytes: [...bytes] });
  });
  await click('[data-act=export]');
  await page.waitForSelector('[data-el=exp]');
  await page.click('[data-el=exp] input[name=scope][value=full]');
  await page.click('[data-el=exp] button[type=submit]');
  await toastOk('Đã tạo');
  const dl = await page.evaluate(async () => {
    const d = window.__dl[0];
    const sheets = await DocVault.readXlsx(new Uint8Array(d.bytes));
    return { name: d.name, tabs: sheets.map((s) => s.name), inv: (sheets.find((s) => /Hoá đơn vào/.test(s.name)) || { rows: [] }).rows.length };
  });
  assert.match(dl.name, /\.xlsx$/);
  for (const t of ['Thông tin', 'Thu chi', 'Tổng hợp tháng', 'Sổ nhật ký chung', 'Cân đối số phát sinh']) assert.ok(dl.tabs.some((x) => x.startsWith(t)), `có tab ${t}: ${dl.tabs.join(', ')}`);
  assert.ok(dl.inv >= 2, 'tab hoá đơn vào có dòng hoá đơn');

  // ---------- 6. báo cáo chạy trên sổ offline ----------
  await page.goto(`${BASE}/?embed=acc#/acc/reports?p=q:2026:1`);
  await waitText('BÁO CÁO TÌNH HÌNH TÀI CHÍNH');

  // ---------- 7. Xoá toàn bộ dữ liệu (gõ XOA): giữ thông tin công ty, không tạo lại dữ liệu mẫu ----------
  await page.goto(`${BASE}/?embed=acc#/acc/setup`);
  await click('[data-act=truncate]');
  await page.waitForSelector('.modal input[name=confirm]');
  await page.type('.modal input[name=confirm]', 'XOA');
  await click('.modal [data-act=ok]');
  await toastOk('Đã xoá toàn bộ dữ liệu');
  await waitText(SAMPLE, 15000, '[data-el=sub]');
  b = await bookNow();
  assert.deepEqual([b.company, b.shareholders, b.contributions, b.invoices, b.payments, b.demo], [SAMPLE, 0, 0, 0, 0, false], `sau khi xoá toàn bộ: ${JSON.stringify(b)}`);
  assert.ok(xmlRel && (await readOpfs(xmlRel)), 'file chứng từ vẫn còn');

  assert.deepEqual(errors, [], 'không có lỗi JS trên trang');
  console.log('accounting offline web: OK');
} finally {
  await browser.close();
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
