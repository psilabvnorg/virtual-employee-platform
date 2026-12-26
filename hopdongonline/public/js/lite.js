'use strict';
/* Bản "lite" của Hợp Đồng Online: web tĩnh, KHÔNG máy chủ, KHÔNG database (tạm thời, xem DEPLOY.md).
 *
 * Còn dùng được:
 *   - Mẫu hợp đồng hệ thống (public/data/templates.json) → soạn, điền bên A/B → xem trước
 *   - In, tải PDF, lưu PDF lên Google Drive (đúng quy tắc đặt tên / thư mục của docvault-core)
 *   - Lưu tài liệu (ảnh / PDF → Drive), tag dùng chung với app Doc Vault
 *   - Hồ sơ công ty (tự điền bên A) lưu trên trình duyệt
 * Tạm ẩn (cần database): tài khoản, kho hợp đồng, gửi đối tác ký, hợp đồng đến, hoá đơn, chữ ký & con dấu,
 * trợ lý AI, mẫu của tôi.
 *
 * Google Drive: đăng nhập ngay trên trình duyệt bằng Google Identity Services (token ngắn hạn, quyền drive.file),
 * client ID trong public/js/config.js — cùng Google Cloud project với app Doc Vault.
 */

const LITE_MSG = 'Tính năng này cần máy chủ có database — sắp có. Bản hiện tại chỉ soạn hợp đồng từ mẫu, xuất PDF và lưu tài liệu lên Google Drive.';
const LITE_PROFILE_KEY = 'hdo-lite-profile';
const LITE_TOKEN_KEY = 'hdo-lite-token'; // localStorage (dùng chung mọi tab, còn sau khi mở lại trình duyệt): access token ~1 giờ
const LITE_ROOT_KEY = 'hdo-lite-root';
const LITE_CONNECTED_KEY = 'hdo-lite-drive';
// OAuth Client ID (loại Web application) ghi sẵn trong public/js/config.js — đổi thì sửa ở đó (xem README).
// Client ID không phải bí mật.
function liteClientId() {
  return HDO_CONFIG.googleClientId || '';
}
const LITE_DEPARTMENTS = ['Ban Giám đốc', 'Kinh doanh', 'Nhân sự', 'Kế toán', 'Hành chính', 'Pháp chế', 'Kỹ thuật - Xưởng'];
const LITE_CATEGORIES = ['Lao động', 'Mua bán', 'Dịch vụ', 'Cho thuê xe', 'Thuê xe', 'Mua bán xe', 'Sửa chữa - bảo dưỡng xe', 'Vận chuyển hàng hoá', 'Thuê tài sản', 'Bảo mật', 'Khác'];

const lite = { templates: null, rootChecked: false };
const storeGet = (store, key) => {
  try {
    return JSON.parse(store.getItem(key) || 'null');
  } catch {
    return null;
  }
};
const storeSet = (store, key, v) => {
  try {
    if (v === null) store.removeItem(key);
    else store.setItem(key, JSON.stringify(v));
  } catch {}
};

// ---------- hồ sơ công ty (thay cho tài khoản) ----------
function liteProfile() {
  const p = storeGet(localStorage, LITE_PROFILE_KEY) || {};
  return {
    id: 0, email: '', name: '', company_name: '', company_address: '', tax_code: '', phone: '', rep_name: '', rep_title: '',
    ...p,
    departments: Array.isArray(p.departments) && p.departments.length ? p.departments : LITE_DEPARTMENTS,
    categories: Array.isArray(p.categories) && p.categories.length ? p.categories : LITE_CATEGORIES,
    aiEnabled: false,
    aiKeySource: null,
    lite: true,
  };
}

async function liteTemplates() {
  if (!lite.templates) {
    const res = await fetch('data/templates.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('Không tải được danh sách mẫu hợp đồng.');
    lite.templates = await res.json();
  }
  return lite.templates;
}

// ---------- api() khi không có máy chủ: trả lời các yêu cầu đọc cần cho bản lite ----------
async function liteApi(method, url, body) {
  const path = url.split('?')[0];
  const is = (m, re) => method === m && re.test(path);
  if (is('GET', /^\/me$/)) return liteProfile();
  if (is('PUT', /^\/me$/)) {
    const keep = ['name', 'company_name', 'company_address', 'tax_code', 'phone', 'rep_name', 'rep_title', 'departments', 'categories'];
    storeSet(localStorage, LITE_PROFILE_KEY, Object.fromEntries(keep.filter((k) => body[k] !== undefined).map((k) => [k, body[k]])));
    return liteProfile();
  }
  if (is('GET', /^\/config$/)) return { testLogin: false, lite: true };
  if (is('GET', /^\/templates$/)) return (await liteTemplates()).map(({ content, ...t }) => t);
  const tpl = /^\/templates\/(\d+)$/.exec(path);
  if (method === 'GET' && tpl) {
    const t = (await liteTemplates()).find((x) => String(x.id) === tpl[1]);
    if (!t) throw new Error('Không tìm thấy mẫu.');
    return t;
  }
  if (is('GET', /^\/partners$/)) return [];
  if (is('GET', /^\/contracts\/tree$/)) return [];
  if (is('GET', /^\/gdrive$/)) {
    const root = storeGet(localStorage, LITE_ROOT_KEY);
    return {
      configured: Boolean(liteClientId()),
      connected: Boolean(liteClientId() && localStorage.getItem(LITE_CONNECTED_KEY)),
      rootName: root ? root.name : DocVault.DEFAULT_ROOT_NAME,
      rootUrl: root ? root.url : '',
    };
  }
  throw new Error(LITE_MSG);
}

// ---------- Google Drive ngay trên trình duyệt (Google Identity Services) ----------
function loadGis() {
  if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Không tải được Google Sign-In. Kiểm tra mạng rồi thử lại.'));
    document.head.appendChild(s);
  });
}

function gisRequest(prompt) {
  return loadGis().then(
    () =>
      new Promise((resolve, reject) => {
        const client = google.accounts.oauth2.initTokenClient({
          client_id: liteClientId(),
          scope: 'https://www.googleapis.com/auth/drive',
          prompt,
          callback: (r) => (r && r.access_token ? resolve(r) : reject(new Error((r && (r.error_description || r.error)) || 'Google từ chối cấp quyền.'))),
          error_callback: (e) =>
            reject(new Error(e && e.type === 'popup_closed' ? 'Bạn đã đóng cửa sổ đăng nhập Google.' : 'Trình duyệt chặn cửa sổ đăng nhập Google. Hãy cho phép popup rồi thử lại.')),
        });
        client.requestAccessToken();
      })
  );
}

// Token lưu ở localStorage để tab mới / tải lại trang / khung Kế toán trong trang chủ dùng lại được (trước đây
// ở sessionStorage nên mỗi tab mới phải đăng nhập lại). Bản cũ còn trong sessionStorage thì vẫn đọc.
const liteTokenGet = () => storeGet(localStorage, LITE_TOKEN_KEY) || storeGet(sessionStorage, LITE_TOKEN_KEY);
function liteTokenSet(tok) {
  storeSet(localStorage, LITE_TOKEN_KEY, tok);
  storeSet(sessionStorage, LITE_TOKEN_KEY, null);
}
let liteLogin = null; // một cửa sổ đăng nhập Google tại một thời điểm
let liteLoginAt = 0;

/** Vừa có token mới (tab này hoặc tab khác): đồng bộ sổ đang mở và vẽ lại trang đang báo "Phiên hết hạn". */
function liteAfterLogin() {
  dv.session = null;
  if (typeof ACC !== 'undefined' && ACC.book && ACC.book.store) ACC.book.store.sync().catch(() => {});
  if (document.querySelector('[data-act=relogin]')) route();
}

/**
 * Token Google (không đụng tới thư mục gốc). interactive=false: chỉ dùng token đang có.
 * prompt: 'select_account' để đổi sang Gmail khác (trang link mời khi đăng nhập nhầm Gmail).
 */
async function liteEnsureToken(force = false, interactive = true, prompt) {
  if (!liteClientId()) throw new Error('Trang này chưa được cấu hình Google Client ID (googleClientId trong public/js/config.js).');
  let tok = liteTokenGet();
  if (force || !tok || tok.exp < Date.now() + 60_000) {
    if (!interactive) throw new Error('Chưa đăng nhập Google Drive.');
    if (!liteLogin) {
      liteLoginAt = Date.now();
      liteLogin = gisRequest(prompt ?? (localStorage.getItem(LITE_CONNECTED_KEY) ? '' : 'consent')).finally(() => (liteLogin = null));
    }
    const r = await liteLogin;
    tok = liteTokenGet();
    if (!tok || tok.token !== r.access_token) {
      tok = { token: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
      liteTokenSet(tok);
      localStorage.setItem(LITE_CONNECTED_KEY, '1');
      setTimeout(liteAfterLogin, 0);
    }
  }
  return tok;
}

/** Token + thư mục gốc cho dvDrive(). interactive=false: chỉ dùng token đang có, không mở cửa sổ Google. */
async function liteDriveSession(force = false, interactive = true) {
  const tok = await liteEnsureToken(force, interactive);
  const apiBase = HDO_CONFIG.driveApiBase || undefined;
  let root = storeGet(localStorage, LITE_ROOT_KEY);
  if (!root || !lite.rootChecked) {
    // Thư mục gốc dùng chung với app Doc Vault (appProperties.docvaultRoot=1).
    const d = DocVault.createDrive({ getToken: () => tok.token, apiBase });
    if (!root || !(await d.alive(root.id))) {
      const f = await d.ensureRoot(DocVault.DEFAULT_ROOT_NAME);
      root = { id: f.id, name: f.name || DocVault.DEFAULT_ROOT_NAME, url: `https://drive.google.com/drive/folders/${f.id}` };
      storeSet(localStorage, LITE_ROOT_KEY, root);
    }
    lite.rootChecked = true;
  }
  return { accessToken: tok.token, expiresAt: tok.exp, rootId: root.id, rootName: root.name, rootUrl: root.url, apiBase };
}

function liteDisconnect() {
  const tok = liteTokenGet();
  if (tok && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(tok.token, () => {});
  liteTokenSet(null);
  storeSet(localStorage, LITE_ROOT_KEY, null);
  localStorage.removeItem(LITE_CONNECTED_KEY);
  dv.session = dv.drive = dv.config = null;
  lite.rootChecked = false;
  if (typeof ACC !== 'undefined') ACC.email = '';
}

// Đăng nhập ở tab khác (hoặc ở trang chủ / khung Kế toán): tab này tự dùng token mới và tải lại dữ liệu.
window.addEventListener('storage', (e) => {
  if (!HDO.lite || e.key !== LITE_TOKEN_KEY || !e.newValue) return;
  liteAfterLogin();
});

// Giữ phiên: token Google trên trình duyệt chỉ sống ~1 giờ và không có refresh token. Khi token sắp hết
// (hoặc đã hết) mà người dùng bấm chuột / phím, xin token mới ngay trong thao tác đó — Google đã cấp quyền
// rồi nên cửa sổ đăng nhập chỉ chớp lên rồi tự đóng, không phải bấm "Đăng nhập lại".
function liteKeepAlive(e) {
  if (!HDO.lite || !liteClientId() || !localStorage.getItem(LITE_CONNECTED_KEY) || liteLogin) return;
  if (e.target && e.target.closest && e.target.closest('[data-act=relogin],[data-act=connect],[data-act=disconnect]')) return;
  const tok = liteTokenGet();
  if (!tok || tok.exp > Date.now() + 10 * 60_000) return; // chưa từng đăng nhập ở trình duyệt này: để nút Đăng nhập lo
  if (Date.now() - liteLoginAt < 2 * 60_000) return; // vừa thử (có thể người dùng đóng cửa sổ): không hỏi dồn
  dvSession(true).catch(() => {});
}
document.addEventListener('pointerdown', liteKeepAlive, true);
document.addEventListener('keydown', liteKeepAlive, true);

// ---------- trang "Sắp có" ----------
const LITE_SOON = {
  contracts: ['Kho hợp đồng', 'Lưu, xếp thư mục và tìm lại hợp đồng đã soạn, bản scan.'],
  inbox: ['Hợp đồng đến', 'Nhận hợp đồng đối tác gửi và ký trực tuyến.'],
  invoices: ['Hoá đơn', 'Theo dõi hoá đơn, đã / chưa thanh toán theo từng hợp đồng.'],
  signatures: ['Chữ ký & con dấu', 'Lưu chữ ký, con dấu và ký hợp đồng điện tử với đối tác qua liên kết.'],
  assistant: ['Trợ lý AI', 'Soạn, sửa, rà soát hợp đồng cùng Claude.'],
};
function liteSoon(key) {
  return async (root) => {
    const [title, desc] = LITE_SOON[key] || ['Tính năng này', ''];
    root.innerHTML = `<div class="page-h"><div><h1>${esc(title)}</h1></div></div>
      <div class="card lite-soon"><span class="tag-soon">Sắp có</span>
        <h2>${esc(title)}</h2><p>${esc(desc)}</p>
        <p class="muted small">Tính năng này cần máy chủ có database nên tạm thời chưa bật. Hiện bạn vẫn có thể soạn hợp đồng từ mẫu, xuất PDF và lưu tài liệu lên Google Drive.</p>
        <div class="actions"><a class="btn primary" href="#/templates">Soạn hợp đồng từ mẫu</a><a class="btn" href="#/upload">Lưu tài liệu lên Drive</a></div></div>`;
  };
}

// ---------- Thiết lập (bản lite) ----------
async function viewLiteSettings(root) {
  const me = state.me;
  const drive = await api('GET', '/gdrive');
  root.innerHTML = `
    <div class="page-h"><div><h1>Thiết lập</h1><div class="sub">Bản dùng không cần tài khoản: hồ sơ công ty được lưu trên trình duyệt này và tự điền vào bên A/B của hợp đồng.</div></div></div>
    <div class="grid cols-2" style="align-items:start">
      <form class="card" style="margin:0" data-el="profile"><h2>Hồ sơ công ty</h2>
          <label class="f"><span>Tên công ty / tổ chức</span><input type="text" name="company_name" maxlength="200" value="${esc(me.company_name)}"></label>
          <label class="f"><span>Địa chỉ</span><input type="text" name="company_address" maxlength="300" value="${esc(me.company_address)}"></label>
          <div class="row">
            <label class="f"><span>Mã số thuế</span><input type="text" name="tax_code" maxlength="30" value="${esc(me.tax_code)}"></label>
            <label class="f"><span>Điện thoại</span><input type="text" name="phone" maxlength="30" value="${esc(me.phone)}"></label>
          </div>
          <div class="row">
            <label class="f"><span>Người đại diện ký</span><input type="text" name="rep_name" maxlength="100" value="${esc(me.rep_name)}"></label>
            <label class="f"><span>Chức vụ</span><input type="text" name="rep_title" maxlength="100" value="${esc(me.rep_title)}" placeholder="Giám đốc"></label>
          </div>
          <div class="form-foot"><button class="btn primary" type="submit">Lưu hồ sơ</button></div>
      </form>
      <div class="card" style="margin:0" data-el="drive"></div>
      <div class="card" style="margin:0" data-el="ai"></div>
    </div>
    <div class="card" style="margin-top:18px" data-el="team" hidden></div>
    <div class="card" style="margin-top:18px" data-el="acc-store"></div>`;

  $('[data-el=profile]', root).onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', e.target), async () => {
      state.me = await api('PUT', '/me', formValues(e.target));
      $('.who').textContent = state.me.company_name || 'Bản dùng thử';
      toast('Đã lưu hồ sơ trên trình duyệt này.', 'ok');
    });
  };

  // Người dùng chỉ cần đăng nhập Google; Client ID ghi sẵn trong public/js/config.js.
  const renderDrive = (d) => {
    const box = $('[data-el=drive]', root);
    box.innerHTML = `<h2>Google Drive</h2>
      <div class="key-status ${d.connected ? 'on' : ''}"><span class="dot"></span><div>${d.connected ? `Đã kết nối — thư mục gốc <b>${esc(d.rootName)}</b>` : 'Chưa kết nối'}</div></div>
      ${
        !d.configured
          ? `<div class="banner warn small">Trang này chưa được cấu hình đăng nhập Google. Người triển khai cần ghi <code>googleClientId</code> vào <code>public/js/config.js</code> (xem README).</div>`
          : d.connected
            ? `<div class="actions">${d.rootUrl ? `<a class="btn sm" href="${esc(d.rootUrl)}" target="_blank" rel="noopener">Mở thư mục trên Drive</a>` : ''}<button class="btn sm danger" type="button" data-act="disconnect">Ngắt kết nối</button></div>`
            : '<button class="btn google" type="button" data-act="connect"><span class="g-logo">G</span>Đăng nhập với Google</button>'
      }
      <p class="small muted" style="margin:12px 0 0">Hợp đồng và tài liệu được lưu dạng PDF vào thư mục <b>${esc(d.rootName)}</b> trên Google Drive của bạn, dùng chung với app <b>Doc Vault</b> trên điện thoại.
        Phần mềm chỉ thấy tệp do chính nó tạo, không đọc được tài liệu khác trong Drive.</p>`;
    const on = (name, fn) => {
      const b = $(`[data-act=${name}]`, box);
      if (b) b.onclick = () => busy(b, fn);
    };
    on('connect', async () => {
      await dvSession(true);
      await dvLoadConfig(true);
      toast('Đã kết nối Google Drive.', 'ok');
      announceStoreChanged();
      renderDrive(await api('GET', '/gdrive'));
    });
    on('disconnect', async () => {
      if (!confirm('Ngắt kết nối Google Drive? Tệp đã lưu vẫn còn nguyên trên Drive.')) return;
      liteDisconnect();
      announceStoreChanged();
      renderDrive(await api('GET', '/gdrive'));
    });
    renderAccStoreSettings($('[data-el=acc-store]', root), d);
    renderLiteTeam($('[data-el=team]', root), d);
  };
  renderDrive(drive);
  accOcrSettings($('[data-el=ai]', root));
}

// ---------- Dashboard phân quyền (DocVault.teamDashboard): theo người — quyền, số khoản thu chi, tổng thu / chi, hoạt động ----------
const LITE_DASH_PERIODS = [
  ['month', 'Tháng này'],
  ['prev', 'Tháng trước'],
  ['year', 'Năm nay'],
  ['all', 'Tất cả'],
];
// recentOpen: mở hết danh sách hoạt động (mặc định chỉ 3 dòng mới nhất cho gọn)
const LITE_DASH_RECENT = 3;
const LITE_DASH_RECENT_MAX = 50;
const liteDash = { period: 'month', recentOpen: false };
function liteTeamDashHtml(store, members) {
  const C = DocVault;
  const L = C.MEMBER_ROLE_LABEL;
  const d = C.teamDashboard(store, { ...C.teamPeriod(liteDash.period, accToday()), recent: liteDash.recentOpen ? LITE_DASH_RECENT_MAX : LITE_DASH_RECENT });
  const stats = new Map(d.users.map((u) => [u.user, u]));
  const rows = members.map((m) => ({ email: m.email, name: m.name, role: L[m.role], s: stats.get(m.email) }));
  const known = new Set(members.map((m) => m.email));
  for (const u of d.users) {
    if (known.has(u.user)) continue;
    rows.push(u.user ? { email: u.user, role: 'Không còn quyền', s: u, gone: true } : { email: '', name: 'Không rõ người nhập', role: '—', s: u, unknown: true });
  }
  const n = (role) => members.filter((m) => m.role === role).length;
  const nameOf = (u) => {
    const k = C.userKey(u);
    const m = members.find((x) => x.email === k);
    return k ? (m && m.name) || k : 'Không rõ';
  };
  const tile = (cls, ico, val, label) => `<div class="stat ${cls}"><div class="ico">${ico}</div><div><div class="n">${val}</div><div class="l">${label}</div></div></div>`;
  return `<div class="row" style="align-items:center;justify-content:space-between;margin:4px 0 12px">
      <h3 style="margin:0">Tổng quan phân quyền</h3>
      <label class="f" style="margin:0;max-width:180px"><select data-el="dash-period">${LITE_DASH_PERIODS.map(([k, l]) => `<option value="${k}" ${liteDash.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="grid stats" data-el="dash-tiles">
      ${tile('', '👥', members.length, 'Người có quyền')}
      ${tile('t-ok', '✍️', n('writer'), L.writer)}
      ${tile('t-violet', '👁️', n('reader'), L.reader)}
      ${tile('t-warn', '🧾', d.total.entries, `Khoản thu chi · thu ${accMoney(d.total.thu)} ₫ · chi ${accMoney(d.total.chi)} ₫`)}
    </div>
    <div class="table-wrap"><table class="t" data-el="dash-users"><thead><tr><th>Người</th><th>Quyền</th><th class="right">Số khoản</th><th class="right">Tổng thu</th><th class="right">Tổng chi</th><th>Hoạt động gần nhất</th></tr></thead><tbody>
      ${rows
        .map(
          (r) => `<tr class="${r.gone || r.unknown ? 'muted' : ''}"><td>${r.name ? `<b>${esc(r.name)}</b>${r.email ? `<div class="small muted">${esc(r.email)}</div>` : ''}` : `<b>${esc(r.email)}</b>`}</td>
        <td>${esc(r.role)}</td><td class="right">${r.s ? r.s.entries : 0}</td><td class="right">${accMoney(r.s ? r.s.thu : 0)}</td><td class="right">${accMoney(r.s ? r.s.chi : 0)}</td>
        <td class="small">${r.s && r.s.lastAt ? esc(fmtDateTime(r.s.lastAt)) : '<span class="muted">Chưa có</span>'}</td></tr>`,
        )
        .join('')}
    </tbody></table></div>
    ${rows.some((r) => r.unknown) ? '<p class="small muted">“Không rõ người nhập”: khoản nhập trước khi có phân quyền hoặc từ app bản cũ.</p>' : ''}
    <h3 style="margin-top:16px">Hoạt động gần đây</h3>
    ${
      d.recent.length
        ? `<div class="table-wrap"><table class="t" data-el="dash-recent"><tbody>${d.recent
            .map((l) => `<tr><td class="nowrap small">${esc(fmtDateTime(l.at))}</td><td class="small"><b>${esc(nameOf(l.user))}</b></td><td><b>${esc(l.action)}</b> <span class="small muted">${esc(l.detail)}</span></td></tr>`)
            .join('')}</tbody></table></div>
          ${d.recentTotal > LITE_DASH_RECENT ? `<button class="btn sm" type="button" data-act="dash-more" style="margin-top:6px">${liteDash.recentOpen ? 'Thu gọn' : `Xem thêm ${Math.min(d.recentTotal, LITE_DASH_RECENT_MAX) - LITE_DASH_RECENT} hoạt động`}</button>` : ''}`
        : '<p class="small muted">Chưa có hoạt động trong kỳ này.</p>'
    }`;
}
async function renderLiteTeamDash(box, members) {
  if (!box) return;
  if (accIsLocal()) {
    box.innerHTML = '<p class="small muted">Sổ đang lưu trên máy / dùng thử: chuyển sang Google Drive để xem thống kê theo nhân viên.</p>';
    return;
  }
  box.innerHTML = '<p class="small muted">Đang tải thống kê…</p>';
  let store;
  try {
    const ctx = await accCtx();
    // chỉ thống kê sổ đã có — không tự tạo sổ (kèm dữ liệu mẫu) chỉ vì mở trang Thiết lập
    if (!(ACC.book && ACC.book.key.endsWith(`|${ctx.rootId}`)) && !DocVault.jsonSettingsOf(await DocVault.loadConfig(ctx.drive, ctx.rootId).catch(() => null))) {
      box.innerHTML = '<p class="small muted">Chưa có sổ thu chi trong thư mục này — mở <b>Kế toán</b> để tạo sổ, thống kê theo nhân viên sẽ hiện ở đây.</p>';
      return;
    }
    store = (await accBook(ctx)).store;
  } catch (err) {
    box.innerHTML = `<div class="banner warn small">Chưa mở được sổ để thống kê: ${esc(err.message || String(err))}</div>`;
    return;
  }
  const paint = () => {
    box.innerHTML = liteTeamDashHtml(store, members);
    $('[data-el=dash-period]', box).onchange = (e) => {
      liteDash.period = e.target.value;
      paint();
    };
    const more = $('[data-act=dash-more]', box);
    if (more) more.onclick = () => {
      liteDash.recentOpen = !liteDash.recentOpen;
      paint();
    };
  };
  paint();
}

// ---------- Nhân viên & phân quyền (chia sẻ thư mục gốc qua Google Drive — DocVault members.ts) ----------
// Chủ mời Gmail nhân viên: "Nhập liệu" (writer) hoặc "Chỉ xem" (reader). Nhân viên đăng nhập Gmail của họ, chọn sổ công ty ở đây:
// app dùng thư mục gốc của công ty làm nơi lưu (sổ, chứng từ, hợp đồng), như của chủ.
const LITE_ROLE_HINT = {
  writer: 'Thêm, sửa thu chi, tải hoá đơn / hợp đồng',
  reader: 'Chỉ xem sổ và báo cáo, không nhập được',
};
// ---------- sổ công ty đã tham gia + link mời ----------
// Danh sách sổ công ty đã tham gia (qua link mời hoặc bấm Dùng): vẫn hiện để đổi qua lại kể cả khi Google không
// liệt kê thư mục được chia sẻ (sharedRoots trống). Quyền thật vẫn kiểm tra trên Drive mỗi lần mở.
const LITE_JOINED_KEY = 'hdo-lite-joined';
const PLATFORM_ORIGIN = 'https://virtual-employee-platform.vercel.app/';
function liteJoined() {
  const v = storeGet(localStorage, LITE_JOINED_KEY);
  return Array.isArray(v) ? v.filter((r) => r && r.id) : [];
}
function liteRemember(root) {
  if (!root || !root.id || root.owner) return;
  const keep = liteJoined().filter((r) => r.id !== root.id);
  const { id, name, url, ownerEmail, ownerName, canEdit } = root;
  storeSet(localStorage, LITE_JOINED_KEY, [{ id, name, url, ownerEmail, ownerName, canEdit: !!canEdit }, ...keep].slice(0, 20));
}
function liteForget(id) {
  storeSet(localStorage, LITE_JOINED_KEY, liteJoined().filter((r) => r.id !== id));
}
/**
 * Link mời gửi cho nhân viên. Trong platform (…/online-contract/) → link của platform đang chạy;
 * chạy riêng trên máy (localhost, kiểm thử) → trỏ thẳng trang này; còn lại → địa chỉ platform trên Vercel.
 */
function liteJoinLink(rootId, rootName, from) {
  const root = { id: rootId, name: rootName };
  const at = location.pathname.indexOf('/online-contract/');
  if (at >= 0) return DocVault.joinUrl(location.origin + location.pathname.slice(0, at + 1), root, from);
  if (/^https?:\/\/(localhost|127\.)/.test(location.origin)) {
    return DocVault.joinUrl(location.origin + location.pathname.replace(/[^/]*$/, ''), root, from).replace(`/${DocVault.JOIN_PATH}`, '/');
  }
  return DocVault.joinUrl(PLATFORM_ORIGIN, root, from);
}
/** Khung "Gửi link này cho …": ô link + Sao chép + Chia sẻ (điện thoại). */
function liteLinkBox(link, email, company) {
  const text = `Mời bạn xem sổ thu chi của ${company}. Bấm link rồi đăng nhập Google bằng ${email || 'Gmail đã được mời'}: ${link}`;
  const box = document.createElement('div');
  box.className = 'banner ok small';
  box.dataset.el = 'join-link';
  box.style.margin = '12px 0';
  box.innerHTML = `<div><b>Gửi link này cho ${esc(email || 'nhân viên')}</b> (Zalo, Messenger, email…). Họ bấm link, đăng nhập đúng Gmail đã mời là vào thẳng sổ thu chi.</div>
    <input class="mono" readonly data-el="join-url" value="${esc(link)}" style="width:100%;margin:8px 0" onclick="this.select()">
    <div class="actions" style="margin:0"><button class="btn sm primary" type="button" data-act="copy-link">Sao chép link</button>
    ${navigator.share ? '<button class="btn sm" type="button" data-act="share-link">Chia sẻ…</button>' : ''}
    <button class="btn sm" type="button" data-act="copy-msg">Sao chép kèm lời nhắn</button></div>`;
  $('[data-act=copy-link]', box).onclick = () => copyText(link);
  $('[data-act=copy-msg]', box).onclick = () => copyText(text);
  const sh = $('[data-act=share-link]', box);
  if (sh) sh.onclick = () => navigator.share({ title: `Sổ thu chi ${company}`, text, url: link }).catch(() => {});
  return box;
}

/** Sau khi vào sổ (link mời / Dùng): mở Kế toán — trong platform là trang #/ke-toan, chạy riêng thì bản nhúng acc. */
function liteGoAccounting() {
  const url = platformUrl('#/ke-toan');
  location.replace(url || `${location.pathname}?embed=acc#/acc`);
}

/**
 * Trang link mời (?join=<id>&n=<tên>&from=<người mời>): đăng nhập Google → kiểm tra Gmail có quyền trên thư mục →
 * dùng sổ đó và mở Kế toán. Gmail chưa được mời: báo rõ, cho đổi Gmail. Không tạo thư mục / sổ nào cho người được mời.
 */
async function viewLiteJoin(app, info) {
  const C = DocVault;
  const company = info.name || 'công ty';
  const card = document.createElement('div');
  card.className = 'card';
  card.dataset.el = 'join';
  card.style.cssText = 'max-width:520px;margin:48px auto';
  app.replaceChildren(card);
  const paint = (body) => {
    card.innerHTML = `<h2>Bạn được mời vào sổ thu chi</h2>
      <p>Sổ của <b>${esc(company)}</b>${info.from ? `, người mời: <b>${esc(info.from)}</b>` : ''}.</p>${body}`;
  };
  const tryOpen = async (prompt) => {
    paint('<p class="muted">Đang kiểm tra quyền…</p>');
    let email = '';
    try {
      const tok = await liteEnsureToken(prompt !== undefined, true, prompt);
      const drive = C.createDrive({ getToken: () => tok.token, apiBase: HDO_CONFIG.driveApiBase || undefined });
      email = (await C.driveUser(drive).catch(() => null))?.email || '';
      const r = await C.openSharedRoot(drive, info.rootId);
      liteRemember(r);
      storeSet(localStorage, LITE_ROOT_KEY, { id: r.id, name: r.name, url: r.url });
      lite.rootChecked = false;
      dv.session = dv.drive = dv.config = null;
      announceStoreChanged();
      paint(`<div class="banner ok small">Đã vào sổ <b>${esc(r.name)}</b>${r.owner ? ' (sổ của bạn)' : ` — quyền <b>${r.canEdit ? 'Nhập liệu' : 'Chỉ xem'}</b>`}. Đang mở Kế toán…</div>`);
      setTimeout(liteGoAccounting, 400);
    } catch (err) {
      const notInvited = err && err.kind === 'not_invited';
      const msg = notInvited
        ? `Gmail <b>${esc(email || 'đang đăng nhập')}</b> chưa được mời vào sổ này (hoặc quyền đã bị thu hồi). Hãy đăng nhập bằng đúng Gmail đã được mời, hoặc nhờ người mời kiểm tra lại email.`
        : esc((err && err.message) || String(err));
      paint(`<div class="banner warn small">${msg}</div>
        <div class="actions"><button class="btn primary" type="button" data-act="join-other">${email ? 'Đăng nhập bằng Gmail khác' : 'Đăng nhập Google để mở sổ'}</button>
        ${email && !notInvited ? '<button class="btn" type="button" data-act="join-retry">Thử lại</button>' : ''}</div>`);
      $('[data-act=join-other]', card).onclick = () => tryOpen(email ? 'select_account' : '');
      const re = $('[data-act=join-retry]', card);
      if (re) re.onclick = () => tryOpen();
    }
  };
  // Đã có token còn hạn: kiểm tra ngay, không bắt bấm. Chưa có: cần một cú bấm (trình duyệt chặn popup tự mở).
  const tok = liteTokenGet();
  if (tok && tok.exp > Date.now() + 60_000) return tryOpen();
  paint(`<p class="small muted">Đăng nhập Google bằng Gmail đã nhận lời mời. Quyền xem / nhập liệu do chủ sổ cấp trên Google Drive.</p>
    <div class="actions"><button class="btn primary" type="button" data-act="join-login">Đăng nhập Google để mở sổ</button></div>`);
  $('[data-act=join-login]', card).onclick = () => tryOpen('select_account');
}
/** Có ?join= trên địa chỉ trang → thông tin link mời (bỏ tham số khỏi địa chỉ để tải lại không chạy lại). */
function liteJoinFromUrl() {
  const q = new URLSearchParams(location.search);
  if (!q.get('join')) return null;
  const info = DocVault.parseJoinUrl(location.href);
  history.replaceState(null, '', location.pathname + location.hash);
  return info;
}

function liteUseRoot(root) {
  if (root) liteRemember(root);
  storeSet(localStorage, LITE_ROOT_KEY, root);
  lite.rootChecked = false;
  dv.session = dv.drive = dv.config = null;
  announceStoreChanged();
  location.reload();
}
async function renderLiteTeam(box, d) {
  if (!box) return;
  box.hidden = !d.connected;
  if (!d.connected) return;
  box.innerHTML = '<h2>Nhân viên & phân quyền</h2><p class="small muted">Đang tải…</p>';
  const C = DocVault;
  let ctx;
  let access;
  let members = [];
  let shared = [];
  try {
    ctx = await dvDrive(false);
    [access, shared] = await Promise.all([C.rootAccess(ctx.drive, ctx.rootId), C.sharedRoots(ctx.drive).catch((e) => (console.warn('[sổ công ty] không đọc được thư mục được chia sẻ', e), []))]);
    if (access.canShare) members = await C.listMembers(ctx.drive, ctx.rootId);
  } catch (err) {
    // Token Google trên trình duyệt sống ~1 giờ: hết hạn thì thẻ Drive vẫn "Đã kết nối" nhưng không gọi được Drive
    // (không tự mở cửa sổ Google khi chưa bấm gì) → nút đăng nhập lại ngay tại đây.
    const tok = liteTokenGet();
    const expired = !tok || tok.exp < Date.now() + 60_000 || (err && err.status === 401);
    box.innerHTML = `<h2>Nhân viên & phân quyền</h2>${
      expired
        ? `<div class="banner warn small">Phiên đăng nhập Google đã hết hạn. Đăng nhập lại để quản lý nhân viên và phân quyền.</div>
      <div class="actions"><button class="btn primary" type="button" data-act="relogin">Đăng nhập lại Google</button></div>`
        : `<div class="banner warn small">${esc(err.message || String(err))}</div><div class="actions"><button class="btn sm" type="button" data-act="team-retry">Thử lại</button></div>`
    }`;
    const re = $('[data-act=relogin]', box);
    if (re) re.onclick = () => busy(re, async () => {
      await dvSession(true);
      renderLiteTeam(box, d);
    });
    const retry = $('[data-act=team-retry]', box);
    if (retry) retry.onclick = () => renderLiteTeam(box, d);
    return;
  }
  const L = C.MEMBER_ROLE_LABEL;
  // Sổ Google liệt kê là được chia sẻ + sổ đã vào qua link mời (Google có thể không liệt kê) — trừ sổ đang dùng.
  const others = [...shared, ...liteJoined().filter((j) => !shared.some((r) => r.id === j.id))].filter((r) => r.id !== ctx.rootId);
  const company = ctx.rootName;
  const from = (access.ownerName || access.ownerEmail || '').slice(0, 80);
  const who = (m) => (m.name ? `<b>${esc(m.name)}</b><div class="small muted">${esc(m.email)}</div>` : `<b>${esc(m.email)}</b>`);
  const roleSel = (m) => `<select data-role="${esc(m.id)}">${['writer', 'reader'].map((r) => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${L[r]}</option>`).join('')}</select>`;
  box.innerHTML = `<h2>Nhân viên & phân quyền</h2>
    ${
      access.owner
        ? `<div data-el="team-dash" style="margin-bottom:18px"></div>
      <h3>Quản lý quyền</h3>
      <p class="small muted">Thư mục <b>${esc(ctx.rootName)}</b> là của bạn. Mời nhân viên bằng Gmail cá nhân của họ, rồi <b>gửi link mời</b> (nút 🔗) qua Zalo / email: họ bấm link, đăng nhập đúng Gmail đó là vào thẳng sổ thu chi. Quyền được cấp thẳng trên Google Drive.</p>
      <div class="table-wrap"><table class="t" data-el="members"><thead><tr><th>Người</th><th>Quyền</th><th></th></tr></thead><tbody>
        ${members
          .map(
            (m) => `<tr><td>${who(m)}</td><td>${m.role === 'owner' ? `<b>${L.owner}</b>` : `${roleSel(m)}<div class="small muted">${esc(LITE_ROLE_HINT[m.role])}</div>`}</td>
          <td class="right">${m.role === 'owner' ? '' : `<button class="btn sm" type="button" data-link="${esc(m.email)}" title="Lấy link mời gửi cho ${esc(m.email)}">🔗 Link mời</button> <button class="btn sm danger" type="button" data-rm="${esc(m.id)}">Thu hồi</button>`}</td></tr>`,
          )
          .join('')}
      </tbody></table></div>
      <form data-el="invite" class="row" style="margin-top:12px;align-items:end">
        <label class="f"><span>Gmail nhân viên</span><input type="email" name="email" required placeholder="nhanvien@gmail.com"></label>
        <label class="f"><span>Quyền</span><select name="role"><option value="writer">${L.writer} — ${LITE_ROLE_HINT.writer}</option><option value="reader">${L.reader} — ${LITE_ROLE_HINT.reader}</option></select></label>
        <div class="form-foot" style="align-self:end"><button class="btn primary" type="submit">Mời</button></div>
      </form>
      <div data-el="invite-link"></div>
      <p class="small muted" style="margin:10px 0 0">Google gửi email báo cho người được mời. Nhân viên “Nhập liệu” thấy và sửa được mọi file trong thư mục <b>${esc(ctx.rootName)}</b> trên Drive (Google Drive không chia quyền nhỏ hơn); họ không tự mời thêm người khác được. Thu hồi quyền thì họ không mở được sổ nữa, dữ liệu họ đã nhập vẫn giữ nguyên.</p>`
        : `<div class="key-status on"><span class="dot"></span><div>Đang dùng sổ công ty <b>${esc(ctx.rootName)}</b> do <b>${esc(access.ownerName || access.ownerEmail || 'chủ thư mục')}</b> chia sẻ — quyền <b>${access.canEdit ? L.writer : L.reader}</b>.</div></div>
      <p class="small muted">Chỉ chủ thư mục mời hoặc thu hồi được nhân viên.</p>
      <div class="actions"><button class="btn sm" type="button" data-act="use-mine">Về thư mục của tôi</button></div>`
    }
    ${
      others.length
        ? `<h3 style="margin-top:18px">Sổ công ty được chia sẻ cho bạn</h3>
      <div class="table-wrap"><table class="t"><tbody>${others
        .map(
          (r) => `<tr><td><b>${esc(r.name)}</b><div class="small muted">của ${esc(r.ownerName || r.ownerEmail || '?')}${r.ownerName && r.ownerEmail ? ` (${esc(r.ownerEmail)})` : ''}</div></td>
        <td>${r.canEdit ? L.writer : L.reader}</td><td class="right"><button class="btn sm primary" type="button" data-use="${esc(r.id)}">Dùng</button></td></tr>`,
        )
        .join('')}</tbody></table></div>
      <p class="small muted">Bấm <b>Dùng</b>: Kế toán, thu chi, chứng từ sẽ lưu vào thư mục của công ty đó. Đổi lại lúc nào cũng được.</p>`
        : access.owner
          ? '<p class="small muted" style="margin-top:12px">Chưa có sổ công ty nào chia sẻ cho Gmail này.</p>'
          : ''
    }
    <form data-el="join-form" class="row" style="margin-top:12px;align-items:end">
      <label class="f" style="flex:1"><span>Có link mời vào sổ công ty khác? Dán vào đây</span><input name="link" required placeholder="https://…/online-contract/?join=…"></label>
      <div class="form-foot" style="align-self:end"><button class="btn" type="submit">Mở sổ</button></div>
    </form>`;
  const refresh = () => renderLiteTeam(box, d);
  if (access.owner) renderLiteTeamDash($('[data-el=team-dash]', box), members);
  const inv = $('[data-el=invite]', box);
  if (inv)
    inv.onsubmit = (e) => {
      e.preventDefault();
      busy($('button[type=submit]', inv), async () => {
        const email = inv.email.value.trim();
        const role = inv.role.value;
        const link = liteJoinLink(ctx.rootId, company, from);
        await C.addMember(ctx.drive, ctx.rootId, email, role, {
          message: `Mời bạn cùng dùng sổ thu chi / kế toán của ${company}. Bấm link sau rồi đăng nhập Google bằng Gmail này: ${link}`,
        });
        toast(`Đã mời ${email} (${L[role]}).`, 'ok');
        await refresh();
        const slot = $('[data-el=invite-link]', box);
        if (slot) slot.replaceChildren(liteLinkBox(link, email.trim().toLowerCase(), company));
      });
    };
  box.querySelectorAll('[data-role]').forEach((sel) => {
    sel.onchange = () => {
      const m = members.find((x) => x.id === sel.dataset.role);
      sel.disabled = true;
      C.setMemberRole(ctx.drive, ctx.rootId, m, sel.value)
        .then(() => toast(`${m.email}: ${L[sel.value]}.`, 'ok'))
        .catch((err) => toast(err.message || String(err), 'error'))
        .finally(refresh);
    };
  });
  box.querySelectorAll('[data-rm]').forEach((b) => {
    b.onclick = () => {
      const m = members.find((x) => x.id === b.dataset.rm);
      if (!confirm(`Thu hồi quyền của ${m.email}? Họ sẽ không mở được sổ và chứng từ của công ty nữa.`)) return;
      busy(b, async () => {
        await C.removeMember(ctx.drive, ctx.rootId, m);
        toast(`Đã thu hồi quyền của ${m.email}.`, 'ok');
        refresh();
      });
    };
  });
  box.querySelectorAll('[data-link]').forEach((b) => {
    b.onclick = () => {
      const slot = $('[data-el=invite-link]', box);
      slot.replaceChildren(liteLinkBox(liteJoinLink(ctx.rootId, company, from), b.dataset.link, company));
      slot.scrollIntoView({ block: 'nearest' });
    };
  });
  // Dùng sổ khác: kiểm tra quyền trước (sổ nhớ từ link mời có thể đã bị thu hồi) rồi mới đổi + tải lại.
  const useRoot = async (rootId) => {
    try {
      const r = await C.openSharedRoot(ctx.drive, rootId);
      liteUseRoot(r.owner ? { id: r.id, name: r.name, url: r.url } : r);
    } catch (err) {
      if (err && err.kind === 'not_invited') {
        liteForget(rootId);
        refresh();
      }
      throw err;
    }
  };
  box.querySelectorAll('[data-use]').forEach((b) => {
    b.onclick = () => {
      const r = others.find((x) => x.id === b.dataset.use);
      if (!confirm(`Dùng sổ công ty "${r.name}" của ${r.ownerEmail || r.ownerName || 'chủ thư mục'}? Trang sẽ tải lại.`)) return;
      busy(b, () => useRoot(r.id));
    };
  });
  const jf = $('[data-el=join-form]', box);
  jf.onsubmit = (e) => {
    e.preventDefault();
    const info = C.parseJoinUrl(jf.link.value);
    if (!info) return toast('Không đọc được link mời. Hãy dán nguyên link người mời gửi.', 'error');
    if (info.rootId === ctx.rootId) return toast('Bạn đang dùng sổ này rồi.', 'ok');
    busy($('button[type=submit]', jf), () => useRoot(info.rootId));
  };
  const mine = $('[data-act=use-mine]', box);
  if (mine) mine.onclick = () => liteUseRoot(null);
}


// ---------- hợp đồng → PDF ngay trên trình duyệt ----------
function loadHtml2canvas() {
  if (window.html2canvas) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'js/vendor/html2canvas.min.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Không tải được thư viện xuất PDF.'));
    document.head.appendChild(s);
  });
}

/**
 * Dựng PDF khổ A4 từ khung xem trước hợp đồng (.paper). Ngắt trang ở ranh giới đoạn văn để không cắt
 * ngang dòng chữ; khối chữ ký không bị tách đôi. Trang là ảnh (chữ không chọn được) — đủ để lưu trữ, in ấn.
 */
async function liteContractPdf(paperEl) {
  await loadHtml2canvas();
  const CONTENT_W = 680; // px CSS
  const MARGIN = 56;
  const PAGE_W = CONTENT_W + 2 * MARGIN;
  const PAGE_H = Math.round((PAGE_W * 297) / 210);
  const BODY_H = PAGE_H - 2 * MARGIN;
  const SCALE = 2;

  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff';
  const clone = paperEl.cloneNode(true);
  clone.classList.add('pdf-render');
  clone.style.cssText = `width:${CONTENT_W}px;padding:0;margin:0;box-shadow:none;min-height:0;border:0;background:#fff`;
  clone.querySelectorAll('.no-print').forEach((n) => n.remove());
  // Chỗ chưa điền → dòng chấm để điền tay sau khi in.
  clone.querySelectorAll('mark').forEach((m) => (m.textContent = '……………………'));
  holder.appendChild(clone);
  document.body.appendChild(holder);
  try {
    const top = clone.getBoundingClientRect().top;
    const total = Math.ceil(clone.scrollHeight);
    // Điểm có thể ngắt trang: đáy mỗi đoạn văn và đỉnh / đáy khối chữ ký.
    // Khối chữ ký luôn đi cùng ít nhất 2 đoạn văn cuối (không để trang chữ ký trống trơn).
    const paras = [...clone.querySelectorAll('p:not(.sp)')].filter((n) => !n.closest('.sig-block'));
    const sig = clone.querySelector('.sig-block');
    const keepFrom = sig && paras.length >= 2 ? Math.round(paras[paras.length - 2].getBoundingClientRect().top - top) : Infinity;
    const cuts = [];
    clone.querySelectorAll('p').forEach((n) => {
      if (n.closest('.sig-block')) return;
      const bottom = Math.round(n.getBoundingClientRect().bottom - top);
      if (bottom <= keepFrom) cuts.push(bottom);
    });
    if (keepFrom !== Infinity) cuts.push(keepFrom);
    if (sig) cuts.push(Math.round(sig.getBoundingClientRect().bottom - top));
    cuts.sort((a, b) => a - b);
    const ranges = [];
    for (let start = 0; start < total - 2; ) {
      let end = Math.min(total, start + BODY_H);
      if (end < total) {
        const ok = cuts.filter((c) => c > start + BODY_H * 0.4 && c <= start + BODY_H);
        if (ok.length) end = ok[ok.length - 1];
      }
      ranges.push([start, end]);
      start = end;
    }
    const full = await window.html2canvas(clone, { scale: SCALE, backgroundColor: '#ffffff', logging: false, windowWidth: PAGE_W });
    const pages = [];
    for (const [a, b] of ranges) {
      const c = document.createElement('canvas');
      c.width = PAGE_W * SCALE;
      c.height = PAGE_H * SCALE;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(full, 0, a * SCALE, full.width, (b - a) * SCALE, MARGIN * SCALE, MARGIN * SCALE, full.width, (b - a) * SCALE);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      pages.push({ bytes: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height });
    }
    return new Blob([DocVault.buildPdf(pages, { pageSize: 'a4' })], { type: 'application/pdf' });
  } finally {
    holder.remove();
  }
}

/** In chỉ khung hợp đồng (ẩn phần nhập liệu của trình soạn). */
function litePrintPaper() {
  document.body.classList.add('print-paper');
  const done = () => {
    document.body.classList.remove('print-paper');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
