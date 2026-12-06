// Kiểm thử trang "Kế toán" trên web (bản lite) bằng Chromium thật, với Google Drive + Sheets giả lập.
// Luồng: tạo sổ → thành viên & góp vốn → nhập hoá đơn XML (đầu vào) → nhập tay hoá đơn đầu ra có dòng hàng → thu tiền
// → thu chi khác → TSCĐ → báo cáo (bấm xuống bút toán) → khoá sổ → bản chốt → chặn sửa kỳ đã khoá → giám đốc chỉ xem.
// Chạy: node --experimental-strip-types --no-warnings test/accounting.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { createFakeGoogle } from '../../packages/docvault-core/test/fake-sheets.ts';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = 3988;
const BASE = `http://localhost:${PORT}`;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.map': 'application/json' };

const XML_IN = `<?xml version="1.0" encoding="UTF-8"?>
<HDon><DLHDon Id="data"><TTChung><PBan>2.0.0</PBan><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon><SHDon>123</SHDon><NLap>2026-03-15</NLap><DVTTe>VND</DVTTe><TGia>1</TGia></TTChung>
<NDHDon><NBan><Ten>CÔNG TY TNHH BÁN HÀNG &amp; DỊCH VỤ</Ten><MST>0300000001</MST></NBan><NMua><Ten>Công ty TNHH Mẫu A</Ten><MST>0100000001</MST></NMua>
<DSHHDVu><HHDVu><TChat>1</TChat><STT>1</STT><THHDVu>Giấy A4 Double A</THHDVu><DVTinh>Ram</DVTinh><SLuong>10</SLuong><DGia>100000</DGia><ThTien>1000000</ThTien><TSuat>10%</TSuat></HHDVu></DSHHDVu>
<TToan><TgTCThue>1000000</TgTCThue><TgTThue>100000</TgTThue><TgTTTBSo>1100000</TgTTTBSo></TToan></NDHDon></DLHDon><MCCQT>00ABCDEF</MCCQT></HDon>`;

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
const shotsDir = process.env.ACC_SHOTS;
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || process.env.TEMP || '/tmp', 'acc-'));
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 950 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}/`);
  await page.evaluate(() => {
    sessionStorage.setItem('hdo-lite-token', JSON.stringify({ token: 'good', exp: Date.now() + 3600e3 }));
    localStorage.setItem('hdo-lite-drive', '1');
  });
  const viewText = () => page.$eval('#view', (v) => v.innerText);
  const waitText = (text, timeout = 15000, sel = '#view') =>
    page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((el) => el.innerText.includes(t)), { timeout }, text, sel).catch(async (err) => {
      const toasts = await page.$$eval('.toast', (els) => els.map((e) => e.textContent).join(' | '));
      throw new Error(`Không thấy "${text}" (${err.message}). Toast: ${toasts}`);
    });
  const toastOk = (text) => waitText(text, 15000, '.toast');
  /** Gán giá trị cho ô (kể cả date / select) rồi phát sự kiện input + change. */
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
  const sheet = (sid, title) => g.books.get(sid).sheets.find((s) => s.title === title);
  const dataRows = (sid, title) => (sheet(sid, title)?.rows || []).slice(1).filter((r) => r && r.some((c) => c && c.v !== undefined && c.v !== ''));

  // ---------- 1. tạo sổ ----------
  await page.goto(`${BASE}/?embed=acc#/acc`);
  await waitText('Tạo sổ kế toán');
  await page.waitForSelector('[data-el=create] button[type=submit]:not([disabled])');
  await page.type('[data-el=create] input[name=name]', 'Công ty TNHH Mẫu A');
  await page.type('[data-el=create] input[name=taxCode]', '0100000001');
  await page.type('[data-el=create] input[name=charterCapital]', '500000000');
  assert.equal(await page.$eval('[data-el=create] input[name=charterCapital]', (i) => i.value), '500.000.000');
  await setVal('[data-el=create] input[name=foundedDate]', '2026-01-05');
  await setVal('[data-el=create] input[name=startDate]', '2026-01-01');
  await page.click('[data-el=create] input[name=trade]');
  await page.click('[data-el=create] button[type=submit]');
  await waitText('Việc cần làm sau khi tạo sổ');
  const bookFile = [...g.drive.files.values()].find((f) => f.mimeType === 'application/vnd.google-apps.spreadsheet' && f.appProperties?.docvaultAccounting === '1');
  assert.ok(bookFile, 'đã tạo file sổ kế toán');
  assert.equal(g.drive.pathOf(bookFile.id), 'PSI_DOCS/Ke_toan/So_ke_toan');
  const sid = bookFile.id;
  const cfg = JSON.parse(Buffer.from([...g.drive.files.values()].find((f) => f.name === '_docvault_config.json').content).toString());
  assert.equal(cfg.accounting.spreadsheetId, sid, 'vị trí sổ ghi vào _docvault_config.json');
  for (const t of ['_Cong_ty', 'Co_dong', 'Gop_von', 'Hoa_don_vao', 'Hoa_don_ra', 'Hoa_don_dong', 'Thanh_toan', 'TSCD', 'Tra_truoc', 'Thu_chi_khac', 'But_toan', 'So_du_dau_ky', 'Nhat_ky', 'Mat_hang', 'Kho_phat_sinh']) assert.ok(sheet(sid, t), `có tab ${t}`);
  assert.match(await viewText(), /Công ty TNHH Mẫu A/);

  // ---------- 2. thành viên & góp vốn ----------
  await page.goto(`${BASE}/?embed=acc#/acc/capital`);
  await waitText('Chưa có thành viên nào');
  for (const [name, amount] of [['Nguyễn Văn A', '300000000'], ['Trần Thị B', '200000000']]) {
    await click('[data-act=sh]');
    await page.waitForSelector('[data-el=sh]');
    await page.type('[data-el=sh] input[name=name]', name);
    await page.type('[data-el=sh] input[name=committedAmount]', amount);
    await page.click('[data-el=sh] button[type=submit]');
    await waitText(name);
  }
  await click('[data-act=contrib]');
  await page.waitForSelector('[data-el=g]');
  await setVal('[data-el=g] input[name=date]', '2026-01-10');
  await page.type('[data-el=g] input[name=amount]', '300000000');
  await page.click('[data-el=g] button[type=submit]');
  await waitText('Chuyển khoản');
  assert.match(await viewText(), /Đã góp \(khớp TK 4111: 300\.000\.000 ₫\)/);
  assert.match(await viewText(), /60\.00%/, '% thực góp của A');

  // ---------- 3. hoá đơn đầu vào từ XML ----------
  const xmlPath = path.join(tmp, 'hd123.xml');
  fs.writeFileSync(xmlPath, XML_IN);
  await page.goto(`${BASE}/?embed=acc#/acc/in`);
  await waitText('Chưa có hoá đơn đầu vào');
  await click('.acc-more > summary');
  await click('[data-act=xml]');
  await (await page.waitForSelector('[data-el=drop] input[type=file]')).uploadFile(xmlPath);
  await page.waitForSelector('.acc-review tr[data-i="0"]');
  assert.match(await page.$eval('.acc-review', (t) => t.innerText), /1C26TAA-123/);
  await setVal('.acc-review tr[data-i="0"] select[data-k=category]', 'goods');
  await setVal('.acc-review tr[data-i="0"] select[data-k=pay]', '1121');
  await page.waitForSelector('.acc-review tr[data-i="0"] input[data-k=payDate]');
  await setVal('.acc-review tr[data-i="0"] input[data-k=payDate]', '2026-03-16');
  await click('.modal [data-act=save]');
  await toastOk('Đã ghi 1 hoá đơn');
  await waitText('CÔNG TY TNHH BÁN HÀNG & DỊCH VỤ');
  const xmlFile = [...g.drive.files.values()].find((f) => f.appProperties?.ketoan_hd && f.mimeType === 'application/xml');
  assert.ok(xmlFile, 'file XML lên Drive');
  assert.match(g.drive.pathOf(xmlFile.id), /^PSI_DOCS\/Ke_toan\/2026\/Q1\/Hoa_don_vao\/20260315_1c26taa_123_cong_ty_tnhh_ban_hang_dich_vu\.xml$/);
  assert.equal(dataRows(sid, 'Hoa_don_vao').length, 1);
  assert.equal(dataRows(sid, 'Hoa_don_dong').length, 1);
  assert.equal(dataRows(sid, 'Thanh_toan').length, 1);
  // nhập lại cùng XML → báo đã có, không cho ghi
  await click('.acc-more > summary');
  await click('[data-act=xml]');
  await (await page.waitForSelector('[data-el=drop] input[type=file]')).uploadFile(xmlPath);
  await page.waitForSelector('.acc-review tr[data-i="0"]');
  assert.match(await page.$eval('.acc-review', (t) => t.innerText), /Đã có trong sổ/);
  assert.equal(await page.$eval('.modal [data-act=save]', (b) => b.disabled), true, 'không ghi trùng');
  await page.click('.modal .x');

  // ---------- 4. hoá đơn đầu ra nhập tay, có dòng hàng ----------
  await page.goto(`${BASE}/?embed=acc#/acc/out`);
  await waitText('Chưa có hoá đơn đầu ra');
  await click('.acc-more > summary');
  await click('[data-act=manual]');
  await page.waitForSelector('[data-el=inv]');
  await page.type('[data-el=inv] input[name=series]', '1C26TBB');
  await page.type('[data-el=inv] input[name=number]', '1');
  await setVal('[data-el=inv] input[name=date]', '2026-03-20');
  await page.type('[data-el=inv] input[name=partyTaxCode]', '0300000002');
  await page.type('[data-el=inv] input[name=partyName]', 'Công ty Y');
  await setVal('[data-el=inv] select[name=category]', 'goods');
  await page.waitForSelector('.acc-lines tbody tr input[name=ln]', { visible: true });
  await page.type('.acc-lines tbody tr input[name=ln]', 'Giấy A4 Double A');
  await page.type('.acc-lines tbody tr input[name=lu]', 'Ram');
  await page.type('.acc-lines tbody tr input[name=lq]', '4');
  await page.type('.acc-lines tbody tr input[name=lp]', '150000');
  assert.equal(await page.$eval('[data-el=inv] input[name=net]', (i) => i.value), '600.000');
  assert.equal(await page.$eval('[data-el=inv] input[name=vat]', (i) => i.value), '60.000');
  await page.click('[data-el=inv] button[type=submit]');
  await toastOk('Đã ghi hoá đơn 1C26TBB-1');
  await waitText('Công ty Y');
  assert.match(await viewText(), /660\.000/);

  // thu tiền một phần
  await click('tr[data-id] [data-act=pay]');
  await page.waitForSelector('[data-el=pay]');
  await page.$eval('[data-el=pay] input[name=amount]', (i) => (i.value = ''));
  await page.type('[data-el=pay] input[name=amount]', '500000');
  await setVal('[data-el=pay] input[name=date]', '2026-03-25');
  await page.click('[data-el=pay] button[type=submit]');
  await toastOk('Đã ghi nhận thanh toán');
  await waitText('160.000');

  // ---------- 5. thu chi khác ----------
  await page.goto(`${BASE}/?embed=acc#/acc/other`);
  await page.waitForSelector('[data-el=form] select[name=type]');
  await setVal('[data-el=form] select[name=type]', 'phi_ngan_hang');
  await page.type('[data-el=form] input[name=amount]', '22000');
  await setVal('[data-el=form] input[name=date]', '2026-03-31');
  await page.type('[data-el=form] input[name=memo]', 'Phí SMS banking quý 1');
  await page.click('[data-el=form] button[type=submit]');
  await toastOk('Đã ghi vào sổ');
  await waitText('Phí SMS banking quý 1');
  assert.match(await viewText(), /Nợ 6422 \/ Có 1121/);

  // ---------- 6. TSCĐ ----------
  await page.goto(`${BASE}/?embed=acc#/acc/assets`);
  await click('[data-act=add]');
  await page.waitForSelector('[data-el=as]');
  await page.type('[data-el=as] input[name=name]', 'Máy tính văn phòng');
  await setVal('[data-el=as] select[name=acquisition]', 'cash');
  await page.type('[data-el=as] input[name=cost]', '36000000');
  await setVal('[data-el=as] input[name=inServiceDate]', '2026-02-01');
  await setVal('[data-el=as] input[name=years]', '3');
  await page.click('[data-el=as] button[type=submit]');
  await toastOk('Đã lưu tài sản');
  await waitText('Máy tính văn phòng');
  assert.match(await viewText(), /1\.000\.000/, 'khấu hao 1.000.000/tháng');
  await click('tr[data-id] [data-act=sch]');
  await waitText('Bảng khấu hao', 5000, '.modal');
  assert.match(await page.$eval('.modal', (m) => m.innerText), /Tổng\s+36\.000\.000/);
  await page.click('.modal .x');

  // ---------- 7. kho ----------
  await page.goto(`${BASE}/?embed=acc#/acc/stock?m=20260301`);
  await waitText('Nhập – xuất – tồn tháng 3/2026');
  const stockText = await viewText();
  assert.match(stockText, /Giấy A4 Double A/);
  assert.match(stockText, /400\.000/, 'giá vốn 4 ram × bình quân 100.000');

  // ---------- 8. báo cáo ----------
  await page.goto(`${BASE}/?embed=acc#/acc/reports?p=q:2026:1`);
  await waitText('BÁO CÁO TÌNH HÌNH TÀI CHÍNH');
  const bs = await viewText();
  assert.match(bs, /Bản nháp/);
  assert.match(bs, /✓ .*Tổng/, 'kiểm tra Tổng tài sản = Tổng nguồn vốn đạt');
  assert.doesNotMatch(bs, /Chưa khớp/);
  // bấm một chỉ tiêu → danh sách bút toán
  await page.click('tr.acc-drill');
  await page.waitForSelector('.modal table.acc-t');
  assert.ok((await page.$$('.modal table.acc-t tbody tr')).length > 0, 'có bút toán khi bấm chỉ tiêu');
  await page.click('.modal .x');
  await click('[data-r=income]');
  await waitText('KẾT QUẢ HOẠT ĐỘNG KINH DOANH');
  await click('[data-r=trial]');
  await waitText('Cân ở cả số dư đầu kỳ, phát sinh và số dư cuối kỳ');
  await click('[data-r=cashflow]');
  await waitText('LƯU CHUYỂN TIỀN TỆ');
  assert.doesNotMatch(await viewText(), /Chưa khớp/);
  assert.equal(await page.$eval('[data-act=snap]', (b) => b.disabled), true, 'chưa khoá thì chưa chốt được');
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'web-acc-reports.png'), fullPage: true });

  // ---------- 9. khoá sổ Q1 ----------
  await page.goto(`${BASE}/?embed=acc#/acc/close?p=q:2026:1`);
  await waitText('Khoá sổ Q1/2026');
  const closeText = await viewText();
  assert.match(closeText, /Trích khấu hao TSCĐ/);
  assert.match(closeText, /✓ Bảng cân đối tài khoản cân/);
  assert.match(closeText, /✓ Tồn kho cuối kỳ/);
  await click('[data-act=lock]');
  await page.waitForFunction(() => location.hash.startsWith('#/acc/reports'), { timeout: 20000 });
  await waitText('Kỳ đã khoá sổ — chưa lưu bản chốt');
  const comp = dataRows(sid, '_Cong_ty').find((r) => r[0].v === 'lockedThrough');
  assert.ok(comp && comp[1].v, 'đã ghi ngày khoá sổ');
  assert.ok(dataRows(sid, 'But_toan').length > 10, 'bút toán đã ghi vào tab But_toan');
  // bản chốt
  await click('[data-act=snap]');
  await toastOk('Đã lưu bản chốt');
  await waitText('Đã chốt ngày');
  assert.ok(sheet(sid, 'BC_Q1-2026'), 'có tab BC_Q1-2026');
  const rep = [...g.drive.files.values()].find((f) => /^BCTC_Q1-2026_/.test(f.name));
  assert.ok(rep, 'file Excel bản chốt');
  assert.match(g.drive.pathOf(rep.id), /^PSI_DOCS\/Ke_toan\/2026\/Bao_cao\//);
  assert.equal(Buffer.from(rep.content.slice(0, 2)).toString(), 'PK');

  // ---------- 10. kỳ đã khoá: không sửa được chứng từ ----------
  await page.goto(`${BASE}/?embed=acc#/acc/in`);
  await waitText('🔒');
  // các toast thành công của những bước trước xếp chồng ở góc phải, có thể che nút xoá
  await page.$$eval('.toast', (els) => els.forEach((e) => e.remove()));
  await click('tr[data-id] [data-act=del]');
  await toastOk('kỳ đã khoá');
  assert.equal(dataRows(sid, 'Hoa_don_vao').length, 1, 'không xoá được hoá đơn kỳ đã khoá');

  // ---------- 11. giám đốc (chỉ có quyền xem file sổ) ----------
  g.drive.files.get(sid).readOnly = true;
  await page.evaluate(() => {
    ACC.cache = null;
  });
  await page.goto(`${BASE}/?embed=acc#/acc`);
  await waitText('Giám đốc — chỉ xem');
  assert.equal(await page.$$eval('.acc-w', (els) => els.filter((e) => e.offsetParent !== null).length), 0, 'không có nút nhập liệu');
  assert.doesNotMatch(await page.$eval('.acc-nav', (n) => n.innerText), /Khoá sổ|Thiết lập/);
  await page.goto(`${BASE}/?embed=acc#/acc/reports?p=q:2026:1`);
  await waitText('Đã chốt ngày');
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, 'web-acc-director.png'), fullPage: true });

  assert.deepEqual(errors, [], 'không có lỗi JS trên trang');
  console.log('accounting web: OK');
} finally {
  await browser.close();
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
