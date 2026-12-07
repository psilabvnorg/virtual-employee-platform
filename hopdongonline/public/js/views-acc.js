'use strict';
/* Kế toán (task3.md): sổ "So_ke_toan" trên Google Sheets, engine dùng chung docvault-core/accounting (window.DocVault).
   Trình duyệt gọi thẳng Google Sheets / Drive bằng token ngắn hạn (quyền drive.file), giống trang Thu chi.
   Chế độ offline: sổ là file So_ke_toan.xlsx trong một thư mục trên máy (Chrome / Edge, File System Access API) —
   docvault-core/local giả lập Drive + Sheets nên mọi trang dùng chung một mã.
   File này: phần chung (mở sổ, bộ nhớ đệm, menu con, chọn kỳ, in / tải file), Thiết lập và Tổng quan.
   Các trang khác: views-acc-invoices.js (hoá đơn, thu chi khác), views-acc-books.js (vốn, TSCĐ, kho, bút toán),
   views-acc-reports.js (báo cáo, khoá sổ). */

const ACC = { cache: null };
const ACC_CACHE_MS = 120_000;

const accMoney = (n) => (n ? DocVault.formatVnd(n) : '0');
const accD = (ymd) => DocVault.formatYmd(ymd || '');
const accYmd = (iso) => String(iso || '').replace(/-/g, '');
const accIso = (ymd) => (ymd && /^\d{8}$/.test(ymd) ? DocVault.ymdToIso(ymd) : '');
const accToday = () => DocVault.todayVn();
const accNum = (text) => {
  const s = String(text ?? '').trim();
  const neg = /^-/.test(s);
  const digits = s.replace(/\D/g, '');
  return digits ? (neg ? -1 : 1) * Number(digits) : 0;
};
const ACC_CASH = [
  ['1121', 'Ngân hàng (1121)'],
  ['1111', 'Tiền mặt (1111)'],
];
const accOpts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
/** Thuế suất GTGT điền sẵn (Thiết lập công ty) — '10' nếu sổ cũ chưa có. */
const accDefaultVat = (company) => DocVault.defaultVatOf(company);
const accMoneyInput = (name, value, extra = '') =>
  `<input type="text" name="${name}" inputmode="numeric" autocomplete="off" value="${value ? esc(DocVault.formatVnd(value)) : ''}" ${extra}>`;
/** Ô tiền: tự thêm dấu chấm phân cách hàng nghìn khi gõ (giữ dấu âm nếu cho phép). */
function accBindMoney(scope, allowNeg = false) {
  $$('input[inputmode=numeric]', scope).forEach((i) =>
    i.addEventListener('input', () => {
      const neg = allowNeg && /^\s*-/.test(i.value);
      const v = DocVault.formatVndInput(i.value);
      i.value = neg && v ? `-${v}` : v;
    })
  );
}

const ACC_TABS = [
  ['home', '#/acc', 'Tổng quan'],
  ['in', '#/acc/in', 'Hoá đơn vào'],
  ['out', '#/acc/out', 'Hoá đơn ra'],
  ['other', '#/acc/other', 'Thu chi khác'],
  ['capital', '#/acc/capital', 'Vốn góp'],
  ['assets', '#/acc/assets', 'TSCĐ & trả trước'],
  ['stock', '#/acc/stock', 'Kho'],
  ['log', '#/acc/log', 'Nhật ký giao dịch'],
  ['journal', '#/acc/journal', 'Bút toán'],
  ['reports', '#/acc/reports', 'Báo cáo'],
  ['close', '#/acc/close', 'Khoá sổ'],
  ['setup', '#/acc/setup', 'Thiết lập'],
];

// ---------- chế độ đơn giản (mặc định) / đầy đủ ----------
// Đơn giản: chỉ Nhật ký thu chi (＋ Thu / ＋ Chi kèm hồ sơ). Dữ liệu vẫn ghi đúng cấu trúc sổ kế toán
// (hoá đơn, thanh toán, thu chi khác) nên bật chế độ đầy đủ là có ngay bút toán, báo cáo, tờ khai.
const ACC_FULL_KEY = 'hdo-acc-full';
const accSimple = () => localStorage.getItem(ACC_FULL_KEY) !== '1';
const accSetSimple = (on) => (on ? localStorage.removeItem(ACC_FULL_KEY) : localStorage.setItem(ACC_FULL_KEY, '1'));
const ACC_SIMPLE_TABS = [
  ['log', '#/acc', 'Nhật ký thu chi'],
  ['setup', '#/acc/setup', 'Thiết lập'],
];
const accTabs = () => (accSimple() ? ACC_SIMPLE_TABS : ACC_TABS);

// ---------- chế độ offline (thư mục trên máy) ----------
// 'local' = thư mục trên máy · 'trial' = dùng thử, lưu trong trình duyệt (OPFS) · 'drive' = Google Drive
// · không có = chưa chọn: chưa kết nối Drive thì tự vào dùng thử để thấy giao diện ngay.
const ACC_MODE_KEY = 'hdo-acc-mode';
const accMode = () => localStorage.getItem(ACC_MODE_KEY) || '';
const accSetMode = (m) => (m ? localStorage.setItem(ACC_MODE_KEY, m) : localStorage.removeItem(ACC_MODE_KEY));
const accIsLocal = () => accMode() === 'local' || accMode() === 'trial';
const accIsTrial = () => accMode() === 'trial';
/** Thư mục con tạo trong thư mục người dùng chọn (vd. Desktop/HopDongOnline) */
const ACC_DIR_NAME = 'HopDongOnline';
/** Thông tin công ty mẫu khi tự tạo sổ — sửa sau ở Thiết lập */
const ACC_SAMPLE_NAME = 'Công ty mẫu (sửa ở Thiết lập)';
const accTrialSupported = () =>
  !!(navigator.storage && navigator.storage.getDirectory && window.FileSystemFileHandle && 'createWritable' in FileSystemFileHandle.prototype);
const accTrialHandle = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('ke-toan-dung-thu', { create: true });
/** Thư mục đã chọn lưu trong IndexedDB (handle không lưu được vào localStorage). */
function accIdb(mode, fn) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('hdo-local', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('handles', mode);
      const r = fn(tx.objectStore('handles'));
      tx.oncomplete = () => resolve(r && r.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}
const accHandleGet = () => accIdb('readonly', (st) => st.get('acc')).catch(() => null);
const accHandleSet = (h) => accIdb('readwrite', (st) => st.put(h, 'acc'));
const accLocalErr = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

async function accLocalOpen() {
  if (ACC.local) return ACC.local;
  const h = accIsTrial() ? await accTrialHandle() : await accHandleGet();
  if (!h) throw accLocalErr('local-nofolder', 'Chưa chọn thư mục lưu sổ trên máy.');
  if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') throw accLocalErr('local-permission', `Cho phép app đọc / ghi thư mục "${h.name}".`, { handle: h });
  const g = await DocVault.createLocalGoogle(DocVault.fsAccessBackend(h));
  const drive = DocVault.createDrive({ getToken: () => 'local', apiBase: g.apiBase, fetch: g.fetch, retries: 0 });
  ACC.local = { g, drive };
  return ACC.local;
}
/**
 * Chọn thư mục (hộp chọn mở sẵn ở Desktop) rồi chuyển sang offline. Sổ nằm trong <thư mục>/HopDongOnline,
 * trừ khi thư mục chọn đã là kho của app. Đang dùng thử thì chép dữ liệu dùng thử sang (không mất gì).
 */
async function accPickFolder() {
  if (!DocVault.isFsAccessSupported()) throw new Error('Trình duyệt này chưa cho web ghi file vào máy. Hãy mở trang bằng Chrome hoặc Edge trên máy tính.');
  let h;
  try {
    h = await window.showDirectoryPicker({ id: 'hdo-acc', mode: 'readwrite', startIn: 'desktop' });
  } catch (err) {
    if (err && err.name === 'AbortError') return false;
    throw err;
  }
  return accUseFolder(h);
}
async function accUseFolder(picked) {
  const isStore = picked.name === ACC_DIR_NAME || (await DocVault.hasLocalStore(DocVault.fsAccessBackend(picked)));
  const h = isStore ? picked : await picked.getDirectoryHandle(ACC_DIR_NAME, { create: true });
  const dest = DocVault.fsAccessBackend(h);
  if (accIsTrial()) {
    const src = DocVault.fsAccessBackend(await accTrialHandle());
    if (!(await DocVault.hasLocalStore(dest))) await DocVault.copyLocalStore(src, dest);
    else if (!confirm(`Thư mục "${h.name}" đã có sổ kế toán. Mở sổ đó? (Dữ liệu dùng thử không chép sang, vẫn còn trong trình duyệt.)`)) return false;
  }
  await accHandleSet(h);
  accSetMode('local');
  ACC.local = null;
  accDirty();
  toast(`Sổ kế toán lưu ở thư mục ${picked.name === h.name ? h.name : `${picked.name}/${h.name}`} trên máy.`, 'ok');
  return true;
}
function accUseDrive() {
  accSetMode('drive');
  ACC.local = null;
  accDirty();
}
function accUseTrial() {
  accSetMode('trial');
  ACC.local = null;
  accDirty();
}
/** Hộp thoại chọn nơi lưu sổ: Google Drive hoặc thư mục trên máy. */
async function accModeDialog() {
  const local = accIsLocal();
  const trial = accIsTrial();
  const h = local && !trial ? await accHandleGet() : null;
  const ok = DocVault.isFsAccessSupported();
  const m = modal('Nơi lưu sổ kế toán', `
    <p>Đang dùng: <b>${trial ? 'dùng thử — lưu tạm trong trình duyệt này' : local ? `thư mục trên máy “${esc(h ? h.name : '?')}” (offline)` : 'Google Drive'}</b></p>
    <div class="card" style="margin:0 0 12px"><h3>Thư mục trên máy (offline)</h3>
      <p class="small muted">Không cần Internet hay tài khoản Google. Sổ là file <b>So_ke_toan.xlsx</b> — mở, sửa được bằng Excel (đóng Excel trước khi nhập liệu trên app). Chứng từ lưu thành file trong <code>Ke_toan/&lt;năm&gt;/…</code>. Không chia sẻ cho giám đốc qua app được; hãy tự sao lưu thư mục.</p>
      ${ok ? '' : '<div class="banner warn small">Cần Chrome hoặc Edge trên máy tính.</div>'}
      <button class="btn ${local && !trial ? '' : 'primary'}" type="button" data-act="local" ${ok ? '' : 'disabled'}>${trial ? 'Lưu ra Desktop / thư mục… (chép dữ liệu dùng thử)' : local ? 'Chọn thư mục khác…' : 'Chọn thư mục (mặc định Desktop)…'}</button></div>
    <div class="card" style="margin:0"><h3>Google Drive</h3>
      <p class="small muted">Sổ là file Google Sheets trên Drive công ty, chia sẻ được cho giám đốc, dùng được trên điện thoại.</p>
      <button class="btn" type="button" data-act="drive" ${local ? '' : 'disabled'}>${local ? 'Chuyển sang Google Drive' : 'Đang dùng'}</button></div>
    <p class="small muted">Drive và thư mục trên máy là hai sổ riêng, chuyển qua lại không tự chép dữ liệu.</p>`);
  $('[data-act=local]', m.el).onclick = (e) => busy(e.target, async () => {
    if (await accPickFolder()) {
      m.close();
      route();
    }
  });
  $('[data-act=drive]', m.el).onclick = () => {
    accUseDrive();
    m.close();
    route();
  };
}
/** Mở file chứng từ của bản offline (link #/local-file/…) trong tab mới. */
document.addEventListener('click', (e) => {
  const a = e.target && e.target.closest && e.target.closest('a[href^="#/local-file/"]');
  if (!a) return;
  e.preventDefault();
  const path = decodeURI(a.getAttribute('href').slice('#/local-file/'.length));
  const w = window.open('', '_blank');
  (async () => {
    const { g } = await accLocalOpen();
    const f = await g.readFile(path);
    if (!f) throw new Error(`Không thấy file ${path} trong thư mục.`);
    const url = URL.createObjectURL(new Blob([f.data], { type: f.mimeType }));
    if (w) w.location = url;
    else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  })().catch((err) => {
    if (w) w.close();
    toast(err.code === 'local-permission' ? 'Mở trang Kế toán và bấm “Cho phép” để đọc thư mục trước.' : err.message, 'error');
  });
});
async function accDownloadBook(ctx, settings) {
  const path = ctx.local.pathOf(settings.spreadsheetId);
  const f = path && (await ctx.local.readFile(path));
  if (!f) throw new Error('Không thấy file sổ trong thư mục.');
  const url = URL.createObjectURL(new Blob([f.data], { type: f.mimeType }));
  const a = Object.assign(document.createElement('a'), { href: url, download: f.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Chưa dùng được Google Drive (chưa kết nối / phiên hết hạn): thẻ Google (driveHtml) + thẻ "dùng offline". */
function accRenderNoDrive(body, driveHtml) {
  const ok = DocVault.isFsAccessSupported();
  body.innerHTML = `<div class="grid cols-2" style="align-items:start">
      <div class="card" style="margin:0">${driveHtml}</div>
      <div class="card" style="margin:0"><h2>Hoặc dùng offline trên máy này</h2><p>Không cần Internet hay Google: sổ là file Excel <b>So_ke_toan.xlsx</b> trong thư mục bạn chọn, mở và sửa được bằng Excel.</p>
        ${ok ? '' : '<div class="banner warn small">Cần Chrome hoặc Edge trên máy tính.</div>'}
        <div class="actions"><button class="btn" type="button" data-act="local" ${ok ? '' : 'disabled'}>Chọn thư mục (mặc định Desktop)…</button>
        ${accTrialSupported() ? '<button class="btn ghost" type="button" data-act="trial">Xem thử ngay</button>' : ''}</div></div></div>`;
  $('[data-act=local]', body).onclick = (e) => busy(e.target, async () => {
    if (await accPickFolder()) route();
  });
  const t = $('[data-act=trial]', body);
  if (t) t.onclick = () => {
    accUseTrial();
    route();
  };
}

/** Offline chưa có sổ: tự tạo sổ với thông tin công ty mẫu (người dùng sửa sau ở Thiết lập), không bắt điền form. */
async function accAutoCreate(ctx) {
  const C = DocVault;
  const y = accToday().slice(0, 4);
  const folderId = await ctx.drive.findOrCreateFolder(C.ACCOUNTING_FOLDER_NAME, ctx.rootId);
  const file = await ctx.acc.createBook(folderId, {
    name: ACC_SAMPLE_NAME,
    regime: 'tt133',
    entity: 'tnhh',
    service: true,
    trade: true,
    status: 'new',
    startDate: `${y}0101`,
    foundedDate: `${y}0101`,
    parValue: 10000,
    citRate: 0.2,
  });
  const settings = { spreadsheetId: file.id, folderId, url: '' };
  await accSaveSettings(ctx, settings);
  accDirty();
  return settings;
}

// ---------- mở sổ ----------
async function accCtx() {
  if (accIsLocal()) {
    const { g, drive } = await accLocalOpen();
    const acc = new DocVault.AccountingClient(drive, { sheetsApiBase: g.sheetsApiBase });
    acc.user = (state.me && (state.me.email || state.me.name || state.me.company_name)) || 'offline';
    return { drive, rootId: g.rootId, rootName: g.rootName, acc, local: g };
  }
  const { drive, rootId, rootName } = await dvDrive(false);
  const acc = new DocVault.AccountingClient(drive, { sheetsApiBase: HDO_CONFIG.sheetsApiBase || undefined });
  acc.user = (state.me && (state.me.email || state.me.name || state.me.company_name)) || '';
  return { drive, rootId, rootName, acc };
}

/** Sổ đang dùng: theo _docvault_config.json, không có thì tìm file sổ do app tạo. */
async function accSettings(ctx) {
  const s = DocVault.accountingSettingsOf(ctx.local ? await DocVault.loadConfig(ctx.drive, ctx.rootId) : await dvLoadConfig(true));
  if (s && (await ctx.drive.alive(s.spreadsheetId))) return s;
  const found = await ctx.acc.findBook();
  if (!found) return null;
  const settings = { spreadsheetId: found.id, folderId: (found.parents || [])[0] || '', url: found.webViewLink };
  await accSaveSettings(ctx, settings);
  return settings;
}
async function accSaveSettings(ctx, settings) {
  const config = await DocVault.saveAccountingSettings(ctx.drive, ctx.rootId, settings);
  if (!ctx.local) dv.config = config; // cấu hình Drive dùng chung với các trang khác
}

/** Ngày sinh bút toán cuối kỳ tới: hết tháng của hôm nay hoặc chứng từ muộn nhất. */
function accThrough(book) {
  let d = accToday();
  for (const i of book.invoices) if (i.date > d) d = i.date;
  for (const o of book.others) if (o.date > d) d = o.date;
  return DocVault.monthEnd(d);
}

async function accData(ctx, settings, force = false) {
  const sid = settings.spreadsheetId;
  const c = ACC.cache;
  if (!force && c && c.sid === sid && Date.now() - c.at < ACC_CACHE_MS) return c;
  const [book, role] = await Promise.all([
    ctx.acc.readBook(sid),
    c && c.sid === sid && c.role ? c.role : ctx.acc.role(sid).catch(() => 'accountant'),
  ]);
  const build = DocVault.buildJournal(book, { through: accThrough(book) });
  ACC.cache = { sid, settings, book, build, role, at: Date.now() };
  return ACC.cache;
}
/** Gọi sau mỗi lần ghi sổ: lần mở trang sau đọc lại từ Google Sheets. */
function accDirty() {
  ACC.cache = null;
}

/**
 * Dựng khung trang Kế toán (tiêu đề + menu con) và mở sổ.
 * Trả về { ctx, settings, body, book, build, role, canEdit, sid } — hoặc null nếu đã hiện màn hình khác (chưa kết nối, chưa có sổ…).
 */
/** Menu con Kế toán cho trang không qua accOpen (Thu chi trong chế độ nhúng). */
const accNavHtml = (tab) =>
  `<nav class="acc-nav">${accTabs().map(([k, href, label]) => `<a href="${href}" class="${k === tab ? 'active' : ''}">${label}</a>`).join('')}</nav>`;

async function accOpen(root, tab, { allowNoBook = false } = {}) {
  root.innerHTML = `<div class="page-h"><div><h1>Kế toán</h1><div class="sub" data-el="sub">${accSimple() ? 'Ghi thu chi kèm hồ sơ chứng từ.' : 'Hoá đơn, góp vốn, tài sản cố định → báo cáo tài chính và số liệu thuế.'}</div></div>
    <div class="actions" data-el="head-actions"></div></div>
    <nav class="acc-nav" data-el="acc-nav"></nav>
    <div data-el="body"><div class="card muted">Đang tải sổ kế toán…</div></div>`;
  const body = $('[data-el=body]', root);

  let status = accIsLocal() ? null : await api('GET', '/gdrive').catch(() => null);
  // Chưa chọn nơi lưu và chưa kết nối Drive: vào dùng thử luôn để thấy giao diện ngay.
  if (!accMode() && (!status || !status.connected) && accTrialSupported()) accUseTrial();
  const local = accIsLocal();
  if (!local && (!status || !status.connected)) {
    accRenderNoDrive(body, `<h2>Google Drive</h2><p>Sổ kế toán là một file Google Sheets trên Drive của công ty — chia sẻ được cho giám đốc. Hãy kết nối Google Drive trước.</p>
        <div class="actions"><a class="btn primary" href="#/settings">Kết nối ở Thiết lập</a></div>`);
    return null;
  }
  let ctx;
  try {
    ctx = await accCtx();
  } catch (err) {
    if (local && err.code === 'local-permission') {
      body.innerHTML = `<div class="card"><h2>Mở sổ trên máy</h2><p>Trình duyệt cần bạn cho phép lại mỗi lần mở trang: app đọc / ghi thư mục <b>${esc(err.handle.name)}</b>.</p>
        <div class="actions"><button class="btn primary" type="button" data-act="grant">Cho phép mở thư mục “${esc(err.handle.name)}”</button>
        <button class="btn" type="button" data-act="mode">Đổi nơi lưu…</button></div></div>`;
      $('[data-act=grant]', body).onclick = (e) => busy(e.target, async () => {
        if ((await err.handle.requestPermission({ mode: 'readwrite' })) === 'granted') route();
      });
      $('[data-act=mode]', body).onclick = () => accModeDialog();
      return null;
    }
    if (local) {
      body.innerHTML = `<div class="card"><h2>Chưa chọn thư mục lưu sổ</h2><p>${esc(err.message)}</p>
        <div class="actions"><button class="btn primary" type="button" data-act="mode">Chọn nơi lưu…</button></div></div>`;
      $('[data-act=mode]', body).onclick = () => accModeDialog();
      return null;
    }
    accRenderNoDrive(body, `<h2>Phiên Google đã hết hạn</h2><p>${esc(err.message)}</p>
      <div class="actions"><button class="btn primary" type="button" data-act="relogin">Đăng nhập lại Google</button></div>`);
    $('[data-act=relogin]', body).onclick = (e) => busy(e.target, async () => {
      await dvSession(true);
      route();
    });
    return null;
  }
  let settings = await accSettings(ctx);
  if (!settings && ctx.local) {
    body.innerHTML = '<div class="card muted">Đang tạo sổ kế toán mẫu…</div>';
    settings = await accAutoCreate(ctx);
  }
  // Mỗi phiên kiểm tra một lần: sổ dựng dở (file có trên Drive nhưng thiếu tab — vd. lúc tạo Google Sheets API chưa bật) thì dựng lại.
  if (settings && !ctx.local && ACC.checkedSid !== settings.spreadsheetId) {
    const made = await DocVault.ensureCashBook(ctx.acc, ctx.drive, ctx.rootId);
    settings = { spreadsheetId: made.spreadsheetId, folderId: made.folderId, url: made.url };
    ACC.checkedSid = settings.spreadsheetId;
  }
  if (!settings && !ctx.local) {
    body.innerHTML = `<div class="card muted">Đang tạo sổ thu chi ${esc(ctx.rootName || 'PSI_DOCS')}/${DocVault.CASHBOOK_FILE_NAME} trên Google Drive…</div>`;
    const made = await DocVault.ensureCashBook(ctx.acc, ctx.drive, ctx.rootId);
    settings = { spreadsheetId: made.spreadsheetId, folderId: made.folderId, url: made.url };
    ACC.checkedSid = settings.spreadsheetId;
    dv.config = await DocVault.loadConfig(ctx.drive, ctx.rootId);
    accDirty();
  }
  if (!ctx.local && settings && !accMode()) accSetMode('drive'); // đã dùng sổ trên Drive: lần sau phiên hết hạn thì hỏi đăng nhập lại
  if (!settings) {
    if (allowNoBook) return { ctx, settings: null, body };
    renderAccCreate(body, ctx);
    return null;
  }
  let data;
  try {
    data = await accData(ctx, settings);
  } catch (err) {
    if (err && err.code === 'structure') {
      body.innerHTML = `<div class="card"><h2>Sổ kế toán bị thiếu tab hoặc cột</h2><div class="banner warn small">${esc(err.message)}</div>
        <p class="small muted">Có thể ai đó đã xoá / đổi tên tab hoặc tên cột trong Google Sheets. Bấm “Dựng lại tab” để tạo lại tab còn thiếu (không xoá dữ liệu); tên cột thì cần khôi phục tay ở dòng 1.</p>
        <div class="actions"><button class="btn primary" type="button" data-act="fix">Dựng lại tab</button>
        ${ctx.local ? '' : `<a class="btn" href="${esc(settings.url || DocVault.ledgerSheetUrl(settings.spreadsheetId))}" target="_blank" rel="noopener">Mở Google Sheets</a>`}</div></div>`;
      $('[data-act=fix]', body).onclick = (e) => busy(e.target, async () => {
        await ctx.acc.setupBook(settings.spreadsheetId);
        accDirty();
        route();
      });
      return null;
    }
    throw err;
  }
  const { book, build, role } = data;
  const c = book.company;
  const canEdit = role === 'accountant';
  if (!canEdit) root.classList.add('acc-ro');
  $('[data-el=sub]', root).innerHTML = `<b>${esc(c.name || 'Chưa đặt tên công ty')}</b>${c.taxCode ? ` · MST ${esc(c.taxCode)}` : ''} · ${c.regime === 'tt132' ? 'TT 132 (DN siêu nhỏ)' : 'TT 133 (DN nhỏ và vừa)'} · ${c.entity === 'cp' ? 'Công ty cổ phần' : 'Công ty TNHH'}
    · ${c.lockedThrough ? `🔒 đã khoá sổ tới ${accD(c.lockedThrough)}` : 'chưa khoá kỳ nào'}
    · <span class="chip-role ${canEdit ? '' : 'ro'}">${canEdit ? 'Kế toán' : 'Giám đốc — chỉ xem'}</span>`;
  const bookPath = ctx.local ? `${ctx.rootName}/${ctx.local.pathOf(settings.spreadsheetId) || ''}` : '';
  $('[data-el=sub]', root).insertAdjacentHTML(
    'beforeend',
    ctx.local
      ? accIsTrial()
        ? `<div class="banner small" style="margin-top:6px">🧪 <b>Dùng thử</b> — sổ đang lưu tạm trong trình duyệt này. <button class="btn sm primary" type="button" data-act="save-local">Lưu ra Desktop…</button> để có file Excel <code>HopDongOnline/Ke_toan/So_ke_toan.xlsx</code> mở được bằng Excel. <a href="javascript:void 0" data-act="mode">Nơi lưu khác</a></div>`
        : `<div class="small muted">💻 Offline · sổ là file <code>${esc(bookPath)}</code> trên máy này — sửa trong Excel xong thì lưu, đóng Excel rồi bấm ↻ Tải lại. <a href="javascript:void 0" data-act="mode">Đổi nơi lưu</a></div>`
      : ` · <a href="javascript:void 0" data-act="mode" title="Google Drive hoặc thư mục trên máy (offline)">☁ Drive — đổi nơi lưu</a>`
  );
  $('[data-el=head-actions]', root).innerHTML = `${
    ctx.local
      ? `<button class="btn" type="button" data-act="download" title="${esc(bookPath)}">${icon('file')}Tải bản sao Excel</button>`
      : `<a class="btn" href="${esc(settings.url || DocVault.ledgerSheetUrl(settings.spreadsheetId))}" target="_blank" rel="noopener">${icon('file')}Mở Google Sheets</a>`
  }
    <button class="btn" type="button" data-act="reload" title="${ctx.local ? 'Đọc lại sổ từ file Excel (khi vừa sửa trong Excel)' : 'Đọc lại sổ từ Google Sheets (khi vừa sửa tay trong Sheets)'}">↻ Tải lại</button>`;
  $('[data-act=reload]', root).onclick = () => {
    accDirty();
    ACC.local = null; // quét lại thư mục (file mới chép vào)
    route();
  };
  $('[data-act=mode]', root).onclick = () => accModeDialog();
  const saveLocal = $('[data-act=save-local]', root);
  if (saveLocal) saveLocal.onclick = (e) => busy(e.target, async () => {
    if (await accPickFolder()) route();
  });
  if (c.name === ACC_SAMPLE_NAME && tab !== 'setup') {
    $('[data-el=sub]', root).insertAdjacentHTML('beforeend', `<div class="small" style="margin-top:4px">✎ Đang dùng thông tin công ty mẫu — <a href="#/acc/setup">nhập tên, MST công ty</a> khi tiện.</div>`);
  }
  if (ctx.local) $('[data-act=download]', root).onclick = (e) => busy(e.target, () => accDownloadBook(ctx, settings));
  $('[data-el=acc-nav]', root).innerHTML = accTabs().filter(([k]) => k !== 'stock' || c.trade || book.items.length)
    .filter(([k]) => canEdit || !['close', 'setup'].includes(k))
    .map(([k, href, label]) => `<a href="${href}" class="${k === tab ? 'active' : ''}">${label}</a>`)
    .join('');
  body.innerHTML = '';
  if (canEdit) accSyncTxLog(ctx, settings.spreadsheetId, book);
  return { ctx, settings, body, book, build, role, canEdit, sid: settings.spreadsheetId };
}

/**
 * Tab Nhat_ky_giao_dich trong sổ: mọi giao dịch (hoá đơn, thanh toán, thu chi khác, góp vốn) mỗi dòng một giao dịch
 * kèm link hồ sơ. Sinh lại từ sổ mỗi khi sổ đổi (sau khi ghi / sửa / xoá ở bất kỳ trang nào) — chạy nền, không chặn trang.
 */
const ACC_TXLOG_KEY = 'hdo-acc-txlog';
function accSyncTxLog(ctx, sid, book) {
  const rows = DocVault.transactionLog(book);
  // chữ ký nội dung (hash djb2) — chỉ ghi lại tab khi nhật ký thật sự đổi
  const text = JSON.stringify(rows);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  const sig = `${rows.length}:${h}`;
  const key = `${ACC_TXLOG_KEY}:${sid}`;
  if (localStorage.getItem(key) === sig || ACC.txlogBusy) return;
  ACC.txlogBusy = true;
  ctx.acc
    .writeTxLog(sid, rows)
    .then(() => localStorage.setItem(key, sig))
    .catch((err) => console.warn('Nhật ký giao dịch:', err))
    .finally(() => (ACC.txlogBusy = false));
}

// ---------- trang Nhật ký giao dịch ----------
async function viewAccTxLog(root, params, query) {
  if (accSimple()) return viewAccSimpleLog(root, query);
  const a = await accOpen(root, 'log');
  if (!a) return;
  const C = DocVault;
  const rows = C.transactionLog(a.book);
  const years = [...new Set(rows.map((r) => r.date.slice(0, 4)))].sort().reverse();
  const f = { period: query.p || 'all', q: '' };
  a.body.innerHTML = `<div class="acc-toolbar"><div class="filters">
      <select data-f="period"><option value="all">Mọi kỳ</option>${years.map((y) => `<optgroup label="${y}">${accOpts([[`y:${y}`, `Năm ${y}`], ...[4, 3, 2, 1].map((q) => [`q:${y}:${q}`, `Quý ${q}/${y}`])], f.period)}</optgroup>`).join('')}</select>
      <input type="search" data-f="q" placeholder="Tìm đối tác, số chứng từ, diễn giải…"></div>
      <span class="small muted">Tab <b>${C.TAB.txlog}</b> trong sổ kế toán — app tự cập nhật, không sửa tay.</span></div>
    <div class="card"><div class="table-wrap" data-el="list"></div></div>`;
  const list = $('[data-el=list]', a.body);
  const render = () => {
    const per = f.period === 'all' ? null : accPeriodOf(f.period, a.book);
    const q = C.slugify(f.q, 100);
    const shown = rows
      .filter((r) => !per || (r.date >= per.from && r.date <= per.to))
      .filter((r) => !q || C.slugify(`${r.type} ${r.docNo} ${r.party} ${r.memo}`, 400).includes(q));
    const sum = (flow) => shown.reduce((s, r) => s + (r.flow === flow ? r.amount : 0), 0);
    list.innerHTML = shown.length
      ? `<table class="t acc-t"><thead><tr><th>Ngày</th><th>Loại giao dịch</th><th>Số CT</th><th>Đối tác</th><th>Diễn giải</th><th class="right">Thu</th><th class="right">Chi</th><th class="right">Phát sinh (không qua tiền)</th><th>TK</th><th>Hồ sơ</th></tr></thead><tbody>${shown
          .map((r) => {
            const href = { [C.TAB.purchases]: '#/acc/in', [C.TAB.sales]: '#/acc/out', [C.TAB.others]: '#/acc/other', [C.TAB.contributions]: '#/acc/capital' }[r.sourceTab];
            return `<tr><td class="nowrap">${accD(r.date)}</td><td>${href ? `<a href="${href}?q=${encodeURIComponent(r.sourceId)}">${esc(r.type)}</a>` : esc(r.type)}${r.status !== 'Đã ghi sổ' ? ` <span class="badge signed">${esc(r.status)}</span>` : ''}</td>
              <td class="nowrap">${esc(r.docNo)}</td><td>${esc(r.party)}</td><td class="small">${esc(r.memo)}</td>
              <td class="right nowrap">${r.flow === 'Thu' ? `<span class="ledger-in">${accMoney(r.amount)}</span>` : ''}</td>
              <td class="right nowrap">${r.flow === 'Chi' ? `<span class="ledger-out">${accMoney(r.amount)}</span>` : ''}</td>
              <td class="right nowrap">${r.flow ? '' : accMoney(r.amount)}</td>
              <td class="nowrap small">${esc(r.account)}</td>
              <td class="nowrap small">${r.docUrl ? `<a href="${esc(r.docUrl)}" target="_blank" rel="noopener">Mở hồ sơ</a>` : '<span class="muted">—</span>'}</td></tr>`;
          })
          .join('')}</tbody><tfoot><tr><td colspan="5"><b>${shown.length} giao dịch</b></td><td class="right nowrap"><b>${accMoney(sum('Thu'))}</b></td><td class="right nowrap"><b>${accMoney(sum('Chi'))}</b></td><td colspan="3"></td></tr></tfoot></table>`
      : `<div class="empty"><h2>Chưa có giao dịch</h2><p class="muted">Thêm hoá đơn ở trang Hoá đơn vào / ra — mỗi hoá đơn hiện ở đây kèm link hồ sơ.</p></div>`;
  };
  $('[data-f=period]', a.body).onchange = (e) => { f.period = e.target.value; render(); };
  $('[data-f=q]', a.body).oninput = (e) => { f.q = e.target.value.trim(); render(); };
  render();
}

// ---------- chế độ đơn giản: Nhật ký thu chi (engine: cashJournal — dùng chung với app điện thoại) ----------
/** Xoá sổ đang dùng (vào Thùng rác — Drive thật: khôi phục được 30 ngày) và tạo sổ mới trống, giữ thông tin công ty. */
function accResetBook(a, btn) {
  const where = a.ctx.local ? 'File sổ cũ bị xoá khỏi bộ nhớ trên máy này.' : 'File sổ cũ vào Thùng rác Google Drive (khôi phục được trong 30 ngày). Web và điện thoại sẽ cùng dùng sổ mới.';
  if (!confirm(`Xoá sổ hiện tại và làm lại sổ mới trống?

${where}
Thông tin công ty được giữ lại; chứng từ đã lưu không bị xoá.`)) return;
  busy(btn, async () => {
    const C = DocVault;
    await C.resetCashBook(a.ctx.acc, a.ctx.drive, a.ctx.rootId, a.ctx.local ? { name: C.ACCOUNTING_FILE_NAME } : {});
    const config = await C.loadConfig(a.ctx.drive, a.ctx.rootId);
    if (!a.ctx.local) dv.config = config;
    ACC.checkedSid = (C.accountingSettingsOf(config) || {}).spreadsheetId;
    accDirty();
    toast(a.ctx.local ? 'Đã tạo sổ mới trống.' : 'Đã tạo sổ mới trống. Sổ cũ nằm trong Thùng rác Google Drive.', 'ok');
    if (location.hash === '#/acc') route();
    else location.hash = '#/acc';
  });
}

async function viewAccSimpleLog(root, query = {}) {
  const a = await accOpen(root, 'log');
  if (!a) return;
  const C = DocVault;
  const rows = C.cashJournal(a.book);
  const years = [...new Set(rows.map((r) => r.date.slice(0, 4)))].sort().reverse();
  const f = { period: query.p || 'all', q: '' };
  const cash = a.build.index.balance(['111', '112'], accToday());
  a.body.innerHTML = `<div class="acc-toolbar">
      ${a.canEdit ? `<div class="actions"><button class="btn primary" type="button" data-act="thu">＋ Thu</button><button class="btn primary" type="button" data-act="chi">＋ Chi</button></div>` : '<div></div>'}
      <div class="filters">
      <select data-f="period"><option value="all">Mọi kỳ</option>${years.map((y) => `<optgroup label="${y}">${accOpts([[`y:${y}`, `Năm ${y}`], ...[4, 3, 2, 1].map((q) => [`q:${y}:${q}`, `Quý ${q}/${y}`]), ...Array.from({ length: 12 }, (_, i) => 12 - i).map((m) => [`m:${y}:${m}`, `Tháng ${m}/${y}`])], f.period)}</optgroup>`).join('')}</select>
      <input type="search" data-f="q" placeholder="Tìm nội dung, đối tác…"></div></div>
    <div class="grid stats" data-el="stats"></div>
    <div class="card"><div class="table-wrap" data-el="list"></div>
      <p class="small muted">Mỗi dòng cũng được ghi vào tab <b>${C.TAB.txlog}</b> của sổ kèm link hồ sơ. Cần bút toán, báo cáo tài chính, tờ khai thuế? Bật <a href="#/acc/setup">chế độ kế toán đầy đủ</a> — dữ liệu đã ghi dùng tiếp, không nhập lại.</p>
      ${a.canEdit ? '<div class="actions" style="margin-top:8px"><span style="flex:1"></span><button class="btn sm ghost danger" type="button" data-act="reset-book" title="Xoá sổ hiện tại, tạo sổ mới trống">Xoá sổ, làm lại sổ mới</button></div>' : ''}</div>`;
  const list = $('[data-el=list]', a.body);
  const stat = (cls, ic, n, l) => `<div class="stat ${cls}"><div class="ico">${icon(ic)}</div><div><div class="n">${n}</div><div class="l">${l}</div></div></div>`;
  const render = () => {
    const per = f.period === 'all' ? null : accPeriodOf(f.period, a.book);
    const q = C.slugify(f.q, 100);
    const shown = rows
      .filter((r) => !per || (r.date >= per.from && r.date <= per.to))
      .filter((r) => !q || C.slugify(`${r.type} ${r.docNo} ${r.party} ${r.memo}`, 400).includes(q));
    const { thu, chi } = C.cashTotals(shown);
    $('[data-el=stats]', a.body).innerHTML = `${stat('t-ok', 'inbox', `${accMoney(thu)} ₫`, 'Tổng thu')}${stat('t-seal', 'send', `${accMoney(chi)} ₫`, 'Tổng chi')}
      ${stat(thu - chi >= 0 ? 't-violet' : 't-seal', 'coins', `${accMoney(thu - chi)} ₫`, 'Chênh lệch thu − chi')}${stat('', 'coins', `${accMoney(cash)} ₫`, 'Tiền hiện có (tiền mặt + ngân hàng)')}`;
    list.innerHTML = shown.length
      ? `<table class="t acc-t"><thead><tr><th>Ngày</th><th>Nội dung</th><th class="right">Thu</th><th class="right">Chi</th><th>Hồ sơ</th></tr></thead><tbody>${shown
          .map((r) => {
            const money = (flow, cls) => (r.flow !== flow ? '' : r.open ? `<span class="muted">${accMoney(r.amount)}</span>` : `<span class="${cls}">${accMoney(r.amount)}</span>`);
            const sub = [r.type, r.party, r.docNo && r.docNo !== '(chưa có số)' ? `HĐ ${r.docNo}` : '', r.account === '1111' ? 'tiền mặt' : r.account === '1121' ? 'chuyển khoản' : ''].filter(Boolean).join(' · ');
            return `<tr><td class="nowrap">${accD(r.date)}</td>
              <td>${esc(r.memo || r.party || r.type)}${r.open ? ` <span class="badge signed">${esc(r.open)}</span>` : ''}<div class="small muted">${esc(sub)}</div></td>
              <td class="right nowrap">${money('Thu', 'ledger-in')}</td><td class="right nowrap">${money('Chi', 'ledger-out')}</td>
              <td class="nowrap small">${r.docUrl ? `<a href="${esc(r.docUrl)}" target="_blank" rel="noopener">Mở hồ sơ</a>` : '<span class="muted">—</span>'}</td></tr>`;
          })
          .join('')}</tbody><tfoot><tr><td colspan="2"><b>${shown.length} giao dịch</b></td><td class="right nowrap"><b>${accMoney(thu)}</b></td><td class="right nowrap"><b>${accMoney(chi)}</b></td><td></td></tr></tfoot></table>`
      : `<div class="empty"><h2>Chưa có khoản thu chi nào</h2><p class="muted">Bấm “＋ Thu” hoặc “＋ Chi”, chọn ảnh / PDF chứng từ, nhập số tiền và nội dung là xong.</p></div>`;
  };
  $('[data-f=period]', a.body).onchange = (e) => { f.period = e.target.value; render(); };
  $('[data-f=q]', a.body).oninput = (e) => { f.q = e.target.value.trim(); render(); };
  if (a.canEdit) {
    $('[data-act=thu]', a.body).onclick = () => accSimpleTxModal(a, 'Thu');
    $('[data-act=chi]', a.body).onclick = () => accSimpleTxModal(a, 'Chi');
    $('[data-act=reset-book]', a.body).onclick = (e) => accResetBook(a, e.target);
    if (query.add === 'thu' || query.add === 'chi') accSimpleTxModal(a, query.add === 'thu' ? 'Thu' : 'Chi');
  }
  render();
}

// ---------- chọn kỳ ----------
/** Giá trị: "y:2026" | "q:2026:4" | "m:2026:11". */
function accPeriodOf(value, book) {
  const [k, ys, ns] = String(value || '').split(':');
  const y = Number(ys);
  const n = Number(ns);
  const fsm = book.company.fiscalStartMonth || 1;
  if (k === 'm' && y && n) return DocVault.monthPeriod(y, n);
  if (k === 'q' && y && n) return DocVault.quarterPeriod(y, n);
  if (k === 'y' && y) return DocVault.fiscalYear(y, fsm);
  return null;
}
function accDefaultPeriod(book, kind = 'q') {
  const t = accToday();
  const y = Number(t.slice(0, 4));
  if (kind === 'y') return `y:${DocVault.fiscalYearOf(t, book.company.fiscalStartMonth || 1).label}`;
  if (kind === 'm') return `m:${y}:${Number(t.slice(4, 6))}`;
  return `q:${y}:${Math.ceil(Number(t.slice(4, 6)) / 3)}`;
}
function accPeriodSelect(book, value, { kinds = ['y', 'q', 'm'], name = 'period' } = {}) {
  const start = book.company.startDate || accToday();
  const y0 = Number(start.slice(0, 4));
  const y1 = Math.max(Number(accToday().slice(0, 4)), y0);
  const fsm = book.company.fiscalStartMonth || 1;
  const groups = [];
  for (let y = y1; y >= y0; y--) {
    const opts = [];
    if (kinds.includes('y')) {
      const fy = DocVault.fiscalYear(fsm === 1 ? y : y + 1, fsm);
      opts.push([`y:${fy.label}`, fsm === 1 ? `Năm ${y}` : `Năm tài chính ${fy.label} (${accD(fy.from)} – ${accD(fy.to)})`]);
    }
    if (kinds.includes('q')) for (let q = 4; q >= 1; q--) opts.push([`q:${y}:${q}`, `Quý ${q}/${y}`]);
    if (kinds.includes('m')) for (let m = 12; m >= 1; m--) opts.push([`m:${y}:${m}`, `Tháng ${m}/${y}`]);
    groups.push(`<optgroup label="${y}">${accOpts(opts, value)}</optgroup>`);
  }
  return `<select name="${name}" data-el="period">${groups.join('')}</select>`;
}

// ---------- in, tải file ----------
function accDownload(bytes, name, mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
/** In một trang HTML riêng (khổ A4) — trong hộp thoại in chọn “Lưu dưới dạng PDF” để có file PDF. */
function accPrint(title, html, { landscape = false } = {}) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.setAttribute('aria-hidden', 'true');
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 14mm 12mm; }
    body { font: 11pt/1.4 "Times New Roman", serif; color: #000; }
    h1 { font-size: 15pt; text-align: center; margin: 10px 0 2px; } .c { text-align: center; } .i { font-style: italic; } .b { font-weight: 700; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; } th, td { border: 1px solid #555; padding: 3px 6px; vertical-align: top; }
    th { background: #eee; font-weight: 700; } td.r { text-align: right; white-space: nowrap; } tr.b td { font-weight: 700; } tr.h td { font-weight: 700; background: #f5f5f5; }
    .head { display: flex; justify-content: space-between; gap: 20px; font-size: 10pt; } .sign { display: flex; justify-content: space-around; margin-top: 28px; text-align: center; }
    .sign div { min-width: 180px; } .sign .sp { height: 70px; } .note { font-size: 9.5pt; font-style: italic; margin-top: 10px; }
    .cert { border: 3px double #000; padding: 24px 30px; } .cert p { margin: 6px 0; }
  </style></head><body>${html}</body></html>`);
  doc.close();
  setTimeout(() => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 60_000);
  }, 250);
}
function accExportMeta(a, status) {
  const c = a.book.company;
  return {
    company: { name: c.name, taxCode: c.taxCode, address: c.address },
    status: status || 'Bản nháp',
    preparedBy: a.ctx.acc.user || '',
    preparedAt: new Date().toLocaleString('vi-VN', { hour12: false }),
  };
}
function accPrintHead(a) {
  const c = a.book.company;
  return `<div class="head"><div><b>Đơn vị: ${esc(c.name)}</b><br>Mã số thuế: ${esc(c.taxCode)}<br>Địa chỉ: ${esc(c.address)}</div></div>`;
}

// ---------- từ bút toán về chứng từ gốc ----------
/** Đường dẫn tới dòng gốc của bút toán + link chứng từ trên Drive (nếu có). */
function accSourceOf(book, source) {
  const C = DocVault;
  const T = C.TAB;
  const id = source && source.id;
  const inv = (x) => book.invoices.find((i) => i.id === x);
  switch (source && source.tab) {
    case T.purchases:
    case T.sales: {
      const i = inv(id);
      return { href: `#/acc/${source.tab === T.purchases ? 'in' : 'out'}?q=${encodeURIComponent(id)}`, label: i ? `HĐ ${C.invoiceLabel(i)}` : 'Hoá đơn', doc: i && (i.pdfUrl || i.xmlUrl) };
    }
    case T.payments: {
      const p = book.payments.find((x) => x.id === id);
      const i = p && inv(p.invoiceId);
      return { href: i ? `#/acc/${i.direction}?q=${encodeURIComponent(i.id)}` : '#/acc', label: i ? `Thanh toán HĐ ${C.invoiceLabel(i)}` : 'Thanh toán', doc: i && (i.pdfUrl || i.xmlUrl) };
    }
    case T.others: {
      const o = book.others.find((x) => x.id === id);
      return { href: `#/acc/other?q=${encodeURIComponent(id)}`, label: 'Thu chi khác', doc: o && o.docUrl };
    }
    case T.contributions: {
      const g = book.contributions.find((x) => x.id === id);
      return { href: '#/acc/capital', label: 'Góp vốn', doc: g && g.docUrl };
    }
    case T.assets:
      return { href: `#/acc/assets?q=${encodeURIComponent(id)}`, label: 'TSCĐ' };
    case T.prepaids:
      return { href: `#/acc/assets?q=${encodeURIComponent(id)}`, label: 'Trả trước' };
    case T.stock:
      return { href: '#/acc/stock', label: 'Kho' };
    default:
      return { href: `#/acc/journal?q=${encodeURIComponent(id || '')}`, label: 'Bút toán cuối kỳ' };
  }
}

/** Bảng bút toán (mỗi dòng Nợ / Có một hàng), có link về chứng từ gốc. */
function accEntriesHtml(book, entries, { highlight = [], limit = 400 } = {}) {
  if (!entries.length) return '<p class="muted">Không có bút toán.</p>';
  const regime = book.company.regime;
  const hl = (acc) => highlight.some((p) => acc.startsWith(p.split('#')[0]));
  const rows = [];
  for (const e of entries.slice(0, limit)) {
    const src = accSourceOf(book, e.source);
    e.lines.forEach((l, i) => {
      rows.push(`<tr class="${i === 0 ? 'acc-e1' : ''} ${hl(l.account) ? 'acc-hl' : ''}">
        <td class="nowrap">${i === 0 ? accD(e.date) : ''}</td><td class="nowrap small">${i === 0 ? esc(e.docNo) : ''}</td>
        <td>${i === 0 ? `${esc(e.memo)}${e.auto ? '' : ' <span class="badge archived">sửa tay</span>'}` : ''}</td>
        <td class="nowrap" title="${esc(DocVault.accountName(l.account, regime))}"><b>${esc(l.account)}</b>${l.party ? `<div class="small muted">${esc(l.party)}</div>` : ''}</td>
        <td class="right nowrap">${l.debit ? accMoney(l.debit) : ''}</td><td class="right nowrap">${l.credit ? accMoney(l.credit) : ''}</td>
        <td class="small">${i === 0 ? `<a href="${esc(src.href)}">${esc(src.label)}</a>${src.doc ? ` · <a href="${esc(src.doc)}" target="_blank" rel="noopener">chứng từ</a>` : ''}` : ''}</td></tr>`);
    });
  }
  return `<div class="table-wrap"><table class="t acc-t"><thead><tr><th>Ngày</th><th>Số CT</th><th>Diễn giải</th><th>TK</th><th class="right">Nợ</th><th class="right">Có</th><th>Nguồn</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>${entries.length > limit ? `<p class="small muted">Chỉ hiện ${limit} / ${entries.length} bút toán.</p>` : ''}`;
}

function accEntriesModal(a, title, entries, highlight = []) {
  modal(title, accEntriesHtml(a.book, entries, { highlight }), { wide: true });
}

/** Chặn sửa chứng từ trong kỳ đã khoá. */
function accLockedMsg(book, date) {
  const l = book.company.lockedThrough;
  return l && date && date <= l ? `Ngày ${accD(date)} nằm trong kỳ đã khoá (tới ${accD(l)}). Mở khoá ở trang Khoá sổ (ghi lý do) rồi sửa.` : '';
}

/** Tải một file chứng từ (PDF / ảnh / XML…) lên <Root>/Ke_toan/<năm>/Q<n>/<thư mục>/. */
async function accUploadDoc(a, date, folder, file, baseName) {
  const C = DocVault;
  const q = C.quarterOfDate(date);
  const folderId = await a.ctx.drive.ensurePath(a.ctx.rootId, [C.ACCOUNTING_FOLDER_NAME, String(q.year), `Q${q.quarter}`, folder]);
  let data = file;
  let ext = (/\.([a-z0-9]+)$/i.exec(file.name || '') || [, 'pdf'])[1].toLowerCase();
  let mime = file.type || 'application/octet-stream';
  if (/^image\//.test(mime)) {
    data = await C.imagesToPdf([{ blob: file, name: file.name }]);
    ext = 'pdf';
    mime = 'application/pdf';
  }
  const name = C.uniqueName(`${date}_${C.slugify(baseName, 60) || 'chung_tu'}.${ext}`, await a.ctx.drive.namesIn(folderId));
  const up = await a.ctx.drive.uploadFile({ name, parentId: folderId, data, mimeType: mime, description: 'Kế toán · chứng từ' });
  return up.webViewLink;
}

// =====================================================================
// Thiết lập
// =====================================================================
const ACC_CHOICES = `
  <div class="acc-choice"><span>Chế độ kế toán</span>
    <label class="check"><input type="radio" name="regime" value="tt133" checked> <span><b>TT 133</b> — doanh nghiệp nhỏ và vừa</span></label>
    <label class="check"><input type="radio" name="regime" value="tt132"> <span><b>TT 132</b> — doanh nghiệp siêu nhỏ (bộ mẫu -DNSN, gọn hơn)</span></label></div>
  <div class="acc-choice"><span>Loại hình</span>
    <label class="check"><input type="radio" name="entity" value="tnhh" checked> <span><b>Công ty TNHH</b> — thành viên, phần vốn góp</span></label>
    <label class="check"><input type="radio" name="entity" value="cp"> <span><b>Công ty cổ phần</b> — cổ đông, số cổ phần × mệnh giá</span></label>
    <label class="check" data-el="single"><input type="checkbox" name="singleMember"> <span>TNHH một thành viên (chỉ một chủ sở hữu)</span></label></div>
  <div class="acc-choice"><span>Hoạt động</span>
    <label class="check"><input type="checkbox" name="service" checked> <span><b>Dịch vụ</b> — không có giá vốn hàng hoá</span></label>
    <label class="check"><input type="checkbox" name="trade"> <span><b>Thương mại</b> — mua bán hàng hoá, có kho (giá xuất bình quân cuối tháng)</span></label></div>
  <div class="acc-choice"><span>Tình trạng</span>
    <label class="check"><input type="radio" name="status" value="new" checked> <span><b>Mới thành lập</b> — mọi số dư bắt đầu từ 0</span></label>
    <label class="check"><input type="radio" name="status" value="existing"> <span><b>Đang hoạt động</b> — nhập số dư đầu kỳ theo bảng cân đối năm trước</span></label></div>
  <p class="small muted">Thuế GTGT: phương pháp khấu trừ, kê khai theo quý (cố định). Chọn sai thì đổi được trước khi khoá kỳ đầu tiên.</p>`;

function accCompanyFields(c) {
  const fsm = c.fiscalStartMonth || 1;
  return `
    <label class="f"><span>Tên công ty</span><input type="text" name="name" required maxlength="200" value="${esc(c.name || '')}"></label>
    <div class="row">
      <label class="f"><span>Mã số thuế</span><input type="text" name="taxCode" maxlength="20" value="${esc(c.taxCode || '')}"></label>
      <label class="f"><span>Vốn điều lệ đăng ký (₫)</span>${accMoneyInput('charterCapital', c.charterCapital)}</label>
    </div>
    <label class="f"><span>Địa chỉ</span><input type="text" name="address" maxlength="300" value="${esc(c.address || '')}"></label>
    <div class="row">
      <label class="f"><span>Ngày cấp GCN ĐKDN <span class="muted">(tính hạn góp vốn 90 ngày)</span></span><input type="date" name="foundedDate" value="${accIso(c.foundedDate)}"></label>
      <label class="f"><span>Ngày bắt đầu ghi sổ trên app</span><input type="date" name="startDate" required value="${accIso(c.startDate)}"></label>
    </div>
    <div class="row">
      <label class="f"><span>Tháng bắt đầu năm tài chính</span><select name="fiscalStartMonth">${accOpts(Array.from({ length: 12 }, (_, i) => [i + 1, `Tháng ${i + 1}`]), fsm)}</select></label>
      <label class="f" data-el="par"><span>Mệnh giá cổ phần (₫)</span>${accMoneyInput('parValue', c.parValue || 10000)}</label>
    </div>
    <div class="row">
      <label class="f"><span>Thuế suất TNDN (%)</span><input type="number" name="citRate" min="0" max="50" step="0.5" value="${Math.round((c.citRate ?? 0.2) * 1000) / 10}"></label>
      <label class="f"><span>Thuế GTGT mặc định khi nhập hoá đơn</span><select name="defaultVat">${accOpts(DocVault.DEFAULT_VAT_OPTIONS, accDefaultVat(c))}</select></label>
    </div>`;
}

function accReadCompany(form, base) {
  const fd = (n) => (form[n] ? form[n].value : '');
  const radio = (n) => ($(`input[name=${n}]:checked`, form) || {}).value;
  return {
    ...base,
    name: fd('name').trim(),
    taxCode: fd('taxCode').trim(),
    address: fd('address').trim(),
    charterCapital: accNum(fd('charterCapital')),
    foundedDate: accYmd(fd('foundedDate')),
    startDate: accYmd(fd('startDate')),
    fiscalStartMonth: Number(fd('fiscalStartMonth')) || 1,
    parValue: accNum(fd('parValue')) || 10000,
    citRate: (Number(fd('citRate')) || 20) / 100,
    defaultVat: fd('defaultVat') || base.defaultVat || DocVault.DEFAULT_VAT_RATE,
    regime: radio('regime') || base.regime || 'tt133',
    entity: radio('entity') || base.entity || 'tnhh',
    singleMember: !!(form.singleMember && form.singleMember.checked),
    service: !!(form.service && form.service.checked),
    trade: !!(form.trade && form.trade.checked),
    status: radio('status') || base.status || 'new',
  };
}

function accBindChoices(form) {
  const sync = () => {
    const cp = ($('input[name=entity]:checked', form) || {}).value === 'cp';
    const single = $('[data-el=single]', form);
    if (single) single.classList.toggle('hidden', cp);
    const par = $('[data-el=par]', form);
    if (par) par.classList.toggle('hidden', !cp);
  };
  $$('input[name=entity]', form).forEach((i) => i.addEventListener('change', sync));
  sync();
}

function renderAccCreate(body, ctx) {
  const C = DocVault;
  const t = accToday();
  body.innerHTML = `<form class="card acc-setup" data-el="create" style="max-width:860px"><h2>Tạo sổ kế toán</h2>
    <p class="muted">Nhập thông tin công ty và chọn chế độ. App tạo file ${ctx.local ? 'Excel' : 'Google Sheets'} <b>${esc(C.ACCOUNTING_FILE_NAME)}${ctx.local ? '.xlsx' : ''}</b> với đủ các tab (hoá đơn, góp vốn, TSCĐ, bút toán…). Người dùng không cần biết Nợ / Có: app tự định khoản theo TT 133 / TT 132.</p>
    <h3>B1. Thông tin công ty</h3>${accCompanyFields({ startDate: `${t.slice(0, 4)}0101`, parValue: 10000, citRate: 0.2 })}
    <h3>Chế độ</h3>${ACC_CHOICES}
    <h3>B2. Thư mục ${ctx.local ? `trên máy (offline · <a href="javascript:void 0" data-act="mode">đổi</a>)` : 'trên Drive'}</h3><div data-el="folders"><p class="muted">Đang tải thư mục…</p></div>
    <p class="small muted">Chứng từ (PDF / XML hoá đơn) lưu trong <code>Ke_toan/&lt;năm&gt;/Q&lt;quý&gt;/</code> cạnh file sổ. Sau khi tạo sổ: thêm cổ đông / thành viên, số dư đầu kỳ (nếu đang hoạt động) ở trang Thiết lập.</p>
    <div class="form-foot"><button class="btn primary" type="submit" disabled>Tạo sổ kế toán</button></div></form>`;
  const form = $('[data-el=create]', body);
  const modeLink = $('[data-act=mode]', form);
  if (modeLink) modeLink.onclick = () => accModeDialog();
  accBindMoney(form);
  accBindChoices(form);
  const btn = $('button[type=submit]', form);
  let choices = [];
  (async () => {
    const subs = await ctx.drive.listAll(`${C.qstr(ctx.rootId)} in parents and mimeType=${C.qstr(C.FOLDER_MIME)} and trashed=false`, { fields: 'id,name' });
    const def = subs.find((f) => f.name === C.ACCOUNTING_FOLDER_NAME);
    choices = [{ id: def ? def.id : null, path: `${ctx.rootName}/${C.ACCOUNTING_FOLDER_NAME}`, rec: true }]
      .concat(subs.filter((f) => !def || f.id !== def.id).map((f) => ({ id: f.id, path: `${ctx.rootName}/${f.name}` })))
      .concat([{ id: ctx.rootId, path: ctx.rootName }]);
    $('[data-el=folders]', form).innerHTML = choices
      .map((c, i) => `<label class="check"><input type="radio" name="acc-folder" value="${i}" ${i === 0 ? 'checked' : ''}> 📁 ${esc(c.path)} ${c.rec ? '<span class="chip">Đề xuất</span>' : ''}</label>`)
      .join('');
    btn.disabled = false;
  })().catch((err) => {
    $('[data-el=folders]', form).innerHTML = `<div class="banner warn small">${esc(err.message)}</div>`;
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(btn, async () => {
      const company = accReadCompany(form, {});
      if (!company.name) return toast('Nhập tên công ty.', 'error');
      if (!C.isValidYmd(company.startDate)) return toast('Chọn ngày bắt đầu ghi sổ.', 'error');
      if (!company.service && !company.trade) return toast('Chọn ít nhất một hoạt động: dịch vụ hoặc thương mại.', 'error');
      const pick = choices[Number(($('input[name=acc-folder]:checked', form) || {}).value || 0)];
      btn.textContent = 'Đang tạo sổ…';
      const folderId = pick.id || (await ctx.drive.findOrCreateFolder(C.ACCOUNTING_FOLDER_NAME, ctx.rootId));
      const file = await ctx.acc.createBook(folderId, company);
      await accSaveSettings(ctx, { spreadsheetId: file.id, folderId, url: ctx.local ? '' : file.webViewLink || C.ledgerSheetUrl(file.id) });
      accDirty();
      toast('Đã tạo sổ kế toán.', 'ok');
      go('#/acc/setup');
    }).finally(() => {
      btn.textContent = 'Tạo sổ kế toán';
    });
  };
}

async function viewAccSetup(root) {
  const a = await accOpen(root, 'setup');
  if (!a) return;
  const C = DocVault;
  const { book, body } = a;
  const c = book.company;
  const frozen = !!c.lockedThrough;
  const ob = book.opening;
  const obNet = ob.reduce((s, o) => s + o.debit - o.credit, 0);
  const obDr = ob.reduce((s, o) => s + o.debit, 0);
  body.innerHTML = `
    <div class="card acc-usemode"><h2>Chế độ sử dụng</h2>
      <label><input type="radio" name="usemode" value="simple" ${accSimple() ? 'checked' : ''}> <b>Đơn giản</b> — chỉ Nhật ký thu chi: mỗi khoản thu / chi một dòng kèm link hồ sơ chứng từ.</label>
      <label><input type="radio" name="usemode" value="full" ${accSimple() ? '' : 'checked'}> <b>Kế toán đầy đủ</b> — hoá đơn vào / ra, bút toán, sổ cái, báo cáo tài chính, tờ khai thuế, khoá sổ.</label>
      <p class="small muted">Đổi qua lại lúc nào cũng được: dữ liệu là một, chỉ khác phần hiển thị.</p></div>
    <div class="acc-2col">
      <form class="card" data-el="company"><h2>Thông tin công ty & chế độ</h2>
        ${accCompanyFields(c)}
        <fieldset class="acc-fs" ${frozen ? 'disabled' : ''}>${ACC_CHOICES}</fieldset>
        ${frozen ? `<p class="small warn-t">Đã khoá sổ tới ${accD(c.lockedThrough)}: không đổi chế độ / loại hình / tình trạng được nữa (mở khoá toàn bộ ở trang Khoá sổ nếu thật sự cần).</p>` : ''}
        <div class="form-foot"><button class="btn primary acc-w" type="submit">Lưu</button></div></form>
      <div>
        <div class="card"><h2>Việc cần làm sau khi tạo sổ</h2><ol class="acc-steps">
          <li class="${book.shareholders.length ? 'done' : ''}"><a href="#/acc/capital">${c.entity === 'cp' ? 'Thêm cổ đông' : 'Thêm thành viên'}</a> và vốn cam kết (B3)</li>
          ${c.status === 'existing' ? `<li class="${ob.length && !obNet ? 'done' : ''}"><a href="#acc-opening">Nhập số dư đầu kỳ</a> theo bảng cân đối năm trước (B4)</li>` : ''}
          <li class="${book.invoices.length ? 'done' : ''}"><a href="#/acc/in">Nhập hoá đơn đầu vào</a> / <a href="#/acc/out">đầu ra</a> — ảnh / PDF hoặc file XML</li>
          <li><a href="#acc-share">Mời giám đốc xem</a> (B6)</li>
          <li class="${c.lockedThrough ? 'done' : ''}"><a href="#/acc/close">Khoá sổ cuối kỳ</a> → <a href="#/acc/reports">lập báo cáo</a></li></ol></div>
        ${a.ctx.local ? `<div class="card" id="acc-share"><h2>Giám đốc xem sổ</h2><p class="small muted">Bản offline không chia sẻ qua app được: gửi file Excel (nút “Tải bản sao Excel”) hoặc chuyển sang Google Drive (nút ☁ / 💻 ở trên).</p></div>` : `<form class="card" data-el="share" id="acc-share"><h2>Giám đốc xem sổ</h2>
          <p class="small muted">Nhập Gmail của giám đốc: app chia sẻ quyền <b>xem</b> file sổ và thư mục chứng từ. Giám đốc mở app sẽ thấy Tổng quan và báo cáo, không có nút nhập liệu.</p>
          <div class="row"><label class="f"><span>Gmail giám đốc</span><input type="email" name="email" required placeholder="giamdoc@gmail.com"></label>
          <div class="form-foot" style="align-self:end"><button class="btn acc-w" type="submit">Chia sẻ quyền xem</button></div></div></form>`}
        <div class="card"><h2>Nhật ký sổ</h2><div data-el="log" class="small muted">Đang tải…</div>
          <div class="actions" style="margin-top:10px"><button class="btn sm acc-w" type="button" data-act="setup-tabs" title="Tạo lại các tab còn thiếu, không xoá dữ liệu">Dựng lại tab thiếu</button></div></div>
        ${a.canEdit ? `<div class="card"><h2>Làm lại sổ mới</h2>
          <p class="small muted">${a.ctx.local ? 'Xoá sổ hiện tại trên máy này' : 'Chuyển file sổ hiện tại vào Thùng rác Google Drive (khôi phục được trong 30 ngày)'} và tạo sổ mới trống. Giữ thông tin công ty; chứng từ đã lưu không bị xoá.${a.ctx.local ? '' : ' Điện thoại tự chuyển sang sổ mới.'}</p>
          <div class="actions" style="margin-top:10px"><button class="btn sm danger acc-w" type="button" data-act="reset-book">Xoá sổ, làm lại sổ mới</button></div></div>` : ''}
      </div>
    </div>
    ${c.status === 'existing' ? `<div class="card" id="acc-opening"><h2>Số dư đầu kỳ <span class="muted small">(tại ngày ${accD(C.prevDay(c.startDate || accToday()))})</span></h2>
      <p class="small muted">Nhập theo bảng cân đối tài khoản năm trước. Công nợ 131 / 331 / 141 nhập theo từng đối tượng (MST hoặc tên). Vốn đã góp của từng ${c.entity === 'cp' ? 'cổ đông' : 'thành viên'} nhập ở trang Vốn góp (cột “đã góp trước khi dùng app”) — tổng phải khớp TK 4111.
      Có thể dán từ Excel: các cột <code>TK · Nợ · Có · Đối tượng</code>.</p>
      <div class="table-wrap"><table class="t acc-grid" data-el="ob"><thead><tr><th>TK</th><th>Tên TK</th><th>Đối tượng</th><th class="right">Dư Nợ</th><th class="right">Dư Có</th><th></th></tr></thead><tbody></tbody>
      <tfoot><tr><td colspan="3"><b>Tổng</b> <span data-el="ob-check"></span></td><td class="right" data-el="ob-dr"></td><td class="right" data-el="ob-cr"></td><td></td></tr></tfoot></table></div>
      <div class="actions acc-w" style="margin-top:10px"><button class="btn sm" type="button" data-act="ob-add">＋ Dòng</button>
        <button class="btn sm" type="button" data-act="ob-paste">Dán từ Excel</button>
        <span style="flex:1"></span><button class="btn primary" type="button" data-act="ob-save">Lưu số dư đầu kỳ</button></div></div>` : ''}
    ${c.status === 'existing' && c.trade ? `<div class="card"><h2>Tồn kho đầu kỳ theo mặt hàng</h2>
      <p class="small muted">Tổng giá trị phải bằng số dư Nợ TK 156 ở trên.</p>
      <div class="table-wrap"><table class="t acc-grid" data-el="os"><thead><tr><th>Mặt hàng</th><th>ĐVT</th><th class="right">Số lượng</th><th class="right">Giá trị (₫)</th><th></th></tr></thead><tbody></tbody>
      <tfoot><tr><td colspan="3"><b>Tổng</b> <span data-el="os-check"></span></td><td class="right" data-el="os-total"></td><td></td></tr></tfoot></table></div>
      <div class="actions acc-w" style="margin-top:10px"><button class="btn sm" type="button" data-act="os-add">＋ Dòng</button><span style="flex:1"></span>
        <button class="btn primary" type="button" data-act="os-save">Lưu tồn kho đầu kỳ</button></div></div>` : ''}`;

  // ----- công ty -----
  $$('[name=usemode]', body).forEach((r) => (r.onchange = () => {
    accSetSimple(r.value === 'simple');
    toast(r.value === 'simple' ? 'Đã chuyển sang chế độ đơn giản.' : 'Đã bật chế độ kế toán đầy đủ.', 'ok');
    route();
  }));
  const form = $('[data-el=company]', body);
  for (const n of ['regime', 'entity', 'status']) {
    const r = $(`input[name=${n}][value="${c[n]}"]`, form);
    if (r) r.checked = true;
  }
  form.singleMember.checked = !!c.singleMember;
  form.service.checked = !!c.service;
  form.trade.checked = !!c.trade;
  accBindMoney(form);
  accBindChoices(form);
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const next = accReadCompany(form, c);
      if (frozen) Object.assign(next, { regime: c.regime, entity: c.entity, status: c.status, startDate: c.startDate });
      if (!next.name) return toast('Nhập tên công ty.', 'error');
      if (!next.service && !next.trade) return toast('Chọn ít nhất một hoạt động.', 'error');
      if (!C.isValidYmd(next.startDate)) return toast('Chọn ngày bắt đầu ghi sổ.', 'error');
      if (next.regime !== c.regime) next.templateSet = '';
      await a.ctx.acc.saveCompany(a.sid, next);
      await a.ctx.acc.log(a.sid, 'Sửa thông tin công ty', `${next.name} — ${next.regime}, ${next.entity}, ${next.status}`);
      accDirty();
      toast('Đã lưu thông tin công ty.', 'ok');
      route();
    });
  };

  // ----- chia sẻ -----
  const share = $('[data-el=share]', body);
  if (share) share.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', share), async () => {
      const ids = [a.sid];
      if (a.settings.folderId && a.settings.folderId !== a.ctx.rootId) ids.push(a.settings.folderId);
      await a.ctx.acc.shareWith(ids, share.email.value, 'reader');
      await a.ctx.acc.log(a.sid, 'Mời giám đốc xem', share.email.value.trim());
      toast(`Đã chia sẻ quyền xem cho ${share.email.value.trim()}.`, 'ok');
      share.reset();
    });
  };
  $('[data-act=setup-tabs]', body).onclick = (e) => busy(e.target, async () => {
    await a.ctx.acc.setupBook(a.sid);
    accDirty();
    toast('Đã kiểm tra và dựng lại các tab còn thiếu.', 'ok');
  });
  const resetBtn = $('[data-act=reset-book]', body);
  if (resetBtn) resetBtn.onclick = (e) => accResetBook(a, e.target);
  a.ctx.acc.readLog(a.sid).then((log) => {
    $('[data-el=log]', body).innerHTML = log.length
      ? `<table class="t"><tbody>${log.slice(-12).reverse().map((l) => `<tr><td class="nowrap">${esc(fmtDateTime(l.at))}</td><td><b>${esc(l.action)}</b> ${esc(l.detail)}<div class="muted">${esc(l.user)}</div></td></tr>`).join('')}</tbody></table>`
      : 'Chưa có.';
  }).catch((err) => {
    $('[data-el=log]', body).textContent = err.message;
  });

  // ----- số dư đầu kỳ -----
  const obTable = $('[data-el=ob]', body);
  if (obTable) {
    const tbody = $('tbody', obTable);
    const addRow = (o = {}) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><input type="text" name="account" value="${esc(o.account || '')}" maxlength="8" style="width:80px"></td><td class="small muted" data-el="nm"></td>
        <td><input type="text" name="party" value="${esc(o.party || '')}" placeholder="(nếu là công nợ)"></td>
        <td>${accMoneyInput('debit', o.debit)}</td><td>${accMoneyInput('credit', o.credit)}</td><td><button class="btn sm ghost acc-w" type="button" data-act="del">✕</button></td>`;
      tbody.appendChild(tr);
      accBindMoney(tr);
      const nm = () => {
        const acc = tr.querySelector('[name=account]').value.trim();
        const hit = acc && C.accountOrParent(acc, c.regime);
        $('[data-el=nm]', tr).textContent = acc ? (hit ? hit.name : '⚠ TK không có trong danh mục') : '';
      };
      tr.querySelector('[name=account]').addEventListener('input', nm);
      $('[data-act=del]', tr).onclick = () => {
        tr.remove();
        sum();
      };
      $$('input', tr).forEach((i) => i.addEventListener('input', sum));
      nm();
    };
    const rows = () => $$('tr', tbody).map((tr) => ({
      account: tr.querySelector('[name=account]').value.trim(),
      party: tr.querySelector('[name=party]').value.trim() || undefined,
      debit: accNum(tr.querySelector('[name=debit]').value),
      credit: accNum(tr.querySelector('[name=credit]').value),
    })).filter((r) => r.account && (r.debit || r.credit));
    const sum = () => {
      const r = rows();
      const dr = r.reduce((s, x) => s + x.debit, 0);
      const cr = r.reduce((s, x) => s + x.credit, 0);
      $('[data-el=ob-dr]', body).textContent = accMoney(dr);
      $('[data-el=ob-cr]', body).textContent = accMoney(cr);
      $('[data-el=ob-check]', body).innerHTML = dr === cr ? '<span class="ledger-in">✓ cân (Tổng tài sản = Tổng nguồn vốn)</span>' : `<span class="ledger-out">chênh ${accMoney(dr - cr)}</span>`;
    };
    (ob.length ? ob : [{ account: '1111' }, { account: '1121' }, { account: '4111' }]).forEach(addRow);
    sum();
    $('[data-act=ob-add]', body).onclick = () => addRow();
    $('[data-act=ob-paste]', body).onclick = () => {
      const m = modal('Dán số dư đầu kỳ từ Excel', `<p class="small muted">Chọn các ô trong Excel (cột TK, Nợ, Có, Đối tượng), Ctrl+C rồi dán vào đây. Dòng không bắt đầu bằng số TK được bỏ qua.</p>
        <textarea rows="10" data-el="paste" style="width:100%;font-family:monospace"></textarea><div class="form-foot"><button class="btn primary" type="button" data-act="ok">Thêm vào bảng</button></div>`);
      $('[data-act=ok]', m.el).onclick = () => {
        let n = 0;
        for (const line of $('[data-el=paste]', m.el).value.split(/\r?\n/)) {
          const cells = line.split('\t').map((x) => x.trim());
          if (!/^\d{3,6}$/.test(cells[0] || '')) continue;
          addRow({ account: cells[0], debit: accNum(cells[1]), credit: accNum(cells[2]), party: cells[3] || '' });
          n++;
        }
        sum();
        m.close();
        toast(`Đã thêm ${n} dòng.`, n ? 'ok' : 'error');
      };
    };
    $('[data-act=ob-save]', body).onclick = (e) => busy(e.target, async () => {
      const r = rows();
      const bad = r.filter((x) => !C.accountOrParent(x.account, c.regime));
      if (bad.length) return toast(`TK không có trong danh mục: ${bad.map((x) => x.account).join(', ')}`, 'error');
      const dr = r.reduce((s, x) => s + x.debit, 0);
      const cr = r.reduce((s, x) => s + x.credit, 0);
      if (dr !== cr && !confirm(`Số dư đầu kỳ chưa cân (chênh ${accMoney(dr - cr)}). Vẫn lưu?`)) return;
      await a.ctx.acc.replaceAll(a.sid, 'opening', r);
      await a.ctx.acc.log(a.sid, 'Nhập số dư đầu kỳ', `${r.length} dòng, Nợ ${accMoney(dr)} / Có ${accMoney(cr)}`);
      accDirty();
      toast('Đã lưu số dư đầu kỳ.', 'ok');
      route();
    });
  }

  // ----- tồn kho đầu kỳ -----
  const osTable = $('[data-el=os]', body);
  if (osTable) {
    const tbody = $('tbody', osTable);
    const openDate = C.prevDay(c.startDate || accToday());
    const existing = book.stockMoves.filter((m) => m.kind === 'opening');
    const b156 = ob.filter((o) => o.account.startsWith('156')).reduce((s, o) => s + o.debit - o.credit, 0);
    const addRow = (o = {}) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><input type="text" name="name" value="${esc(o.name || '')}"></td><td><input type="text" name="unit" value="${esc(o.unit || '')}" style="width:70px"></td>
        <td><input type="number" name="qty" step="any" min="0" value="${o.qty ?? ''}" style="width:100px"></td><td>${accMoneyInput('value', o.value)}</td>
        <td><button class="btn sm ghost acc-w" type="button" data-act="del">✕</button></td>`;
      tbody.appendChild(tr);
      accBindMoney(tr);
      $$('input', tr).forEach((i) => i.addEventListener('input', sum));
      $('[data-act=del]', tr).onclick = () => {
        tr.remove();
        sum();
      };
    };
    const rows = () => $$('tr', tbody).map((tr) => ({
      name: tr.querySelector('[name=name]').value.trim(),
      unit: tr.querySelector('[name=unit]').value.trim(),
      qty: Number(tr.querySelector('[name=qty]').value) || 0,
      value: accNum(tr.querySelector('[name=value]').value),
    })).filter((r) => r.name && (r.qty || r.value));
    const sum = () => {
      const t = rows().reduce((s, x) => s + x.value, 0);
      $('[data-el=os-total]', body).textContent = accMoney(t);
      $('[data-el=os-check]', body).innerHTML = t === b156 ? '<span class="ledger-in">✓ khớp TK 156</span>' : `<span class="ledger-out">TK 156 đầu kỳ: ${accMoney(b156)}</span>`;
    };
    if (existing.length) existing.forEach((m) => {
      const it = book.items.find((i) => i.id === m.itemId);
      addRow({ name: it ? it.name : m.itemId, unit: it ? it.unit : '', qty: m.qty, value: m.value });
    });
    else addRow();
    sum();
    $('[data-act=os-add]', body).onclick = () => addRow();
    $('[data-act=os-save]', body).onclick = (e) => busy(e.target, async () => {
      const r = rows();
      const items = [...book.items];
      const newItems = [];
      const moves = r.map((x) => {
        let it = C.resolveItem(items, x.name);
        if (!it) {
          it = { id: C.newId('mh_'), name: x.name, unit: x.unit, aliases: [] };
          items.push(it);
          newItems.push(it);
        }
        return { id: C.newId('kho_'), date: openDate, itemId: it.id, dir: 'in', qty: x.qty, value: x.value, kind: 'opening', note: 'Tồn đầu kỳ' };
      });
      if (newItems.length) await a.ctx.acc.append(a.sid, 'items', newItems);
      await a.ctx.acc.remove(a.sid, 'stock', (v) => v.kind === 'opening');
      if (moves.length) await a.ctx.acc.append(a.sid, 'stock', moves);
      accDirty();
      toast('Đã lưu tồn kho đầu kỳ.', 'ok');
      route();
    });
  }
}

// =====================================================================
// Tổng quan
// =====================================================================
async function viewAccHome(root, params, query) {
  if (accSimple()) return viewAccSimpleLog(root, query || {});
  const a = await accOpen(root, 'home');
  if (!a) return;
  const C = DocVault;
  const { book, build, body } = a;
  const idx = build.index;
  const t = accToday();
  const y = Number(t.slice(0, 4));
  const q = Math.ceil(Number(t.slice(4, 6)) / 3);
  const p = C.quarterPeriod(y, q);
  const mv = (pref, side) => {
    const m = idx.movement(pref, p.from, p.to);
    return side === 'cr' ? m.credit - m.debit : m.debit - m.credit;
  };
  const revenue = mv(['511'], 'cr');
  const otherInc = mv(['515', '711'], 'cr');
  const cost = mv(['632', '635', '642', '811', '821'], 'dr');
  const profit = revenue + otherInc - cost;
  const cash = idx.balance(['111', '112'], t);
  const recv = idx.detailSide(['131'], t, 'debit');
  const pay = idx.detailSide(['331'], t, 'credit');
  let vatTxt = '—';
  try {
    const v = C.vatReturn(book, y, q);
    vatTxt = v.c['40'] > 0 ? `${accMoney(v.c['40'])} ₫ phải nộp` : `${accMoney(v.c['43'])} ₫ còn được khấu trừ`;
  } catch {}
  const todo = C.todoList(book, build, t);
  const deadlines = C.upcomingDeadlines(book, t, 60);
  const stat = (cls, ic, n, l) => `<div class="stat ${cls}"><div class="ico">${icon(ic)}</div><div><div class="n">${n}</div><div class="l">${l}</div></div></div>`;
  const todoIcon = { unpaid_in: '💸', unpaid_out: '📥', capital: '🏦', deadline: '⏰', unlocked: '🔓', pending: '🕒', issue: '⚠️', asset_missing: '🏷️' };
  body.innerHTML = `
    <div class="actions acc-w acc-quick">
      <a class="btn primary" href="#/acc/in?add=photo">＋ Hoá đơn đầu vào</a><a class="btn primary" href="#/acc/out?add=photo">＋ Hoá đơn đầu ra</a>
      <a class="btn" href="#/acc/other">＋ Thu / chi khác</a><a class="btn" href="#/acc/capital?add=contrib">＋ Góp vốn</a><a class="btn" href="#/acc/assets?add=asset">＋ Tài sản cố định</a></div>
    <h2 class="acc-h2">Quý ${q}/${y} <span class="muted small">(${accD(p.from)} – ${accD(p.to)}, số tạm tính tới hôm nay)</span></h2>
    <div class="grid stats">
      ${stat('t-ok', 'check', `${accMoney(revenue)} ₫`, 'Doanh thu bán hàng, dịch vụ')}
      ${stat('t-seal', 'receipt', `${accMoney(cost)} ₫`, 'Chi phí (gồm giá vốn)')}
      ${stat(profit >= 0 ? 't-violet' : 't-seal', 'coins', `${accMoney(profit)} ₫`, profit >= 0 ? 'Lãi trong quý (trước thuế TNDN)' : 'Lỗ trong quý')}
      ${stat('t-warn', 'archive', vatTxt, 'Thuế GTGT quý này (tạm tính)')}
    </div>
    <div class="grid stats">
      ${stat('', 'coins', `${accMoney(cash)} ₫`, 'Tiền hiện có (111 + 112)')}
      ${stat('t-ok', 'inbox', `${accMoney(recv)} ₫`, 'Phải thu khách hàng (131)')}
      ${stat('t-seal', 'send', `${accMoney(pay)} ₫`, 'Phải trả người bán (331)')}
    </div>
    <div class="acc-2col">
      <div class="card"><h2>Việc cần làm <span class="muted small">(${todo.length})</span></h2>${
        todo.length
          ? `<ul class="acc-todo">${todo.slice(0, 40).map((x) => {
              const src = x.source ? accSourceOf(book, x.source) : null;
              const href = x.kind === 'capital' ? '#/acc/capital' : x.kind === 'unlocked' ? '#/acc/close' : src ? src.href : '';
              return `<li><span>${todoIcon[x.kind] || '•'}</span><div>${href ? `<a href="${esc(href)}">${esc(x.text)}</a>` : esc(x.text)}
                ${x.amount ? ` — <b>${accMoney(x.amount)} ₫</b>` : ''}${x.date ? ` <span class="muted small">${accD(x.date)}</span>` : ''}</div></li>`;
            }).join('')}</ul>${todo.length > 40 ? `<p class="small muted">… và ${todo.length - 40} việc khác.</p>` : ''}`
          : '<p class="muted">Không có việc tồn đọng. 🎉</p>'
      }</div>
      <div class="card"><h2>Hạn nộp sắp tới</h2>${
        deadlines.length
          ? `<table class="t"><tbody>${deadlines.map((d) => `<tr><td class="nowrap"><b>${accD(d.date)}</b>${d.date !== d.nominal ? `<div class="small muted">(hạn gốc ${accD(d.nominal)} rơi vào ngày nghỉ)</div>` : ''}</td><td>${esc(d.title)} <span class="muted">— ${esc(d.period)}</span></td></tr>`).join('')}</tbody></table>`
          : '<p class="muted">Không có hạn nộp nào trong 60 ngày tới.</p>'
      }<p class="small muted">Hạn theo quy định hiện hành — cần kế toán xác nhận. Phần mềm không tự nộp: kế toán kiểm tra, ký số và nộp qua cổng thuế điện tử.</p></div>
    </div>`;
}
