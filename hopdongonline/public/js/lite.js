'use strict';
/* Bản "lite" của Hợp Đồng Online: web tĩnh, KHÔNG máy chủ, KHÔNG database (tạm thời, xem DEPLOY.md).
 *
 * Còn dùng được:
 *   - Mẫu hợp đồng hệ thống (public/data/templates.json) → soạn, điền bên A/B → xem trước
 *   - In, tải PDF, lưu PDF lên Google Drive (đúng quy tắc đặt tên / thư mục của docvault-core)
 *   - Tải tài liệu (ảnh / PDF → Drive), tag dùng chung với app Doc Vault
 *   - Hồ sơ công ty (tự điền bên A) lưu trên trình duyệt
 * Tạm ẩn (cần database): tài khoản, kho hợp đồng, gửi đối tác ký, hợp đồng đến, hoá đơn, chữ ký & con dấu,
 * trợ lý AI, mẫu của tôi.
 *
 * Google Drive: đăng nhập ngay trên trình duyệt bằng Google Identity Services (token ngắn hạn, quyền drive.file),
 * client ID trong public/js/config.js — cùng Google Cloud project với app Doc Vault.
 */

const LITE_MSG = 'Tính năng này cần máy chủ có database — sắp có. Bản hiện tại chỉ soạn hợp đồng từ mẫu, xuất PDF và lưu tài liệu lên Google Drive.';
const LITE_PROFILE_KEY = 'hdo-lite-profile';
const LITE_TOKEN_KEY = 'hdo-lite-token'; // sessionStorage: access token ~1 giờ
const LITE_ROOT_KEY = 'hdo-lite-root';
const LITE_CONNECTED_KEY = 'hdo-lite-drive';
const LITE_CLIENT_KEY = 'hdo-lite-client-id';
// OAuth Client ID (loại Web application): trong public/js/config.js, hoặc nhập ở trang Thiết lập (lưu trên trình
// duyệt này) — không phải sửa code / deploy lại. Client ID không phải bí mật.
function liteClientId() {
  if (HDO_CONFIG.googleClientId) return HDO_CONFIG.googleClientId;
  try {
    return localStorage.getItem(LITE_CLIENT_KEY) || '';
  } catch {
    return '';
  }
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
      clientIdSource: HDO_CONFIG.googleClientId ? 'config' : liteClientId() ? 'browser' : null,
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

/** Token + thư mục gốc cho dvDrive(). interactive=false: chỉ dùng token đang có, không mở cửa sổ Google. */
async function liteDriveSession(force = false, interactive = true) {
  if (!liteClientId()) throw new Error('Chưa có Google Client ID. Hãy nhập ở trang Thiết lập.');
  let tok = storeGet(sessionStorage, LITE_TOKEN_KEY);
  if (force || !tok || tok.exp < Date.now() + 60_000) {
    if (!interactive) throw new Error('Chưa đăng nhập Google Drive.');
    const r = await gisRequest(localStorage.getItem(LITE_CONNECTED_KEY) ? '' : 'consent');
    tok = { token: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
    storeSet(sessionStorage, LITE_TOKEN_KEY, tok);
    localStorage.setItem(LITE_CONNECTED_KEY, '1');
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
  const tok = storeGet(sessionStorage, LITE_TOKEN_KEY);
  if (tok && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(tok.token, () => {});
  storeSet(sessionStorage, LITE_TOKEN_KEY, null);
  storeSet(localStorage, LITE_ROOT_KEY, null);
  localStorage.removeItem(LITE_CONNECTED_KEY);
  dv.session = dv.drive = dv.config = null;
  lite.rootChecked = false;
}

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
        <div class="actions"><a class="btn primary" href="#/templates">Soạn hợp đồng từ mẫu</a><a class="btn" href="#/upload">Tải tài liệu lên Drive</a></div></div>`;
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
    </div>`;

  $('[data-el=profile]', root).onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', e.target), async () => {
      state.me = await api('PUT', '/me', formValues(e.target));
      $('.who').textContent = state.me.company_name || 'Bản dùng thử';
      toast('Đã lưu hồ sơ trên trình duyệt này.', 'ok');
    });
  };

  // Người dùng chỉ cần đăng nhập Google; thiết lập Client ID nằm ở trang Quản trị.
  const renderDrive = (d) => {
    const box = $('[data-el=drive]', root);
    box.innerHTML = `<h2>Google Drive</h2>
      <div class="key-status ${d.connected ? 'on' : ''}"><span class="dot"></span><div>${d.connected ? `Đã kết nối — thư mục gốc <b>${esc(d.rootName)}</b>` : 'Chưa kết nối'}</div></div>
      ${
        !d.configured
          ? `<div class="banner warn small">Chưa thiết lập kết nối Google cho trang này. Quản trị viên cần làm một lần ở trang <a href="#/admin">Quản trị</a>.</div>`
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
      renderDrive(await api('GET', '/gdrive'));
    });
    on('disconnect', async () => {
      if (!confirm('Ngắt kết nối Google Drive? Tệp đã lưu vẫn còn nguyên trên Drive.')) return;
      liteDisconnect();
      renderDrive(await api('GET', '/gdrive'));
    });
  };
  renderDrive(drive);
}

// ---------- Quản trị (bản lite): thiết lập kết nối Google cho trang web ----------
async function viewLiteAdmin(root) {
  const render = async () => {
    const d = await api('GET', '/gdrive');
    const id = liteClientId();
    root.innerHTML = `
      <div class="page-h"><div><h1>Quản trị</h1><div class="sub">Thiết lập một lần cho trang web. Người dùng chỉ cần bấm “Đăng nhập với Google” ở trang Thiết lập.</div></div></div>
      <div class="grid cols-2" style="align-items:start">
        <div class="card" style="margin:0"><h2>Kết nối Google (OAuth Client ID)</h2>
          <div class="key-status ${id ? 'on' : ''}"><span class="dot"></span><div>${
            id
              ? `Đã thiết lập: <code>${esc(id.length > 40 ? `${id.slice(0, 36)}…` : id)}</code><br><span class="small muted">${
                  d.clientIdSource === 'config' ? 'Trong public/js/config.js — áp dụng cho mọi máy.' : 'Lưu trên trình duyệt này — máy khác phải nhập lại, hoặc ghi vào public/js/config.js.'
                }</span>`
              : 'Chưa thiết lập — người dùng chưa đăng nhập Google được.'
          }</div></div>
          ${
            d.clientIdSource === 'config'
              ? '<p class="small muted" style="margin:0">Muốn đổi Client ID thì sửa <code>googleClientId</code> trong <code>public/js/config.js</code> rồi deploy lại.</p>'
              : `<form data-el="client-form" class="key-row">
                  <input type="text" name="client_id" value="${esc(id)}" placeholder="xxxxxxxx.apps.googleusercontent.com" spellcheck="false" autocomplete="off" required>
                  <button class="btn primary" type="submit">${id ? 'Lưu' : 'Lưu Client ID'}</button>
                  ${id ? '<button class="btn danger" type="button" data-act="clear-client">Xoá</button>' : ''}
                </form>`
          }
        </div>
        <div class="card" style="margin:0"><h2>Cách lấy Client ID (khoảng 3 phút)</h2>
          <ol class="guide small">
            <li>Mở <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener">Google Cloud → Clients</a> và chọn <b>đúng project</b> chứa OAuth client của app Doc Vault (mobile). Chung project thì web và app mới thấy file của nhau.</li>
            <li>Bật <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noopener">Google Drive API</a> nếu chưa bật.</li>
            <li><b>Create client</b> → loại <b>Web application</b>. Ở <b>Authorized JavaScript origins</b> thêm đúng địa chỉ:
              <div class="linkbox" style="margin:6px 0"><input type="text" readonly value="${esc(location.origin)}"><button class="btn sm" type="button" data-act="copy-origin">Chép</button></div>
              Có thêm domain khác (vd. <code>https://psihub.me</code>) thì thêm cả domain đó. Không cần redirect URI, không cần Client Secret.</li>
            <li>Nếu <a href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noopener">OAuth consent screen</a> đang ở chế độ <b>Testing</b>: thêm Gmail của người dùng vào <b>Test users</b>, hoặc bấm <b>Publish app</b>. Scope chỉ cần <code>.../auth/drive.file</code>.</li>
            <li>Bấm <b>Create</b>, chép <b>Client ID</b> dán vào ô bên trái. Client mới tạo có thể cần vài phút trước khi đăng nhập được.</li>
          </ol>
        </div>
      </div>`;
    const on = (name, fn) => {
      const b = $(`[data-act=${name}]`, root);
      if (b) b.onclick = () => busy(b, fn);
    };
    on('copy-origin', async () => copyText(location.origin));
    on('clear-client', async () => {
      if (!confirm('Xoá Client ID đã lưu trên trình duyệt này? Kết nối Google Drive hiện tại sẽ bị ngắt.')) return;
      liteDisconnect();
      localStorage.removeItem(LITE_CLIENT_KEY);
      render();
    });
    const form = $('[data-el=client-form]', root);
    if (form)
      form.onsubmit = (e) => {
        e.preventDefault();
        const v = form.client_id.value.trim();
        if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(v)) return toast('Client ID phải kết thúc bằng ".apps.googleusercontent.com".', 'error');
        if (v !== id) liteDisconnect(); // đổi client: phiên Google cũ không dùng được nữa
        localStorage.setItem(LITE_CLIENT_KEY, v);
        toast('Đã lưu Client ID. Người dùng đăng nhập Google ở trang Thiết lập.', 'ok');
        render();
      };
  };
  await render();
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
