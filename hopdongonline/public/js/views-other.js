'use strict';
/* Hoá đơn, chữ ký & con dấu, thiết lập. */

// ---------- hoá đơn ----------
async function invoiceModal(inv, onSaved, presetFile) {
  const contracts = await api('GET', '/contracts');
  const m = modal(
    inv.id ? 'Sửa hoá đơn' : 'Thêm hoá đơn',
    `<form>
      <div class="row">
        <label class="f"><span>Số hoá đơn</span><input type="text" name="number" required maxlength="100" value="${esc(inv.number)}"></label>
        <label class="f"><span>Ngày hoá đơn</span><input type="date" name="issue_date" value="${esc(inv.issue_date)}"></label>
      </div>
      <div class="row">
        <label class="f"><span>Loại</span><select name="direction">
          <option value="out" ${inv.direction !== 'in' ? 'selected' : ''}>Bán ra (phải thu)</option>
          <option value="in" ${inv.direction === 'in' ? 'selected' : ''}>Mua vào (phải trả)</option></select></label>
        <label class="f"><span>Số tiền (₫)</span><input type="number" name="amount" min="0" step="1" required value="${esc(inv.amount)}"></label>
      </div>
      <label class="f"><span>Thuộc hợp đồng</span><select name="contract_id"><option value="">— Không gắn hợp đồng —</option>${contracts
        .map((c) => `<option value="${c.id}" data-partner="${esc(c.partner_name)}" ${c.id === inv.contract_id ? 'selected' : ''}>${esc((c.number ? c.number + ' · ' : '') + c.title)}</option>`)
        .join('')}</select></label>
      <label class="f"><span>Đối tác</span><input type="text" name="partner_name" maxlength="200" value="${esc(inv.partner_name)}"></label>
      <fieldset class="dv-fieldset"><legend>Lưu trữ trên Google Drive</legend>
        <div class="row">
          <label class="f"><span>Type tag</span>${tagInput('type_tag', inv.type_tag)}</label>
          <label class="f"><span>Tên gợi nhớ</span><input type="text" name="doc_name" maxlength="100" value="${esc(inv.doc_name)}" placeholder="vd. buffet sen"></label>
        </div>
        <p class="muted small" style="margin:0">Để trống thì lấy theo hợp đồng liên kết, để hoá đơn và hợp đồng có tên khớp nhau: <code>yyyymmdd_tên-type-hoa_don.pdf</code>.</p>
      </fieldset>
      ${
        presetFile
          ? `<div class="banner small">Tệp: <b>${esc(presetFile.name)}</b> (${fmtSize(presetFile.size)})</div>`
          : `<label class="f"><span>Tệp hoá đơn PDF${inv.file_name ? ` (đang lưu: ${esc(inv.file_name)})` : ''}</span><input type="file" name="file" accept="application/pdf,.pdf"></label>`
      }
      <label class="f"><span>Ghi chú</span><textarea name="notes" rows="2" maxlength="2000">${esc(inv.notes)}</textarea></label>
      <label class="check"><input type="checkbox" name="paid" value="1" ${inv.paid ? 'checked' : ''}><span>Đã thanh toán</span></label>
      <div class="form-foot"><button class="btn primary" type="submit">Lưu hoá đơn</button></div>
    </form>`,
    { wide: true }
  );
  const form = $('form', m.el);
  form.contract_id.onchange = () => {
    const p = form.contract_id.selectedOptions[0].dataset.partner;
    if (p && !form.partner_name.value) form.partner_name.value = p;
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', m.el), async () => {
      const fd = new FormData(form);
      if (presetFile) fd.set('file', presetFile, presetFile.name);
      else if (!fd.get('file').size) fd.delete('file');
      if (inv.id) await api('PUT', `/invoices/${inv.id}`, fd);
      else await api('POST', '/invoices', fd);
      m.close();
      toast('Đã lưu hoá đơn.', 'ok');
      onSaved();
    });
  };
}

async function viewInvoices(root, params, query) {
  const filter = { q: query.q, direction: query.direction, paid: query.paid, year: query.year };
  const list = await api('GET', withQuery('/invoices', filter));
  const reload = () => viewInvoices(root, params, query);
  const sum = (f) => list.filter(f).reduce((a, i) => a + i.amount, 0);
  const thisYear = new Date().getFullYear();
  root.innerHTML = `
    <div class="page-h"><div><h1>Hoá đơn</h1><div class="sub">${list.length} hoá đơn · Bán ra ${fmtMoney(sum((i) => i.direction === 'out'))} · Mua vào ${fmtMoney(sum((i) => i.direction === 'in'))} · Chưa thanh toán ${fmtMoney(sum((i) => !i.paid))}</div></div>
      <div class="actions"><button class="btn primary" data-act="add">Thêm hoá đơn</button></div></div>
    <div class="card">
      <form class="filters">
        <input type="search" name="q" placeholder="Tìm theo số hoá đơn, đối tác…" value="${esc(filter.q)}">
        <select name="year"><option value="">Mọi năm</option>${Array.from({ length: 8 }, (_, i) => thisYear - i)
          .map((y) => `<option ${String(filter.year) === String(y) ? 'selected' : ''}>${y}</option>`)
          .join('')}</select>
        <select name="direction"><option value="">Bán ra &amp; mua vào</option><option value="out" ${filter.direction === 'out' ? 'selected' : ''}>Bán ra</option><option value="in" ${filter.direction === 'in' ? 'selected' : ''}>Mua vào</option></select>
        <select name="paid"><option value="">Mọi trạng thái</option><option value="0" ${filter.paid === '0' ? 'selected' : ''}>Chưa thanh toán</option><option value="1" ${filter.paid === '1' ? 'selected' : ''}>Đã thanh toán</option></select>
        <button class="btn" type="submit">Lọc</button>
      </form>
      ${
        list.length
          ? `<div class="table-wrap"><table class="t"><thead><tr><th>Số hoá đơn</th><th>Ngày</th><th>Đối tác</th><th>Hợp đồng</th><th>Loại</th><th class="right">Số tiền</th><th>Thanh toán</th><th></th></tr></thead><tbody>${list
              .map(
                (i) => `<tr>
                <td class="nowrap">${i.file_name ? `<a href="/api/invoices/${i.id}/file" target="_blank" rel="noopener" title="Mở PDF"><b>${esc(i.number)}</b></a>` : `<b>${esc(i.number)}</b>`}</td>
                <td class="nowrap">${fmtDate(i.issue_date)}</td>
                <td>${esc(i.partner_name)}</td>
                <td>${i.contract_id ? `<a href="#/contracts/${i.contract_id}">${esc(i.contract_number || i.contract_title)}</a>` : '<span class="muted">—</span>'}</td>
                <td class="nowrap">${i.direction === 'out' ? 'Bán ra' : 'Mua vào'}</td>
                <td class="right nowrap">${fmtMoney(i.amount)}</td>
                <td><button class="badge ${i.paid ? 'paid' : 'unpaid'}" style="border:0;cursor:pointer" data-paid="${i.id}" title="Bấm để đổi trạng thái">${i.paid ? 'Đã thanh toán' : 'Chưa thanh toán'}</button></td>
                <td class="right nowrap"><button class="btn sm" data-edit="${i.id}">Sửa</button> <button class="btn sm danger" data-del="${i.id}">Xoá</button></td></tr>`
              )
              .join('')}</tbody></table></div>`
          : '<div class="empty">Chưa có hoá đơn nào. Thêm hoá đơn PDF và gắn với hợp đồng để theo dõi thanh toán.</div>'
      }
    </div>`;
  const byId = (id) => list.find((i) => String(i.id) === id);
  const apply = () => go(withQuery('#/invoices', formValues($('.filters', root))));
  $('.filters', root).onsubmit = (e) => { e.preventDefault(); apply(); };
  $$('.filters select', root).forEach((s) => (s.onchange = apply));
  $('[data-act=add]', root).onclick = () => invoiceModal({}, reload);
  $$('[data-edit]', root).forEach((b) => (b.onclick = () => invoiceModal(byId(b.dataset.edit), reload)));
  $$('[data-paid]', root).forEach((b) => (b.onclick = () =>
    busy(b, async () => {
      await api('POST', `/invoices/${b.dataset.paid}/paid`, { paid: !byId(b.dataset.paid).paid });
      reload();
    })));
  $$('[data-del]', root).forEach((b) => (b.onclick = () =>
    confirm(`Xoá hoá đơn ${byId(b.dataset.del).number}?`) &&
    busy(b, async () => {
      await api('DELETE', `/invoices/${b.dataset.del}`);
      reload();
    })));
}

// ---------- chữ ký & con dấu ----------
function signatureModal(kind, onSaved) {
  const isSeal = kind === 'seal';
  const m = modal(
    isSeal ? 'Thêm con dấu' : 'Thêm chữ ký',
    `<form>
      <label class="f"><span>Tên gợi nhớ</span><input type="text" name="name" maxlength="80" placeholder="${isSeal ? 'Dấu tròn công ty' : 'Chữ ký Giám đốc'}"></label>
      ${isSeal ? '' : `<label class="f"><span>Ký trực tiếp vào khung</span></label><canvas class="pad" width="640" height="300"></canvas>
        <div class="actions" style="margin:6px 0 12px"><button class="btn sm" type="button" data-act="clear">Ký lại</button></div>`}
      <label class="f"><span>${isSeal ? 'Ảnh con dấu' : 'Hoặc tải ảnh chữ ký'} (PNG/JPG)</span><input type="file" name="file" accept="image/png,image/jpeg"></label>
      <label class="check"><input type="checkbox" name="remove_white" checked><span>Tách nền trắng (dùng khi ảnh là bản chụp/scan trên giấy trắng)</span></label>
      <div class="thumb hidden" data-el="preview" style="height:140px;border:1px solid var(--line);border-radius:8px;display:flex;align-items:center;justify-content:center;margin-bottom:12px;background:repeating-conic-gradient(#f3f4f7 0% 25%, #fff 0% 50%) 50% / 16px 16px"></div>
      <div class="form-foot"><button class="btn primary" type="submit">Lưu</button></div>
    </form>`
  );
  const form = $('form', m.el);
  const pad = isSeal ? null : drawPad($('canvas.pad', m.el));
  if (pad) $('[data-act=clear]', m.el).onclick = () => pad.clear();
  const fromFile = async () => {
    const file = form.file.files[0];
    return file ? imageFileToDataUrl(file, { removeWhite: form.remove_white.checked }) : null;
  };
  const showPreview = () =>
    busy(null, async () => {
      const url = await fromFile();
      const box = $('[data-el=preview]', m.el);
      box.classList.toggle('hidden', !url);
      box.innerHTML = url ? `<img alt="Xem trước" src="${esc(url)}">` : '';
    });
  form.file.onchange = showPreview;
  form.remove_white.onchange = showPreview;
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', m.el), async () => {
      const image = (await fromFile()) || (pad && !pad.isEmpty() ? pad.toDataUrl() : null);
      if (!image) throw new Error(isSeal ? 'Hãy chọn ảnh con dấu.' : 'Hãy ký vào khung hoặc chọn ảnh chữ ký.');
      await api('POST', '/signatures', { kind, name: form.name.value, image });
      m.close();
      toast('Đã lưu.', 'ok');
      onSaved();
    });
  };
}

async function viewSignatures(root) {
  const list = await api('GET', '/signatures');
  const reload = () => viewSignatures(root);
  const section = (kind, title, hint) => {
    const items = list.filter((s) => s.kind === kind);
    return `<div class="card"><div class="page-h" style="margin-bottom:12px"><div><h2 style="margin:0">${title}</h2><div class="muted small">${hint}</div></div>
      <button class="btn primary sm" data-add="${kind}">Thêm ${kind === 'seal' ? 'con dấu' : 'chữ ký'}</button></div>
      ${
        items.length
          ? `<div class="sig-grid">${items
              .map(
                (s) => `<div class="sig-card tilt"><div class="thumb"><img alt="${esc(s.name)}" src="${esc(s.image)}"></div>
                  <div class="nm">${esc(s.name)} ${s.is_default ? '<span class="badge sent">Mặc định</span>' : ''}</div>
                  <div class="actions" style="justify-content:center">${s.is_default ? '' : `<button class="btn sm" data-default="${s.id}">Đặt mặc định</button>`}<button class="btn sm danger" data-del="${s.id}">Xoá</button></div></div>`
              )
              .join('')}</div>`
          : '<div class="empty">Chưa có.</div>'
      }</div>`;
  };
  root.innerHTML = `
    <div class="page-h"><div><h1>Chữ ký &amp; con dấu</h1><div class="sub">Lưu một lần, đóng vào hợp đồng điện tử bằng một cú bấm.</div></div></div>
    ${section('signature', 'Chữ ký', 'Ký tay trên màn hình hoặc tải ảnh chữ ký đã scan.')}
    ${section('seal', 'Con dấu', 'Tải ảnh con dấu (nên dùng ảnh nền trong suốt, hoặc bật tách nền trắng).')}
    <div class="banner warn small" style="margin-top:16px"><b>Lưu ý pháp lý:</b> chữ ký và con dấu ở đây là hình ảnh kèm nhật ký ký (thời điểm, IP, mã băm nội dung), không phải chữ ký số có chứng thư theo Luật Giao dịch điện tử. Với giao dịch pháp luật bắt buộc chữ ký số (hoá đơn điện tử, kê khai thuế, BHXH…) hoặc hợp đồng giá trị lớn, hãy ký thêm bằng chữ ký số (USB token / ký số từ xa).</div>`;
  $$('[data-add]', root).forEach((b) => (b.onclick = () => signatureModal(b.dataset.add, reload)));
  $$('[data-default]', root).forEach((b) => (b.onclick = () => busy(b, async () => { await api('POST', `/signatures/${b.dataset.default}/default`); reload(); })));
  $$('[data-del]', root).forEach((b) => (b.onclick = () =>
    confirm('Xoá mục này? Các hợp đồng đã ký vẫn giữ nguyên hình chữ ký/con dấu.') && busy(b, async () => { await api('DELETE', `/signatures/${b.dataset.del}`); reload(); })));
}

// ---------- thiết lập ----------
async function viewSettings(root, params, query = {}) {
  const me = state.me;
  const drive = await api('GET', '/gdrive');
  root.innerHTML = `
    <div class="page-h"><div><h1>Thiết lập</h1><div class="sub">Hồ sơ công ty được tự điền vào hợp đồng; phòng ban và loại hợp đồng dùng để xếp thư mục lưu trữ.</div></div></div>
    <form>
      <div class="grid cols-2" style="align-items:start">
        <div class="card" style="margin:0"><h2>Hồ sơ công ty</h2>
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
          <label class="f"><span>Họ tên người dùng</span><input type="text" name="name" maxlength="100" value="${esc(me.name)}"></label>
          <div class="muted small">Email đăng nhập: ${esc(me.email)}</div>
        </div>
        <div class="card" style="margin:0"><h2>Thư mục lưu trữ</h2>
          <label class="f"><span>Phòng ban (mỗi dòng một phòng ban)</span><textarea name="departments" rows="7">${esc(me.departments.join('\n'))}</textarea></label>
          <label class="f"><span>Loại hợp đồng (mỗi dòng một loại)</span><textarea name="categories" rows="7">${esc(me.categories.join('\n'))}</textarea></label>
        </div>
      </div>
      <div class="form-foot" style="margin-top:16px"><button class="btn primary" type="submit">Lưu thiết lập</button></div>
    </form>
    <div class="card" style="margin-top:18px" data-el="drive" id="gdrive"></div>
    <div class="card" style="margin-top:18px" data-el="acc-store"></div>
    <div class="card" style="margin-top:18px" data-el="ai"></div>`;

  renderDriveSettings($('[data-el=drive]', root), drive);
  renderAccStoreSettings($('[data-el=acc-store]', root), drive);
  if (query.gdrive === 'connected') {
    announceStoreChanged();
    toast('Đã kết nối Google Drive. Đang đồng bộ hợp đồng lên Drive…', 'ok');
    history.replaceState(null, '', '#/settings');
    setTimeout(() => $('#gdrive', root)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
  } else if (query.gdrive === 'error') {
    toast(query.msg || 'Kết nối Google Drive không thành công.', 'error');
    history.replaceState(null, '', '#/settings');
    setTimeout(() => $('#gdrive', root)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
  }

  // API key Claude: máy chủ kiểm tra rồi lưu mã hoá; trình duyệt chỉ nhận lại vài ký tự gợi nhớ.
  const renderAi = () => {
    const u = state.me;
    const box = $('[data-el=ai]', root);
    box.innerHTML = `<h2>Trợ lý AI (Claude)</h2>
      <div class="key-status ${u.aiEnabled ? 'on' : ''}"><span class="dot"></span><div>${
        u.aiKeySource === 'user'
          ? `Đang dùng API key của bạn: <code>${esc(u.aiKeyHint)}</code>`
          : u.aiKeySource === 'server'
            ? 'Đang dùng API key chung của máy chủ. Bạn có thể nhập key riêng bên dưới.'
            : 'Chưa có API key. Trợ lý AI, nút “Soạn bằng AI” và OCR (nhận dạng chữ từ ảnh) đang tắt.'
      }</div></div>
      <form data-el="key-form">
        <label class="f"><span>${u.aiKeySource === 'user' ? 'Thay bằng API key khác' : 'API key của Claude'}</span>
          <div class="key-row"><input type="password" name="key" placeholder="sk-ant-…" autocomplete="off" spellcheck="false" required>
          <button class="btn primary" type="submit">Lưu key</button>
          ${u.aiKeySource === 'user' ? '<button class="btn danger" type="button" data-act="remove-key">Xoá key</button>' : ''}</div></label>
      </form>
      <p class="muted small" style="margin:0">Tạo key tại <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com → API keys</a>. Key được kiểm tra với Anthropic, lưu mã hoá trên máy chủ và không bao giờ gửi lại trình duyệt. Key này dùng chung cho Trợ lý AI, Soạn bằng AI và OCR trong trang Ảnh → PDF. Chi phí AI tính vào tài khoản Claude của key này (mô hình Claude Opus 5.5).</p>`;
    $('[data-el=key-form]', box).onsubmit = (e) => {
      e.preventDefault();
      busy($('button[type=submit]', box), async () => {
        const r = await api('PUT', '/me/ai-key', formValues(e.target));
        state.me = r;
        toast(r.verified ? 'API key hợp lệ, đã lưu.' : 'Đã lưu key (chưa kiểm tra được với Anthropic do lỗi mạng).', 'ok');
        renderAi();
      });
    };
    const remove = $('[data-act=remove-key]', box);
    if (remove)
      remove.onclick = () =>
        confirm('Xoá API key đã lưu?') &&
        busy(remove, async () => {
          state.me = await api('DELETE', '/me/ai-key');
          renderAi();
        });
  };
  renderAi();

  $('form', root).onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', root), async () => {
      const v = formValues(e.target);
      const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
      state.me = await api('PUT', '/me', { ...v, departments: lines(v.departments), categories: lines(v.categories) });
      toast('Đã lưu thiết lập.', 'ok');
    });
  };
}

// ---------- Google Drive (trong trang Thiết lập) ----------
// Cấu trúc thư mục chung với app Doc Vault (docvault-core).
function driveTreePreview(rootName) {
  const sample = [
    ['Hop_dong_va_hoa_don', 0], ['2026', 1], ['Q4', 2],
    ['20261124_buffet_sen-an_uong-hop_dong.pdf', 3, 'pdf'], ['20261124_buffet_sen-an_uong-hoa_don.pdf', 3, 'pdf'], ['20261201_nguyen_van_a-lao_dong-cccd.pdf', 3, 'pdf'],
    ['Q3', 2], ['Chung_chi', 0], ['Giay_to_tuy_than', 0], ['Khac', 0], ['_docvault_config.json', 0, 'doc'],
  ];
  return `<div class="drive-tree"><div class="dt-row" style="--d:0"><span class="dt-ico drive"></span><b>${esc(rootName)}</b></div>${sample
    .map(([name, d, kind]) => `<div class="dt-row" style="--d:${d + 1}"><span class="dt-ico ${kind || 'folder'}"></span>${esc(name)}</div>`)
    .join('')}</div>`;
}

function renderDriveSettings(box, d) {
  const redirect = d.redirectUri;
  const res = d.lastResult;
  const summary = res
    ? [res.created && `${res.created} tệp mới`, res.updated && `${res.updated} cập nhật`, res.moved && `${res.moved} di chuyển`, res.removed && `${res.removed} đưa vào thùng rác`, res.failed && `${res.failed} lỗi`]
        .filter(Boolean).join(', ') || 'không có thay đổi'
    : '';
  const step = (n, title, done, body) =>
    `<div class="drive-step ${done ? 'done' : ''}"><div class="ds-n">${done ? '✓' : n}</div><div class="ds-b"><h3>${title}</h3>${body}</div></div>`;
  const optForm = `
    <form data-el="opt-form">
      <label class="f"><span>Tên thư mục gốc trên Drive</span><input type="text" name="root_name" maxlength="120" value="${esc(d.rootName)}"></label>
      <p class="small muted" style="margin:-4px 0 10px">Đổi tên thoải mái: app điện thoại vẫn nhận ra thư mục này. Mặc định <code>PSI_DOCS</code>.</p>
      <label class="check"><input type="checkbox" name="auto_sync" ${d.autoSync ? 'checked' : ''}><span>Tự động đồng bộ mỗi khi thêm, sửa, ký hoặc xoá hợp đồng, hoá đơn</span></label>
      <div class="actions"><button class="btn" type="submit">Lưu</button></div>
    </form>`;
  // Máy chủ đã có sẵn ứng dụng Google (GOOGLE_CLIENT_ID/SECRET trong .env): khách hàng không phải
  // thấy Client ID hay Google Cloud, chỉ cần đăng nhập Gmail và bấm Cho phép.
  const simple = d.credSource === 'server';
  const simpleLeft = d.connected
    ? `<div class="drive-simple">
        <div class="g-account"><span class="g-logo">G</span><div><b>${esc(d.email)}</b><div class="small muted">Hợp đồng đang được lưu vào Google Drive của tài khoản này.</div></div></div>
        <div class="actions" style="margin:10px 0 18px"><button class="btn sm" data-act="connect">Đổi tài khoản Google</button><button class="btn sm danger" data-act="disconnect">Ngắt kết nối</button></div>
        ${optForm}
      </div>`
    : `<div class="drive-simple">
        <p style="margin:0 0 14px">Tự động lưu hợp đồng đã ký, bản scan và hoá đơn vào Google Drive của bạn (dạng PDF), cùng thư mục với app <b>Doc Vault</b> trên điện thoại. Chỉ cần đăng nhập Gmail và bấm <b>Cho phép</b>.</p>
        <button class="btn google" data-act="connect"><span class="g-logo">G</span>Đăng nhập với Google</button>
        <p class="small muted" style="margin:12px 0 0">Phần mềm chỉ được tạo và quản lý các tệp của chính nó trong Drive, không xem được email hay tài liệu khác của bạn. Bạn có thể ngắt kết nối bất cứ lúc nào.</p>
      </div>`;

  box.innerHTML = `
    <div class="drive-head">
      <div class="drive-logo" aria-hidden="true"><i></i><i></i><i></i></div>
      <div style="flex:1"><h2 style="margin:0">Google Drive</h2>
        <div class="muted small">Một thư mục gốc dùng chung với app Doc Vault: Hop_dong_va_hoa_don / năm / quý, tên file theo ngày, tên, type.</div></div>
      <div class="key-status ${d.connected ? 'on' : ''}" style="margin:0"><span class="dot"></span><div>${
        d.connected ? `Đã kết nối: <b>${esc(d.email || 'Google Drive')}</b>` : 'Chưa kết nối'
      }</div></div>
    </div>
    <div class="drive-grid">
      <div>${
        simple
          ? simpleLeft
          : `${
              d.configured
                ? ''
                : `<div class="banner small" style="margin-bottom:14px"><b>Dành cho quản trị viên:</b> để khách hàng chỉ cần bấm “Đăng nhập với Google”, hãy tạo ứng dụng Google một lần theo hướng dẫn bên dưới rồi ghi <code>GOOGLE_CLIENT_ID</code> và <code>GOOGLE_CLIENT_SECRET</code> vào tệp <code>.env</code> của máy chủ (xem <code>.env.example</code>). Hoặc nhập riêng cho tài khoản này ở bước 1.</div>`
            }
        ${step(1, 'Thông tin ứng dụng Google (OAuth)', d.configured, `
          ${
            d.credSource === 'server'
              ? ''
              : `<details class="small" ${d.configured ? '' : 'open'}><summary><b>Cách lấy Client ID và Client Secret (làm một lần, khoảng 5 phút)</b></summary>
                  <ol class="guide">
                    <li>Vào <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">Google Cloud Console</a>, tạo một dự án (ví dụ “Hop Dong Online”).</li>
                    <li>Mở <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noopener">Google Drive API</a> và bấm <b>Enable</b>.</li>
                    <li>Vào <a href="https://console.cloud.google.com/auth/branding" target="_blank" rel="noopener">Google Auth Platform</a>: điền tên ứng dụng, email hỗ trợ; ở mục <b>Audience</b> chọn <b>External</b> rồi bấm <b>Publish app</b> (chuyển sang “In production”). Nếu để chế độ “Testing”, Google tự ngắt kết nối sau 7 ngày.</li>
                    <li>Vào <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener">Clients</a> → <b>Create client</b> → loại <b>Web application</b>. Ở <b>Authorized redirect URIs</b> thêm đúng địa chỉ:
                      <div class="linkbox" style="margin:6px 0"><input type="text" readonly value="${esc(redirect)}"><button class="btn sm" type="button" data-act="copy-redirect">Chép</button></div></li>
                    <li>Bấm <b>Create</b>, chép <b>Client ID</b> và <b>Client Secret</b> vào ô bên dưới.</li>
                  </ol></details>`
          }
          <form data-el="cred-form" class="${d.credSource === 'server' ? 'hidden' : ''}">
            <label class="f"><span>Client ID</span><input type="text" name="client_id" value="${esc(d.clientId)}" placeholder="xxxxxxxx.apps.googleusercontent.com" spellcheck="false" autocomplete="off"></label>
            <label class="f"><span>Client Secret</span><input type="password" name="client_secret" placeholder="${d.hasUserSecret ? '•••••••• (đã lưu — để trống nếu không đổi)' : 'GOCSPX-…'}" spellcheck="false" autocomplete="off"></label>
            <div class="actions"><button class="btn" type="submit">Lưu thông tin OAuth</button>${
              d.clientId ? '<button class="btn danger" type="button" data-act="clear-cred">Xoá</button>' : ''
            }</div>
          </form>`)}
        ${step(2, 'Kết nối tài khoản Google', d.connected, `
          <p class="small muted" style="margin:0 0 10px">Phần mềm chỉ xin quyền <b>tạo và quản lý các tệp do chính nó tạo</b> trong Drive của bạn; nó không đọc được tài liệu khác của bạn.</p>
          ${
            d.connected
              ? `<div class="actions"><span class="small">Tài khoản: <b>${esc(d.email)}</b></span><button class="btn sm danger" data-act="disconnect">Ngắt kết nối</button><button class="btn sm" data-act="connect">Kết nối tài khoản khác</button></div>`
              : `<button class="btn primary" data-act="connect" ${d.configured ? '' : 'disabled'}>Kết nối Google Drive</button>${d.configured ? '' : '<div class="small muted" style="margin-top:6px">Hoàn tất bước 1 trước.</div>'}`
          }`)}
        ${step(3, 'Thư mục gốc và đồng bộ', d.connected && d.lastSyncAt && !d.lastError, optForm)}`
      }</div>
      <div class="drive-side">
        <div class="small muted" style="margin-bottom:6px">Cấu trúc trên Google Drive</div>
        <div data-el="preview">${driveTreePreview(d.rootName)}</div>
        ${
          d.connected
            ? `<div class="drive-sync">
                <div class="small">${
                  d.syncing
                    ? '<span class="orb" style="width:14px;height:14px;display:inline-block;vertical-align:middle"></span> Đang đồng bộ…'
                    : d.lastSyncAt
                      ? `Đồng bộ lần cuối: <b>${esc(fmtDateTime(d.lastSyncAt))}</b> — ${esc(summary)}`
                      : 'Chưa đồng bộ lần nào.'
                }</div>
                <div class="small muted">${d.syncedCount} tài liệu (hợp đồng, hoá đơn) đang có trên Drive.</div>
                ${d.lastError ? `<div class="banner warn small" style="margin:8px 0 0">${esc(d.lastError)}</div>` : ''}
                <div class="actions" style="margin-top:10px">
                  <button class="btn primary sm" data-act="sync">Đồng bộ ngay</button>
                  ${d.rootUrl ? `<a class="btn sm" href="${esc(d.rootUrl)}" target="_blank" rel="noopener">Mở thư mục trên Drive</a>` : ''}
                </div>
              </div>`
            : ''
        }
        <p class="small muted" style="margin:12px 0 0">Đồng bộ <b>một chiều</b>, từ phần mềm lên Drive. Hợp đồng điện tử chỉ lên Drive khi <b>hai bên đã ký đủ</b>, dạng PDF có chữ ký, con dấu (ngày trong tên file là ngày ký xong). Bản scan và hoá đơn lên ngay. Trùng tên thì thêm <code>_2</code>, <code>_3</code>. Tài liệu bị xoá trong phần mềm thì tệp trên Drive vào Thùng rác. Tệp bạn tự tạo ngoài phần mềm không bị đụng tới.</p>
      </div>
    </div>`;

  const reload = async () => renderDriveSettings(box, await api('GET', '/gdrive'));
  const on = (name, fn) => {
    const el = $(`[data-act=${name}]`, box);
    if (el) el.onclick = (e) => { e.preventDefault(); fn(el); };
  };
  on('copy-redirect', () => copyText(redirect));
  const credForm = $('[data-el=cred-form]', box);
  if (credForm) credForm.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', e.target), async () => {
      await api('PUT', '/gdrive/credentials', formValues(e.target));
      toast('Đã lưu thông tin OAuth.', 'ok');
      await reload();
    });
  };
  on('clear-cred', (btn) =>
    confirm('Xoá Client ID / Client Secret? Kết nối Google Drive hiện tại (nếu có) sẽ bị ngắt.') &&
    busy(btn, async () => {
      await api('PUT', '/gdrive/credentials', { client_id: '', client_secret: '' });
      await reload();
    }));
  on('connect', (btn) =>
    busy(btn, async () => {
      const { url } = await api('POST', '/gdrive/connect');
      // sang trang đăng nhập Google, xong sẽ quay về đây (Google không cho mở trong iframe → đổi cả trang)
      (window.top !== window ? window.top : window).location.href = url;
    }));
  on('disconnect', (btn) =>
    confirm('Ngắt kết nối Google Drive? Các tệp đã đồng bộ vẫn còn nguyên trên Drive.') &&
    busy(btn, async () => {
      await api('POST', '/gdrive/disconnect');
      toast('Đã ngắt kết nối Google Drive.');
      announceStoreChanged();
      await reload();
    }));
  on('sync', (btn) =>
    busy(btn, async () => {
      btn.textContent = 'Đang đồng bộ…';
      const res = await fetch('/api/gdrive/sync', { method: 'POST', credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (data.error) toast(data.error, 'error');
      else toast('Đã đồng bộ với Google Drive.', 'ok');
      await reload();
    }));
  const opt = $('[data-el=opt-form]', box);
  if (!opt) return;
  opt.root_name.oninput = () => ($('[data-el=preview]', box).innerHTML = driveTreePreview(opt.root_name.value || d.rootName));
  opt.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', opt), async () => {
      const v = formValues(opt);
      await api('PUT', '/gdrive/options', { root_name: v.root_name, auto_sync: Boolean(v.auto_sync) });
      toast('Đã lưu.', 'ok');
      await reload();
    });
  };
  // Đang đồng bộ, hoặc vừa kết nối và lượt đồng bộ đầu sắp chạy: cập nhật trạng thái tới khi xong.
  if (d.syncing || (d.connected && d.autoSync && !d.lastSyncAt)) setTimeout(() => box.isConnected && reload().catch(() => {}), 1500);
}
