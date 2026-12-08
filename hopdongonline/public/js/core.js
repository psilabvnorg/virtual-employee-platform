'use strict';
/* Tiện ích dùng chung cho toàn bộ giao diện. */

const state = { me: null };
// lite = chạy không có máy chủ / database (web tĩnh), xem lite.js. Quyết định lúc khởi động trong app.js.
const HDO = { lite: false, embed: '' };
// Nhúng trong platform Quản trị doanh nghiệp: ?embed=acc (chỉ Kế toán) | ?embed=mfg (chỉ Quản lý sản xuất)
// | ?embed=contracts (Hợp đồng online) | ?embed=settings (trang Thiết lập riêng của platform). Đọc một lần.
HDO.embed = (() => {
  const e = new URLSearchParams(location.search).get('embed');
  return ['acc', 'contracts', 'mfg', 'settings'].includes(e) ? e : '';
})();
const HDO_CONFIG = window.HDO_CONFIG || { mode: 'auto' };
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function fmtMoney(v) {
  return v === null || v === undefined || v === '' ? '' : new Intl.NumberFormat('vi-VN').format(v) + ' ₫';
}
function fmtDate(v) {
  if (!v) return '';
  const [y, m, d] = v.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
function fmtDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('vi-VN', { hour12: false, dateStyle: 'short', timeStyle: 'short' });
}
function parseVnDate(text) {
  const m = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/.exec(text || '');
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}
function parseMoney(text) {
  const digits = String(text || '').replace(/\D/g, '');
  return digits ? Number(digits) : '';
}

const STATUS = {
  draft: 'Bản nháp',
  signed: 'Đã ký, chưa gửi',
  sent: 'Chờ đối tác ký',
  completed: 'Hoàn tất',
  archived: 'Bản scan lưu trữ',
};
const badge = (status) => `<span class="badge ${esc(status)}">${esc(STATUS[status] || status)}</span>`;

// ---------- điều hướng ----------
function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}
function withQuery(path, params) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
  return qs ? `${path}?${qs}` : path;
}

// ---------- gọi API ----------
async function api(method, url, body) {
  if (HDO.lite) return liteApi(method, url, body);
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (body instanceof FormData) opt.body = body;
  else if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch('/api' + url, opt);
  } catch {
    throw new Error('Không kết nối được máy chủ.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && state.me) {
      state.me = null;
      go('#/login');
    }
    throw new Error((data && data.error) || 'Có lỗi xảy ra.');
  }
  return data;
}

// ---------- lưu trữ chung với app Doc Vault (docvault-core → window.DocVault) ----------
// Cùng một mã với app điện thoại: phân loại, đặt tên file, ghép PDF, gọi Google Drive, tag dùng chung.
const dv = { session: null, drive: null, config: null };
// Access token ngắn hạn (quyền drive.file) + thư mục gốc, máy chủ cấp từ kết nối Google Drive của tài khoản.
async function dvSession(force = false, interactive = true) {
  if (HDO.lite) {
    if (!force && dv.session && dv.session.expiresAt > Date.now() + 60_000) return dv.session;
    dv.session = await liteDriveSession(force, interactive);
    return dv.session;
  }
  if (!force && dv.session && dv.session.expiresAt > Date.now() + 60_000) return dv.session;
  dv.session = await api('GET', `/gdrive/token${force ? '?force=1' : ''}`);
  return dv.session;
}
// interactive=false (bản lite): không mở cửa sổ đăng nhập Google, chỉ dùng token đang có.
async function dvDrive(interactive = true) {
  const s = await dvSession(false, interactive);
  dv.drive ||= DocVault.createDrive({
    apiBase: s.apiBase,
    getToken: async () => (await dvSession()).accessToken,
    refreshToken: async () => (await dvSession(true)).accessToken,
  });
  return { drive: dv.drive, rootId: s.rootId, rootName: s.rootName, rootUrl: s.rootUrl };
}
// Tag tự thêm (lưu trong _docvault_config.json trên Drive). Chưa kết nối Drive thì chỉ có tag mặc định.
async function dvLoadConfig(force = false) {
  if (dv.config && !force) return dv.config;
  try {
    const { drive, rootId } = await dvDrive(false);
    dv.config = await DocVault.loadConfig(drive, rootId);
    return dv.config;
  } catch {
    return DocVault.emptyConfig(); // không lưu lại: kết nối Drive xong sẽ thử đọc lại
  }
}
const dvTags = (category = 'hop_dong_va_hoa_don') => DocVault.tagsFor(category, dv.config);
const dvTagLabel = (id, category = 'hop_dong_va_hoa_don') => {
  const t = dvTags(category).find((x) => x.id === id);
  return t ? t.label.vi : id || '';
};
const dvDocTypeLabel = (id) => (DocVault.DOC_TYPES.find((d) => d.id === id) || { label: { vi: id } }).label.vi;
// Ô nhập type tag: gõ tự do hoặc chọn trong danh sách (tag mặc định + tag dùng chung với app).
function tagInput(name, value, category = 'hop_dong_va_hoa_don') {
  const listId = `dv-tags-${category}`;
  return `<input type="text" name="${name}" list="${listId}" maxlength="60" value="${esc(value)}" placeholder="vd. ${esc(dvTags(category).map((t) => t.id).slice(0, 3).join(', '))}" autocomplete="off">
    <datalist id="${listId}">${dvTags(category).map((t) => `<option value="${esc(t.id)}">${esc(t.label.vi)}</option>`).join('')}</datalist>`;
}

// ---------- thông báo, hộp thoại ----------
function toast(message, type = '') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 6000 : 3200);
}
function modal(title, bodyHtml, { wide = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <div class="modal-h"><h3>${esc(title)}</h3><button class="x" type="button" aria-label="Đóng">&times;</button></div>
    <div class="modal-b">${bodyHtml}</div></div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  $('.x', wrap).onclick = close;
  wrap.addEventListener('mousedown', (e) => e.target === wrap && close());
  return { el: wrap, close };
}
// Chạy một thao tác bất đồng bộ: khoá nút trong lúc chờ và báo lỗi bằng toast.
async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try {
    return await fn();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}
function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast('Đã sao chép.', 'ok');
}

// ---------- văn bản hợp đồng ----------
const FIELD_RE = /\{\{\s*([^{}\n]+?)\s*\}\}/g;

function extractFields(source) {
  return [...new Set([...source.matchAll(FIELD_RE)].map((m) => m[1]))];
}
function substitute(source, values) {
  return source.replace(FIELD_RE, (whole, key) => (values[key] && values[key].trim()) || whole);
}
// Chuyển văn bản thuần (cú pháp "^ ", "# ", "## ", **đậm**) thành HTML an toàn.
function renderDoc(text) {
  return String(text || '')
    .split('\n')
    .map((line) => {
      let cls = '';
      let t = line.trimEnd();
      if (t.startsWith('## ')) [cls, t] = ['h2', t.slice(3)];
      else if (t.startsWith('# ')) [cls, t] = ['h1', t.slice(2)];
      else if (t.startsWith('^ ')) [cls, t] = ['c', t.slice(2)];
      if (!t.trim()) return '<p class="sp"></p>';
      const html = esc(t)
        .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
        .replace(/\{\{\s*([^{}]+?)\s*\}\}/g, '<mark title="Chưa điền">$1</mark>');
      return `<p class="${cls}">${html}</p>`;
    })
    .join('');
}
function sigBlock(signatures) {
  const col = (side) => {
    const s = signatures.find((x) => x.side === side);
    const only = s && (!s.seal_img ? 'only-sign' : !s.signature_img ? 'only-seal' : '');
    return `<div class="sig-col">
      <div class="sig-h">ĐẠI DIỆN BÊN ${side}</div>
      <div class="sig-note">(Ký, ghi rõ họ tên và đóng dấu)</div>
      <div class="sig-area ${only || ''}">${
        s
          ? (s.seal_img ? `<img class="seal" alt="Con dấu bên ${side}" src="${esc(s.seal_img)}">` : '') +
            (s.signature_img ? `<img class="sign" alt="Chữ ký bên ${side}" src="${esc(s.signature_img)}">` : '')
          : ''
      }</div>
      ${
        s
          ? `<div class="sig-name">${esc(s.signer_name)}</div><div>${esc(s.signer_title)}</div>
             <div class="sig-meta">Đã ký điện tử lúc ${esc(fmtDateTime(s.signed_at))}</div>`
          : '<div class="sig-wait no-print">Chưa ký</div>'
      }
    </div>`;
  };
  return `<div class="sig-block">${col('A')}${col('B')}</div>`;
}
function paperHtml(content, signatures) {
  return renderDoc(content) + sigBlock(signatures || []);
}

// ---------- ô chọn phòng ban / nghiệp vụ ----------
function optionList(list, current, placeholder) {
  const items = [...new Set([...(list || []), ...(current ? [current] : [])])];
  return (
    `<option value="">${esc(placeholder)}</option>` +
    items.map((x) => `<option value="${esc(x)}" ${x === current ? 'selected' : ''}>${esc(x)}</option>`).join('')
  );
}

// ---------- xử lý ảnh chữ ký / con dấu ----------
function trimCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const data = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 12) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const pad = 4;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}
// Thu nhỏ ảnh, tuỳ chọn tách nền trắng (ảnh chụp/scan chữ ký, con dấu trên giấy) rồi cắt sát mép.
async function imageFileToDataUrl(file, { removeWhite = true, maxDim = 640 } = {}) {
  if (!/^image\/(png|jpeg)$/.test(file.type)) throw new Error('Chỉ nhận ảnh PNG hoặc JPG.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Không đọc được ảnh.'));
      i.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (removeWhite) {
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = px.data;
      for (let i = 0; i < d.length; i += 4) {
        const light = Math.min(d[i], d[i + 1], d[i + 2]);
        if (light > 235) d[i + 3] = 0;
        else if (light > 190) d[i + 3] = Math.round((d[i + 3] * (235 - light)) / 45);
      }
      ctx.putImageData(px, 0, 0);
    }
    const out = (trimCanvas(canvas) || canvas).toDataURL('image/png');
    if (out.length > 950_000 && maxDim > 320) return imageFileToDataUrl(file, { removeWhite, maxDim: 320 });
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
// Khung ký tay bằng chuột / bút / ngón tay.
function drawPad(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.lineWidth = 3;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = '#17288f';
  let drawing = false;
  let dirty = false;
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height];
  };
  canvas.addEventListener('pointerdown', (e) => {
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    ctx.beginPath();
    ctx.moveTo(...pos(e));
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    ctx.lineTo(...pos(e));
    ctx.stroke();
    dirty = true;
  });
  const stop = () => (drawing = false);
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  return {
    isEmpty: () => !dirty,
    clear() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      dirty = false;
    },
    toDataUrl: () => (trimCanvas(canvas) || canvas).toDataURL('image/png'),
  };
}
// Danh sách chọn chữ ký/con dấu đã lưu (radio dạng ảnh thu nhỏ).
function pickList(name, items, { allowNone = true } = {}) {
  const def = items.find((x) => x.is_default) || items[0];
  return `<div class="picks">${items
    .map(
      (s) => `<label class="pick"><input type="radio" name="${name}" value="${s.id}" ${def && s.id === def.id ? 'checked' : ''}>
        <div class="thumb"><img alt="" src="${esc(s.image)}"></div>${esc(s.name)}</label>`
    )
    .join('')}${
    allowNone ? `<label class="pick"><input type="radio" name="${name}" value="" ${def ? '' : 'checked'}><div class="thumb muted">—</div>Không dùng</label>` : ''
  }</div>`;
}

// ---------- biểu tượng ----------
const ICONS = {
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h2M12 18h2M16 15v3"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
  file: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v5a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M3 13h5l1 3h6l1-3h5"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  pen: '<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>',
  settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  send: '<path d="M4 12l16-8-6 16-3-7z"/>',
  archive: '<path d="M4 5h16v4H4zM6 9v10h12V9M10 13h4"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
  compress: '<path d="M8 3v5l4 3 4-3V3M8 21v-5l4-3 4 3v5"/><path d="M4 12h3M17 12h3"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4 4 3 3-2 4 3"/>',
  coins: '<circle cx="9" cy="9" r="5"/><path d="M14.5 10.2A5 5 0 1115 20a5 5 0 01-4.6-3"/>',
};
const icon = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
const logo3d = () => `<span class="logo3d"><i>${icon('check')}</i></span>`;

// Cảnh 3D: chồng hợp đồng lơ lửng, chữ ký tự vẽ và con dấu đóng xuống.
function scene3d() {
  return `<div class="scene" aria-hidden="true"><div class="floaty"><div class="stage">
    <div class="sheet s3"></div><div class="sheet s2"></div>
    <div class="sheet s1"><i class="ln t"></i><i class="ln"></i><i class="ln"></i><i class="ln s"></i><i class="ln"></i><i class="ln s"></i>
      <svg class="scribble" viewBox="0 0 92 44"><path d="M3 30c8-22 14-24 16-8s8 14 13-4 10-14 12 2 9 10 15-2 12-6 28-8"/></svg>
      <div class="stamp">ĐÃ KÝ</div></div>
    <div class="tile a">Trợ lý AI</div><div class="tile b">Ký online</div><div class="tile c">Hoá đơn</div>
  </div></div></div>`;
}

// ---------- hiệu ứng 3D theo con trỏ ----------
// .tilt: thẻ nghiêng theo vị trí chuột; .scene: cảnh xoay nhẹ theo chuột (thị sai).
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let active = null;
  const reset = (el) => ['--rx', '--ry'].forEach((p) => el.style.removeProperty(p));
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const el = e.target.closest ? e.target.closest('.tilt') : null;
    if (active && active !== el) reset(active);
    active = el;
    if (el) {
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      el.style.setProperty('--ry', `${((px - 0.5) * 9).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${((0.5 - py) * 9).toFixed(2)}deg`);
      el.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
      el.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
    }
    const stage = document.querySelector('.scene .stage');
    if (stage) {
      stage.style.setProperty('--sz', `${((e.clientX / innerWidth - 0.5) * 16).toFixed(2)}deg`);
      stage.style.setProperty('--sx', `${((0.5 - e.clientY / innerHeight) * 10).toFixed(2)}deg`);
    }
  });
  document.documentElement.addEventListener('pointerleave', () => active && (reset(active), (active = null)));
})();

// ---------- trợ lý AI ----------
// Tách câu trả lời của AI: phần trong thẻ <hop_dong> là bản thảo, phần còn lại là lời trò chuyện.
// Dùng được cả khi văn bản đang truyền dở (thẻ chưa đóng, hoặc thẻ mới hiện một nửa).
function splitReply(text) {
  const OPEN = '<hop_dong>';
  const CLOSE = '</hop_dong>';
  const open = text.indexOf(OPEN);
  const hidePartial = (s, tag) => {
    for (let n = Math.min(tag.length - 1, s.length); n > 0; n--) if (s.endsWith(tag.slice(0, n))) return s.slice(0, -n);
    return s;
  };
  if (open < 0) return { chat: hidePartial(text, OPEN).trim(), draft: null, writing: false };
  const start = open + OPEN.length;
  const close = text.indexOf(CLOSE, start);
  const before = text.slice(0, open);
  if (close < 0) return { chat: before.trim(), draft: hidePartial(text.slice(start), CLOSE).trim(), writing: true };
  return { chat: `${before.trim()}\n\n${text.slice(close + CLOSE.length).trim()}`.trim(), draft: text.slice(start, close).trim(), writing: false };
}
// Lời trò chuyện: chữ thường, **đậm** và gạch đầu dòng "- ".
function chatHtml(text) {
  const out = [];
  let list = [];
  const flush = () => {
    if (list.length) out.push(`<ul>${list.map((x) => `<li>${x}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const raw of String(text || '').split('\n')) {
    const line = esc(raw.trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    const bullet = /^[-•*]\s+(.*)$/.exec(line);
    if (bullet) list.push(bullet[1]);
    else {
      flush();
      if (line) out.push(`<p>${line.replace(/^#+\s*/, '')}</p>`);
    }
  }
  flush();
  return out.join('');
}
// Gửi tin nhắn và đọc dòng sự kiện (SSE) trả về từ máy chủ.
async function streamChat(chatId, text, onEvent) {
  const res = await fetch(`/api/ai/chats/${chatId}/messages`, {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error((data && data.error) || 'Có lỗi xảy ra.');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const line = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      if (line.startsWith('data: ')) onEvent(JSON.parse(line.slice(6)));
    }
  }
}
