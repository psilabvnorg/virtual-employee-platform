'use strict';
/* Khung trang và bộ định tuyến theo hash. */

const ROUTES = [
  [/^\/$/, viewDashboard, 'home'],
  [/^\/contracts$/, viewContracts, 'contracts'],
  [/^\/contracts\/new$/, viewEditor, 'templates'],
  [/^\/contracts\/(\d+)\/edit$/, viewEditor, 'contracts'],
  [/^\/contracts\/(\d+)$/, viewContract, 'contracts'],
  [/^\/templates$/, viewTemplates, 'templates'],
  [/^\/templates\/new$/, viewTemplateEdit, 'templates'],
  [/^\/templates\/(\d+)\/edit$/, viewTemplateEdit, 'templates'],
  [/^\/assistant$/, viewAssistant, 'assistant'],
  [/^\/assistant\/(\d+)$/, viewAssistant, 'assistant'],
  [/^\/upload$/, viewUpload, 'upload'],
  [/^\/bulk$/, viewBulk, 'bulk'],
  [/^\/compress$/, viewCompress, 'compress'],
  [/^\/scan$/, viewUpload, 'upload'], // trang "Ảnh → PDF" cũ đã gộp vào "Lưu tài liệu"
  [/^\/inbox$/, viewInbox, 'inbox'],
  [/^\/invoices$/, viewInvoices, 'invoices'],
  [/^\/signatures$/, viewSignatures, 'signatures'],
  [/^\/settings$/, viewSettings, 'settings'],
  [/^\/folders$/, viewFolders, 'folders'],
  [/^\/ledger$/, viewLedger, 'ledger'],
  [/^\/ledger\/(tk_[0-9a-f]+)$/, viewLedger, 'ledger'],
  [/^\/acc$/, viewAccHome, 'acc'],
  [/^\/acc\/(in|out)$/, viewAccInvoices, 'acc'],
  [/^\/acc\/other$/, viewAccOther, 'acc'],
  [/^\/acc\/capital$/, viewAccCapital, 'acc'],
  [/^\/acc\/assets$/, viewAccAssets, 'acc'],
  [/^\/acc\/stock$/, viewAccStock, 'acc'],
  [/^\/acc\/journal$/, viewAccJournal, 'acc'],
  [/^\/acc\/reports$/, viewAccReports, 'acc'],
  [/^\/acc\/close$/, viewAccClose, 'acc'],
  [/^\/acc\/setup$/, viewAccSetup, 'acc'],
];
const PUBLIC_ROUTES = [
  [/^\/login$/, viewLogin],
  [/^\/s\/([a-f0-9]{64})$/, viewShare],
];
const NAV = [
  ['home', '#/', 'Tổng quan', 'home'],
  ['assistant', '#/assistant', 'Trợ lý AI', 'sparkles', 'AI'],
  ['templates', '#/templates', 'Mẫu hợp đồng', 'file'],
  ['contracts', '#/contracts', 'Kho hợp đồng', 'folder'],
  ['upload', '#/upload', 'Lưu tài liệu', 'image'],
  ['bulk', '#/bulk', 'Lưu hàng loạt', 'archive'],
  ['compress', '#/compress', 'Nén PDF / ảnh', 'compress'],
  ['folders', '#/folders', 'Thư mục Drive', 'folder'],
  ['ledger', '#/ledger', 'Thu chi', 'coins'],
  ['acc', '#/acc', 'Kế toán', 'calc'],
  ['inbox', '#/inbox', 'Hợp đồng đến', 'inbox'],
  ['invoices', '#/invoices', 'Hoá đơn', 'receipt'],
  ['signatures', '#/signatures', 'Chữ ký & con dấu', 'pen'],
  ['settings', '#/settings', 'Thiết lập', 'settings'],
];

// Bản lite (không máy chủ / database): chỉ soạn từ mẫu, xuất PDF, lưu Drive; các mục khác hiện "Sắp có".
const LITE_ROUTES = [
  [/^\/$/, viewTemplates, 'templates'],
  [/^\/templates$/, viewTemplates, 'templates'],
  [/^\/contracts\/new$/, viewEditor, 'templates'],
  [/^\/upload$/, viewUpload, 'upload'],
  [/^\/bulk$/, viewBulk, 'bulk'],
  [/^\/compress$/, viewCompress, 'compress'],
  [/^\/scan$/, viewUpload, 'upload'],
  [/^\/settings$/, viewLiteSettings, 'settings'],
  [/^\/folders$/, viewFolders, 'folders'],
  [/^\/ledger$/, viewLedger, 'ledger'],
  [/^\/ledger\/(tk_[0-9a-f]+)$/, viewLedger, 'ledger'],
  [/^\/acc$/, viewAccHome, 'acc'],
  [/^\/acc\/(in|out)$/, viewAccInvoices, 'acc'],
  [/^\/acc\/other$/, viewAccOther, 'acc'],
  [/^\/acc\/capital$/, viewAccCapital, 'acc'],
  [/^\/acc\/assets$/, viewAccAssets, 'acc'],
  [/^\/acc\/stock$/, viewAccStock, 'acc'],
  [/^\/acc\/journal$/, viewAccJournal, 'acc'],
  [/^\/acc\/reports$/, viewAccReports, 'acc'],
  [/^\/acc\/close$/, viewAccClose, 'acc'],
  [/^\/acc\/setup$/, viewAccSetup, 'acc'],
  [/^\/contracts(\/.*)?$/, liteSoon('contracts'), 'contracts'],
  [/^\/inbox$/, liteSoon('inbox'), 'inbox'],
  [/^\/invoices$/, liteSoon('invoices'), 'invoices'],
  [/^\/signatures$/, liteSoon('signatures'), 'signatures'],
  [/^\/assistant(\/\d+)?$/, liteSoon('assistant'), 'assistant'],
];
const LITE_NAV = [
  ['templates', '#/templates', 'Soạn hợp đồng', 'file'],
  ['upload', '#/upload', 'Lưu tài liệu', 'image'],
  ['bulk', '#/bulk', 'Lưu hàng loạt', 'archive'],
  ['compress', '#/compress', 'Nén PDF / ảnh', 'compress'],
  ['folders', '#/folders', 'Thư mục Drive', 'folder'],
  ['ledger', '#/ledger', 'Thu chi', 'coins'],
  ['acc', '#/acc', 'Kế toán', 'calc'],
  ['settings', '#/settings', 'Thiết lập', 'settings'],
  ['contracts', '#/contracts', 'Kho hợp đồng', 'folder', 'Sắp có'],
  ['inbox', '#/inbox', 'Hợp đồng đến', 'inbox', 'Sắp có'],
  ['invoices', '#/invoices', 'Hoá đơn', 'receipt', 'Sắp có'],
  ['signatures', '#/signatures', 'Chữ ký & con dấu', 'pen', 'Sắp có'],
  ['assistant', '#/assistant', 'Trợ lý AI', 'sparkles', 'Sắp có'],
];

function renderShell(active) {
  const app = $('#app');
  if (!$('.shell', app)) {
    app.innerHTML = `<div class="shell">
      <aside class="sidebar">
        <a class="brand" href="#/" style="text-decoration:none">${logo3d()}<span>Hợp Đồng <b>Online</b></span></a>
        <div class="side-scroll">
          <nav class="nav">${(HDO.lite ? LITE_NAV : NAV).map(([key, href, label, ic, tag]) => `<a data-nav="${key}" href="${href}" class="${tag === 'Sắp có' ? 'soon' : ''}">${icon(ic)}<span>${label}</span>${tag ? `<span class="tag">${tag}</span>` : ''}</a>`).join('')}</nav>
          <div class="side-folders" data-el="side-folders"></div>
        </div>
        <div class="side-foot"><div class="who"></div>${HDO.lite ? '<span class="lite-badge" title="Chạy không cần máy chủ / database">Bản dùng thử</span>' : '<button type="button" data-act="logout">Đăng xuất</button>'}</div>
      </aside>
      <main class="main" id="view"></main></div>`;
    if (!HDO.lite) $('[data-act=logout]', app).onclick = async () => {
      await api('POST', '/auth/logout').catch(() => {});
      state.me = null;
      go('#/login');
    };
  }
  $('.who', app).textContent = state.me.company_name || state.me.email || (HDO.lite ? 'Chưa nhập hồ sơ công ty' : '');
  $$('[data-nav]', app).forEach((a) => a.classList.toggle('active', a.dataset.nav === active));
  refreshSideFolders();
  return $('#view', app);
}

// Mục "Thư mục" ở thanh bên: lối tắt vào kho hợp đồng theo loại hợp đồng và theo năm.
// Tải lại sau mỗi lần chuyển trang để số lượng luôn khớp sau khi thêm/xoá hợp đồng.
const sideOpen = { type: true, year: true };
try { Object.assign(sideOpen, JSON.parse(localStorage.getItem('sideOpen') || '{}')); } catch {}
async function refreshSideFolders() {
  const box = $('[data-el=side-folders]');
  if (!box || !state.me || HDO.lite) return;
  let rows;
  try {
    rows = await api('GET', '/contracts/tree');
  } catch {
    return;
  }
  const raw = location.hash.slice(1);
  const cut = raw.indexOf('?');
  const onContracts = (cut < 0 ? raw : raw.slice(0, cut)) === '/contracts';
  const q = Object.fromEntries(new URLSearchParams(cut < 0 ? '' : raw.slice(cut + 1)));
  const count = (key) => {
    const m = new Map();
    for (const r of rows) m.set(r[key], (m.get(r[key]) || 0) + r.n);
    return m;
  };
  const cats = count('category');
  // Hiện đủ các loại hợp đồng trong Thiết lập (kể cả loại chưa có hợp đồng nào) để thấy được cấu trúc thư mục.
  const catList = [...new Set([...state.me.categories, ...cats.keys()])];
  const years = [...count('year').entries()].sort((a, b) => b[0] - a[0]);
  const item = (label, n, href, active) =>
    `<a class="sf-item ${active ? 'active' : ''} ${n ? '' : 'sf-zero'}" href="${esc(href)}">${icon('folder')}<span>${esc(label)}</span><b>${n}</b></a>`;
  const group = (key, title, body) =>
    `<details class="sf-group" data-key="${key}" ${sideOpen[key] ? 'open' : ''}><summary>${title}</summary>${body}</details>`;
  box.innerHTML = `<div class="sf-title">Thư mục</div>
    ${group('type', 'Theo loại hợp đồng', catList
      .map((c) => item(c, cats.get(c) || 0, `#/contracts?view=type&category=${encodeURIComponent(c)}`, onContracts && q.view === 'type' && q.category === c && !q.year))
      .join(''))}
    ${group('year', 'Theo năm', years.length
      ? years.map(([y, n]) => item(`Năm ${y}`, n, `#/contracts?view=time&year=${y}`, onContracts && q.view === 'time' && q.year === String(y) && !q.quarter)).join('')
      : '<div class="sf-empty">Chưa có hợp đồng</div>')}`;
  $$('details', box).forEach((d) => d.addEventListener('toggle', () => {
    sideOpen[d.dataset.key] = d.open;
    try { localStorage.setItem('sideOpen', JSON.stringify(sideOpen)); } catch {}
  }));
}

let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  $$('.modal-wrap').forEach((m) => m.remove());
  const raw = location.hash.slice(1) || '/';
  const cut = raw.indexOf('?');
  const path = cut < 0 ? raw : raw.slice(0, cut);
  const query = Object.fromEntries(new URLSearchParams(cut < 0 ? '' : raw.slice(cut + 1)));
  const app = $('#app');

  const match = (table) => {
    for (const [re, view, nav] of table) {
      const m = re.exec(path);
      if (m) return { view, nav, params: m.slice(1) };
    }
    return null;
  };

  const pub = match(PUBLIC_ROUTES);
  let hit = pub;
  if (pub) {
    if (pub.view === viewLogin && state.me) return go('#/');
  } else {
    if (!state.me) return go(withQuery('#/login', { next: raw === '/' ? '' : '#' + raw }));
    hit = match(HDO.lite ? LITE_ROUTES : ROUTES);
    if (!hit) return go('#/');
  }
  // Mỗi lần điều hướng dựng trang trong một khung riêng, chỉ gắn vào màn hình nếu người dùng
  // chưa chuyển sang trang khác trong lúc chờ tải dữ liệu.
  const root = document.createElement('div');
  try {
    await hit.view(root, hit.params, query);
  } catch (err) {
    if (!state.me && !pub) return; // phiên hết hạn: api() đã chuyển về trang đăng nhập
    root.innerHTML = `<div class="card" style="max-width:520px;margin:40px auto"><h2>Không tải được trang</h2><p>${esc(err.message)}</p><a class="btn" href="#/">Về trang tổng quan</a></div>`;
  }
  if (seq !== routeSeq) return;
  (pub ? app : renderShell(hit.nav)).replaceChildren(root);
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
// Có máy chủ Express (/api/config trả JSON) thì chạy đầy đủ; web tĩnh (Vercel…) thì chạy bản lite.
async function detectLite() {
  if (HDO_CONFIG.mode === 'lite') return true;
  if (HDO_CONFIG.mode === 'full') return false;
  try {
    const res = await fetch('api/config', { credentials: 'same-origin' });
    return !(res.ok && (res.headers.get('content-type') || '').includes('application/json'));
  } catch {
    return true;
  }
}

(async function start() {
  HDO.lite = await detectLite();
  document.body.classList.toggle('lite', HDO.lite);
  try {
    [state.me, state.config] = await Promise.all([api('GET', '/me'), api('GET', '/config')]);
  } catch {
    state.me = null;
  }
  // Tag tự thêm dùng chung với app Doc Vault (nếu đã kết nối Drive): nạp sẵn cho các ô "Type tag".
  if (state.me) api('GET', '/gdrive').then((d) => d.connected && dvLoadConfig()).catch(() => {});
  route();
})();
