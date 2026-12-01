'use strict';
/* Đăng nhập, tổng quan, kho hợp đồng, chi tiết hợp đồng, trang ký của đối tác. */

// ---------- đăng nhập / đăng ký ----------
async function viewLogin(root, params, query) {
  let mode = query.mode === 'register' ? 'register' : 'login';
  const render = () => {
    root.innerHTML = `<div class="auth">
      <div class="auth-hero">
        <div class="brand">${logo3d()}<span>Hợp Đồng <b>Online</b></span></div>
        ${scene3d()}
        <h2>Soạn, ký, gửi và lưu trữ hợp đồng ở một nơi.</h2>
        <p>Mẫu hợp đồng dùng lại được, trợ lý AI soạn thảo, chữ ký và con dấu online, kho lưu trữ theo năm, quý, tháng, loại hợp đồng, hoá đơn gắn liền hợp đồng.</p>
      </div>
      <div class="auth-side"><div class="box">
      <div class="logo">${mode === 'register' ? 'Tạo tài khoản' : 'Chào mừng trở lại'}</div>
      <div class="tag">${mode === 'register' ? 'Mỗi tài khoản là một công ty.' : 'Đăng nhập để tiếp tục làm việc.'}</div>
      <div class="card">
        <div class="tabs">
          <button type="button" data-mode="login" class="${mode === 'login' ? 'active' : ''}">Đăng nhập</button>
          <button type="button" data-mode="register" class="${mode === 'register' ? 'active' : ''}">Tạo tài khoản</button>
        </div>
        <form>
          ${
            mode === 'register'
              ? `<label class="f"><span>Tên công ty / tổ chức</span><input type="text" name="company_name" required maxlength="200"></label>
                 <label class="f"><span>Họ tên của bạn</span><input type="text" name="name" maxlength="100"></label>`
              : ''
          }
          <label class="f"><span>Email</span><input type="email" name="email" required autocomplete="username"></label>
          <label class="f"><span>Mật khẩu${mode === 'register' ? ' (ít nhất 8 ký tự)' : ''}</span>
            <input type="password" name="password" required minlength="${mode === 'register' ? 8 : 1}" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}"></label>
          <button class="btn primary block" type="submit">${mode === 'register' ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
        </form>
        ${
          state.config && state.config.testLogin
            ? `<div style="margin-top:14px;padding-top:14px;border-top:1px dashed var(--line)">
                <button class="btn block" type="button" data-act="test-login" style="border-color:#f5dba6;background:var(--warn-soft);color:var(--warn)">Vào nhanh bằng tài khoản thử (không cần mật khẩu)</button>
                <div class="muted small" style="text-align:center;margin-top:6px">Chế độ thử nghiệm đang bật trên máy chủ này.</div></div>`
            : ''
        }
      </div></div></div></div>`;
    const testBtn = $('[data-act=test-login]', root);
    if (testBtn)
      testBtn.onclick = () =>
        busy(testBtn, async () => {
          state.me = await api('POST', '/auth/test-login');
          go(query.next && query.next.startsWith('#/') ? query.next : '#/');
        });
    $$('.tabs button', root).forEach((b) => (b.onclick = () => { mode = b.dataset.mode; render(); }));
    $('form', root).onsubmit = (e) => {
      e.preventDefault();
      busy($('button[type=submit]', root), async () => {
        state.me = await api('POST', `/auth/${mode}`, formValues(e.target));
        go(query.next && query.next.startsWith('#/') ? query.next : mode === 'register' ? '#/settings' : '#/');
      });
    };
  };
  render();
}

// ---------- tổng quan ----------
function contractTable(list, emptyText) {
  if (!list.length) return `<div class="empty">${esc(emptyText)}</div>`;
  return `<div class="table-wrap"><table class="t">
    <thead><tr><th>Số HĐ</th><th>Tên hợp đồng</th><th>Đối tác</th><th>Ngày ký</th><th class="right">Giá trị</th><th>Phòng ban / Loại</th><th>Trạng thái</th></tr></thead>
    <tbody>${list
      .map(
        (c) => `<tr>
        <td class="nowrap">${esc(c.number) || '<span class="muted">—</span>'}</td>
        <td><a href="#/contracts/${c.id}"><b>${esc(c.title)}</b></a></td>
        <td>${esc(c.partner_name)}</td>
        <td class="nowrap">${fmtDate(c.sign_date)}</td>
        <td class="right nowrap">${fmtMoney(c.value)}</td>
        <td class="small">${esc(c.department)}<br><span class="muted">${esc(c.category)}</span></td>
        <td>${badge(c.status)}</td></tr>`
      )
      .join('')}</tbody></table></div>`;
}

async function viewDashboard(root) {
  const d = await api('GET', '/dashboard');
  const n = Object.fromEntries(d.byStatus.map((r) => [r.status, r.n]));
  const total = d.byStatus.reduce((a, r) => a + r.n, 0);
  const stat = (num, label, ic, tone = '') => `<div class="stat tilt ${tone}"><div class="ico pop">${icon(ic)}</div><div class="pop-sm"><div class="n">${num}</div><div class="l">${label}</div></div></div>`;
  const needProfile = !state.me.company_name || !state.me.rep_name;
  root.innerHTML = `
    <div class="hero">
      <div><h1>Xin chào, ${esc(state.me.name || state.me.company_name || 'bạn')}</h1>
        <p>${esc(state.me.company_name || state.me.email)} · Hôm nay bạn muốn soạn hợp đồng nào?</p>
        <div class="actions"><a class="btn ai" href="#/assistant">${icon('sparkles')}Soạn cùng Trợ lý AI</a><a class="btn primary" href="#/templates">Soạn từ mẫu</a><a class="btn" href="#/contracts?upload=1">Tải lên bản scan</a></div></div>
      ${scene3d()}
    </div>
    ${needProfile ? `<div class="banner warn">Hãy <a href="#/settings"><b>điền hồ sơ công ty</b></a> để thông tin bên bạn được tự điền vào mọi hợp đồng.</div>` : ''}
    ${d.inboxPending ? `<div class="banner">Bạn có <b>${d.inboxPending}</b> hợp đồng đối tác gửi đang chờ ký. <a href="#/inbox"><b>Xem ngay</b></a></div>` : ''}
    <div class="grid stats">
      ${stat(total, 'Tổng số hợp đồng', 'folder')}
      ${stat(n.draft || 0, 'Bản nháp', 'file', 't-violet')}
      ${stat((n.signed || 0) + (n.sent || 0), 'Đang chờ ký / gửi', 'clock', 't-warn')}
      ${stat(n.completed || 0, 'Hoàn tất', 'check', 't-ok')}
      ${stat(n.archived || 0, 'Bản scan lưu trữ', 'archive', 't-violet')}
      ${stat(fmtMoney(d.invoices.receivable) || '0 ₫', 'Bán ra chưa thu', 'coins', 't-ok')}
      ${stat(fmtMoney(d.invoices.payable) || '0 ₫', 'Mua vào chưa trả', 'receipt', 't-seal')}
    </div>
    ${
      d.expiring.length
        ? `<div class="card"><h2>Sắp hết hạn trong 30 ngày</h2><table class="t"><tbody>${d.expiring
            .map((c) => `<tr><td><a href="#/contracts/${c.id}"><b>${esc(c.title)}</b></a></td><td>${esc(c.partner_name)}</td><td class="right nowrap">Hết hạn ${fmtDate(c.expiry_date)}</td></tr>`)
            .join('')}</tbody></table></div>`
        : ''
    }
    <div class="card"><h2>Cập nhật gần đây</h2>${contractTable(d.recent, 'Chưa có hợp đồng nào. Hãy soạn hợp đồng đầu tiên từ một mẫu có sẵn.')}</div>`;
}

// ---------- kho hợp đồng ----------
function metaFieldsHtml(c = {}) {
  const me = state.me;
  return `
    <div class="row">
      <label class="f"><span>Số hợp đồng</span><input type="text" name="number" maxlength="100" value="${esc(c.number)}"></label>
      <label class="f"><span>Ngày ký</span><input type="date" name="sign_date" value="${esc(c.sign_date)}"></label>
    </div>
    <div class="row">
      <label class="f"><span>Đối tác</span><input type="text" name="partner_name" maxlength="200" value="${esc(c.partner_name)}"></label>
      <label class="f"><span>Email đối tác</span><input type="email" name="partner_email" value="${esc(c.partner_email)}"></label>
    </div>
    <div class="row">
      <label class="f"><span>Phòng ban</span><select name="department">${optionList(me.departments, c.department, 'Chưa phân loại')}</select></label>
      <label class="f"><span>Loại hợp đồng</span><select name="category">${optionList(me.categories, c.category, 'Chưa phân loại')}</select></label>
    </div>
    <div class="row">
      <label class="f"><span>Giá trị (₫)</span><input type="number" name="value" min="0" step="1" value="${esc(c.value)}"></label>
      <label class="f"><span>Ngày hết hạn</span><input type="date" name="expiry_date" value="${esc(c.expiry_date)}"></label>
    </div>
    <label class="f"><span>Ghi chú</span><textarea name="notes" maxlength="2000" rows="2">${esc(c.notes)}</textarea></label>
    ${storageFieldsHtml(c)}`;
}

// Lưu trữ trên Google Drive, cùng quy tắc với app Doc Vault: yyyymmdd_<tên gợi nhớ>-<type>-<loại giấy tờ>.pdf
function storageFieldsHtml(c = {}) {
  const isAppendix = Boolean(c.parent_id) || c.doc_type === 'phu_luc_hop_dong';
  return `<fieldset class="dv-fieldset"><legend>Lưu trữ trên Google Drive</legend>
    <div class="row">
      <label class="f"><span>Loại giấy tờ</span><select name="doc_type" ${c.parent_id ? 'disabled' : ''}>
        <option value="hop_dong" ${isAppendix ? '' : 'selected'}>Hợp đồng</option>
        <option value="phu_luc_hop_dong" ${isAppendix ? 'selected' : ''}>Phụ lục hợp đồng</option></select></label>
      <label class="f"><span>Type tag</span>${tagInput('type_tag', c.type_tag)}</label>
    </div>
    <label class="f"><span>Tên gợi nhớ trong tên file</span><input type="text" name="doc_name" maxlength="100" value="${esc(c.doc_name)}" placeholder="Để trống: lấy tên đối tác (vd. buffet sen)"></label>
    <p class="muted small" style="margin:0">Tên file trên Drive: <code>yyyymmdd_tên-type-${isAppendix ? 'phu_luc_hop_dong' : 'hop_dong'}.pdf</code>, trong thư mục <code>Hop_dong_va_hoa_don/năm/quý</code>. Type để trống thì lấy theo loại hợp đồng (vd. Lao động → lao_dong).</p>
  </fieldset>`;
}

function uploadModal(defaults, onDone, presetFile) {
  const m = modal(
    'Tải lên hợp đồng cũ (PDF scan)',
    `<form>
      ${
        presetFile
          ? `<div class="banner small">Tệp: <b>${esc(presetFile.name)}</b> (${fmtSize(presetFile.size)})</div>`
          : '<label class="f"><span>Tệp PDF (tối đa 25MB)</span><input type="file" name="file" accept="application/pdf,.pdf" required></label>'
      }
      <label class="f"><span>Tên hợp đồng</span><input type="text" name="title" maxlength="300" placeholder="Để trống sẽ lấy theo tên tệp" value="${esc(defaults.title)}"></label>
      ${metaFieldsHtml(defaults)}
      ${defaults.parent_id ? `<input type="hidden" name="parent_id" value="${esc(defaults.parent_id)}">` : ''}
      <p class="muted small">Trong phần mềm, hợp đồng được xếp theo <b>năm, quý, tháng ký</b>, <b>loại hợp đồng</b> và <b>phòng ban</b>. Bản scan được đưa lên Google Drive ngay (nếu đã kết nối).</p>
      <div class="form-foot"><button class="btn primary" type="submit">Tải lên</button></div>
    </form>`,
    { wide: true }
  );
  $('form', m.el).onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', m.el), async () => {
      const fd = new FormData(e.target);
      if (presetFile) fd.set('file', presetFile, presetFile.name);
      const r = await api('POST', '/contracts/upload', fd);
      m.close();
      toast('Đã lưu trữ hợp đồng.', 'ok');
      onDone(r.id);
    });
  };
}

// ---------- cây thư mục ảo ----------
// Hợp đồng không nằm trong thư mục thật: thư mục được dựng từ năm, ngày ký, phòng ban và loại hợp đồng,
// nên một hợp đồng xuất hiện đúng chỗ ở cả ba cách xếp.
const TREE_MODES = {
  time: { label: 'Thời gian', hint: 'Năm → Quý → Tháng ký', levels: ['year', 'quarter', 'month'] },
  type: { label: 'Loại HĐ', hint: 'Loại hợp đồng → Năm', levels: ['category', 'year'] },
  dept: { label: 'Phòng ban', hint: 'Năm → Phòng ban → Loại hợp đồng', levels: ['year', 'department', 'category'] },
};
const NO_DATE = 'none';
const ROMAN = ['', 'I', 'II', 'III', 'IV'];

function treeKey(row, level) {
  if (level === 'year') return String(row.year);
  if (level === 'quarter') return row.month ? String(Math.ceil(row.month / 3)) : NO_DATE;
  if (level === 'month') return row.month ? String(row.month) : NO_DATE;
  return row[level];
}
function treeLabel(level, key) {
  if (level === 'year') return `Năm ${key}`;
  if (level === 'quarter') return key === NO_DATE ? 'Chưa có ngày ký' : `Quý ${ROMAN[key]}`;
  // "Tháng 01" (có số 0) để thứ tự trên Google Drive cũng đúng: Drive xếp tên thư mục theo chữ cái.
  if (level === 'month') return key === NO_DATE ? 'Chưa có ngày ký' : `Tháng ${String(key).padStart(2, '0')}`;
  return key;
}
// Thứ tự: năm mới trước; quý, tháng tăng dần; phòng ban, loại theo thứ tự trong Thiết lập.
function treeSort(level) {
  const order = level === 'category' ? state.me.categories : level === 'department' ? state.me.departments : null;
  return ([a], [b]) => {
    if (level === 'year') return b - a;
    if (level === 'quarter' || level === 'month') return (a === NO_DATE) - (b === NO_DATE) || a - b;
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0) - (ib < 0) || ia - ib || a.localeCompare(b, 'vi');
  };
}
function buildTree(rows, levels) {
  const rootNode = { n: 0, children: new Map() };
  for (const r of rows) {
    let node = rootNode;
    node.n += r.n;
    for (const level of levels) {
      const key = treeKey(r, level);
      if (!node.children.has(key)) node.children.set(key, { n: 0, children: new Map() });
      node = node.children.get(key);
      node.n += r.n;
    }
  }
  return rootNode;
}
function treeHtml(rows, mode, filter) {
  const { levels } = TREE_MODES[mode];
  const top = buildTree(rows, levels);
  const link = (label, n, f, active, cls = '') =>
    `<a class="${active ? 'active' : ''} ${cls}" href="${esc(withQuery('#/contracts', { view: mode, ...f }))}"><span>${esc(label)}</span><span class="n">${n}</span></a>`;
  const render = (node, depth, path) => {
    const level = levels[depth];
    return `<ul>${[...node.children.entries()]
      .sort(treeSort(level))
      .map(([key, child]) => {
        const f = { ...path, [level]: key };
        const open = levels.slice(0, depth + 1).every((l) => String(filter[l] ?? '') === String(f[l]));
        const deeper = levels[depth + 1];
        const active = open && !(deeper && filter[deeper]);
        const leaf = !deeper || (level === 'quarter' && key === NO_DATE);
        return `<li class="lvl-${depth}">${link(treeLabel(level, key), child.n, f, active, leaf ? '' : open ? 'open' : 'closed')}${
          open && !leaf ? render(child, depth + 1, f) : ''
        }</li>`;
      })
      .join('')}</ul>`;
  };
  const anyFilter = levels.some((l) => filter[l]);
  return `<ul><li>${link('Tất cả hợp đồng', top.n, {}, !anyFilter, 'all')}</li></ul>${render(top, 0, {})}`;
}

function readTreeMode(query) {
  if (TREE_MODES[query.view]) return query.view;
  try {
    const saved = localStorage.getItem('treeMode');
    if (TREE_MODES[saved]) return saved;
  } catch {}
  return 'time';
}

async function viewContracts(root, params, query) {
  const mode = readTreeMode(query);
  try { localStorage.setItem('treeMode', mode); } catch {}
  const { levels } = TREE_MODES[mode];
  const filter = { view: mode, q: query.q, status: query.status };
  for (const l of levels) if (query[l]) filter[l] = query[l];
  const [tree, list, drive] = await Promise.all([
    api('GET', '/contracts/tree'),
    api('GET', withQuery('/contracts', { ...filter, view: undefined })),
    api('GET', '/gdrive').catch(() => null),
  ]);
  const driveOn = drive && drive.connected;
  const driveBadge = driveOn
    ? `<div class="drive-badge"><span class="dt-ico drive"></span><span>Đang đồng bộ lên Google Drive (${esc(drive.rootName)})</span>${
        drive.rootUrl ? `<a href="${esc(drive.rootUrl)}" target="_blank" rel="noopener">Mở Drive</a>` : ''
      }</div>`
    : '';

  const crumbs = levels.filter((l) => filter[l]).map((l) => treeLabel(l, filter[l])).join(' › ') || 'Tất cả hợp đồng';
  root.innerHTML = `
    <div class="page-h"><div><h1>Kho hợp đồng</h1><div class="sub">${esc(crumbs)} · ${list.length} hợp đồng</div></div>
      <div class="actions"><a class="btn primary" href="#/templates">Soạn hợp đồng mới</a><button class="btn" data-act="upload">Tải lên bản scan</button><a class="btn" href="#/upload">Tải tài liệu (ảnh / PDF)</a></div></div>
    <div class="browser">
      <div class="card tree">
        <div class="tabs tree-tabs">${Object.entries(TREE_MODES)
          .map(([k, m]) => `<button type="button" data-mode="${k}" class="${k === mode ? 'active' : ''}" title="${esc(m.hint)}">${m.label}</button>`)
          .join('')}</div>
        <div class="muted small tree-hint">Xếp theo: ${esc(TREE_MODES[mode].hint)}</div>
        ${driveBadge}
        ${tree.length ? treeHtml(tree, mode, filter) : '<div class="muted small" style="padding:8px">Chưa có hợp đồng nào.</div>'}
      </div>
      <div class="card">
        <form class="filters">
          <input type="search" name="q" placeholder="Tìm theo tên, số hợp đồng, đối tác…" value="${esc(filter.q)}">
          <select name="status"><option value="">Mọi trạng thái</option>${Object.entries(STATUS)
            .map(([k, v]) => `<option value="${k}" ${filter.status === k ? 'selected' : ''}>${v}</option>`)
            .join('')}</select>
          <button class="btn" type="submit">Lọc</button>
        </form>
        ${contractTable(list, 'Không có hợp đồng nào trong thư mục này.')}
      </div>
    </div>`;

  const apply = () => go(withQuery('#/contracts', { ...filter, ...formValues($('.filters', root)) }));
  $('.filters', root).onsubmit = (e) => { e.preventDefault(); apply(); };
  $('.filters select', root).onchange = apply;
  $$('.tree-tabs button', root).forEach((b) => (b.onclick = () => go(withQuery('#/contracts', { view: b.dataset.mode, q: filter.q, status: filter.status }))));
  const openUpload = () =>
    uploadModal({ department: filter.department, category: filter.category }, (id) => go(`#/contracts/${id}`));
  $('[data-act=upload]', root).onclick = openUpload;
  if (query.upload) openUpload();
}

// ---------- chi tiết hợp đồng ----------
async function viewContract(root, params) {
  const id = params[0];
  const c = await api('GET', `/contracts/${id}`);
  const reload = () => viewContract(root, params);
  const electronic = c.kind === 'electronic';
  const mySig = c.signatures.find((s) => s.side === c.owner_side);
  const partnerSig = c.signatures.find((s) => s.side !== c.owner_side);
  const shareUrl = c.share_token ? `${location.origin}/#/s/${c.share_token}` : '';
  const invoiced = c.invoices.reduce((a, i) => a + i.amount, 0);
  const paid = c.invoices.filter((i) => i.paid).reduce((a, i) => a + i.amount, 0);
  const unfilled = electronic ? extractFields(c.content).length : 0;
  // Hợp đồng lao động đã ký: nhắc tải kèm CCCD (lưu thành …-lao_dong-cccd.pdf, cùng tên gợi nhớ).
  const signedDone = electronic ? Boolean(c.completed_at) : true;
  const needsCccd = signedDone && c.effective_tag === 'lao_dong' && c.doc_type === 'hop_dong';
  const cccdDate = c.completed_at ? DocVault.toYmd(new Date(c.completed_at)) : c.sign_date ? c.sign_date.replace(/-/g, '') : '';
  const cccdHref = withQuery('#/upload', { category: 'hop_dong_va_hoa_don', docType: 'cccd', type: 'lao_dong', name: c.effective_name, date: cccdDate });
  setTimeout(() => (state.justSigned = null), 0);

  root.innerHTML = `
    <div class="page-h"><div><h1>${esc(c.title)}</h1>
      <div class="sub"><a href="${esc(withQuery('#/contracts', { year: c.year, department: c.department, category: c.category }))}">Năm ${c.year} › ${esc(c.department)} › ${esc(c.category)}</a></div></div>
      <div class="actions">${badge(c.status)}
        ${
          electronic
            ? `<button class="btn" data-act="print">In</button><a class="btn" href="/api/contracts/${c.id}/pdf?download=1" title="PDF giống bản lưu trên Google Drive">Tải PDF</a>`
            : `<a class="btn" href="/api/contracts/${c.id}/file" target="_blank" rel="noopener">Mở PDF</a>`
        }
        ${c.drive_url ? `<a class="btn" href="${esc(c.drive_url)}" target="_blank" rel="noopener" title="Bản đồng bộ trên Google Drive"><span class="dt-ico drive"></span>Mở trên Drive</a>` : ''}
      </div></div>
    <div class="doc-layout">
      <div>${
        electronic
          ? `<div class="paper ${state.justSigned === c.id ? 'stamp-in' : ''}">${paperHtml(c.content, c.signatures)}</div>`
          : `<iframe class="pdf-frame" title="Bản scan hợp đồng" src="/api/contracts/${c.id}/file"></iframe>`
      }</div>
      <div class="side-panel">
        ${
          needsCccd
            ? `<div class="card dv-cccd"><h2>Hợp đồng lao động đã ký</h2>
                <p class="small" style="margin:0 0 10px">Hãy tải kèm <b>CCCD</b> của người lao động để lưu cùng bộ hồ sơ trên Drive (<code>…-lao_dong-cccd.pdf</code>).</p>
                <a class="btn primary block" href="${esc(cccdHref)}">Tải CCCD kèm theo</a></div>`
            : ''
        }
        ${
          electronic
            ? `<div class="card"><h2>Ký và gửi</h2><div class="stack">
                ${unfilled && !mySig ? `<div class="banner warn small" style="margin:0">Còn <b>${unfilled}</b> chỗ chưa điền (tô vàng).</div>` : ''}
                ${c.editable ? `<a class="btn" href="#/contracts/${c.id}/edit">Chỉnh sửa nội dung</a>` : ''}
                ${
                  mySig
                    ? `<div class="small">Bên ${c.owner_side} (bạn) đã ký lúc ${esc(fmtDateTime(mySig.signed_at))}.</div>
                       ${partnerSig ? '' : '<button class="btn danger" data-act="unsign">Huỷ chữ ký của tôi</button>'}`
                    : '<button class="btn primary" data-act="sign">Ký &amp; đóng dấu</button>'
                }
                ${
                  partnerSig
                    ? `<div class="small">Đối tác (${esc(partnerSig.signer_name)}) đã ký lúc ${esc(fmtDateTime(partnerSig.signed_at))}.</div>`
                    : c.share_token
                      ? `<div class="small muted">Liên kết ký dành cho đối tác:</div>
                         <div class="linkbox"><input type="text" readonly value="${esc(shareUrl)}"><button class="btn sm" data-act="copy">Chép</button></div>
                         <a class="btn" data-act="mail" href="#">Soạn email gửi đối tác</a>
                         <button class="btn danger" data-act="revoke">Thu hồi liên kết</button>`
                      : `<button class="btn ${mySig ? 'primary' : ''}" data-act="send">Gửi cho đối tác ký</button>`
                }
              </div></div>`
            : ''
        }
        <div class="card"><h2>Thông tin lưu trữ</h2>
          <dl class="kv">
            <dt>Số hợp đồng</dt><dd>${esc(c.number) || '—'}</dd>
            <dt>Đối tác</dt><dd>${esc(c.partner_name) || '—'}${c.partner_email ? `<br><span class="muted">${esc(c.partner_email)}</span>` : ''}</dd>
            <dt>Ngày ký</dt><dd>${fmtDate(c.sign_date) || '—'}</dd>
            <dt>Hết hạn</dt><dd>${fmtDate(c.expiry_date) || '—'}</dd>
            <dt>Giá trị</dt><dd>${fmtMoney(c.value) || '—'}</dd>
            <dt>Loại</dt><dd>${electronic ? 'Hợp đồng điện tử' : `Bản scan (${esc(c.file_name)})`}</dd>
            ${c.notes ? `<dt>Ghi chú</dt><dd>${esc(c.notes)}</dd>` : ''}
          </dl>
          <div class="actions" style="margin-top:12px">
            <button class="btn sm" data-act="meta">Sửa thông tin</button>
            ${electronic ? '<button class="btn sm" data-act="template">Lưu thành mẫu</button>' : ''}
            <button class="btn sm danger" data-act="delete">Xoá</button>
          </div>
        </div>
        <div class="card"><h2>Lưu trữ Google Drive</h2>
          <dl class="kv">
            <dt>Loại giấy tờ</dt><dd>${esc(dvDocTypeLabel(c.doc_type))}${c.parent ? `<br><span class="small">của <a href="#/contracts/${c.parent.id}">${esc(c.parent.title)}</a></span>` : ''}</dd>
            <dt>Type tag</dt><dd>${c.effective_tag ? `<span class="dv-chip on static">${esc(dvTagLabel(c.effective_tag))}</span>` : '<span class="muted">khac</span>'}</dd>
            <dt>Tên gợi nhớ</dt><dd>${esc(c.effective_name)}</dd>
            <dt>Tên file</dt><dd>${
              c.drive_name
                ? `<code class="dv-fname">${esc(c.drive_name)}</code>`
                : '<span class="muted small">Hợp đồng điện tử chỉ lên Drive (dạng PDF) khi hai bên đã ký đủ; ngày trong tên file là ngày ký xong.</span>'
            }</dd>
          </dl>
          ${c.drive_url ? `<a class="btn sm" href="${esc(c.drive_url)}" target="_blank" rel="noopener"><span class="dt-ico drive"></span>Mở trên Drive</a>` : ''}
        </div>
        ${
          c.parent
            ? ''
            : `<div class="card"><h2>Phụ lục hợp đồng</h2>
                ${
                  c.appendices.length
                    ? `<ul class="plain">${c.appendices.map((a) => `<li><a href="#/contracts/${a.id}">${esc(a.title)}</a> ${badge(a.status)}</li>`).join('')}</ul>`
                    : '<div class="muted small">Chưa có phụ lục.</div>'
                }
                <div class="actions" style="margin-top:12px">
                  <a class="btn sm" href="#/contracts/new?parent=${c.id}">Soạn phụ lục</a>
                  <button class="btn sm" data-act="appendix-scan">Tải lên phụ lục (PDF)</button>
                </div></div>`
        }
        <div class="card"><h2>Hoá đơn liên quan</h2>
          ${
            c.invoices.length
              ? `<table class="t"><tbody>${c.invoices
                  .map(
                    (i) => `<tr><td>${i.file_name ? `<a href="/api/invoices/${i.id}/file" target="_blank" rel="noopener"><b>${esc(i.number)}</b></a>` : `<b>${esc(i.number)}</b>`}
                      <div class="small muted">${fmtDate(i.issue_date)} · ${i.direction === 'out' ? 'Bán ra' : 'Mua vào'}</div></td>
                      <td class="right nowrap">${fmtMoney(i.amount)}<br><span class="badge ${i.paid ? 'paid' : 'unpaid'}">${i.paid ? 'Đã thanh toán' : 'Chưa thanh toán'}</span></td></tr>`
                  )
                  .join('')}</tbody></table>
                 <div class="small muted" style="margin-top:8px">Đã xuất hoá đơn ${fmtMoney(invoiced)}${c.value ? ` / ${fmtMoney(c.value)}` : ''} · đã thanh toán ${fmtMoney(paid)}</div>`
              : '<div class="muted small">Chưa có hoá đơn nào gắn với hợp đồng này.</div>'
          }
          <div class="actions" style="margin-top:12px"><button class="btn sm" data-act="invoice">Thêm hoá đơn</button></div>
        </div>
        <div class="card"><h2>Lịch sử</h2>
          <ul class="timeline">${c.events.map((e) => `<li>${esc(e.action)}<div class="small muted">${esc(fmtDateTime(e.at))} · ${esc(e.actor)}</div></li>`).join('')}</ul>
        </div>
      </div>
    </div>`;

  const act = (name, fn) => {
    const el = $(`[data-act=${name}]`, root);
    if (el) el.onclick = (e) => { e.preventDefault(); fn(el); };
  };
  act('print', () => window.print());
  act('copy', () => copyText(shareUrl));
  act('mail', () => {
    const subject = `Đề nghị ký hợp đồng: ${c.title}`;
    const body = `Kính gửi Quý đối tác,\n\n${state.me.company_name || state.me.name} gửi Quý đối tác hợp đồng "${c.title}"${c.number ? ` (số ${c.number})` : ''}.\nVui lòng xem và ký trực tuyến tại liên kết sau:\n${shareUrl}\n\nTrân trọng.`;
    location.href = `mailto:${encodeURIComponent(c.partner_email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  });
  act('unsign', (btn) => confirm('Huỷ chữ ký của bạn trên hợp đồng này?') && busy(btn, async () => { await api('POST', `/contracts/${id}/unsign`); reload(); }));
  act('revoke', (btn) => confirm('Thu hồi liên kết? Đối tác sẽ không mở được hợp đồng nữa.') && busy(btn, async () => { await api('POST', `/contracts/${id}/revoke`); reload(); }));
  act('delete', (btn) => {
    if (!confirm(`Xoá hợp đồng "${c.title}"? Thao tác này không hoàn tác được.`)) return;
    if (c.status === 'completed' && !confirm('Hợp đồng đã được hai bên ký. Bạn chắc chắn muốn xoá vĩnh viễn?')) return;
    busy(btn, async () => {
      await api('DELETE', `/contracts/${id}?force=1`);
      toast('Đã xoá hợp đồng.');
      go('#/contracts');
    });
  });
  act('template', (btn) =>
    busy(btn, async () => {
      const r = await api('POST', '/templates', { name: c.title, category: c.category, department: c.department, content: c.content, description: 'Tạo từ hợp đồng đã soạn.' });
      toast('Đã lưu thành mẫu. Hãy thay thông tin riêng bằng {{Tên trường}} để tái sử dụng.', 'ok');
      go(`#/templates/${r.id}/edit`);
    })
  );
  act('invoice', () => invoiceModal({ contract_id: c.id, partner_name: c.partner_name }, reload));
  act('appendix-scan', () =>
    uploadModal(
      { parent_id: c.id, doc_type: 'phu_luc_hop_dong', title: `Phụ lục - ${c.title}`, partner_name: c.partner_name, partner_email: c.partner_email, department: c.department, category: c.category, type_tag: c.type_tag, doc_name: c.doc_name },
      (newId) => go(`#/contracts/${newId}`)
    ));
  act('meta', () => {
    const m = modal(
      'Sửa thông tin lưu trữ',
      `<form><label class="f"><span>Tên hợp đồng</span><input type="text" name="title" required maxlength="300" value="${esc(c.title)}" ${electronic && !c.editable ? 'disabled' : ''}></label>
        ${metaFieldsHtml(c)}
        ${electronic && !c.editable ? '<p class="muted small">Hợp đồng đã có chữ ký nên tên, số và nội dung hợp đồng được khoá.</p>' : ''}
        <div class="form-foot"><button class="btn primary" type="submit">Lưu</button></div></form>`,
      { wide: true }
    );
    if (electronic && !c.editable) $('[name=number]', m.el).disabled = true;
    $('form', m.el).onsubmit = (e) => {
      e.preventDefault();
      busy($('button[type=submit]', m.el), async () => {
        await api('PUT', `/contracts/${id}`, { title: c.title, number: c.number, ...formValues(e.target) });
        m.close();
        reload();
      });
    };
  });
  act('send', () => {
    const m = modal(
      'Gửi hợp đồng cho đối tác',
      `<form>
        ${mySig ? '' : '<div class="banner warn small">Bạn chưa ký hợp đồng này. Bạn vẫn có thể gửi để đối tác ký trước.</div>'}
        <label class="f"><span>Email đối tác</span><input type="email" name="partner_email" value="${esc(c.partner_email)}" placeholder="doitac@congty.vn"></label>
        <p class="muted small">Hệ thống tạo một liên kết ký riêng cho hợp đồng này. Nếu đối tác có tài khoản với email trên, hợp đồng tự xuất hiện trong mục <b>Hợp đồng đến</b> của họ và họ ký bằng chữ ký, con dấu đã lưu. Nếu chưa có tài khoản, họ vẫn ký được ngay trên liên kết.</p>
        <div class="form-foot"><button class="btn primary" type="submit">Tạo liên kết gửi</button></div></form>`
    );
    $('form', m.el).onsubmit = (e) => {
      e.preventDefault();
      busy($('button[type=submit]', m.el), async () => {
        await api('POST', `/contracts/${id}/send`, formValues(e.target));
        m.close();
        toast('Đã tạo liên kết. Hãy gửi liên kết cho đối tác.', 'ok');
        reload();
      });
    };
  });
  act('sign', async () => {
    const sigs = await api('GET', '/signatures');
    const signatures = sigs.filter((s) => s.kind === 'signature');
    const seals = sigs.filter((s) => s.kind === 'seal');
    if (!sigs.length) {
      const m = modal('Chưa có chữ ký, con dấu', `<p>Bạn cần lưu chữ ký hoặc con dấu trước khi ký hợp đồng.</p><div class="form-foot"><a class="btn primary" href="#/signatures">Thiết lập ngay</a></div>`);
      $('a', m.el).onclick = m.close;
      return;
    }
    const m = modal(
      'Ký & đóng dấu',
      `<form>
        ${unfilled ? `<div class="banner warn small">Hợp đồng còn <b>${unfilled}</b> chỗ chưa điền. Sau khi ký, nội dung sẽ bị khoá.</div>` : ''}
        <div class="row">
          <label class="f"><span>Người ký</span><input type="text" name="signer_name" required maxlength="100" value="${esc(state.me.rep_name || state.me.name)}"></label>
          <label class="f"><span>Chức vụ</span><input type="text" name="signer_title" maxlength="100" value="${esc(state.me.rep_title)}"></label>
        </div>
        <label class="f"><span>Chữ ký</span></label>${signatures.length ? pickList('signature_id', signatures) : '<p class="muted small">Chưa lưu chữ ký nào.</p>'}
        <label class="f"><span>Con dấu</span></label>${seals.length ? pickList('seal_id', seals) : '<p class="muted small">Chưa lưu con dấu nào.</p>'}
        <p class="muted small">Bạn ký với tư cách <b>Bên ${c.owner_side}</b>. Hệ thống ghi lại thời điểm ký, địa chỉ IP và mã băm nội dung để đối chiếu về sau.</p>
        <div class="form-foot"><button class="btn primary" type="submit">Xác nhận ký</button></div></form>`,
      { wide: true }
    );
    $('form', m.el).onsubmit = (e) => {
      e.preventDefault();
      busy($('button[type=submit]', m.el), async () => {
        await api('POST', `/contracts/${id}/sign`, formValues(e.target));
        state.justSigned = c.id;
        m.close();
        toast('Đã ký hợp đồng.', 'ok');
        reload();
      });
    };
  });
}

// ---------- hợp đồng đối tác gửi đến ----------
async function viewInbox(root) {
  const list = await api('GET', '/inbox');
  root.innerHTML = `
    <div class="page-h"><div><h1>Hợp đồng đến</h1><div class="sub">Hợp đồng do đối tác gửi tới email ${esc(state.me.email)}</div></div></div>
    <div class="card">${
      list.length
        ? `<table class="t"><thead><tr><th>Hợp đồng</th><th>Bên gửi</th><th>Ngày gửi</th><th>Trạng thái</th><th></th></tr></thead><tbody>${list
            .map(
              (c) => `<tr><td><b>${esc(c.title)}</b>${c.number ? `<div class="small muted">Số ${esc(c.number)}</div>` : ''}</td>
                <td>${esc(c.sender_company || c.sender_name || c.sender_email)}</td><td class="nowrap">${esc(fmtDateTime(c.sent_at))}</td>
                <td>${c.signed_by_me ? '<span class="badge completed">Bạn đã ký</span>' : '<span class="badge signed">Chờ bạn ký</span>'}</td>
                <td class="right"><a class="btn sm ${c.signed_by_me ? '' : 'primary'}" href="#/s/${esc(c.token)}">${c.signed_by_me ? 'Xem' : 'Xem & ký'}</a></td></tr>`
            )
            .join('')}</tbody></table>`
        : '<div class="empty">Chưa có hợp đồng nào được gửi đến bạn.</div>'
    }</div>`;
}

// ---------- trang ký dành cho đối tác (không cần tài khoản) ----------
async function viewShare(root, params) {
  const token = params[0];
  let c;
  try {
    c = await api('GET', `/share/${token}`);
  } catch (err) {
    root.innerHTML = `<div class="auth solo"><div class="box card"><h2>Không mở được hợp đồng</h2><p>${esc(err.message)}</p></div></div>`;
    return;
  }
  const side = c.partner_side;
  const signed = c.signatures.find((s) => s.side === side);
  const canSign = !signed && !c.is_owner;
  const saved = canSign && state.me ? await api('GET', '/signatures') : [];
  const savedSigs = saved.filter((s) => s.kind === 'signature');
  const savedSeals = saved.filter((s) => s.kind === 'seal');
  const back = `#/s/${token}`;

  root.innerHTML = `<div class="public">
    <div class="public-top"><div><h1>${esc(c.title)}</h1><div class="muted">${esc(c.sender)} gửi${c.number ? ` · Số ${esc(c.number)}` : ''}</div></div>
      <div class="actions">${badge(c.status)}<button class="btn" data-act="print">In / Lưu PDF</button>
        ${state.me ? '<a class="btn" href="#/inbox">Về trang của tôi</a>' : `<a class="btn" href="${esc(withQuery('#/login', { next: back }))}">Đăng nhập</a>`}</div></div>
    <div class="doc-layout">
      <div class="paper ${state.justSigned === token ? 'stamp-in' : ''}">${paperHtml(c.content, c.signatures)}</div>
      <div class="side-panel">
        <div class="card">${
          c.is_owner
            ? '<h2>Đây là hợp đồng của bạn</h2><p class="small muted">Trang này là bản đối tác nhìn thấy. Hãy ký trong trang chi tiết hợp đồng.</p>'
            : signed
              ? `<h2>Bạn đã ký hợp đồng này</h2><p class="small">${esc(signed.signer_name)} ký lúc ${esc(fmtDateTime(signed.signed_at))}.</p>
                 <p class="small muted">${c.status === 'completed' ? 'Hai bên đã ký đầy đủ. Bạn có thể in hoặc lưu PDF để lưu trữ.' : 'Đang chờ bên còn lại ký.'}</p>`
              : `<h2>Ký với tư cách Bên ${side}</h2>
                <form>
                  <label class="f"><span>Họ tên người ký</span><input type="text" name="signer_name" required maxlength="100" value="${esc(state.me ? state.me.rep_name || state.me.name : '')}"></label>
                  <label class="f"><span>Chức vụ</span><input type="text" name="signer_title" maxlength="100" value="${esc(state.me ? state.me.rep_title : '')}"></label>
                  ${savedSigs.length ? `<label class="f"><span>Chữ ký đã lưu</span></label>${pickList('saved_sig', savedSigs)}` : ''}
                  <label class="f"><span>${savedSigs.length ? 'Hoặc ký' : 'Ký'} trực tiếp vào khung</span></label>
                  <canvas class="pad" width="640" height="300"></canvas>
                  <div class="actions" style="margin:6px 0 12px"><button class="btn sm" type="button" data-act="clear">Ký lại</button></div>
                  <label class="f"><span>Hoặc tải ảnh chữ ký (PNG/JPG)</span><input type="file" name="sig_file" accept="image/png,image/jpeg"></label>
                  ${savedSeals.length ? `<label class="f"><span>Con dấu đã lưu</span></label>${pickList('saved_seal', savedSeals)}` : ''}
                  <label class="f"><span>${savedSeals.length ? 'Hoặc tải' : 'Tải'} ảnh con dấu (nếu có)</span><input type="file" name="seal_file" accept="image/png,image/jpeg"></label>
                  <label class="check"><input type="checkbox" name="agree" required><span>Tôi đã đọc, hiểu và đồng ý toàn bộ nội dung hợp đồng này.</span></label>
                  <button class="btn primary block" type="submit">Ký hợp đồng</button>
                  ${state.me ? '' : `<p class="small muted" style="margin-top:10px">Có tài khoản? <a href="${esc(withQuery('#/login', { next: back }))}">Đăng nhập</a> để dùng chữ ký, con dấu đã lưu.</p>`}
                </form>`
        }</div>
        <div class="card"><h2>Mã đối chiếu nội dung</h2><div class="hash">SHA-256: ${esc(c.content_hash)}</div>
          <p class="small muted" style="margin:8px 0 0">Hai bên có cùng mã này nghĩa là đang xem cùng một nội dung.</p></div>
      </div>
    </div></div>`;

  $('[data-act=print]', root).onclick = () => window.print();
  const form = $('form', root);
  if (!form) return;
  const pad = drawPad($('canvas.pad', root));
  $('[data-act=clear]', root).onclick = () => pad.clear();
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const f = new FormData(form);
      const fromSaved = (list, id) => (list.find((s) => String(s.id) === id) || {}).image || null;
      const sigFile = f.get('sig_file');
      const sealFile = f.get('seal_file');
      const signature_img =
        sigFile && sigFile.size ? await imageFileToDataUrl(sigFile) : !pad.isEmpty() ? pad.toDataUrl() : fromSaved(savedSigs, f.get('saved_sig'));
      const seal_img = sealFile && sealFile.size ? await imageFileToDataUrl(sealFile) : fromSaved(savedSeals, f.get('saved_seal'));
      if (!signature_img && !seal_img) throw new Error('Hãy ký vào khung hoặc tải lên chữ ký/con dấu.');
      await api('POST', `/share/${token}/sign`, {
        signer_name: f.get('signer_name'), signer_title: f.get('signer_title'), signature_img, seal_img, agree: true,
      });
      toast('Đã ký hợp đồng.', 'ok');
      state.justSigned = token;
      await viewShare(root, params);
      state.justSigned = null;
    });
  };
}
