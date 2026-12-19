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
          scope: 'https://www.googleapis.com/auth/drive.file',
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

/** Token + thư mục gốc cho dvDrive(). interactive=false: chỉ dùng token đang có, không mở cửa sổ Google. */
async function liteDriveSession(force = false, interactive = true) {
  if (!liteClientId()) throw new Error('Trang này chưa được cấu hình Google Client ID (googleClientId trong public/js/config.js).');
  let tok = liteTokenGet();
  if (force || !tok || tok.exp < Date.now() + 60_000) {
    if (!interactive) throw new Error('Chưa đăng nhập Google Drive.');
    if (!liteLogin) {
      liteLoginAt = Date.now();
      liteLogin = gisRequest(localStorage.getItem(LITE_CONNECTED_KEY) ? '' : 'consent').finally(() => (liteLogin = null));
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
    </div>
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
  };
  renderDrive(drive);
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
