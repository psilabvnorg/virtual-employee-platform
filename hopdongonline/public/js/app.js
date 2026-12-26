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
  [/^\/acc\/log$/, viewAccTxLog, 'acc'],
  [/^\/acc\/reports$/, viewAccReports, 'acc'],
  [/^\/acc\/close$/, viewAccClose, 'acc'],
  [/^\/acc\/setup$/, viewAccSetup, 'acc'],
  [/^\/mfg$/, viewMfg, 'mfg'],
  [/^\/mfg\/p\/([\w-]+)$/, viewMfgProduct, 'mfg'],
  [/^\/mfg\/suppliers$/, viewMfgSuppliers, 'mfg'],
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
  [/^\/acc\/log$/, viewAccTxLog, 'acc'],
  [/^\/acc\/reports$/, viewAccReports, 'acc'],
  [/^\/acc\/close$/, viewAccClose, 'acc'],
  [/^\/acc\/setup$/, viewAccSetup, 'acc'],
  [/^\/mfg$/, viewMfg, 'mfg'],
  [/^\/mfg\/p\/([\w-]+)$/, viewMfgProduct, 'mfg'],
  [/^\/mfg\/suppliers$/, viewMfgSuppliers, 'mfg'],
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
  ['settings', '#/settings', 'Thiết lập', 'settings'],
  ['contracts', '#/contracts', 'Kho hợp đồng', 'folder', 'Sắp có'],
  ['inbox', '#/inbox', 'Hợp đồng đến', 'inbox', 'Sắp có'],
  ['invoices', '#/invoices', 'Hoá đơn', 'receipt', 'Sắp có'],
  ['signatures', '#/signatures', 'Chữ ký & con dấu', 'pen', 'Sắp có'],
  ['assistant', '#/assistant', 'Trợ lý AI', 'sparkles', 'Sắp có'],
];

// Kế toán và Quản lý sản xuất chỉ mở từ platform Quản trị doanh nghiệp (không có trong menu ở đây). Chế độ nhúng (?embed=, core.js):
//   acc       — chỉ trang Kế toán (+ Thu chi, Thiết lập để kết nối Drive), ẩn sidebar.
//   mfg       — chỉ Quản lý sản xuất (+ Thiết lập), ẩn sidebar.
//   contracts — như bản thường, bỏ Thu chi (đã chuyển vào Kế toán) và Thiết lập (trang riêng của platform).
//   settings  — chỉ trang Thiết lập (mục "Thiết lập" của platform, #/thiet-lap), ẩn sidebar.
// Trong platform, mọi link #/settings của các bản nhúng khác mở trang Thiết lập của platform.
// key → [đường dẫn được mở trong chế độ nhúng, trang đầu, hash trên platform]
const EMBED_APPS = {
  acc: [/^\/(acc(\/.*)?|ledger(\/.*)?|settings)$/, '#/acc', '#/ke-toan'],
  mfg: [/^\/(mfg(\/.*)?|settings)$/, '#/mfg', '#/san-xuat'],
  settings: [/^\/settings$/, '#/settings', '#/thiet-lap'],
};
const PLATFORM_SETTINGS = '#/thiet-lap';
const navItems = () =>
  (HDO.lite ? LITE_NAV : NAV).filter(([key]) => !(HDO.embed === 'contracts' && (key === 'ledger' || (key === 'settings' && inPlatform()))));
/** Platform chứa bản này (cùng domain, phục vụ tại /online-contract/) → địa chỉ trang tương ứng của platform. */
function platformUrl(hash) {
  const at = location.pathname.indexOf('/online-contract/');
  return at < 0 ? '' : `${location.pathname.slice(0, at)}/${hash}`;
}
/** Đang nằm trong iframe của platform (cùng domain). */
function inPlatform() {
  const url = platformUrl('');
  try {
    return !!url && window.top !== window && window.top.location.pathname === url;
  } catch {
    return false;
  }
}
/** Trong platform: đổi trang của platform (không tải lại). Trả về false nếu không nằm trong platform. */
function openInPlatform(hash) {
  if (!inPlatform()) return false;
  window.top.location.hash = hash;
  return true;
}
// Link "Thiết lập" trong các bản nhúng khác → trang Thiết lập của platform.
document.addEventListener('click', (e) => {
  const a = e.target && e.target.closest && e.target.closest('a[href^="#/settings"]');
  if (!a || !HDO.embed || HDO.embed === 'settings') return;
  if (openInPlatform(PLATFORM_SETTINGS)) e.preventDefault();
});
// Trang Thiết lập vừa kết nối / ngắt Google Drive hoặc đổi nơi lưu sổ (localStorage, cùng domain) → các bản nhúng
// khác (Kế toán, Sản xuất…) đang mở trong platform mở lại trang để dùng nơi lưu mới.
const STORE_CHANGED_KEY = 'hdo-store-changed';
function announceStoreChanged() {
  try {
    localStorage.setItem(STORE_CHANGED_KEY, String(Date.now()));
  } catch {}
}
window.addEventListener('storage', (e) => {
  if (e.key !== STORE_CHANGED_KEY || !state.me) return;
  dv.session = dv.drive = dv.config = null;
  if (typeof lite !== 'undefined') lite.rootChecked = false;
  if (typeof MFG !== 'undefined') MFG.cache = null;
  accDirty();
  route();
});

function renderShell(active) {
  const app = $('#app');
  if (!$('.shell', app)) {
    app.innerHTML = `<div class="shell">
      <aside class="sidebar">
        <a class="brand" href="#/" style="text-decoration:none">${logo3d()}<span>Hợp Đồng <b>Online</b></span></a>
        <div class="side-scroll">
          <nav class="nav">${navItems().map(([key, href, label, ic, tag]) => `<a data-nav="${key}" href="${href}" class="${tag === 'Sắp có' ? 'soon' : ''}">${icon(ic)}<span>${label}</span>${tag ? `<span class="tag">${tag}</span>` : ''}</a>`).join('')}</nav>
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
    const embedApp = EMBED_APPS[HDO.embed];
    if (embedApp && !embedApp[0].test(path)) return go(embedApp[1]);
    // Thiết lập trong platform là trang riêng (#/thiet-lap): bản nhúng khác mở nó thì chuyển sang đó.
    if (path === '/settings' && HDO.embed && HDO.embed !== 'settings' && openInPlatform(PLATFORM_SETTINGS + (cut < 0 ? '' : raw.slice(cut)))) {
      history.replaceState(null, '', embedApp ? embedApp[1] : '#/');
      return route();
    }
    // Trang chỉ mở từ platform (Kế toán, Quản lý sản xuất) mà không ở chế độ nhúng của nó → chuyển về platform.
    const only = Object.entries(EMBED_APPS).find(([k, [, home]]) => k !== HDO.embed && k !== 'settings' && (path === home.slice(1) || path.startsWith(home.slice(1) + '/')));
    if (only) {
      const [k, [, , platformHash]] = only;
      const name = k === 'acc' ? 'Kế toán' : 'Quản lý sản xuất';
      const url = platformUrl(platformHash);
      if (url) {
        try {
          // Đang nằm trong iframe của platform (cùng domain): chỉ đổi hash của platform, không tải lại trang.
          if (window.top !== window && window.top.location.pathname === url.split('#')[0]) {
            window.top.location.hash = platformHash;
            history.replaceState(null, '', '#/');
            return route();
          }
        } catch {}
        (window.top || window).location.href = url;
        return;
      }
      // Chạy riêng (không nằm trong platform): báo và cho mở bản nhúng ngay tại đây.
      const root = document.createElement('div');
      root.innerHTML = `<div class="card" style="max-width:560px;margin:40px auto"><h2>${name} mở từ platform</h2>
        <p>Trang ${name} mở từ platform <b>Quản trị doanh nghiệp</b> (mục “${name}”).</p>
        <div class="actions"><a class="btn primary" href="?embed=${k}#${esc(raw)}">Mở ${name} tại đây</a><a class="btn" href="#/">Về trang chính</a></div></div>`;
      if (seq === routeSeq) renderShell('').replaceChildren(root);
      return;
    }
    hit = match(HDO.lite ? LITE_ROUTES : ROUTES);
    if (!hit) return go(embedApp ? embedApp[1] : '#/');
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
  if (HDO.embed) document.body.classList.add('embed', `embed-${HDO.embed}`);
  // Link mời vào sổ công ty (?join=…): trang riêng, không qua router.
  const join = HDO.lite && !HDO.embed ? liteJoinFromUrl() : null;
  if (join) return viewLiteJoin($('#app'), join);
  try {
    [state.me, state.config] = await Promise.all([api('GET', '/me'), api('GET', '/config')]);
  } catch {
    state.me = null;
  }
  // Tag tự thêm dùng chung với app Doc Vault (nếu đã kết nối Drive): nạp sẵn cho các ô "Type tag".
  if (state.me) api('GET', '/gdrive').then((d) => d.connected && dvLoadConfig()).catch(() => {});
  route();
})();
