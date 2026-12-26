'use strict';
/* Kế toán (task3.md, task5.md): sổ là nhật ký commit JSON trên Drive (PSI_DOCS/.data/book-<id>/), bản sao cục bộ
   trong IndexedDB (docvault-core/store: JsonStore), engine dùng chung docvault-core/accounting (window.DocVault).
   Trình duyệt gọi thẳng Drive bằng token ngắn hạn (quyền drive.file). Sổ Google Sheets cũ được tự chuyển sang một lần.
   Chế độ offline / dùng thử: cùng sổ JSON chạy trên Drive giả lập của docvault-core/local (thư mục trên máy / trình duyệt).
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
function accSetMode(m, announce = true) {
  if (m === accMode()) return;
  if (m) localStorage.setItem(ACC_MODE_KEY, m);
  else localStorage.removeItem(ACC_MODE_KEY);
  if (announce) announceStoreChanged(); // trang Kế toán / Sản xuất / Thiết lập đang mở ở khung khác dùng nơi lưu mới
}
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
    // ghi nốt các khoản còn trong hàng đợi vào thư mục dùng thử trước khi chép
    if (ACC.book && ACC.book.key.startsWith('trial|')) {
      const st = await ACC.book.store.sync();
      if (st.pending) throw new Error(`Còn ${st.pending} khoản chưa lưu xong (${st.error || 'lỗi ghi'}). Thử lại sau.`);
    }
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
function accUseDrive(announce = true) {
  accSetMode('drive', announce);
  ACC.local = null;
  accDirty();
}
function accUseTrial(announce = true) {
  accSetMode('trial', announce);
  ACC.local = null;
  accDirty();
}

// ---------- dùng thử → Google Drive ----------
// Chưa kết nối Drive thì app tự vào dùng thử (sổ trong trình duyệt). Kết nối Drive xong (ở trang Thiết lập) thì lần
// mở Kế toán / Sản xuất kế tiếp tự chuyển sang sổ trên Drive và chép các khoản thu chi đã ghi khi dùng thử, kèm file
// chứng từ. Bản dùng thử vẫn còn nguyên trong trình duyệt (không xoá).
const ACC_LINK_LOCAL = '#/local-file/';
/** Sổ dùng thử, mở riêng (không đổi nơi lưu đang dùng). null: trình duyệt này chưa có bản dùng thử. */
async function accOpenTrial() {
  if (!accTrialSupported()) return null;
  const backend = DocVault.fsAccessBackend(await accTrialHandle());
  if (!(await DocVault.hasLocalStore(backend))) return null;
  const g = await DocVault.createLocalGoogle(backend);
  const drive = DocVault.createDrive({ getToken: () => 'local', apiBase: g.apiBase, fetch: g.fetch, retries: 0 });
  const o = await DocVault.openJsonBook(drive, g.rootId, {
    persistFor: (id) => new DocVault.IdbPersist(DocVault.idbNameOf('trial-' + id)),
    user: 'offline',
    source: 'web',
    devicePrefix: 'web',
    today: accToday(),
    demo: false,
  });
  return { g, store: o.store };
}
/** File chứng từ của bản dùng thử (link #/local-file/…) → tải lên cùng thư mục trên Drive, đổi link trong sổ. */
async function accUploadTrialFiles(dst, g, ctx, say) {
  const C = DocVault;
  const cache = new Map();
  const names = new Map();
  const fixed = [];
  // Cùng một file có thể nằm ở nhiều chỗ (link chứng từ cũ của hoá đơn + bảng file đính kèm cashFiles): tải một lần
  const done = new Map();
  let n = 0;
  for (const t of [...C.KEYED_TABLES, 'manualEntries']) {
    for (const row of dst.rows(t)) {
      if (C.isDemoId(row.id)) continue;
      const patch = {};
      for (const [k, v] of Object.entries(row)) {
        if (typeof v !== 'string' || !v.startsWith(ACC_LINK_LOCAL)) continue;
        const path = decodeURI(v.slice(ACC_LINK_LOCAL.length));
        if (done.has(path)) {
          patch[k] = done.get(path);
          continue;
        }
        const f = await g.readFile(path).catch(() => null);
        if (!f) continue;
        say(`Đang tải chứng từ lên Drive (${++n})…`);
        const segs = path.split('/').filter(Boolean);
        const file = segs.pop();
        const folderId = await ctx.drive.ensurePath(ctx.rootId, segs, cache);
        if (!names.has(folderId)) names.set(folderId, await ctx.drive.namesIn(folderId));
        const used = names.get(folderId);
        const name = C.uniqueName(file, used);
        used.add(name);
        const up = await ctx.drive.uploadFile({ name, parentId: folderId, data: f.data, mimeType: f.mimeType || 'application/octet-stream', description: 'Kế toán · chuyển từ bản dùng thử' });
        patch[k] = up.webViewLink || `https://drive.google.com/file/d/${up.id}/view`;
        done.set(path, patch[k]);
      }
      if (Object.keys(patch).length) fixed.push([t, { ...row, ...patch }]);
    }
  }
  if (fixed.length)
    await dst.transaction('Chuyển chứng từ lên Drive', `${n} file từ bản dùng thử`, async () => {
      for (const [t, row] of fixed) await dst.update('', t, row);
    });
  return n;
}
/**
 * Đang dùng thử mà Drive đã kết nối → chuyển sang sổ trên Drive, chép dữ liệu dùng thử sang.
 * Lỗi giữa chừng: quay lại dùng thử (không mất gì; chép lại không ghi trùng vì bản ghi giữ nguyên ID).
 */
async function accTrialToDrive(say = () => {}) {
  // Trang Thiết lập và trang Kế toán / Sản xuất (khung khác) có thể cùng chuyển: chỉ một khung làm, khung sau thấy đã xong.
  if (!navigator.locks) return accTrialToDriveNow(say);
  return navigator.locks.request('hdo-trial-to-drive', () => (accIsTrial() ? accTrialToDriveNow(say) : true));
}
async function accTrialToDriveNow(say) {
  say('Đã kết nối Google Drive — đang chuyển sổ dùng thử lên Drive…');
  if (ACC.book && ACC.book.key.startsWith('trial|')) {
    const st = await ACC.book.store.sync();
    if (st.pending) throw new Error(`Còn ${st.pending} khoản chưa lưu xong trong bản dùng thử (${st.error || 'lỗi ghi'}).`);
  }
  accStopSync();
  ACC.book = null;
  const trial = await accOpenTrial();
  accUseDrive(false); // báo các khung khác khi đã chuyển xong (tránh hai khung cùng tạo sổ trên Drive)
  try {
    const ctx = await accCtx();
    const dst = (await accBook(ctx, say)).store;
    let added = 0;
    let files = 0;
    if (trial && trial.store.realCount()) {
      say('Đang chép các khoản đã ghi khi dùng thử…');
      ({ added } = await dst.importFrom(trial.store, 'từ bản dùng thử trong trình duyệt'));
      files = await accUploadTrialFiles(dst, trial.g, ctx, say);
      await dst.sync();
    }
    accDirty();
    announceStoreChanged();
    toast(added ? `Sổ đã chuyển lên Google Drive: chép ${added} khoản${files ? ` và ${files} file chứng từ` : ''} từ bản dùng thử.` : 'Sổ kế toán đã chuyển sang Google Drive.', 'ok');
    return true;
  } catch (err) {
    accStopSync();
    ACC.book = null;
    accUseTrial(false);
    throw err;
  }
}
/** Dùng thử + Drive đã kết nối → chuyển. Trả về lỗi (đã quay lại dùng thử) hoặc null. */
async function accAutoDrive(status, say) {
  if (!accIsTrial() || !status || !status.connected) return null;
  try {
    await accTrialToDrive(say);
    return null;
  } catch (err) {
    console.error(err);
    return err;
  }
}
/** Báo chưa chuyển được lên Drive (đang dùng thử). */
function accAutoDriveBanner(box, err) {
  box.insertAdjacentHTML('beforeend', `<div class="banner warn small">Đã kết nối Google Drive nhưng chưa chuyển được sổ dùng thử lên Drive: ${esc(err.message)}
    <button class="btn sm" type="button" data-act="to-drive">Thử lại</button></div>`);
  $('[data-act=to-drive]', box).onclick = (e) => busy(e.target, async () => {
    if (/token|đăng nhập|401|hết hạn/i.test(err.message)) await dvSession(true);
    await accTrialToDrive();
    route();
  });
}

/** Cây thư mục minh hoạ nơi lưu sổ (thẻ Thiết lập). */
function accStoreTree(rootIco, rootName) {
  const rows = [
    [rootName, 0, rootIco],
    ['.data', 1], ['book-…', 2], ['book.json · nhật ký thay đổi', 3, 'doc'],
    ['Ke_toan', 1], ['2026', 2], ['20261205_tien_dien-hoa_don.pdf', 3, 'pdf'],
    ['San_xuat', 1], ['san_xuat.json', 2, 'doc'],
  ];
  return `<div class="drive-tree">${rows
    .map(([name, d, kind]) => `<div class="dt-row" style="--d:${d}"><span class="dt-ico ${kind || 'folder'}"></span>${d ? esc(name) : `<b>${esc(name)}</b>`}</div>`)
    .join('')}</div>`;
}

/**
 * Thẻ "Sổ thu chi, kế toán, sản xuất" ở trang Thiết lập: nút gạt 3 nơi lưu (Google Drive · Thư mục trên máy · Dùng thử).
 * Bấm một nơi → xem trước cấu trúc lưu (mờ nếu chưa dùng nơi đó) + nút chuyển. Nơi đang dùng có chấm xanh.
 * Đang dùng thử mà Drive đã kết nối thì chuyển sổ lên Drive ngay tại đây (như khi mở trang Kế toán).
 */
async function renderAccStoreSettings(box, status, pick) {
  if (!box) return;
  const connected = !!(status && status.connected);
  const trial = accIsTrial();
  const local = accIsLocal() && !trial;
  const h = local ? await accHandleGet().catch(() => null) : null;
  const current = trial ? 'trial' : local ? 'local' : 'drive';
  const fsOk = DocVault.isFsAccessSupported();
  const trialOk = accTrialSupported();
  const rootName = (status && status.rootName) || 'PSI_DOCS';
  const OPTS = {
    drive: {
      icon: '☁',
      label: 'Google Drive',
      ok: true,
      tree: accStoreTree('drive', rootName),
      state: connected ? `${esc(status.email || 'Tài khoản Google')} · thư mục ${esc(rootName)}` : 'Chưa kết nối Google Drive',
      desc: 'Tự đồng bộ (2 giây sau mỗi lần ghi và mỗi phút), dùng chung với app điện thoại và các máy khác, chia sẻ được cho giám đốc. Mất mạng vẫn ghi được, có mạng lại tự gửi.',
    },
    local: {
      icon: '💻',
      label: 'Thư mục trên máy',
      ok: fsOk,
      tree: accStoreTree('folder', local && h ? h.name : `Desktop/${ACC_DIR_NAME}`),
      state: local ? `Thư mục “${esc(h ? h.name : '?')}”` : fsOk ? 'Chưa chọn thư mục' : 'Cần Chrome hoặc Edge trên máy tính',
      desc: 'Không cần Internet hay tài khoản Google. Không đồng bộ với Drive hay điện thoại — hãy tự sao lưu thư mục. Xem bằng Excel qua nút “Xuất Excel”.',
    },
    trial: {
      icon: '🧪',
      label: 'Dùng thử',
      ok: trialOk,
      tree: accStoreTree('folder', 'Trình duyệt này'),
      state: trialOk ? 'Lưu tạm trong trình duyệt' : 'Trình duyệt này không hỗ trợ',
      desc: 'Để xem thử giao diện. Dữ liệu chỉ nằm trong trình duyệt này, xoá dữ liệu trình duyệt là mất. Kết nối Google Drive sau: các khoản đã ghi được tự chép lên Drive.',
    },
  };
  const sel = OPTS[pick] ? pick : current;
  const o = OPTS[sel];
  const inUse = sel === current && (sel !== 'drive' || connected);
  let action = '';
  if (sel === 'drive') {
    if (!connected) action = '<button class="btn google" type="button" data-act="store-connect"><span class="g-logo">G</span>Kết nối Google Drive</button>';
    else if (current !== 'drive') action = `<button class="btn primary" type="button" data-act="store-go">Chuyển sang Google Drive${trial ? ' (chép dữ liệu dùng thử)' : ''}</button>`;
  } else if (sel === 'local') {
    const label = local ? 'Chọn thư mục khác…' : trial ? 'Lưu ra Desktop / thư mục… (chép dữ liệu dùng thử)' : 'Chọn thư mục (mặc định Desktop)…';
    action = `<button class="btn ${local ? '' : 'primary'}" type="button" data-act="store-go" ${fsOk ? '' : 'disabled'}>${label}</button>`;
  } else if (current !== 'trial') {
    action = `<button class="btn" type="button" data-act="store-go" ${trialOk ? '' : 'disabled'}>Chuyển sang dùng thử</button>`;
  }

  const paint = (extra = '') => {
    box.innerHTML = `<div class="store-head"><h2>Sổ thu chi, kế toán và sản xuất</h2>
        <span class="store-now ${current === 'drive' && !connected ? '' : 'on'}"><span class="dot"></span>Đang lưu: <b>${OPTS[current].label}</b>${current === 'drive' && !connected ? ' (chưa kết nối)' : ''}</span></div>
      ${extra}
      <div class="store-seg" role="radiogroup" aria-label="Nơi lưu sổ">${Object.entries(OPTS)
        .map(
          ([k, x]) => `<button type="button" role="radio" aria-checked="${k === sel}" data-store="${k}" class="${k === sel ? 'sel' : ''} ${x.ok ? '' : 'na'}">
            <span class="ic">${x.icon}</span><span>${x.label}</span>${k === current ? '<span class="cur-dot" title="Đang dùng"></span>' : ''}</button>`
        )
        .join('')}</div>
      <div class="store-body">
        <div class="store-info">
          <div class="store-state ${inUse ? 'on' : ''}">${inUse ? '✓ Đang dùng · ' : ''}${o.state}</div>
          <p class="small muted">${o.desc}</p>
          ${action ? `<div class="actions">${action}</div>` : ''}
          ${sel !== current && current !== 'trial' ? '<p class="small muted store-note">Mỗi nơi lưu là một sổ riêng. Chỉ khi chuyển từ dùng thử, dữ liệu mới được chép sang.</p>' : ''}
        </div>
        <div class="store-preview ${inUse ? '' : 'off'}">
          <div class="small muted">${inUse ? 'Cấu trúc lưu' : 'Xem trước — chưa dùng'}</div>
          ${o.tree}
        </div>
      </div>`;
    $$('[data-store]', box).forEach((b) => (b.onclick = () => renderAccStoreSettings(box, status, b.dataset.store)));
    const conn = $('[data-act=store-connect]', box);
    if (conn)
      conn.onclick = () => {
        // nút đăng nhập Google nằm ở thẻ Google Drive phía trên
        const card = $('[data-el=drive]');
        const btn = card && $('[data-act=connect]', card);
        if (btn) btn.click();
        else if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    const go = $('[data-act=store-go]', box);
    if (go)
      go.onclick = () =>
        busy(go, async () => {
          if (sel === 'drive') await accTrialToDrive();
          else if (sel === 'local') {
            if (!(await accPickFolder())) return;
          } else {
            if (!confirm('Chuyển sang dùng thử? Sổ dùng thử là sổ riêng trong trình duyệt này; sổ hiện tại vẫn giữ nguyên.')) return;
            accUseTrial();
          }
          await renderAccStoreSettings(box, status);
        });
  };
  if (trial && connected) {
    paint('<div class="banner small">Đang chuyển sổ dùng thử lên Google Drive…</div>');
    try {
      await accTrialToDrive((msg) => {
        const b = $('.banner', box);
        if (b) b.textContent = msg;
      });
      return renderAccStoreSettings(box, status);
    } catch (err) {
      console.error(err);
      paint('');
      accAutoDriveBanner(box, err);
      return;
    }
  }
  paint();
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
      <p class="small muted">Không cần Internet hay tài khoản Google. Sổ lưu trong thư mục ẩn <code>.data</code>; xem bằng Excel qua nút “Xuất Excel”. Chứng từ lưu thành file trong <code>Ke_toan/&lt;năm&gt;/…</code>. Không chia sẻ cho giám đốc qua app được; hãy tự sao lưu thư mục.</p>
      ${ok ? '' : '<div class="banner warn small">Cần Chrome hoặc Edge trên máy tính.</div>'}
      <button class="btn ${local && !trial ? '' : 'primary'}" type="button" data-act="local" ${ok ? '' : 'disabled'}>${trial ? 'Lưu ra Desktop / thư mục… (chép dữ liệu dùng thử)' : local ? 'Chọn thư mục khác…' : 'Chọn thư mục (mặc định Desktop)…'}</button></div>
    <div class="card" style="margin:0"><h3>Google Drive</h3>
      <p class="small muted">Sổ lưu trên Drive công ty, chia sẻ được cho giám đốc, dùng chung với app điện thoại, ghi được cả khi mất mạng.</p>
      <button class="btn" type="button" data-act="drive" ${local ? '' : 'disabled'}>${local ? 'Chuyển sang Google Drive' : 'Đang dùng'}</button></div>
    <p class="small muted">${trial ? 'Chuyển sang Drive: các khoản đã ghi khi dùng thử được chép sang sổ trên Drive. ' : ''}Drive và thư mục trên máy là hai sổ riêng, chuyển qua lại giữa hai nơi này không tự chép dữ liệu.</p>`);
  $('[data-act=local]', m.el).onclick = (e) => busy(e.target, async () => {
    if (await accPickFolder()) {
      m.close();
      route();
    }
  });
  $('[data-act=drive]', m.el).onclick = (e) => busy(e.target, async () => {
    const st = trial ? await api('GET', '/gdrive').catch(() => null) : null;
    // dùng thử + Drive đã kết nối: chép dữ liệu dùng thử sang sổ Drive; chưa kết nối thì trang sẽ hướng dẫn kết nối
    if (st && st.connected) await accTrialToDrive();
    else accUseDrive();
    m.close();
    route();
  });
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
/** Chưa dùng được Google Drive (chưa kết nối / phiên hết hạn): thẻ Google (driveHtml) + thẻ "dùng offline". */
function accRenderNoDrive(body, driveHtml) {
  const ok = DocVault.isFsAccessSupported();
  body.innerHTML = `<div class="grid cols-2" style="align-items:start">
      <div class="card" style="margin:0">${driveHtml}</div>
      <div class="card" style="margin:0"><h2>Hoặc dùng offline trên máy này</h2><p>Không cần Internet hay Google: sổ lưu trong thư mục bạn chọn. Bấm <b>“Xuất Excel”</b> bất cứ lúc nào để có file Excel xem / gửi.</p>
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

// ---------- mở sổ (task5.md): sổ JSON — dữ liệu trên máy (IndexedDB) + đồng bộ nhật ký commit qua Drive ----------
// Drive thật: <Root>/.data/book-<id>/ trên Google Drive. Dùng thử / thư mục trên máy: cùng cấu trúc trong bộ giả lập
// Drive (OPFS / thư mục) — chứng từ và trang Sản xuất vẫn dùng chung bộ giả lập đó.
async function accCtx() {
  if (accIsLocal()) {
    const { g, drive } = await accLocalOpen();
    return { drive, rootId: g.rootId, rootName: g.rootName, local: g, sheetsApiBase: g.sheetsApiBase };
  }
  const { drive, rootId, rootName } = await dvDrive(false);
  return { drive, rootId, rootName, sheetsApiBase: HDO_CONFIG.sheetsApiBase || undefined };
}
// Gmail đang đăng nhập Drive (ACC.email, đọc qua DocVault.driveUser) đứng trước: nhiều nhân viên cùng nhập một sổ thì nhật ký ghi đúng người.
const accUser = () => (!accIsLocal() && ACC.email) || (state.me && (state.me.email || state.me.name || state.me.company_name)) || (accIsLocal() ? 'offline' : '');

/** Sổ JSON của nơi lưu hiện tại (mở một lần mỗi phiên): tìm / tạo / chuyển từ Google Sheets cũ. */
async function accBook(ctx, say = () => {}) {
  const key = `${accMode() || 'drive'}|${ctx.rootId}`;
  if (ACC.book && ACC.book.key === key) {
    ACC.book.store.user = accUser();
    return ACC.book;
  }
  accStopSync();
  const C = DocVault;
  if (!ctx.local && !ACC.email) ACC.email = (await C.driveUser(ctx.drive).catch(() => null))?.email || '';
  const prefix = accIsLocal() ? `${accMode()}-` : '';
  const sheets = new C.AccountingClient(ctx.drive, { sheetsApiBase: ctx.sheetsApiBase });
  sheets.user = accUser();
  const o = await C.openJsonBook(ctx.drive, ctx.rootId, {
    persistFor: (id) => new C.IdbPersist(C.idbNameOf(prefix + id)),
    sheets,
    user: accUser(),
    source: 'web',
    devicePrefix: 'web',
    today: accToday(),
    onProgress: say,
  });
  if (!ctx.local) dv.config = await C.loadConfig(ctx.drive, ctx.rootId).catch(() => dv.config);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  ACC.book = { key, store: o.store, settings: o.settings };
  accStartSync(o.store);
  if (o.migrated) {
    const n = Object.values(o.migrated.counts).reduce((s, x) => s + x.n, 0);
    toast(`Đã nâng cấp sổ: ${n} bản ghi từ Google Sheets đã chuyển sang sổ mới (khớp số dòng và tổng tiền). File Sheets cũ được đổi tên, không bị xoá.`, 'ok');
  }
  return ACC.book;
}

// ---------- đồng bộ ngầm ----------
// Khi mở trang, khi quay lại tab, khi có mạng trở lại, 2 giây sau mỗi lần lưu (JsonStore tự hẹn), mỗi 60 giây.
function accStartSync(store) {
  const run = () => store.sync();
  ACC.sync = {
    timer: setInterval(() => document.visibilityState === 'visible' && run(), 60_000),
    onVis: () => document.visibilityState === 'visible' && run(),
    onOnline: run,
    offStatus: store.onStatus((st) => accPaintSync(st)),
    offChange: store.onChange((c) => c.remote && accRemoteChanged()),
  };
  document.addEventListener('visibilitychange', ACC.sync.onVis);
  window.addEventListener('online', ACC.sync.onOnline);
}
function accStopSync() {
  const s = ACC.sync;
  if (!s) return;
  clearInterval(s.timer);
  document.removeEventListener('visibilitychange', s.onVis);
  window.removeEventListener('online', s.onOnline);
  s.offStatus();
  s.offChange();
  ACC.sync = null;
}
/** Ô "Hồ sơ" của nhật ký thu chi: chứng từ (link cũ), hợp đồng đầu tiên, và số file nếu nhiều hơn. */
function accFilesCell(r) {
  const files = r.files || [];
  const inv = r.docUrl || (files.find((f) => f.kind === 'invoice') || {}).url;
  const ct = files.find((f) => f.kind === 'contract');
  const parts = [];
  if (inv) parts.push(`<a href="${esc(inv)}" target="_blank" rel="noopener">Mở hồ sơ</a>`);
  if (ct) parts.push(`<a href="${esc(ct.url)}" target="_blank" rel="noopener">Hợp đồng</a>`);
  if (files.length > 1) parts.push(`<span class="muted">${files.length} file</span>`);
  return parts.length ? parts.join('<br>') : '<span class="muted">—</span>';
}
/** Chấm trạng thái đồng bộ: Đã đồng bộ · Đang đồng bộ… · n khoản chưa gửi · Lỗi: … */
function accSyncView(st) {
  const local = accIsLocal();
  const pend = st.pending ? `${st.pending} khoản chưa ${local ? 'lưu vào thư mục' : 'gửi'}` : '';
  if (st.phase === 'syncing') return { cls: 'busy', text: 'Đang đồng bộ…', title: pend };
  if (st.phase === 'error') return { cls: 'err', text: `Lỗi: ${st.error || 'không đồng bộ được'}`, title: st.needsLogin ? 'Bấm để đăng nhập Google lại' : 'Bấm để thử lại' };
  if (st.phase === 'offline') return { cls: 'warn', text: pend || 'Đang offline', title: st.error || '' };
  if (st.pending) return { cls: 'warn', text: pend, title: 'Bấm để gửi ngay' };
  const when = st.lastSync ? ` · ${new Date(st.lastSync).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : '';
  return { cls: 'ok', text: local ? (accIsTrial() ? 'Đã lưu trong trình duyệt' : 'Đã lưu vào thư mục') : `Đã đồng bộ${when}`, title: 'Bấm để đồng bộ ngay' };
}
/** scope: trang đang dựng chưa gắn vào màn hình (router dựng trong khung riêng) thì vẽ trong khung đó. */
function accPaintSync(st, scope = document) {
  const v = accSyncView(st);
  $$('[data-el=sync]', scope).forEach((el) => {
    el.className = `acc-sync ${v.cls}`;
    el.textContent = v.text;
    el.title = v.title;
  });
}
async function accSyncNow(store) {
  if (store.status.needsLogin) await dvSession(true);
  const st = await store.sync();
  if (st.phase === 'error') toast(st.error, 'error');
  return st;
}
/** Máy khác vừa ghi: vẽ lại trang — trừ khi đang mở form sửa (khi đó chỉ hiện thanh "Tải lại"). */
function accRemoteChanged() {
  accDirty();
  if (!/^#\/acc/.test(location.hash)) return;
  const editing = $('.modal-wrap') || (document.activeElement && document.activeElement.closest && document.activeElement.closest('form'));
  if (!editing) return route();
  const bar = $('[data-el=remote]');
  if (!bar) return;
  bar.innerHTML = `<div class="banner small acc-remote">Có thay đổi mới từ máy khác — <button class="btn sm" type="button" data-act="remote-reload">Tải lại</button></div>`;
  $('[data-act=remote-reload]', bar).onclick = () => route();
}

/** Ngày sinh bút toán cuối kỳ tới: hết tháng của hôm nay hoặc chứng từ muộn nhất. */
function accThrough(book) {
  let d = accToday();
  for (const i of book.invoices) if (i.date > d) d = i.date;
  for (const o of book.others) if (o.date > d) d = o.date;
  return DocVault.monthEnd(d);
}

/** Book + bút toán: đọc từ dữ liệu trên máy (không gọi mạng), tính lại khi sổ đổi. */
async function accData(ctx) {
  const store = ctx.acc;
  const book = store.bookSync();
  const c = ACC.cache;
  if (c && c.book === book) return c;
  const role = await store.role().catch(() => 'accountant');
  const build = DocVault.buildJournal(book, { through: accThrough(book) });
  ACC.cache = { book, build, role };
  return ACC.cache;
}
/** Gọi sau mỗi lần ghi sổ (giữ cho code cũ — Book tự đổi theo sổ). */
function accDirty() {
  ACC.cache = null;
}

/** Menu con Kế toán cho trang không qua accOpen (Thu chi trong chế độ nhúng). */
const accNavHtml = (tab) =>
  `<nav class="acc-nav">${accTabs().map(([k, href, label]) => `<a href="${href}" class="${k === tab ? 'active' : ''}">${label}</a>`).join('')}</nav>`;

/**
 * Dựng khung trang Kế toán (tiêu đề + menu con) và mở sổ.
 * Trả về { ctx, settings, body, book, build, role, canEdit, sid, store } — hoặc null nếu đã hiện màn hình khác.
 */
async function accOpen(root, tab) {
  root.innerHTML = `<div class="page-h"><div><h1>Kế toán</h1><div class="sub" data-el="sub">${accSimple() ? 'Ghi thu chi kèm hồ sơ chứng từ.' : 'Hoá đơn, góp vốn, tài sản cố định → báo cáo tài chính và số liệu thuế.'}</div></div>
    <div class="actions" data-el="head-actions"></div></div>
    <div data-el="remote"></div><div data-el="demo"></div>
    <nav class="acc-nav" data-el="acc-nav"></nav>
    <div data-el="body"><div class="card muted">Đang mở sổ…</div></div>`;
  const body = $('[data-el=body]', root);

  const status = accIsLocal() && !accIsTrial() ? null : await api('GET', '/gdrive').catch(() => null);
  // Chưa chọn nơi lưu và chưa kết nối Drive: vào dùng thử luôn để thấy giao diện ngay.
  if (!accMode() && (!status || !status.connected) && accTrialSupported()) accUseTrial();
  // Đang dùng thử mà Drive đã kết nối: chuyển sổ lên Drive (chép dữ liệu dùng thử sang).
  const moveErr = await accAutoDrive(status, (msg) => (body.innerHTML = `<div class="card muted">${esc(msg)}</div>`));
  if (moveErr) accAutoDriveBanner($('[data-el=remote]', root), moveErr);
  const local = accIsLocal();
  if (!local && (!status || !status.connected)) {
    accRenderNoDrive(body, `<h2>Google Drive</h2><p>Sổ lưu trên Google Drive của công ty — dùng chung với app điện thoại, chia sẻ được cho giám đốc. Hãy kết nối Google Drive trước.</p>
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
  let opened;
  try {
    opened = await accBook(ctx, (msg) => (body.innerHTML = `<div class="card muted">${esc(msg)}</div>`));
  } catch (err) {
    console.error(err);
    body.innerHTML = `<div class="card"><h2>Chưa mở được sổ</h2><div class="banner warn small">${esc(err.message)}</div>
      ${err.name === 'MigrateError' ? '<p class="small muted">Sổ Google Sheets cũ vẫn còn nguyên. Hãy báo lại lỗi này; không có dữ liệu nào bị đổi.</p>' : ''}
      ${/Sheets API/i.test(err.message) ? '<p class="small muted">Lần nâng cấp sổ này cần Google Sheets API (chỉ một lần). Bật Google Sheets API cho dự án Google Cloud rồi thử lại.</p>' : ''}
      <div class="actions"><button class="btn primary" type="button" data-act="retry">Thử lại</button><button class="btn" type="button" data-act="mode">Đổi nơi lưu…</button></div></div>`;
    $('[data-act=retry]', body).onclick = () => route();
    $('[data-act=mode]', body).onclick = () => accModeDialog();
    return null;
  }
  const store = opened.store;
  ctx.acc = store;
  const settings = opened.settings;
  if (!ctx.local && !accMode()) accSetMode('drive'); // đã dùng sổ trên Drive: lần sau phiên hết hạn thì hỏi đăng nhập lại
  const { book, build, role } = await accData(ctx);
  const c = book.company;
  const canEdit = role === 'accountant';
  // Chủ thư mục gốc (người lập sổ) hay nhân viên được chia sẻ (members.ts): nhân viên không xoá / tạo lại dữ liệu cả sổ.
  const isOwner = ctx.local ? true : await accIsOwner(ctx);
  if (!canEdit) root.classList.add('acc-ro');
  $('[data-el=sub]', root).innerHTML = `<b>${esc(c.name || 'Chưa đặt tên công ty')}</b>${c.taxCode ? ` · MST ${esc(c.taxCode)}` : ''} · ${c.regime === 'tt132' ? 'TT 132 (DN siêu nhỏ)' : 'TT 133 (DN nhỏ và vừa)'} · ${c.entity === 'cp' ? 'Công ty cổ phần' : 'Công ty TNHH'}
    · ${c.lockedThrough ? `🔒 đã khoá sổ tới ${accD(c.lockedThrough)}` : 'chưa khoá kỳ nào'}
    · <span class="chip-role ${canEdit ? '' : 'ro'}">${canEdit ? (isOwner ? 'Kế toán' : 'Nhân viên — nhập liệu') : isOwner ? 'Giám đốc — chỉ xem' : 'Chỉ xem'}</span>`;
  $('[data-el=sub]', root).insertAdjacentHTML(
    'beforeend',
    ctx.local
      ? accIsTrial()
        ? `<div class="banner small" style="margin-top:6px">🧪 <b>Dùng thử</b> — sổ đang lưu tạm trong trình duyệt này. <button class="btn sm primary" type="button" data-act="save-local">Lưu ra Desktop…</button> để giữ sổ trong một thư mục trên máy. <a href="javascript:void 0" data-act="mode">Nơi lưu khác</a></div>`
        : `<div class="small muted">💻 Offline · sổ lưu trong thư mục <code>${esc(ctx.rootName)}/.data</code> trên máy này (bấm “Xuất Excel” để có file Excel). <a href="javascript:void 0" data-act="mode">Đổi nơi lưu</a></div>`
      : ` · <a href="javascript:void 0" data-act="mode" title="Google Drive hoặc thư mục trên máy (offline)">☁ Drive — đổi nơi lưu</a>`
  );
  $('[data-el=head-actions]', root).innerHTML = `<button class="acc-sync" type="button" data-el="sync" data-act="sync"></button>
    <button class="btn" type="button" data-act="export" title="Tạo file Excel đầy đủ, dễ đọc — chạy cả khi offline">${icon('download')}Xuất Excel</button>`;
  accPaintSync(store.status, root);
  $('[data-act=sync]', root).onclick = (e) => busy(e.currentTarget, () => accSyncNow(store));
  $('[data-act=export]', root).onclick = () => accExportModal({ ctx, settings, book, build, store });
  $('[data-act=mode]', root).onclick = () => accModeDialog();
  const saveLocal = $('[data-act=save-local]', root);
  if (saveLocal) saveLocal.onclick = (e) => busy(e.target, async () => {
    if (await accPickFolder()) route();
  });
  if (store.hasDemo()) {
    $('[data-el=demo]', root).innerHTML = `<div class="banner warn acc-demo">🧪 Đang xem <b>dữ liệu mẫu</b> để làm quen${canEdit && isOwner ? ` — <button class="btn sm" type="button" data-act="demo-del">Xoá dữ liệu mẫu</button>` : ''}</div>`;
    const del = $('[data-act=demo-del]', root);
    if (del) del.onclick = (e) => accDemoDelete({ ctx, store, book }, e.target);
  } else if (c.name === ACC_SAMPLE_NAME && tab !== 'setup') {
    $('[data-el=sub]', root).insertAdjacentHTML('beforeend', `<div class="small" style="margin-top:4px">✎ Đang dùng thông tin công ty mẫu — <a href="#/acc/setup">nhập tên, MST công ty</a> khi tiện.</div>`);
  }
  // Ghi từ máy offline vào kỳ đã khoá (task5.md 6.5): không chặn, chỉ báo để kế toán xem lại.
  if (canEdit && store.flags.length) {
    const fl = store.flags;
    $('[data-el=remote]', root).insertAdjacentHTML('beforeend', `<div class="banner warn small acc-flags">⚠ ${fl.length} chứng từ được ghi từ máy offline vào kỳ đã khoá:
      <ul>${fl.slice(0, 8).map((f) => `<li>${accD(f.date)} · ${esc(f.action || f.t)} — ${esc(f.user || '?')} (khoá tới ${accD(f.lockedThrough)})</li>`).join('')}${fl.length > 8 ? `<li>… và ${fl.length - 8} chứng từ khác</li>` : ''}</ul>
      Kiểm tra lại báo cáo kỳ đó (mở khoá nếu cần lập lại). <button class="btn sm" type="button" data-act="flags-ok">Đã xem</button></div>`);
    $('[data-act=flags-ok]', root).onclick = (e) => busy(e.target, async () => {
      await store.clearFlags();
      e.target.closest('.acc-flags').remove();
    });
  }
  $('[data-el=acc-nav]', root).innerHTML = accTabs().filter(([k]) => k !== 'stock' || c.trade || book.items.length)
    .filter(([k]) => canEdit || !['close', 'setup'].includes(k))
    .map(([k, href, label]) => `<a href="${href}" class="${k === tab ? 'active' : ''}">${label}</a>`)
    .join('');
  body.innerHTML = '';
  return { ctx, settings, body, book, build, role, canEdit, isOwner, sid: settings.spreadsheetId, store };
}

// ---------- Xuất Excel (task5.md 6.7) ----------
function accExportModal(a, acct = 'all', period = '') {
  const C = DocVault;
  const book = a.book;
  const years = [...new Set([...book.invoices, ...book.others, ...book.payments].map((x) => x.date.slice(0, 4)).filter(Boolean))].sort().reverse();
  const opts = years
    .map((y) => `<optgroup label="${y}">${accOpts([[`y:${y}`, `Năm ${y}`], ...[4, 3, 2, 1].map((q) => [`q:${y}:${q}`, `Quý ${q}/${y}`]), ...Array.from({ length: 12 }, (_, i) => 12 - i).map((m) => [`m:${y}:${m}`, `Tháng ${m}/${y}`])], period)}</optgroup>`)
    .join('');
  const m = modal('Xuất Excel (.xlsx)', `<form data-el="exp">
    <label class="f"><span>Phạm vi</span><select name="period"><option value="all">Mọi kỳ</option>${opts}</select></label>
    <label class="f"><span>Tài khoản tiền</span><select name="account">${accOpts([['all', 'Tất cả tài khoản'], ...C.cashAccountSummary(book, C.cashJournal(book), []).map((x) => [x.id, `${x.label}${x.account && x.account.owner === 'personal' ? ' · cá nhân' : ''}`])], acct)}</select></label>
    <div class="acc-choice"><span>Nội dung</span>
      <label class="check"><input type="radio" name="scope" value="cash" ${accSimple() ? 'checked' : ''}> <span><b>Thu chi</b> — nhật ký thu chi + tổng hợp theo tháng</span></label>
      <label class="check"><input type="radio" name="scope" value="full" ${accSimple() ? '' : 'checked'}> <span><b>Toàn bộ sổ</b> — thêm hoá đơn, thanh toán, vốn góp, TSCĐ, kho, nhật ký chung, cân đối số phát sinh</span></label></div>
    ${a.ctx.local ? '' : `<label class="check"><input type="checkbox" name="drive"> <span>Lưu một bản lên Google Drive (<code>${esc(a.ctx.rootName || 'PSI_DOCS')}/${C.ACCOUNTING_FOLDER_NAME}/Xuat_Excel</code>) để giám đốc mở xem ngay trong Drive</span></label>`}
    <p class="small muted">File tạo ngay trên máy (dùng được cả khi offline). Bản xuất chỉ để xem — sửa trong file không thay đổi sổ.</p>
    <div class="form-foot"><button class="btn primary" type="submit">${icon('download')}Tạo file Excel</button></div></form>`);
  const form = $('[data-el=exp]', m.el);
  // Chọn một tài khoản: chỉ xuất thu chi của tài khoản đó ("Toàn bộ sổ" không tách được theo tài khoản)
  const syncScope = () => {
    const one = form.account.value !== 'all';
    const full = $('input[name=scope][value=full]', form);
    full.disabled = one;
    full.closest('label').classList.toggle('muted', one);
    if (one) $('input[name=scope][value=cash]', form).checked = true;
  };
  form.account.onchange = syncScope;
  syncScope();
  form.onsubmit = (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    busy(btn, async () => {
      btn.textContent = 'Đang tạo file…';
      await new Promise((r) => setTimeout(r, 30)); // cho trình duyệt vẽ chữ "Đang tạo file…"
      const per = form.period.value === 'all' ? null : accPeriodOf(form.period.value, book);
      const range = C.exportRange(book, per ? per.from : '', per ? per.to : '', accToday());
      const bytes = C.bookWorkbook(book, {
        from: range.from,
        to: range.to,
        scope: ($('input[name=scope]:checked', form) || {}).value === 'full' ? 'full' : 'cash',
        account: form.account.value === 'all' ? undefined : form.account.value,
        tags: dvTags(),
        meta: { company: book.company, preparedBy: a.store.user || '', preparedAt: new Date().toLocaleString('vi-VN', { hour12: false }), log: await a.store.readLog() },
      });
      const one = form.account.value === 'all' ? '' : form.account.selectedOptions[0].textContent;
      const name = C.bookExportName(book.company, range.from, range.to, one);
      accDownload(bytes, name);
      if (form.drive && form.drive.checked) {
        btn.textContent = 'Đang lưu lên Drive…';
        const folderId = await a.ctx.drive.ensurePath(a.ctx.rootId, [C.ACCOUNTING_FOLDER_NAME, 'Xuat_Excel']);
        const fname = C.uniqueName(name, await a.ctx.drive.namesIn(folderId));
        const up = await a.ctx.drive.uploadFile({ name: fname, parentId: folderId, data: bytes, mimeType: C.XLSX_MIME, description: 'Kế toán · bản xuất Excel để xem' });
        await a.store.log(a.sid, 'Xuất Excel lên Drive', `${fname}${up.webViewLink ? ` — ${up.webViewLink}` : ''}`);
        toast(`Đã tải file và lưu một bản lên Drive: ${C.ACCOUNTING_FOLDER_NAME}/Xuat_Excel/${fname}`, 'ok');
      } else toast(`Đã tạo ${name}.`, 'ok');
      m.close();
    }).finally(() => {
      btn.innerHTML = `${icon('download')}Tạo file Excel`;
    });
  };
}

// ---------- dữ liệu mẫu, xoá dữ liệu (task5.md 6.8) ----------
/** Lần đầu nhập thật mà sổ còn dữ liệu mẫu: hỏi xoá trước. Trả về true nếu tiếp tục mở form nhập. */
function accDemoGate(a) {
  const s = a.ctx.acc;
  if (!s || !s.hasDemo || !s.hasDemo() || s.demoKeep) return Promise.resolve(true);
  return new Promise((resolve) => {
    const m = modal('Sổ đang có dữ liệu mẫu', `<p>Xoá dữ liệu mẫu trước khi nhập thật?</p>
      <p class="small muted">Dữ liệu mẫu chỉ để làm quen. Chọn “Giữ lại” thì lần sau không hỏi nữa — xoá lúc nào cũng được ở Thiết lập → Dữ liệu.</p>
      <div class="form-foot"><button class="btn" type="button" data-act="keep">Giữ lại</button><button class="btn primary" type="button" data-act="del">Xoá rồi nhập</button></div>`);
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      m.close();
      resolve(v);
    };
    $('.x', m.el).addEventListener('click', () => finish(false));
    $('[data-act=keep]', m.el).onclick = () => s.setDemoKeep(true).finally(() => finish(true));
    $('[data-act=del]', m.el).onclick = (e) => busy(e.target, async () => {
      await s.removeDemo({ withRefs: true });
      accDirty();
      $$('[data-el=demo]').forEach((el) => (el.innerHTML = ''));
      toast('Đã xoá dữ liệu mẫu.', 'ok');
      finish(true);
    });
  });
}

/** Xoá mọi bản ghi mẫu; bản ghi thật đang trỏ tới bản ghi mẫu thì hỏi xoá kèm (mặc định) hay giữ. */
function accDemoDelete(a, btn) {
  const s = a.store || a.ctx.acc;
  const refs = s.demoRefs();
  const run = (withRefs) => busy(btn, async () => {
    const n = await s.removeDemo({ withRefs });
    accDirty();
    toast(`Đã xoá ${n} bản ghi mẫu. Máy khác cũng xoá theo khi đồng bộ.`, 'ok');
    route();
  });
  if (!refs.length) {
    if (confirm('Xoá toàn bộ dữ liệu mẫu? Dữ liệu bạn đã nhập thật được giữ nguyên.')) run(true);
    return;
  }
  const m = modal('Xoá dữ liệu mẫu', `<p>Có <b>${refs.length}</b> bản ghi bạn nhập thật đang gắn với dữ liệu mẫu:</p>
    <ul class="small">${refs.slice(0, 12).map((r) => `<li>${esc(r.label)}</li>`).join('')}${refs.length > 12 ? `<li>… và ${refs.length - 12} bản ghi khác</li>` : ''}</ul>
    <label class="check"><input type="radio" name="refs" value="1" checked> <span><b>Xoá kèm</b> (đề xuất) — thanh toán / TSCĐ của hoá đơn mẫu bị xoá, dòng hàng bỏ liên kết mặt hàng mẫu</span></label>
    <label class="check"><input type="radio" name="refs" value="0"> <span><b>Giữ lại</b> — có thể báo lỗi "thanh toán trỏ tới hoá đơn không có" ở trang Khoá sổ</span></label>
    <div class="form-foot"><button class="btn danger" type="button" data-act="ok">Xoá dữ liệu mẫu</button></div>`);
  $('[data-act=ok]', m.el).onclick = () => {
    const withRefs = ($('input[name=refs]:checked', m.el) || {}).value !== '0';
    m.close();
    run(withRefs);
  };
}

/** Xoá toàn bộ dữ liệu thu chi / kế toán (giữ thông tin công ty, chứng từ trên Drive). Gõ XOA để xác nhận. */
function accTruncateModal(a) {
  const s = a.store || a.ctx.acc;
  const m = modal('Xoá toàn bộ dữ liệu', `<p>Xoá <b>mọi</b> khoản thu chi, hoá đơn, vốn góp, TSCĐ, kho, bút toán tay… của sổ.</p>
    <ul class="small"><li>Giữ thông tin công ty và các file chứng từ đã lưu trên Drive.</li>
      <li><b>Các máy khác (điện thoại, máy tính khác) cũng bị xoá theo</b> khi đồng bộ.</li>
      <li>Không tự tạo lại dữ liệu mẫu — muốn xem lại thì bấm “Tạo dữ liệu mẫu”.</li></ul>
    <label class="f"><span>Gõ <b>XOA</b> để xác nhận</span><input type="text" name="confirm" autocomplete="off"></label>
    <div class="form-foot"><button class="btn danger" type="button" data-act="ok" disabled>Xoá toàn bộ dữ liệu</button></div>`);
  const input = $('input[name=confirm]', m.el);
  const ok = $('[data-act=ok]', m.el);
  input.oninput = () => (ok.disabled = input.value.trim().toUpperCase() !== 'XOA');
  ok.onclick = () => busy(ok, async () => {
    await s.truncateAll();
    accDirty();
    m.close();
    toast('Đã xoá toàn bộ dữ liệu. Thông tin công ty được giữ lại.', 'ok');
    if (location.hash === '#/acc') route();
    else location.hash = '#/acc';
  });
  input.focus();
}

/**
 * Khôi phục về bản sao đầu ngày (yesterday.json — app tự lưu lần mở đầu tiên mỗi ngày): xem trước số dòng thay đổi,
 * xác nhận, sau khi xong cho hoàn tác.
 */
async function accRestoreModal(a, btn) {
  const s = a.store || a.ctx.acc;
  const day = (d) => `${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}`;
  let pv;
  await busy(btn, async () => {
    await s.sync();
    pv = await s.previewRestore();
  });
  if (pv === undefined) return; // lỗi đã báo
  if (!pv) return toast('Chưa có bản sao. App tự lưu bản sao lần đầu mở mỗi ngày.');
  if (!pv.added && !pv.removed && !pv.changed) return toast(`Sổ đang giống bản sao đầu ngày ${day(pv.day)}, không có gì để khôi phục.`, 'ok');
  const time = new Date(pv.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const rows = pv.tables.map((x) => `<tr><td>${esc(x.label)}</td><td class="right">${x.added}</td><td class="right">${x.removed}</td><td class="right">${x.changed}</td></tr>`).join('');
  const m = modal(`Khôi phục về đầu ngày ${day(pv.day)}`, `<p>Sổ sẽ trở về bản sao lưu lúc <b>${time}</b> ngày <b>${day(pv.day)}</b>.</p>
    <table class="t small"><thead><tr><th>Bảng</th><th class="right">Lấy lại</th><th class="right">Bỏ đi</th><th class="right">Trả lại như cũ</th></tr></thead><tbody>${rows}</tbody></table>
    <ul class="small"><li>Mọi thứ nhập sau lúc đó, <b>trên mọi máy</b>, sẽ mất.</li><li>Có thể hoàn tác ngay sau khi khôi phục.</li></ul>
    <div class="form-foot"><button class="btn danger" type="button" data-act="ok">Khôi phục</button></div>`);
  const ok = $('[data-act=ok]', m.el);
  ok.onclick = () => busy(ok, async () => {
    const r = await s.restoreDaily();
    accDirty();
    m.close();
    if (!r) return toast('Chưa có bản sao để khôi phục.');
    route();
    const u = modal('Đã khôi phục', `<p>Sổ đã về đầu ngày <b>${day(r.day)}</b>. Máy khác đổi theo khi đồng bộ.</p>
      <div class="form-foot"><button class="btn" type="button" data-act="undo">Hoàn tác khôi phục</button></div>`);
    const undo = $('[data-act=undo]', u.el);
    undo.onclick = () => busy(undo, async () => {
      await s.undoRestore(r.before);
      accDirty();
      u.close();
      toast('Đã hoàn tác khôi phục.', 'ok');
      route();
    });
  });
}

/** Khung "Dữ liệu" ở Thiết lập. */
/** Mình là chủ thư mục gốc đang dùng (nhớ theo thư mục; lỗi mạng → coi như chủ, Drive vẫn tự chặn quyền). */
async function accIsOwner(ctx) {
  ACC.owner ||= {};
  if (!(ctx.rootId in ACC.owner)) ACC.owner[ctx.rootId] = (await DocVault.rootAccess(ctx.drive, ctx.rootId).catch(() => ({ owner: true }))).owner;
  return ACC.owner[ctx.rootId];
}
function accDataCardHtml(store) {
  return `<div class="card acc-w" id="acc-data"><h2>Dữ liệu</h2>
    <p class="small muted">${store.hasDemo() ? 'Sổ đang có <b>dữ liệu mẫu</b> (để làm quen) — xoá khi bắt đầu nhập thật.' : 'Dữ liệu mẫu giúp xem thử Thu chi, báo cáo, Xuất Excel.'} Áp dụng cho cả Thu chi lẫn Kế toán, trên mọi máy dùng chung sổ.</p>
    ${typeof store.restoreDaily === 'function' ? `<p class="small muted">Mỗi ngày, lần đầu mở web / app sẽ tự lưu một bản sao của sổ. Lỡ xoá hoặc nhập sai thì đưa cả sổ về bản sao đó.</p>
    <div class="actions"><button class="btn" type="button" data-act="restore">Khôi phục về đầu ngày</button></div>` : ''}
    <div class="actions">${store.hasDemo() ? '<button class="btn" type="button" data-act="demo-del">Xoá dữ liệu mẫu</button>' : '<button class="btn" type="button" data-act="demo-add">Tạo dữ liệu mẫu</button>'}
      <span style="flex:1"></span><button class="btn danger" type="button" data-act="truncate">Xoá toàn bộ dữ liệu</button></div></div>`;
}
function accBindDataCard(a, scope) {
  const s = a.store;
  const add = $('[data-act=demo-add]', scope);
  if (add) add.onclick = (e) => busy(e.target, async () => {
    const n = await s.createDemo(accToday());
    accDirty();
    toast(`Đã tạo ${n} bản ghi mẫu.`, 'ok');
    route();
  });
  const del = $('[data-act=demo-del]', scope);
  if (del) del.onclick = (e) => accDemoDelete(a, e.target);
  const tr = $('[data-act=truncate]', scope);
  if (tr) tr.onclick = () => accTruncateModal(a);
  const rs = $('[data-act=restore]', scope);
  if (rs) rs.onclick = (e) => accRestoreModal(a, e.target);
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
      <span class="small muted">Mọi giao dịch của sổ, mỗi dòng một giao dịch kèm link hồ sơ — app tự tính từ chứng từ.</span></div>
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
async function viewAccSimpleLog(root, query = {}) {
  const a = await accOpen(root, 'log');
  if (!a) return;
  const C = DocVault;
  const rows = C.cashJournal(a.book);
  const years = [...new Set(rows.map((r) => r.date.slice(0, 4)))].sort().reverse();
  // acct: 'all' = tổng (mọi tài khoản), hoặc ID tài khoản, '' = ngân hàng chưa gán (task6.md §4)
  const f = { period: query.p || 'all', q: '', acct: query.tk ?? 'all' };
  a.body.innerHTML = `<div class="acc-toolbar">
      ${a.canEdit ? `<div class="actions"><button class="btn primary" type="button" data-act="thu">＋ Thu</button><button class="btn primary" type="button" data-act="chi">＋ Chi</button></div>` : '<div></div>'}
      <div class="filters">
      <select data-f="period"><option value="all">Mọi kỳ</option>${years.map((y) => `<optgroup label="${y}">${accOpts([[`y:${y}`, `Năm ${y}`], ...[4, 3, 2, 1].map((q) => [`q:${y}:${q}`, `Quý ${q}/${y}`]), ...Array.from({ length: 12 }, (_, i) => 12 - i).map((m) => [`m:${y}:${m}`, `Tháng ${m}/${y}`])], f.period)}</optgroup>`).join('')}</select>
      <input type="search" data-f="q" placeholder="Tìm nội dung, đối tác…"></div></div>
    <div class="acc-acct-filter" data-el="accts"></div>
    <div class="grid stats" data-el="stats"></div>
    <div class="card acc-acct-sum" data-el="sum"></div>
    <div class="card"><div class="table-wrap" data-el="list"></div>
      <p class="small muted">Web và app điện thoại dùng chung sổ này — nhập ở đâu cũng đồng bộ. Bấm vào một dòng để sửa số tiền, tài khoản… hoặc xoá. Cần bút toán, báo cáo tài chính, tờ khai thuế? Bật <a href="#/acc/setup">chế độ kế toán đầy đủ</a> — dữ liệu đã ghi dùng tiếp, không nhập lại.</p></div>`;
  const list = $('[data-el=list]', a.body);
  const stat = (cls, ic, n, l) => `<div class="stat ${cls}"><div class="ico">${icon(ic)}</div><div><div class="n">${n}</div><div class="l">${l}</div></div></div>`;
  const accounts = C.cashAccountList(a.book, { archived: true });
  const accById = new Map(accounts.map((x) => [x.id, x]));
  const accName = (id) => (id === undefined ? '' : C.cashAccountLabel(accById.get(id)));
  const render = () => {
    const per = f.period === 'all' ? null : accPeriodOf(f.period, a.book);
    const q = C.slugify(f.q, 100);
    const inPeriod = rows
      .filter((r) => !per || (r.date >= per.from && r.date <= per.to))
      .filter((r) => !q || C.slugify(`${r.type} ${C.cashTagLabel(r.tag || '', dvTags())} ${r.docNo} ${r.party} ${r.memo} ${accName(r.accountId)}`, 400).includes(q));
    const sums = C.cashAccountSummary(a.book, rows, inPeriod, per ? per.to : '99991231');
    if (f.acct !== 'all' && !sums.some((x) => x.id === f.acct)) f.acct = 'all';
    const shown = f.acct === 'all' ? inPeriod : inPeriod.filter((r) => r.accountId === f.acct);
    const { thu, chi } = C.cashTotals(shown);
    // Hàng nút lọc: Tổng | Tiền mặt | VCB •3456 | TCB •7788 (cá nhân) | Chưa gán · ⚙ Tài khoản
    $('[data-el=accts]', a.body).innerHTML = `<div class="acc-accts" role="tablist">
      <button type="button" role="tab" class="acc-acct ${f.acct === 'all' ? 'sel' : ''}" data-acct="all">Tổng</button>
      ${sums.map((x) => `<button type="button" role="tab" class="acc-acct ${f.acct === x.id ? 'sel' : ''} ${x.account && x.account.owner === 'personal' ? 'personal' : ''} ${x.id === '' ? 'unassigned' : ''}" data-acct="${esc(x.id)}">${x.account ? (x.account.kind === 'cash' ? '💵' : x.account.owner === 'personal' ? '👤' : '🏦') : '❔'} ${esc(x.label)}${x.account && x.account.owner === 'personal' ? ' · cá nhân' : ''}</button>`).join('')}
      ${a.canEdit ? '<button type="button" class="acc-acct add" data-act="accts">⚙ Tài khoản</button>' : ''}</div>`;
    $$('[data-acct]', a.body).forEach((b) => (b.onclick = () => { f.acct = b.dataset.acct; render(); }));
    const manage = $('[data-act=accts]', a.body);
    if (manage) manage.onclick = () => accAccountsManage(a, () => { accDirty(); route(); });
    const one = f.acct === 'all' ? null : sums.find((x) => x.id === f.acct);
    const company = sums.filter((x) => !x.account || x.account.owner !== 'personal');
    const personal = sums.filter((x) => x.account && x.account.owner === 'personal');
    $('[data-el=stats]', a.body).innerHTML = `${stat('t-ok', 'inbox', `${accMoney(thu)} ₫`, 'Tổng thu')}${stat('t-seal', 'send', `${accMoney(chi)} ₫`, 'Tổng chi')}
      ${stat(thu - chi >= 0 ? 't-violet' : 't-seal', 'coins', `${accMoney(thu - chi)} ₫`, 'Chênh lệch thu − chi')}${
        one
          ? stat('', 'coins', `${accMoney(one.balance)} ₫`, `Số dư ${esc(one.label)}${per ? ` tới ${accD(per.to)}` : ''}`)
          : stat('', 'coins', `${accMoney(a.build.index.balance(['111', '112'], per ? per.to : accToday()))} ₫`, 'Tiền của công ty (tiền mặt + ngân hàng)') // gồm cả số dư đầu kỳ của sổ
      }`;
    // Bảng nhỏ "Số dư theo tài khoản" (bấm để lọc)
    $('[data-el=sum]', a.body).innerHTML = `<table class="t acc-t"><thead><tr><th>Tài khoản</th><th class="right">Thu</th><th class="right">Chi</th><th class="right">Số dư${per ? ` tới ${accD(per.to)}` : ''}</th></tr></thead><tbody>
      ${[...company, ...personal].map((x) => `<tr class="acc-row-link ${f.acct === x.id ? 'sel' : ''}" data-acct="${esc(x.id)}"><td>${esc(x.label)}${x.account && x.account.owner === 'personal' ? ' <span class="badge signed">cá nhân</span>' : ''}${x.id === '' ? ' <span class="small muted">— khoản chuyển khoản cũ chưa chọn tài khoản</span>' : ''}</td>
        <td class="right nowrap ledger-in">${x.thu ? accMoney(x.thu) : ''}</td><td class="right nowrap ledger-out">${x.chi ? accMoney(x.chi) : ''}</td><td class="right nowrap"><b>${accMoney(x.balance)}</b></td></tr>`).join('')}
      </tbody>${personal.length ? `<tfoot><tr><td colspan="3" class="small muted">Số dư âm ở tài khoản cá nhân = công ty đang nợ chủ khoản đã chi hộ; dương = chủ đang giữ tiền của công ty.</td><td></td></tr></tfoot>` : ''}</table>
      ${a.canEdit && sums.some((x) => x.id === '' && x.n) && company.filter((x) => x.account && x.account.kind === 'bank').length === 1
        ? (() => { const only = company.find((x) => x.account && x.account.kind === 'bank'); return `<p class="small">Có khoản chuyển khoản cũ chưa chọn tài khoản. <button class="btn sm" type="button" data-act="assign" data-to="${esc(only.id)}">Gán tất cả cho ${esc(only.label)}</button></p>`; })()
        : ''}`;
    $$('[data-el=sum] [data-acct]', a.body).forEach((tr) => (tr.onclick = () => { f.acct = tr.dataset.acct; render(); }));
    const assign = $('[data-act=assign]', a.body);
    if (assign) assign.onclick = () => busy(assign, async () => {
      const n = await C.assignUnassigned(a.store, a.store.bookSync(), assign.dataset.to);
      accDirty();
      toast(`Đã gán ${n} khoản.`, 'ok');
      route();
    });
    list.innerHTML = shown.length
      ? `<table class="t acc-t"><thead><tr><th>Ngày</th><th>Nội dung</th><th>Tài khoản</th><th class="right">Thu</th><th class="right">Chi</th><th>Hồ sơ</th>${a.canEdit ? '<th></th>' : ''}</tr></thead><tbody>${shown
          .map((r) => {
            const money = (flow, cls) => (r.flow !== flow ? '' : r.open ? `<span class="muted">${accMoney(r.amount)}</span>` : `<span class="${cls}">${accMoney(r.amount)}</span>`);
            const sub = [C.cashTagLabel(r.tag || '', dvTags()), r.type, r.party, r.docNo && r.docNo !== '(chưa có số)' ? `HĐ ${r.docNo}` : ''].filter(Boolean).join(' · ');
            const acc = r.accountId === undefined ? null : accById.get(r.accountId);
            const editable = a.canEdit && r.base;
            return `<tr class="${editable ? 'acc-row-link' : ''}" ${editable ? `data-edit="${esc(r.base)}" title="Bấm để sửa"` : ''}><td class="nowrap">${accD(r.date)}</td>
              <td>${esc(r.memo || r.party || r.type)}${r.open ? ` <span class="badge signed">${esc(r.open)}</span>` : ''}<div class="small muted">${esc(sub)}</div></td>
              <td class="nowrap small">${r.accountId === undefined ? '' : `${esc(accName(r.accountId))}${acc && acc.owner === 'personal' ? ' <span class="badge signed">cá nhân</span>' : ''}`}</td>
              <td class="right nowrap">${money('Thu', 'ledger-in')}</td><td class="right nowrap">${money('Chi', 'ledger-out')}</td>
              <td class="nowrap small">${accFilesCell(r)}</td>
              ${a.canEdit ? `<td class="nowrap">${editable ? '<button class="btn sm" type="button" aria-label="Sửa">✎ Sửa</button>' : ''}</td>` : ''}</tr>`;
          })
          .join('')}</tbody><tfoot><tr><td colspan="3"><b>${shown.length} giao dịch</b></td><td class="right nowrap"><b>${accMoney(thu)}</b></td><td class="right nowrap"><b>${accMoney(chi)}</b></td><td colspan="${a.canEdit ? 2 : 1}"></td></tr></tfoot></table>`
      : `<div class="empty"><h2>Chưa có khoản thu chi nào${f.acct !== 'all' ? ' ở tài khoản này' : ''}</h2><p class="muted">Bấm “＋ Thu” hoặc “＋ Chi”, chọn ảnh / PDF chứng từ, nhập số tiền và nội dung là xong.</p></div>`;
    $$('tr[data-edit]', list).forEach((tr) =>
      tr.addEventListener('click', (e) => {
        if (e.target.closest('a')) return; // "Mở hồ sơ" vẫn mở chứng từ
        accSimpleTxModal(a, null, tr.dataset.edit);
      })
    );
  };
  $('[data-f=period]', a.body).onchange = (e) => { f.period = e.target.value; render(); };
  $('[data-f=q]', a.body).oninput = (e) => { f.q = e.target.value.trim(); render(); };
  // "Xuất Excel" chọn sẵn tài khoản + kỳ đang lọc
  const exp = $('[data-act=export]', root);
  if (exp) exp.onclick = () => accExportModal(a, f.acct, f.period);
  if (a.canEdit) {
    const open = (flow) => accDemoGate(a).then((ok) => ok && accSimpleTxModal(a, flow));
    $('[data-act=thu]', a.body).onclick = () => open('Thu');
    $('[data-act=chi]', a.body).onclick = () => open('Chi');
    if (query.add === 'thu' || query.add === 'chi') open(query.add === 'thu' ? 'Thu' : 'Chi');
    if (query.edit) accSimpleTxModal(a, null, query.edit);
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
        <div class="card"><h2>Đồng bộ</h2>
          <p class="small">Trạng thái: <button class="acc-sync" type="button" data-el="sync"></button></p>
          <p class="small muted">${a.ctx.local ? 'Sổ lưu ngay trên máy (trình duyệt / thư mục đã chọn).' : 'Sổ lưu trong thư mục <b>.data</b> của Google Drive, mỗi lần ghi là một file nhỏ. Web và app điện thoại tự đồng bộ mỗi phút; mất mạng vẫn ghi được, có mạng sẽ tự gửi.'}</p>
          <div class="actions" style="margin-top:10px"><button class="btn sm" type="button" data-act="sync-now">Đồng bộ ngay</button></div></div>
        ${a.canEdit && a.isOwner ? accDataCardHtml(a.store) : ''}
        <div class="card"><h2>Nhật ký sổ</h2><div data-el="log" class="small muted">Đang tải…</div></div>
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
      for (const name of ['Hop_dong_va_hoa_don', 'Ke_toan']) {
        const f = await a.ctx.drive.findFolder(name, a.ctx.rootId).catch(() => null);
        if (f && f.id) ids.push(f.id);
      }
      await a.ctx.acc.shareWith(ids, share.email.value, 'reader');
      await a.ctx.acc.log(a.sid, 'Mời giám đốc xem', share.email.value.trim());
      toast(`Đã chia sẻ quyền xem cho ${share.email.value.trim()}.`, 'ok');
      share.reset();
    });
  };
  accPaintSync(a.store.status, body);
  $('[data-act=sync-now]', body).onclick = (e) => busy(e.target, () => accSyncNow(a.store));
  if (a.canEdit) accBindDataCard(a, body);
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
