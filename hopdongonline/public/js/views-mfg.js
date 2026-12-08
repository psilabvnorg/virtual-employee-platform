'use strict';
/* Quản lý sản xuất (mở từ platform Quản trị doanh nghiệp: ?embed=mfg#/mfg).
   Sản phẩm kỹ thuật (sạc xe, xe điện, pin…) → BOM (linh kiện, nhà cung cấp, lead time, giá), bản vẽ kỹ thuật, tài liệu.
   Lưu cùng nơi với Kế toán (Google Drive · thư mục trên máy · dùng thử trong trình duyệt):
     <Root>/San_xuat/san_xuat.json                     — danh mục sản phẩm, BOM, nhà cung cấp
     <Root>/San_xuat/<MÃ SP>/Ban_ve | Tai_lieu/…        — file bản vẽ, tài liệu
   Lần đầu mở (chưa có san_xuat.json) tự tạo dữ liệu mẫu để xem ngay. */

const MFG_FOLDER = 'San_xuat';
const MFG_FILE = 'san_xuat.json';
const MFG_CATS = [
  ['charger', 'Sạc xe điện'],
  ['vehicle', 'Xe điện'],
  ['battery', 'Pin'],
  ['other', 'Khác'],
];
const MFG_STATUS = [
  ['dev', 'Đang phát triển'],
  ['pilot', 'Sản xuất thử'],
  ['mass', 'Sản xuất hàng loạt'],
  ['stop', 'Ngừng sản xuất'],
];
const MFG_UNITS = ['cái', 'bộ', 'm', 'kg', 'cuộn', 'tấm'];
const MFG_TABS = [
  ['products', '#/mfg', 'Sản phẩm'],
  ['suppliers', '#/mfg/suppliers', 'Nhà cung cấp'],
];
const MFG = { cache: null };

const mfgLabel = (list, k) => (list.find(([v]) => v === k) || [, k || '—'])[1];
const mfgMoney = (n) => DocVault.formatVnd(Math.round(n || 0));

// ---------- tính toán BOM ----------
/** Giá 1 dòng BOM: linh kiện là sản phẩm nội bộ (vd. pack pin trong xe) thì lấy giá BOM của sản phẩm đó. */
function mfgLinePrice(data, line, seen = new Set()) {
  if (line.productId && !seen.has(line.productId)) {
    const p = data.products.find((x) => x.id === line.productId);
    if (p) return mfgBomCost(data, p, new Set([...seen, line.productId]));
  }
  return Number(line.unitPrice) || 0;
}
function mfgLineLead(data, line, seen = new Set()) {
  if (line.productId && !seen.has(line.productId)) {
    const p = data.products.find((x) => x.id === line.productId);
    if (p) return mfgMaxLead(data, p, new Set([...seen, line.productId])) + (Number(line.leadTimeDays) || 0);
  }
  return Number(line.leadTimeDays) || 0;
}
function mfgBomCost(data, p, seen = new Set([p.id])) {
  return p.bom.reduce((s, l) => s + (Number(l.qty) || 0) * mfgLinePrice(data, l, seen), 0);
}
/** Lead time của sản phẩm = linh kiện về chậm nhất (đặt tất cả cùng lúc). */
function mfgMaxLead(data, p, seen = new Set([p.id])) {
  return p.bom.reduce((m, l) => Math.max(m, mfgLineLead(data, l, seen)), 0);
}

// ---------- mở / lưu dữ liệu (dùng chung nơi lưu với Kế toán) ----------
async function mfgOpen(root, tab, { title, sub } = {}) {
  root.innerHTML = `<div class="page-h"><div><h1>${esc(title || 'Quản lý sản xuất')}</h1><div class="sub" data-el="sub">${sub || 'Sản phẩm kỹ thuật, BOM, nhà cung cấp linh kiện, lead time, giá và bản vẽ — lưu trên Google Drive.'}</div></div>
    <div class="actions" data-el="head-actions"></div></div>
    <nav class="acc-nav">${MFG_TABS.map(([k, href, label]) => `<a href="${href}" class="${k === tab ? 'active' : ''}">${label}</a>`).join('')}</nav>
    <div data-el="body"><div class="card muted">Đang tải dữ liệu sản xuất…</div></div>`;
  const body = $('[data-el=body]', root);

  const status = accIsLocal() && !accIsTrial() ? null : await api('GET', '/gdrive').catch(() => null);
  if (!accMode() && (!status || !status.connected) && accTrialSupported()) accUseTrial();
  // Dùng chung nơi lưu với Kế toán: đang dùng thử mà Drive đã kết nối thì chuyển sổ lên Drive.
  const moveErr = await accAutoDrive(status, (msg) => (body.innerHTML = `<div class="card muted">${esc(msg)}</div>`));
  if (moveErr) accAutoDriveBanner($('[data-el=sub]', root), moveErr);
  const local = accIsLocal();
  if (!local && (!status || !status.connected)) {
    body.innerHTML = `<div class="card"><h2>Chưa kết nối Google Drive</h2><p>Dữ liệu sản xuất (BOM, bản vẽ, tài liệu) lưu trong thư mục <code>${MFG_FOLDER}</code> trên Google Drive của công ty.</p>
      <div class="actions"><a class="btn primary" href="#/settings">Kết nối ở Thiết lập</a><button class="btn" type="button" data-act="mode">Nơi lưu khác…</button></div></div>`;
    $('[data-act=mode]', body).onclick = () => accModeDialog();
    return null;
  }
  let ctx;
  try {
    ctx = await accCtx();
  } catch (err) {
    if (local && err.code === 'local-permission') {
      body.innerHTML = `<div class="card"><h2>Mở thư mục trên máy</h2><p>Cho phép app đọc / ghi thư mục <b>${esc(err.handle.name)}</b>.</p>
        <div class="actions"><button class="btn primary" type="button" data-act="grant">Cho phép</button><button class="btn" type="button" data-act="mode">Đổi nơi lưu…</button></div></div>`;
      $('[data-act=grant]', body).onclick = (e) => busy(e.target, async () => {
        if ((await err.handle.requestPermission({ mode: 'readwrite' })) === 'granted') route();
      });
    } else {
      body.innerHTML = `<div class="card"><h2>Không mở được nơi lưu</h2><p>${esc(err.message)}</p>
        <div class="actions"><button class="btn primary" type="button" data-act="mode">Chọn nơi lưu…</button></div></div>`;
    }
    $('[data-act=mode]', body).onclick = () => accModeDialog();
    return null;
  }

  const key = `${accMode()}|${ctx.rootId}`;
  if (!MFG.cache || MFG.cache.key !== key) {
    const folderId = await ctx.drive.findOrCreateFolder(MFG_FOLDER, ctx.rootId);
    const got = await ctx.drive.readJson(folderId, MFG_FILE);
    let data = got && got.data && Array.isArray(got.data.products) ? got.data : null;
    let fileId = got ? got.id : undefined;
    if (!data) {
      body.innerHTML = '<div class="card muted">Lần đầu mở: đang tạo dữ liệu mẫu (sạc xe, xe điện, pin) và bản vẽ…</div>';
      data = await mfgSeed(ctx, folderId);
      fileId = await ctx.drive.writeJson(folderId, MFG_FILE, data, fileId);
    }
    MFG.cache = { key, ctx, folderId, fileId, data };
  }
  const st = MFG.cache;
  st.ctx = ctx;
  const where = ctx.local
    ? accIsTrial()
      ? '🧪 Dùng thử — lưu tạm trong trình duyệt này'
      : `💻 Thư mục trên máy · <code>${esc(ctx.rootName)}/${MFG_FOLDER}</code>`
    : `☁ Google Drive · <code>${esc(ctx.rootName)}/${MFG_FOLDER}</code>`;
  $('[data-el=sub]', root).insertAdjacentHTML('beforeend', `<div class="small muted" style="margin-top:4px">${where} · <a href="javascript:void 0" data-act="mode">Đổi nơi lưu</a>${st.data.demo ? ' · <span class="badge signed">dữ liệu mẫu</span>' : ''}</div>`);
  $('[data-act=mode]', root).onclick = () => accModeDialog();
  body.innerHTML = '';
  return {
    ctx,
    body,
    data: st.data,
    /** Ghi lại san_xuat.json. */
    async save() {
      st.data.updatedAt = new Date().toISOString();
      st.fileId = await ctx.drive.writeJson(st.folderId, MFG_FILE, st.data, st.fileId);
    },
    /** Tải một file lên San_xuat/<mã SP>/<Ban_ve|Tai_lieu>/ — trả về { driveId, url, name }. */
    async upload(product, kind, name, data, mimeType) {
      const folderId = await ctx.drive.ensurePath(ctx.rootId, mfgFolderPath(product, kind));
      const fname = DocVault.uniqueName(name, await ctx.drive.namesIn(folderId));
      const f = await ctx.drive.uploadFile({ name: fname, parentId: folderId, data, mimeType, description: `Sản xuất · ${product.code} · ${kind === 'drawing' ? 'Bản vẽ' : 'Tài liệu'}` });
      return { driveId: f.id, url: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`, name: f.name || fname };
    },
  };
}
const mfgFolderPath = (p, kind) => [MFG_FOLDER, DocVault.slugify(p.code, 40).toUpperCase() || p.id, kind === 'drawing' ? 'Ban_ve' : 'Tai_lieu'];

// ---------- danh sách sản phẩm ----------
async function viewMfg(root, params, query) {
  const m = await mfgOpen(root, 'products');
  if (!m) return;
  const { data, body } = m;
  const f = { cat: query.cat || '' };
  $('[data-el=head-actions]', root).innerHTML = `<button class="btn primary" type="button" data-act="add">＋ Sản phẩm</button>`;
  $('[data-act=add]', root).onclick = () => mfgProductForm(m, null);

  const parts = data.products.reduce((s, p) => s + p.bom.length, 0);
  const drawings = data.products.reduce((s, p) => s + p.files.filter((x) => x.kind === 'drawing').length, 0);
  const render = () => {
    const list = data.products.filter((p) => !f.cat || p.category === f.cat);
    body.innerHTML = `
      <div class="grid stats">
        ${mfgStat('📦', data.products.length, 'Sản phẩm')}${mfgStat('🔩', parts, 'Dòng linh kiện (BOM)', 't-violet')}
        ${mfgStat('🏭', data.suppliers.length, 'Nhà cung cấp', 't-ok')}${mfgStat('📐', drawings, 'Bản vẽ kỹ thuật', 't-warn')}
      </div>
      <div class="acc-toolbar"><div class="filters"><select data-f="cat"><option value="">Mọi loại sản phẩm</option>${accOpts(MFG_CATS, f.cat)}</select></div></div>
      ${list.length ? `<div class="grid cards">${list.map((p) => mfgCard(data, p)).join('')}</div>` : `<div class="card empty"><h2>Chưa có sản phẩm</h2><p>Bấm “＋ Sản phẩm” để thêm sạc xe, xe điện, pin…</p></div>`}`;
    $('[data-f=cat]', body).onchange = (e) => {
      f.cat = e.target.value;
      render();
    };
  };
  render();
}
const mfgStat = (ico, n, l, tone = '') => `<div class="stat ${tone}"><div class="ico" style="font-size:20px">${ico}</div><div><div class="n">${n}</div><div class="l">${esc(l)}</div></div></div>`;
const MFG_EMOJI = { charger: '🔌', vehicle: '🛵', battery: '🔋', other: '⚙️' };
function mfgCard(data, p) {
  const lead = mfgMaxLead(data, p);
  const sups = new Set(p.bom.map((l) => l.supplierId).filter(Boolean)).size;
  return `<a class="card mfg-card" href="#/mfg/p/${esc(p.id)}">
    <div class="mfg-card-h"><span class="mfg-emoji">${MFG_EMOJI[p.category] || '⚙️'}</span><div><b>${esc(p.name)}</b><div class="small muted">${esc(p.code)} · v${esc(p.version || '1.0')}</div></div></div>
    <div><span class="badge">${esc(mfgLabel(MFG_CATS, p.category))}</span> <span class="badge ${p.status === 'mass' ? 'completed' : p.status === 'stop' ? 'unpaid' : 'sent'}">${esc(mfgLabel(MFG_STATUS, p.status))}</span></div>
    <dl class="mfg-dl">
      <dt>Giá BOM / sản phẩm</dt><dd><b>${mfgMoney(mfgBomCost(data, p))} ₫</b></dd>
      <dt>Lead time dài nhất</dt><dd>${lead} ngày</dd>
      <dt>Linh kiện · NCC</dt><dd>${p.bom.length} · ${sups}</dd>
      <dt>Bản vẽ · tài liệu</dt><dd>${p.files.filter((x) => x.kind === 'drawing').length} · ${p.files.filter((x) => x.kind !== 'drawing').length}</dd>
    </dl></a>`;
}

// ---------- chi tiết sản phẩm: BOM, bản vẽ, tài liệu ----------
async function viewMfgProduct(root, params) {
  const C = DocVault;
  const m = await mfgOpen(root, 'products');
  if (!m) return;
  const { data, body } = m;
  const p = data.products.find((x) => x.id === params[0]);
  if (!p) {
    body.innerHTML = '<div class="card"><h2>Không thấy sản phẩm</h2><a class="btn" href="#/mfg">← Danh sách sản phẩm</a></div>';
    return;
  }
  $('h1', root).textContent = p.name;
  $('[data-el=sub]', root).firstChild.textContent = `${p.code} · v${p.version || '1.0'} · ${mfgLabel(MFG_CATS, p.category)} · ${mfgLabel(MFG_STATUS, p.status)}${p.description ? ` — ${p.description}` : ''}`;
  $('[data-el=head-actions]', root).innerHTML = `<a class="btn ghost" href="#/mfg">← Sản phẩm</a><button class="btn" type="button" data-act="edit">Sửa sản phẩm</button><button class="btn ghost danger" type="button" data-act="del">Xoá</button>`;
  $('[data-act=edit]', root).onclick = () => mfgProductForm(m, p);
  $('[data-act=del]', root).onclick = (e) => {
    const used = data.products.filter((x) => x.bom.some((l) => l.productId === p.id));
    if (used.length) return toast(`Đang là linh kiện của ${used.map((x) => x.code).join(', ')} — bỏ khỏi BOM đó trước.`, 'error');
    if (!confirm(`Xoá sản phẩm ${p.code} — ${p.name}? File bản vẽ / tài liệu trên Drive được giữ lại.`)) return;
    busy(e.target, async () => {
      data.products.splice(data.products.indexOf(p), 1);
      await m.save();
      toast('Đã xoá sản phẩm.', 'ok');
      go('#/mfg');
    });
  };

  const supName = (id) => (data.suppliers.find((s) => s.id === id) || {}).name || '';
  const cost = mfgBomCost(data, p);
  const lead = mfgMaxLead(data, p);
  const critical = p.bom.filter((l) => lead && mfgLineLead(data, l) === lead);
  const drawings = p.files.filter((x) => x.kind === 'drawing');
  const docs = p.files.filter((x) => x.kind !== 'drawing');
  body.innerHTML = `
    <div class="grid stats">
      ${mfgStat('💰', `${mfgMoney(cost)} ₫`, 'Giá BOM / 1 sản phẩm')}
      ${mfgStat('⏱', `${lead} ngày`, `Lead time dài nhất${critical[0] ? ` · ${critical[0].name}` : ''}`, 't-warn')}
      ${mfgStat('🔩', p.bom.length, 'Dòng linh kiện', 't-violet')}
      ${mfgStat('🏭', new Set(p.bom.map((l) => l.supplierId).filter(Boolean)).size, 'Nhà cung cấp', 't-ok')}
    </div>
    ${p.specs && p.specs.length ? `<div class="card"><h2>Thông số kỹ thuật</h2><dl class="mfg-specs">${p.specs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>` : ''}
    <div class="card">
      <div class="draft-bar"><h2 style="margin:0">BOM — danh sách linh kiện</h2>
        <div class="actions"><button class="btn sm" type="button" data-act="xlsx">${icon('file')}Tải BOM Excel</button><button class="btn sm primary" type="button" data-act="add-line">＋ Linh kiện</button></div></div>
      <div class="table-wrap"><table class="t mfg-bom"><thead><tr><th>#</th><th>Mã linh kiện</th><th>Tên / quy cách</th><th class="right">SL</th><th>ĐVT</th><th>Nhà cung cấp</th><th class="right">Lead time</th><th class="right">Đơn giá</th><th class="right">Thành tiền</th><th></th></tr></thead>
      <tbody>${p.bom
        .map((l, i) => {
          const price = mfgLinePrice(data, l);
          const lt = mfgLineLead(data, l);
          const sub = l.productId && data.products.find((x) => x.id === l.productId);
          return `<tr data-id="${esc(l.id)}">
            <td class="muted">${i + 1}</td><td class="nowrap"><b>${esc(l.partNo)}</b></td>
            <td>${esc(l.name)}${l.spec ? `<div class="small muted">${esc(l.spec)}</div>` : ''}${sub ? `<div class="small"><a href="#/mfg/p/${esc(sub.id)}">↳ sản phẩm nội bộ ${esc(sub.code)}</a></div>` : ''}</td>
            <td class="right">${esc(String(l.qty))}</td><td>${esc(l.unit || '')}</td>
            <td>${sub ? '<span class="muted">Tự sản xuất</span>' : l.supplierId ? `<a href="#/mfg/suppliers?q=${esc(l.supplierId)}">${esc(supName(l.supplierId))}</a>` : '<span class="warn-t">chưa có NCC</span>'}</td>
            <td class="right nowrap ${lt === lead && lead ? 'warn-t' : ''}">${lt} ngày</td>
            <td class="right nowrap">${mfgMoney(price)}</td><td class="right nowrap"><b>${mfgMoney(price * (Number(l.qty) || 0))}</b></td>
            <td class="nowrap"><button class="btn sm" type="button" data-act="edit">Sửa</button> <button class="btn sm ghost danger" type="button" data-act="del" title="Xoá">✕</button></td></tr>`;
        })
        .join('')}</tbody>
      <tfoot><tr><td colspan="8"><b>Tổng giá BOM / 1 sản phẩm</b></td><td class="right nowrap"><b>${mfgMoney(cost)} ₫</b></td><td></td></tr></tfoot></table></div>
      ${p.bom.length ? '' : '<p class="muted">Chưa có linh kiện — bấm “＋ Linh kiện”.</p>'}
      <p class="small muted">Lead time tô cam = linh kiện về chậm nhất, quyết định thời gian chuẩn bị một lô sản xuất.</p>
    </div>
    <div class="grid cols-2" style="align-items:start">
      ${mfgFilesCard('drawing', 'Bản vẽ kỹ thuật', drawings)}
      ${mfgFilesCard('doc', 'Tài liệu', docs)}
    </div>`;

  // BOM
  $('[data-act=add-line]', body).onclick = () => mfgLineForm(m, p, null);
  $$('tr[data-id]', body).forEach((tr) => {
    const l = p.bom.find((x) => x.id === tr.dataset.id);
    $('[data-act=edit]', tr).onclick = () => mfgLineForm(m, p, l);
    $('[data-act=del]', tr).onclick = (e) => {
      if (!confirm(`Bỏ ${l.partNo} — ${l.name} khỏi BOM?`)) return;
      busy(e.target, async () => {
        p.bom.splice(p.bom.indexOf(l), 1);
        await m.save();
        route();
      });
    };
  });
  $('[data-act=xlsx]', body).onclick = () => {
    const rows = [
      [{ v: `BOM — ${p.code} ${p.name} (v${p.version || '1.0'})`, s: 'title' }],
      [{ v: `Xuất ngày ${accD(accToday())}`, s: 'italic' }],
      [],
      ['#', 'Mã linh kiện', 'Tên', 'Quy cách', 'SL', 'ĐVT', 'Nhà cung cấp', 'Lead time (ngày)', 'Đơn giá (VND)', 'Thành tiền (VND)', 'Ghi chú'].map((v) => ({ v, s: 'header' })),
      ...p.bom.map((l, i) => {
        const price = mfgLinePrice(data, l);
        return [i + 1, l.partNo, l.name, l.spec || '', Number(l.qty) || 0, l.unit || '', l.productId ? 'Tự sản xuất' : supName(l.supplierId), mfgLineLead(data, l), price, price * (Number(l.qty) || 0), l.note || ''];
      }),
      ['', '', { v: 'Tổng giá BOM', s: 'bold' }, '', '', '', '', { v: lead, s: 'bold' }, '', { v: Math.round(cost), s: 'moneyBold' }, ''],
    ];
    accDownload(C.buildXlsx([{ name: 'BOM', rows, widths: [5, 16, 30, 26, 7, 7, 30, 12, 14, 16, 24], merges: ['A1:K1'], freezeRows: 4 }]), `BOM_${C.slugify(p.code, 30).toUpperCase()}_v${p.version || '1'}.xlsx`);
  };

  // file
  for (const kind of ['drawing', 'doc']) {
    const box = $(`[data-files=${kind}]`, body);
    $('[data-act=upload]', box).onclick = () => mfgUploadForm(m, p, kind);
    $$('[data-fid]', box).forEach((row) => {
      const file = p.files.find((x) => x.id === row.dataset.fid);
      const prev = $('[data-act=preview]', row);
      if (prev) prev.onclick = (e) => busy(e.target, () => mfgPreview(m.ctx, file));
      $('[data-act=del]', row).onclick = (e) => {
        if (!confirm(`Bỏ “${file.name}” khỏi danh sách? File trên Drive được giữ lại.`)) return;
        busy(e.target, async () => {
          p.files.splice(p.files.indexOf(file), 1);
          await m.save();
          route();
        });
      };
    });
  }
}
function mfgFilesCard(kind, title, files) {
  const canPreview = (f) => /\.(svg|txt|md|csv)$/i.test(f.name);
  return `<div class="card" data-files="${kind}" style="margin:0">
    <div class="draft-bar"><h2 style="margin:0">${title}</h2><button class="btn sm" type="button" data-act="upload">＋ Tải lên</button></div>
    ${files.length
      ? `<ul class="mfg-files">${files
          .map(
            (f) => `<li data-fid="${esc(f.id)}"><span class="mfg-ext">${esc((f.name.split('.').pop() || '').toUpperCase().slice(0, 4))}</span>
            <div class="mfg-fn"><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.title || f.name)}</a>
              <div class="small muted">${f.rev ? `Rev ${esc(f.rev)} · ` : ''}${accD(f.date)}${f.note ? ` · ${esc(f.note)}` : ''}</div></div>
            ${canPreview(f) && f.driveId ? '<button class="btn sm" type="button" data-act="preview">Xem</button>' : ''}
            <button class="btn sm ghost danger" type="button" data-act="del" title="Bỏ khỏi danh sách">✕</button></li>`
          )
          .join('')}</ul>`
      : `<p class="muted small">Chưa có ${kind === 'drawing' ? 'bản vẽ' : 'tài liệu'}. File lưu vào thư mục <code>${MFG_FOLDER}/&lt;mã SP&gt;/${kind === 'drawing' ? 'Ban_ve' : 'Tai_lieu'}</code>.</p>`}
  </div>`;
}
/** Xem nhanh bản vẽ SVG / file chữ ngay trong app (đọc qua Drive API — chạy cả Drive lẫn offline). */
async function mfgPreview(ctx, f) {
  const text = await ctx.drive.downloadText(f.driveId);
  if (/\.svg$/i.test(f.name)) {
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    const md = modal(f.title || f.name, `<div class="mfg-preview"><img alt="${esc(f.name)}" src="${url}"></div><div class="form-foot"><a class="btn" href="${esc(f.url)}" target="_blank" rel="noopener">Mở file gốc</a></div>`, { wide: true });
    $('.x', md.el).addEventListener('click', () => URL.revokeObjectURL(url));
  } else {
    modal(f.title || f.name, `<pre class="mfg-pre">${esc(text)}</pre>`, { wide: true });
  }
}

// ---------- form ----------
function mfgProductForm(m, p) {
  const { data } = m;
  const md = modal(
    p ? `Sửa sản phẩm ${p.code}` : 'Thêm sản phẩm',
    `<form data-el="f">
      <div class="row3">
        <label class="f"><span>Mã sản phẩm *</span><input type="text" name="code" required maxlength="30" value="${esc(p ? p.code : '')}" placeholder="vd. EVC-AC11"></label>
        <label class="f"><span>Loại *</span><select name="category">${accOpts(MFG_CATS, p ? p.category : 'charger')}</select></label>
        <label class="f"><span>Phiên bản</span><input type="text" name="version" maxlength="12" value="${esc(p ? p.version : '1.0')}"></label>
      </div>
      <label class="f"><span>Tên sản phẩm *</span><input type="text" name="name" required maxlength="120" value="${esc(p ? p.name : '')}"></label>
      <div class="row">
        <label class="f"><span>Trạng thái</span><select name="status">${accOpts(MFG_STATUS, p ? p.status : 'dev')}</select></label>
        <label class="f"><span>Mô tả ngắn</span><input type="text" name="description" maxlength="200" value="${esc(p ? p.description || '' : '')}"></label>
      </div>
      <label class="f"><span>Thông số kỹ thuật <span class="muted">(mỗi dòng “Tên: giá trị”)</span></span><textarea name="specs" rows="5">${esc(p && p.specs ? p.specs.map(([k, v]) => `${k}: ${v}`).join('\n') : '')}</textarea></label>
      <div class="form-foot"><button class="btn primary" type="submit">${p ? 'Lưu' : 'Thêm sản phẩm'}</button></div></form>`
  );
  const form = $('form', md.el);
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const code = form.code.value.trim().toUpperCase();
      if (data.products.some((x) => x !== p && x.code.toUpperCase() === code)) return toast(`Mã ${code} đã có.`, 'error');
      const v = {
        code,
        name: form.name.value.trim(),
        category: form.category.value,
        version: form.version.value.trim() || '1.0',
        status: form.status.value,
        description: form.description.value.trim(),
        specs: form.specs.value
          .split('\n')
          .map((s) => s.split(/:(.*)/s).map((x) => (x || '').trim()))
          .filter(([k]) => k)
          .map(([k, val]) => [k, val || '']),
      };
      let id = p && p.id;
      if (p) Object.assign(p, v);
      else {
        id = DocVault.newId('sp_');
        data.products.push({ id, ...v, bom: [], files: [] });
      }
      await m.save();
      md.close();
      toast('Đã lưu sản phẩm.', 'ok');
      if (p) route();
      else go(`#/mfg/p/${id}`);
    });
  };
}

function mfgLineForm(m, p, l) {
  const { data } = m;
  const subs = data.products.filter((x) => x.id !== p.id && !x.bom.some((b) => b.productId === p.id));
  const md = modal(
    l ? `Sửa linh kiện ${l.partNo}` : `Thêm linh kiện vào BOM ${p.code}`,
    `<form data-el="f">
      <div class="row">
        <label class="f"><span>Mã linh kiện *</span><input type="text" name="partNo" required maxlength="40" value="${esc(l ? l.partNo : '')}"></label>
        <label class="f"><span>Tên linh kiện *</span><input type="text" name="name" required maxlength="120" value="${esc(l ? l.name : '')}"></label>
      </div>
      <label class="f"><span>Quy cách / thông số</span><input type="text" name="spec" maxlength="200" value="${esc(l ? l.spec || '' : '')}"></label>
      <div class="row3">
        <label class="f"><span>Số lượng / 1 SP *</span><input type="number" name="qty" min="0" step="any" required value="${l ? l.qty : 1}"></label>
        <label class="f"><span>Đơn vị tính</span><input type="text" name="unit" list="mfg-units" value="${esc(l ? l.unit || '' : 'cái')}"></label>
        <label class="f"><span>Nguồn</span><select name="source"><option value="buy">Mua ngoài</option>${subs.length ? `<optgroup label="Sản phẩm nội bộ (tự sản xuất)">${accOpts(subs.map((x) => [x.id, `${x.code} — ${x.name}`]), l && l.productId)}</optgroup>` : ''}</select></label>
      </div>
      <datalist id="mfg-units">${MFG_UNITS.map((u) => `<option value="${u}">`).join('')}</datalist>
      <div class="row3" data-el="buy">
        <label class="f"><span>Nhà cung cấp</span><select name="supplierId"><option value="">— chưa chọn —</option>${accOpts(data.suppliers.map((s) => [s.id, s.name]), l && l.supplierId)}</select></label>
        <label class="f"><span>Đơn giá (VND)</span>${accMoneyInput('unitPrice', l ? l.unitPrice : 0)}</label>
        <label class="f"><span>Lead time (ngày)</span><input type="number" name="leadTimeDays" min="0" value="${l ? l.leadTimeDays || 0 : ''}"></label>
      </div>
      <div class="row" data-el="make"><p class="small muted">Giá và lead time lấy theo BOM của sản phẩm nội bộ.</p>
        <label class="f"><span>Thêm ngày lắp ráp</span><input type="number" name="assemblyDays" min="0" value="${l && l.productId ? l.leadTimeDays || 0 : 0}"></label></div>
      <div class="row">
        <label class="f"><span>MOQ (đặt tối thiểu)</span><input type="number" name="moq" min="0" value="${l && l.moq ? l.moq : ''}"></label>
        <label class="f"><span>Ghi chú</span><input type="text" name="note" maxlength="200" value="${esc(l ? l.note || '' : '')}"></label>
      </div>
      <div class="form-foot"><button class="btn primary" type="submit">${l ? 'Lưu' : 'Thêm vào BOM'}</button></div></form>`,
    { wide: true }
  );
  const form = $('form', md.el);
  accBindMoney(form);
  if (l && l.productId) form.source.value = l.productId;
  const sync = () => {
    const make = form.source.value !== 'buy';
    $('[data-el=buy]', form).classList.toggle('hidden', make);
    $('[data-el=make]', form).classList.toggle('hidden', !make);
  };
  form.source.onchange = sync;
  sync();
  // Chọn NCC → gợi ý lead time mặc định của NCC
  form.supplierId.onchange = () => {
    const s = data.suppliers.find((x) => x.id === form.supplierId.value);
    if (s && !form.leadTimeDays.value) form.leadTimeDays.value = s.leadTimeDays || '';
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const make = form.source.value !== 'buy';
      const v = {
        partNo: form.partNo.value.trim(),
        name: form.name.value.trim(),
        spec: form.spec.value.trim(),
        qty: Number(form.qty.value) || 0,
        unit: form.unit.value.trim(),
        productId: make ? form.source.value : undefined,
        supplierId: make ? '' : form.supplierId.value,
        unitPrice: make ? 0 : accNum(form.unitPrice.value),
        leadTimeDays: make ? Number(form.assemblyDays.value) || 0 : Number(form.leadTimeDays.value) || 0,
        moq: Number(form.moq.value) || undefined,
        note: form.note.value.trim(),
      };
      if (l) Object.assign(l, v);
      else p.bom.push({ id: DocVault.newId('lk_'), ...v });
      await m.save();
      md.close();
      route();
    });
  };
}

function mfgUploadForm(m, p, kind) {
  const md = modal(
    `Tải ${kind === 'drawing' ? 'bản vẽ kỹ thuật' : 'tài liệu'} — ${p.code}`,
    `<form>
      <label class="f"><span>File *</span><input type="file" name="file" required ${kind === 'drawing' ? 'accept=".pdf,.dwg,.dxf,.step,.stp,.igs,.iges,.sldprt,.sldasm,.svg,.png,.jpg,.jpeg"' : ''}></label>
      <div class="row">
        <label class="f"><span>Tiêu đề</span><input type="text" name="title" maxlength="120" placeholder="mặc định: tên file"></label>
        ${kind === 'drawing' ? '<label class="f"><span>Revision</span><input type="text" name="rev" maxlength="10" value="A"></label>' : '<span></span>'}
      </div>
      <label class="f"><span>Ghi chú</span><input type="text" name="note" maxlength="200"></label>
      <p class="small muted">Lưu vào <code>${esc(mfgFolderPath(p, kind).join('/'))}</code> (${accIsLocal() ? (accIsTrial() ? 'dùng thử trong trình duyệt' : 'thư mục trên máy') : 'Google Drive'}).</p>
      <div class="form-foot"><button class="btn primary" type="submit">Tải lên</button></div></form>`
  );
  const form = $('form', md.el);
  form.onsubmit = (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    busy(btn, async () => {
      const file = form.file.files[0];
      if (!file) return;
      btn.textContent = 'Đang tải lên…';
      const up = await m.upload(p, kind, file.name, file, file.type || 'application/octet-stream');
      p.files.push({ id: DocVault.newId('f_'), kind, title: form.title.value.trim() || '', rev: form.rev ? form.rev.value.trim() : '', note: form.note.value.trim(), date: accToday(), ...up });
      await m.save();
      md.close();
      toast(`Đã lưu ${up.name}.`, 'ok');
      route();
    }).finally(() => (btn.textContent = 'Tải lên'));
  };
}

// ---------- nhà cung cấp ----------
async function viewMfgSuppliers(root, params, query) {
  const m = await mfgOpen(root, 'suppliers');
  if (!m) return;
  const { data, body } = m;
  $('[data-el=head-actions]', root).innerHTML = `<button class="btn primary" type="button" data-act="add">＋ Nhà cung cấp</button>`;
  $('[data-act=add]', root).onclick = () => mfgSupplierForm(m, null);
  const usage = (sid) =>
    data.products.flatMap((p) => p.bom.filter((l) => l.supplierId === sid && !l.productId).map((l) => ({ p, l })));
  body.innerHTML = `<div class="card"><div class="table-wrap"><table class="t"><thead><tr><th>Nhà cung cấp</th><th>Quốc gia</th><th>Liên hệ</th><th>Cung cấp</th><th class="right">Lead time</th><th class="right">Giá trị / 1 bộ SP</th><th></th></tr></thead><tbody>${data.suppliers
    .map((s) => {
      const u = usage(s.id);
      const value = u.reduce((t, { l }) => t + (Number(l.qty) || 0) * (Number(l.unitPrice) || 0), 0);
      const lts = u.map(({ l }) => Number(l.leadTimeDays) || 0);
      return `<tr data-id="${esc(s.id)}" class="${query.q === s.id ? 'acc-hl' : ''}">
        <td><b>${esc(s.name)}</b>${s.note ? `<div class="small muted">${esc(s.note)}</div>` : ''}</td>
        <td>${esc(s.country || '')}</td>
        <td class="small">${esc(s.contact || '')}${s.phone ? `<div>${esc(s.phone)}</div>` : ''}${s.email ? `<div><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></div>` : ''}</td>
        <td class="small">${u.length ? u.map(({ p, l }) => `<div><a href="#/mfg/p/${esc(p.id)}">${esc(p.code)}</a> · ${esc(l.name)}</div>`).join('') : '<span class="muted">—</span>'}</td>
        <td class="right nowrap">${lts.length ? `${Math.min(...lts)}${Math.max(...lts) !== Math.min(...lts) ? `–${Math.max(...lts)}` : ''} ngày` : `${s.leadTimeDays || 0} ngày`}</td>
        <td class="right nowrap">${mfgMoney(value)}</td>
        <td class="nowrap"><button class="btn sm" type="button" data-act="edit">Sửa</button> <button class="btn sm ghost danger" type="button" data-act="del">✕</button></td></tr>`;
    })
    .join('')}</tbody></table></div>${data.suppliers.length ? '' : '<p class="muted">Chưa có nhà cung cấp.</p>'}</div>`;
  $$('tr[data-id]', body).forEach((tr) => {
    const s = data.suppliers.find((x) => x.id === tr.dataset.id);
    $('[data-act=edit]', tr).onclick = () => mfgSupplierForm(m, s);
    $('[data-act=del]', tr).onclick = (e) => {
      const u = usage(s.id);
      if (u.length) return toast(`${s.name} đang cung cấp ${u.length} linh kiện — đổi NCC trong BOM trước.`, 'error');
      if (!confirm(`Xoá nhà cung cấp ${s.name}?`)) return;
      busy(e.target, async () => {
        data.suppliers.splice(data.suppliers.indexOf(s), 1);
        await m.save();
        route();
      });
    };
  });
}

function mfgSupplierForm(m, s) {
  const md = modal(
    s ? `Sửa ${s.name}` : 'Thêm nhà cung cấp',
    `<form>
      <label class="f"><span>Tên *</span><input type="text" name="name" required maxlength="120" value="${esc(s ? s.name : '')}"></label>
      <div class="row">
        <label class="f"><span>Quốc gia</span><input type="text" name="country" maxlength="40" value="${esc(s ? s.country || '' : 'Việt Nam')}"></label>
        <label class="f"><span>Lead time mặc định (ngày)</span><input type="number" name="leadTimeDays" min="0" value="${s ? s.leadTimeDays || 0 : 14}"></label>
      </div>
      <div class="row3">
        <label class="f"><span>Người liên hệ</span><input type="text" name="contact" maxlength="80" value="${esc(s ? s.contact || '' : '')}"></label>
        <label class="f"><span>Điện thoại</span><input type="text" name="phone" maxlength="30" value="${esc(s ? s.phone || '' : '')}"></label>
        <label class="f"><span>Email</span><input type="email" name="email" maxlength="80" value="${esc(s ? s.email || '' : '')}"></label>
      </div>
      <label class="f"><span>Ghi chú (mặt hàng, điều khoản…)</span><input type="text" name="note" maxlength="200" value="${esc(s ? s.note || '' : '')}"></label>
      <div class="form-foot"><button class="btn primary" type="submit">Lưu</button></div></form>`
  );
  const form = $('form', md.el);
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const v = { name: form.name.value.trim(), country: form.country.value.trim(), leadTimeDays: Number(form.leadTimeDays.value) || 0, contact: form.contact.value.trim(), phone: form.phone.value.trim(), email: form.email.value.trim(), note: form.note.value.trim() };
      if (s) Object.assign(s, v);
      else m.data.suppliers.push({ id: DocVault.newId('ncc_'), ...v });
      await m.save();
      md.close();
      route();
    });
  };
}

// ---------- dữ liệu mẫu (demo) ----------
async function mfgSeed(ctx, folderId) {
  const C = DocVault;
  const today = accToday();
  const S = (id, name, country, leadTimeDays, contact, phone, email, note) => ({ id, name, country, leadTimeDays, contact, phone, email, note });
  const suppliers = [
    S('ncc_hungthinh', 'Công ty CP Cơ khí Chính xác Hưng Thịnh', 'Việt Nam', 14, 'Anh Trần Văn Hưng', '0912 345 678', 'sales@hungthinh-mech.example', 'Khung, vỏ kim loại, giá đỡ — gia công CNC, sơn tĩnh điện'),
    S('ncc_minhphat', 'Công ty TNHH Nhựa Kỹ thuật Minh Phát', 'Việt Nam', 18, 'Chị Lê Thu Hà', '0987 222 111', 'order@minhphat-plastic.example', 'Ép nhựa PC/ABS, khuôn riêng'),
    S('ncc_saoviet', 'Công ty TNHH Linh kiện Điện tử Sao Việt', 'Việt Nam', 21, 'Anh Phạm Quốc Bảo', '0903 456 789', 'bao.pq@saoviet-ems.example', 'Lắp ráp PCBA, IC, relay, màn hình'),
    S('ncc_dongau', 'Công ty CP Cao su Đông Á', 'Việt Nam', 10, 'Anh Nguyễn Minh Tâm', '0938 111 222', 'kd@caosudonga.example', 'Lốp, gioăng, đệm cao su'),
    S('ncc_powerlink', 'Dongguan Powerlink Connector Co., Ltd', 'Trung Quốc', 30, 'Ms. Lily Chen', '+86 769 8888 1234', 'lily@powerlink.example', 'Cáp sạc, đầu nối, thanh nối niken — FOB Thâm Quyến'),
    S('ncc_voltcell', 'Shenzhen Voltcell Energy Co., Ltd', 'Trung Quốc', 45, 'Mr. Kevin Wu', '+86 755 6666 5678', 'kevin@voltcell.example', 'Cell LFP 32700 — MOQ 2.000 cell'),
    S('ncc_drivetech', 'Ningbo Drivetech Motor Co., Ltd', 'Trung Quốc', 60, 'Mr. Jason Li', '+86 574 7777 4321', 'jason@drivetech.example', 'Động cơ in-hub BLDC'),
    S('ncc_smartbms', 'Taipei SmartBMS Technology', 'Đài Loan', 35, 'Ms. Amy Lin', '+886 2 2222 3333', 'amy@smartbms.example', 'BMS có CAN / UART, firmware tuỳ biến'),
  ];
  const L = (partNo, name, spec, qty, unit, supplierId, unitPrice, leadTimeDays, extra = {}) => ({ id: C.newId('lk_'), partNo, name, spec, qty, unit, supplierId, unitPrice, leadTimeDays, ...extra });
  const products = [
    {
      id: 'sp_evcac7',
      code: 'EVC-AC7',
      name: 'Sạc xe điện AC 7kW treo tường',
      category: 'charger',
      version: '1.2',
      status: 'mass',
      description: 'Wallbox 1 pha cho ô tô điện, cáp liền Type 2, quản lý qua app.',
      specs: [['Công suất', '7,4 kW'], ['Điện áp vào', '220–240 VAC, 1 pha, 50 Hz'], ['Dòng sạc', '6–32 A (chỉnh được)'], ['Chuẩn đầu sạc', 'Type 2 (IEC 62196-2), cáp 5 m'], ['Bảo vệ', 'RCD 30 mA type A + 6 mA DC, quá áp, quá nhiệt'], ['Kết nối', 'WiFi, OCPP 1.6J'], ['Cấp bảo vệ', 'IP55, IK08'], ['Kích thước', '320 × 220 × 110 mm']],
      bom: [
        L('EVC-PCB01', 'Mạch điều khiển chính (PCBA)', 'MCU + WiFi, đo năng lượng', 1, 'cái', 'ncc_saoviet', 850000, 21),
        L('EVC-RLY40', 'Relay công suất 2 cực', '40 A 250 VAC', 2, 'cái', 'ncc_saoviet', 120000, 21),
        L('EVC-RCD6', 'Cảm biến dòng rò DC', 'RDC-MD 6 mA', 1, 'cái', 'ncc_saoviet', 310000, 28),
        L('EVC-CBLT2', 'Cáp sạc Type 2', '32 A, 5 m, 3 pha 5G6+2×0,5', 1, 'cái', 'ncc_powerlink', 1650000, 30),
        L('EVC-ENC01', 'Vỏ nhựa', 'PC chống UV, khuôn riêng', 1, 'bộ', 'ncc_minhphat', 420000, 18),
        L('EVC-LCD35', 'Màn hình LCD 3,5"', 'TFT 320×480', 1, 'cái', 'ncc_saoviet', 230000, 21),
        L('EVC-BKT01', 'Giá treo tường', 'Inox 304 dày 2 mm', 1, 'cái', 'ncc_hungthinh', 95000, 14),
        L('EVC-GSK01', 'Gioăng chống nước', 'EPDM, IP55', 1, 'bộ', 'ncc_dongau', 25000, 10),
      ],
      files: [],
    },
    {
      id: 'sp_evms1',
      code: 'EVM-S1',
      name: 'Xe máy điện S1',
      category: 'vehicle',
      version: '0.9',
      status: 'pilot',
      description: 'Xe máy điện đô thị, động cơ in-hub 2 kW, dùng pack pin BAT-7240.',
      specs: [['Động cơ', 'BLDC in-hub 2.000 W (đỉnh 3.200 W)'], ['Vận tốc tối đa', '60 km/h'], ['Quãng đường', '≈ 90 km / lần sạc (30 km/h)'], ['Pin', 'BAT-7240 — LFP 72 V 40 Ah'], ['Thời gian sạc', '6–7 giờ (sạc 5 A)'], ['Phanh', 'Đĩa thuỷ lực trước / sau'], ['Lốp', '12 inch không săm'], ['Khối lượng', '98 kg (gồm pin)']],
      bom: [
        L('BAT-7240', 'Pack pin LFP 72V 40Ah', 'Sản phẩm nội bộ', 1, 'bộ', '', 0, 3, { productId: 'sp_bat7240', note: '+3 ngày lắp vào xe' }),
        L('MOT-2000H', 'Động cơ in-hub', 'BLDC 2.000 W, 72 V, vành 12"', 1, 'cái', 'ncc_drivetech', 4200000, 60, { moq: 200 }),
        L('CTL-72V40', 'Bộ điều khiển động cơ', '72 V 40 A, sine wave, CAN', 1, 'cái', 'ncc_saoviet', 1850000, 28),
        L('FRM-S1', 'Khung sườn', 'Thép ống STKM, sơn tĩnh điện', 1, 'cái', 'ncc_hungthinh', 2300000, 21),
        L('BDY-S1', 'Bộ ốp nhựa thân xe', 'ABS sơn 2K, 11 chi tiết', 1, 'bộ', 'ncc_minhphat', 1700000, 25),
        L('TYR-1290', 'Lốp không săm 12"', '90/90-12', 2, 'cái', 'ncc_dongau', 380000, 10),
        L('BRK-HD01', 'Phanh đĩa thuỷ lực', 'Đĩa 220 mm, kẹp 2 piston', 2, 'bộ', 'ncc_hungthinh', 450000, 14),
        L('DSP-S1', 'Đồng hồ LCD đa năng', 'Tốc độ, % pin, ODO, lỗi', 1, 'cái', 'ncc_saoviet', 520000, 21),
        L('CHG-72V5', 'Sạc rời 72V 5A', 'Cho pin LFP 24S', 1, 'cái', 'ncc_powerlink', 950000, 30),
      ],
      files: [],
    },
    {
      id: 'sp_bat7240',
      code: 'BAT-7240',
      name: 'Pack pin LFP 72V 40Ah',
      category: 'battery',
      version: '2.0',
      status: 'mass',
      description: 'Pack pin cho xe máy điện, vỏ nhôm IP67, BMS có CAN.',
      specs: [['Hoá học', 'LiFePO4 (LFP)'], ['Cấu hình', '24S2P — 48 cell 32700'], ['Điện áp danh định', '76,8 V'], ['Dung lượng', '40 Ah (≈ 3,07 kWh)'], ['Dòng xả liên tục', '60 A'], ['Tuổi thọ', '≥ 2.000 chu kỳ (80% DoD)'], ['Cấp bảo vệ', 'IP67'], ['Khối lượng', '≈ 24 kg']],
      bom: [
        L('CEL-32700', 'Cell LFP 32700', '3,2 V 20 Ah, xả 3C', 48, 'cái', 'ncc_voltcell', 185000, 45, { moq: 2000 }),
        L('BMS-24S60', 'Mạch quản lý pin (BMS)', '24S, 60 A, CAN 2.0B', 1, 'bộ', 'ncc_smartbms', 1450000, 35),
        L('BUS-NI02', 'Thanh nối niken', 'Ni 0,2 mm, hàn điểm', 1, 'bộ', 'ncc_powerlink', 160000, 30),
        L('CAS-AL01', 'Vỏ hộp nhôm', 'Nhôm 6063 đùn, sơn tĩnh điện, IP67', 1, 'cái', 'ncc_hungthinh', 980000, 21),
        L('HLD-32700', 'Giá đỡ cell', 'Nhựa ABS chống cháy V0', 1, 'bộ', 'ncc_minhphat', 140000, 18),
        L('CON-XT90S', 'Đầu nối XT90-S chống tia lửa', '90 A', 1, 'cái', 'ncc_powerlink', 45000, 30),
        L('GSK-BAT01', 'Gioăng & đệm cách nhiệt', 'Silicone + EVA', 1, 'bộ', 'ncc_dongau', 60000, 10),
      ],
      files: [],
    },
  ];
  const data = { version: 1, demo: true, suppliers, products, updatedAt: new Date().toISOString() };

  // Bản vẽ kỹ thuật (SVG tự vẽ) + tài liệu thông số cho từng sản phẩm
  const cache = new Map();
  for (const p of products) {
    const put = async (kind, name, text, mime, title, rev, note) => {
      const parent = await ctx.drive.ensurePath(ctx.rootId, mfgFolderPath(p, kind), cache);
      const f = await ctx.drive.uploadFile({ name, parentId: parent, data: new Blob([text], { type: mime }), mimeType: mime, description: `Sản xuất · ${p.code} · dữ liệu mẫu` });
      p.files.push({ id: C.newId('f_'), kind, title, rev, note, date: today, driveId: f.id, url: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`, name: f.name || name });
    };
    await put('drawing', `${p.code}_ban_ve_tong_the_revB.svg`, mfgDrawingSvg(p, 'outline', 'B'), 'image/svg+xml', 'Bản vẽ tổng thể (kích thước bao)', 'B', 'Bản vẽ mẫu');
    await put('drawing', `${p.code}_so_do_khoi_revA.svg`, mfgDrawingSvg(p, 'block', 'A'), 'image/svg+xml', 'Sơ đồ khối / cấu trúc BOM', 'A', 'Tự vẽ từ BOM');
    const spec = [`THÔNG SỐ KỸ THUẬT — ${p.code} ${p.name} (v${p.version})`, '', p.description, '', ...p.specs.map(([k, v]) => `- ${k}: ${v}`), '', `Lập ngày ${accD(today)} · dữ liệu mẫu`].join('\n');
    await put('doc', `${p.code}_thong_so_ky_thuat.txt`, spec, 'text/plain', 'Thông số kỹ thuật', '', '');
  }
  return data;
}

/** Bản vẽ kỹ thuật mẫu (SVG A4 ngang, khung tên). kind: 'outline' (hình bao + kích thước) | 'block' (sơ đồ khối từ BOM). */
function mfgDrawingSvg(p, kind, rev) {
  const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const W = 1188;
  const H = 840;
  const line = 'stroke="#111" fill="none" stroke-width="2"';
  const thin = 'stroke="#111" fill="none" stroke-width="1"';
  const dim = (x1, y1, x2, y2, label, vertical = false) =>
    vertical
      ? `<path d="M${x1 - 8} ${y1}H${x1 + 8}M${x1 - 8} ${y2}H${x1 + 8}M${x1} ${y1}V${y2}" ${thin} marker-start="url(#a)" marker-end="url(#a)"/><text x="${x1 - 12}" y="${(y1 + y2) / 2}" transform="rotate(-90 ${x1 - 12} ${(y1 + y2) / 2})" text-anchor="middle" font-size="16">${x(label)}</text>`
      : `<path d="M${x1} ${y1 - 8}V${y1 + 8}M${x2} ${y2 - 8}V${y2 + 8}M${x1} ${y1}H${x2}" ${thin}/><text x="${(x1 + x2) / 2}" y="${y1 - 8}" text-anchor="middle" font-size="16">${x(label)}</text>`;
  let art = '';
  if (kind === 'block') {
    const items = p.bom.slice(0, 10);
    art += `<rect x="460" y="320" width="260" height="90" rx="8" ${line}/><text x="590" y="360" text-anchor="middle" font-size="20" font-weight="bold">${x(p.code)}</text><text x="590" y="388" text-anchor="middle" font-size="14">${x(p.name)}</text>`;
    items.forEach((l, i) => {
      const left = i % 2 === 0;
      const row = Math.floor(i / 2);
      const bx = left ? 90 : 850;
      const by = 90 + row * 110;
      art += `<rect x="${bx}" y="${by}" width="250" height="70" rx="6" ${thin}/><text x="${bx + 12}" y="${by + 26}" font-size="14" font-weight="bold">${x(l.partNo)} × ${x(l.qty)}</text><text x="${bx + 12}" y="${by + 50}" font-size="13">${x(l.name.slice(0, 32))}</text>`;
      art += `<path d="M${left ? bx + 250 : bx} ${by + 35}L${left ? 460 : 720} ${365}" ${thin} stroke-dasharray="6 4"/>`;
    });
  } else if (p.category === 'vehicle') {
    art += `<circle cx="330" cy="520" r="110" ${line}/><circle cx="330" cy="520" r="45" ${thin}/><circle cx="860" cy="520" r="110" ${line}/><circle cx="860" cy="520" r="45" ${thin}/>`;
    art += `<path d="M330 520L420 330H560L620 410H760L860 520M420 330L380 220H440M620 410L700 300H800L860 520" ${line}/><rect x="470" y="400" width="200" height="70" ${thin}/><text x="570" y="442" text-anchor="middle" font-size="14">PIN BAT-7240</text>`;
    art += dim(330, 680, 860, 680, '1.320 (chiều dài cơ sở)') + dim(220, 690, 970, 690, '') + `<text x="595" y="735" text-anchor="middle" font-size="16">1.820 (dài tổng)</text>` + dim(1020, 200, 1020, 630, '1.100 (cao)', true);
  } else if (p.category === 'battery') {
    art += `<rect x="200" y="200" width="560" height="320" ${line}/>`;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 12; c++) art += `<circle cx="${230 + c * 45}" cy="${245 + r * 75}" r="18" ${thin}/>`;
    art += `<text x="480" y="560" text-anchor="middle" font-size="16">Hình chiếu bằng — 48 cell 32700 (24S2P)</text>`;
    art += dim(200, 170, 760, 170, '420') + dim(160, 200, 160, 520, '240', true);
    art += `<rect x="860" y="300" width="200" height="220" ${line}/><text x="960" y="550" text-anchor="middle" font-size="16">Hình chiếu cạnh</text>` + dim(860, 270, 1060, 270, '150');
  } else {
    art += `<rect x="260" y="160" width="320" height="460" rx="24" ${line}/><rect x="340" y="230" width="160" height="110" rx="6" ${thin}/><text x="420" y="292" text-anchor="middle" font-size="14">LCD 3,5"</text><circle cx="420" cy="460" r="60" ${thin}/><text x="420" y="465" text-anchor="middle" font-size="14">Đầu sạc</text>`;
    art += dim(260, 130, 580, 130, '220') + dim(220, 160, 220, 620, '320', true);
    art += `<rect x="780" y="160" width="160" height="460" rx="16" ${line}/><path d="M940 250H990V530H940" ${thin}/><text x="860" y="660" text-anchor="middle" font-size="16">Hình chiếu cạnh</text>` + dim(780, 130, 940, 130, '110');
  }
  const tb = (ty, k, v, bold = false) => `<text x="${W - 410}" y="${ty}" font-size="13" fill="#555">${k}</text><text x="${W - 290}" y="${ty}" font-size="${bold ? 16 : 14}" ${bold ? 'font-weight="bold"' : ''}>${x(v)}</text>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, sans-serif">
<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z"/></marker></defs>
<rect width="${W}" height="${H}" fill="#fff"/><rect x="20" y="20" width="${W - 40}" height="${H - 40}" ${line}/>
${art}
<g><rect x="${W - 420}" y="${H - 170}" width="400" height="150" ${line}/>
${tb(H - 145, 'Tên', p.name.slice(0, 30), true)}${tb(H - 120, 'Mã / phiên bản', `${p.code} · v${p.version}`)}${tb(H - 95, 'Bản vẽ', kind === 'block' ? 'Sơ đồ khối' : 'Tổng thể')}${tb(H - 70, 'Revision · tỉ lệ', `${rev} · ${kind === 'block' ? '—' : '1:5'}`)}${tb(H - 45, 'Đơn vị · ngày', `mm · ${accD(accToday())}`)}</g>
<text x="40" y="${H - 36}" font-size="13" fill="#888">DỮ LIỆU MẪU — Quản lý sản xuất · Quản trị doanh nghiệp</text>
</svg>`;
}
