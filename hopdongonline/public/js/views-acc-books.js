'use strict';
/* Kế toán — vốn góp (K4), TSCĐ & chi phí trả trước (K5), kho (K5b), bút toán & sổ cái. */

// =====================================================================
// Cổ đông / thành viên & góp vốn
// =====================================================================
async function viewAccCapital(root, params, query) {
  const a = await accOpen(root, 'capital');
  if (!a) return;
  const C = DocVault;
  const { book, body } = a;
  const c = book.company;
  const cp = c.entity === 'cp';
  const today = accToday();
  const reg = C.shareholderRegister(book, today, today);
  const who = cp ? 'cổ đông' : 'thành viên';
  const Who = cp ? 'Cổ đông' : 'Thành viên';
  const methodLabel = { cash: 'Tiền mặt', bank: 'Chuyển khoản', asset: 'Tài sản', transfer: 'Chuyển nhượng' };
  body.innerHTML = `
    <div class="acc-toolbar"><div><b>${cp ? 'Sổ đăng ký cổ đông' : 'Sổ đăng ký thành viên'}</b> · vốn điều lệ ${accMoney(c.charterCapital)} ₫${cp ? ` · mệnh giá ${accMoney(c.parValue)} ₫/cổ phần` : ''}</div>
      <div class="actions"><button class="btn acc-w" type="button" data-act="sh">＋ ${Who}</button>
        <button class="btn primary acc-w" type="button" data-act="contrib" ${book.shareholders.length ? '' : 'disabled'}>＋ Góp vốn</button>
        ${cp ? `<button class="btn acc-w" type="button" data-act="transfer" ${book.shareholders.length > 1 ? '' : 'disabled'}>Chuyển nhượng cổ phần</button>` : ''}
        <button class="btn" type="button" data-act="xlsx">${icon('download')}Xuất Excel</button><button class="btn" type="button" data-act="print">In sổ</button></div></div>
    ${reg.warnings.map((w) => `<div class="banner warn small">⚠ ${esc(w)}</div>`).join('')}
    <div class="grid stats">
      <div class="stat"><div class="ico">${icon('archive')}</div><div><div class="n">${accMoney(reg.totalCommitted)} ₫</div><div class="l">Vốn cam kết</div></div></div>
      <div class="stat t-ok"><div class="ico">${icon('check')}</div><div><div class="n">${accMoney(reg.totalPaid)} ₫</div><div class="l">Đã góp (khớp TK 4111: ${accMoney(-a.build.index.balance(['4111'], today))} ₫)</div></div></div>
      <div class="stat t-seal"><div class="ico">${icon('clock')}</div><div><div class="n">${accMoney(reg.totalCommitted - reg.totalPaid)} ₫</div><div class="l">Còn phải góp</div></div></div>
    </div>
    <div class="card"><div class="table-wrap">${
      reg.rows.length
        ? `<table class="t acc-t"><thead><tr><th>${Who}</th><th>CCCD / MST</th>${cp ? '<th class="right">CP cam kết</th>' : ''}<th class="right">Vốn cam kết</th><th class="right">Đã góp</th><th class="right">Còn phải góp</th><th class="right">% thực góp</th><th class="right">% cam kết</th><th>Hạn góp</th><th></th></tr></thead><tbody>${reg.rows
            .map((r) => `<tr data-id="${esc(r.id)}"><td><b>${esc(r.name)}</b><div class="small muted">${r.type === 'organization' ? 'Tổ chức' : 'Cá nhân'}${r.address ? ` · ${esc(r.address)}` : ''}</div></td>
              <td>${esc(r.idNumber)}</td>${cp ? `<td class="right">${accMoney(r.committedShares)}</td>` : ''}<td class="right nowrap">${accMoney(r.committed)}</td><td class="right nowrap">${accMoney(r.paid)}${cp ? `<div class="small muted">${accMoney(r.paidShares)} CP</div>` : ''}</td>
              <td class="right nowrap">${r.remaining > 0 ? `<span class="ledger-out"><b>${accMoney(r.remaining)}</b></span>` : '<span class="ledger-in">✓ đủ</span>'}</td>
              <td class="right">${(r.pctPaid * 100).toFixed(2)}%</td><td class="right">${(r.pctCommitted * 100).toFixed(2)}%</td>
              <td class="nowrap">${accD(r.deadline)}${r.overdue ? ' <span class="badge unpaid">quá hạn</span>' : ''}</td>
              <td class="nowrap acc-rowact"><button class="btn sm" type="button" data-act="hist">Lịch sử (${r.history.length})</button><button class="btn sm" type="button" data-act="cert">Giấy chứng nhận</button>
                <button class="btn sm acc-w" type="button" data-act="edit">Sửa</button></td></tr>`)
            .join('')}</tbody></table>`
        : `<div class="empty"><h2>Chưa có ${who} nào</h2><p class="muted">Thêm ${who} và vốn cam kết theo Giấy chứng nhận đăng ký doanh nghiệp. Hạn góp mặc định: 90 ngày từ ngày cấp GCN ĐKDN (Luật Doanh nghiệp 2020).</p></div>`
    }</div></div>
    <div class="card"><h2>Các lần góp vốn / chuyển nhượng</h2><div class="table-wrap">${
      book.contributions.length
        ? `<table class="t acc-t"><thead><tr><th>Ngày</th><th>${Who}</th><th>Hình thức</th><th class="right">Số tiền</th>${cp ? '<th class="right">Cổ phần</th>' : ''}<th>Chứng từ</th><th></th></tr></thead><tbody>${[...book.contributions]
            .sort((x, y) => y.date.localeCompare(x.date))
            .map((g) => {
              const s = book.shareholders.find((x) => x.id === g.shareholderId);
              const to = g.toShareholderId && book.shareholders.find((x) => x.id === g.toShareholderId);
              return `<tr data-id="${esc(g.id)}"><td class="nowrap">${accD(g.date)}${accLockedMsg(book, g.date) ? ' 🔒' : ''}</td><td>${esc(s ? s.name : g.shareholderId)}${to ? ` → <b>${esc(to.name)}</b>` : ''}</td>
                <td>${esc(methodLabel[g.method] || g.method)}${g.method === 'cash' || g.method === 'bank' ? ` <span class="small muted">(${esc(g.cashAccount)})</span>` : ''}</td>
                <td class="right nowrap">${accMoney(g.amount)}</td>${cp ? `<td class="right">${accMoney(g.shares)}</td>` : ''}
                <td>${g.docUrl ? `<a href="${esc(g.docUrl)}" target="_blank" rel="noopener">Xem</a>` : ''}</td>
                <td><button class="btn sm ghost danger acc-w" type="button" data-act="del-c">✕</button></td></tr>`;
            })
            .join('')}</tbody></table>`
        : '<p class="muted">Chưa có.</p>'
    }</div></div>`;

  $('[data-act=sh]', body).onclick = () => accShareholderModal(a, null);
  $('[data-act=contrib]', body).onclick = () => accContributionModal(a, null);
  if ($('[data-act=transfer]', body)) $('[data-act=transfer]', body).onclick = () => accTransferModal(a);
  $('[data-act=xlsx]', body).onclick = () => accDownload(C.buildXlsx([C.registerSheet(reg, book, accExportMeta(a), today)]), `${cp ? 'So_co_dong' : 'So_thanh_vien'}_${today}.xlsx`);
  $('[data-act=print]', body).onclick = () => {
    const rows = reg.rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(r.idNumber)}</td><td>${esc(r.address)}</td>${cp ? `<td class="r">${accMoney(r.committedShares)}</td>` : ''}<td class="r">${accMoney(r.committed)}</td><td class="r">${accMoney(r.paid)}</td><td class="r">${accMoney(r.remaining)}</td><td class="r">${(r.pctPaid * 100).toFixed(2)}%</td><td>${accD(r.deadline)}</td></tr>`).join('');
    accPrint(cp ? 'So dang ky co dong' : 'So dang ky thanh vien', `${accPrintHead(a)}<h1>${cp ? 'SỔ ĐĂNG KÝ CỔ ĐÔNG' : 'SỔ ĐĂNG KÝ THÀNH VIÊN'}</h1><p class="c i">Tại ngày ${accD(today)}${cp ? ` · Mệnh giá cổ phần: ${accMoney(c.parValue)} đồng` : ''} · Đơn vị tính: đồng</p>
      <table><thead><tr><th>STT</th><th>Tên ${who}</th><th>CCCD / MST</th><th>Địa chỉ</th>${cp ? '<th>CP cam kết</th>' : ''}<th>Vốn cam kết</th><th>Đã góp</th><th>Còn phải góp</th><th>% thực góp</th><th>Hạn góp</th></tr></thead>
      <tbody>${rows}<tr class="b"><td></td><td>Tổng cộng</td><td></td><td></td>${cp ? '<td></td>' : ''}<td class="r">${accMoney(reg.totalCommitted)}</td><td class="r">${accMoney(reg.totalPaid)}</td><td class="r">${accMoney(reg.totalCommitted - reg.totalPaid)}</td><td></td><td></td></tr></tbody></table>
      <div class="sign"><div><b>Người lập</b><div class="sp"></div></div><div><b>${cp ? 'Chủ tịch HĐQT / Giám đốc' : 'Giám đốc'}</b><div class="i">(ký, ghi rõ họ tên, đóng dấu)</div><div class="sp"></div></div></div>`, { landscape: true });
  };
  $$('tr[data-id]', body).forEach((tr) => {
    const r = reg.rows.find((x) => x.id === tr.dataset.id);
    const g = book.contributions.find((x) => x.id === tr.dataset.id);
    const on = (k, fn) => {
      const b = $(`[data-act=${k}]`, tr);
      if (b) b.onclick = fn;
    };
    on('edit', () => accShareholderModal(a, book.shareholders.find((x) => x.id === r.id)));
    on('hist', () =>
      modal(`Lịch sử góp vốn — ${r.name}`, r.history.length
        ? `<table class="t"><thead><tr><th>Ngày</th><th>Hình thức</th><th class="right">Số tiền</th>${cp ? '<th class="right">CP</th>' : ''}</tr></thead><tbody>${r.history.map((h) => `<tr><td>${accD(h.date)}</td><td>${esc(methodLabel[h.method] || h.method)}${h.toShareholderId ? (h.toShareholderId === r.id ? ' (nhận)' : ' (chuyển đi)') : ''}</td><td class="right">${accMoney(h.amount)}</td>${cp ? `<td class="right">${accMoney(h.shares)}</td>` : ''}</tr>`).join('')}</tbody></table>`
        : '<p class="muted">Chưa góp lần nào (ngoài số đã góp trước khi dùng app).</p>'));
    on('cert', () => accCertificate(a, r));
    on('del-c', () => {
      const lm = accLockedMsg(book, g.date);
      if (lm) return toast(lm, 'error');
      if (!confirm(`Xoá lần ${methodLabel[g.method]} ${accMoney(g.amount)} ₫ ngày ${accD(g.date)}?`)) return;
      busy($('[data-act=del-c]', tr), async () => {
        await a.ctx.acc.remove(a.sid, 'contributions', (v) => v.id === g.id);
        if (g.method === 'asset') await a.ctx.acc.remove(a.sid, 'assets', (v) => v.contributionId === g.id);
        await a.ctx.acc.log(a.sid, 'Xoá góp vốn', `${accD(g.date)} — ${accMoney(g.amount)}`);
        accDirty();
        route();
      });
    });
  });
  if (a.canEdit && query.add === 'contrib' && book.shareholders.length) accContributionModal(a, null);
}

function accShareholderModal(a, sh) {
  const C = DocVault;
  const c = a.book.company;
  const cp = c.entity === 'cp';
  const existing = c.status === 'existing';
  const m = modal(sh ? `Sửa ${cp ? 'cổ đông' : 'thành viên'}` : `Thêm ${cp ? 'cổ đông' : 'thành viên'}`, `<form data-el="sh">
    <label class="f"><span>Họ tên / tên tổ chức</span><input type="text" name="name" required maxlength="150" value="${esc(sh ? sh.name : '')}"></label>
    <div class="row"><label class="f"><span>Loại</span><select name="type">${accOpts([['individual', 'Cá nhân'], ['organization', 'Tổ chức']], sh ? sh.type : 'individual')}</select></label>
      <label class="f"><span>CCCD / MST</span><input type="text" name="idNumber" maxlength="20" value="${esc(sh ? sh.idNumber : '')}"></label></div>
    <label class="f"><span>Địa chỉ</span><input type="text" name="address" maxlength="250" value="${esc(sh ? sh.address : '')}"></label>
    <div class="row">${cp
      ? `<label class="f"><span>Số cổ phần cam kết</span><input type="number" name="committedShares" min="0" step="1" value="${sh ? sh.committedShares : ''}" required></label>
         <p class="small muted" style="align-self:end">= <b data-el="amt">0</b> ₫ (× mệnh giá ${accMoney(c.parValue)} ₫)</p>`
      : `<label class="f"><span>Phần vốn góp cam kết (₫)</span>${accMoneyInput('committedAmount', sh ? sh.committedAmount : 0, 'required')}</label><span></span>`}</div>
    <div class="row"><label class="f"><span>Hạn góp <span class="muted">(trống = 90 ngày từ ngày cấp GCN)</span></span><input type="date" name="deadline" value="${accIso(sh ? sh.deadline : '')}"></label>
      ${existing ? `<label class="f"><span>Đã góp trước khi dùng app (₫)</span>${accMoneyInput('paidOpening', sh ? sh.paidOpening : 0)}</label>` : '<span></span>'}</div>
    ${existing ? '<p class="small muted">Tổng “đã góp trước khi dùng app” của mọi người phải bằng số dư Có TK 4111 đầu kỳ.</p>' : ''}
    <div class="form-foot">${sh ? '<button class="btn danger" type="button" data-act="del">Xoá</button><span style="flex:1"></span>' : ''}<button class="btn primary" type="submit">Lưu</button></div></form>`);
  const form = $('[data-el=sh]', m.el);
  accBindMoney(form);
  if (cp) {
    const upd = () => {
      $('[data-el=amt]', form).textContent = accMoney((Number(form.committedShares.value) || 0) * (c.parValue || 10000));
    };
    form.committedShares.addEventListener('input', upd);
    upd();
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const shares = cp ? Math.round(Number(form.committedShares.value) || 0) : 0;
      const item = {
        id: sh ? sh.id : C.newId('cd_'),
        name: form.name.value.trim(),
        type: form.type.value,
        idNumber: form.idNumber.value.trim(),
        address: form.address.value.trim(),
        committedShares: shares,
        committedAmount: cp ? shares * (c.parValue || 10000) : accNum(form.committedAmount.value),
        deadline: accYmd(form.deadline.value),
        paidOpening: form.paidOpening ? accNum(form.paidOpening.value) : 0,
      };
      if (!item.name) return toast('Nhập tên.', 'error');
      if (sh) await a.ctx.acc.update(a.sid, 'shareholders', item);
      else await a.ctx.acc.append(a.sid, 'shareholders', [item]);
      accDirty();
      m.close();
      toast('Đã lưu.', 'ok');
      route();
    });
  };
  const del = $('[data-act=del]', form);
  if (del)
    del.onclick = () => {
      if (a.book.contributions.some((g) => g.shareholderId === sh.id || g.toShareholderId === sh.id)) return toast('Người này đã có lần góp vốn / chuyển nhượng — xoá các lần đó trước.', 'error');
      if (!confirm(`Xoá ${sh.name}?`)) return;
      busy(del, async () => {
        await a.ctx.acc.remove(a.sid, 'shareholders', (v) => v.id === sh.id);
        accDirty();
        m.close();
        route();
      });
    };
}

function accContributionModal(a, preset) {
  const C = DocVault;
  const book = a.book;
  const c = book.company;
  const cp = c.entity === 'cp';
  const reg = C.shareholderRegister(book, accToday());
  const m = modal('Ghi nhận góp vốn', `<form data-el="g">
    <label class="f"><span>${cp ? 'Cổ đông' : 'Thành viên'}</span><select name="sh">${accOpts(reg.rows.map((r) => [r.id, `${r.name} — còn phải góp ${accMoney(r.remaining)} ₫`]), preset || (reg.rows.find((r) => r.remaining > 0) || reg.rows[0] || {}).id)}</select></label>
    <div class="row"><label class="f"><span>Ngày góp</span><input type="date" name="date" required value="${accIso(accToday())}"></label>
      <label class="f"><span>Hình thức</span><select name="method">${accOpts([['bank', 'Chuyển khoản (1121)'], ['cash', 'Tiền mặt (1111)'], ['asset', 'Góp bằng tài sản (TSCĐ)']], 'bank')}</select></label></div>
    <div class="row">${cp ? `<label class="f"><span>Số cổ phần</span><input type="number" name="shares" min="1" step="1" required></label>` : '<span></span>'}
      <label class="f"><span>Số tiền (₫)</span>${accMoneyInput('amount', 0, `required ${cp ? 'readonly' : ''}`)}</label></div>
    <fieldset class="acc-fs hidden" data-el="asset"><legend>Tài sản góp vốn</legend>
      <label class="f"><span>Tên tài sản</span><input type="text" name="assetName" maxlength="150"></label>
      <div class="row"><label class="f"><span>Nhóm</span><select name="group">${accOpts(Object.entries(C.DEPRECIATION_RANGES).map(([k, r]) => [k, `${r.label} (${r.min}–${r.max} năm)`]), 'may_moc')}</select></label>
      <label class="f"><span>Số năm khấu hao</span><input type="number" name="years" min="1" max="50" step="0.5" value="${C.DEPRECIATION_RANGES.may_moc.suggest}"></label></div>
      <p class="small muted">Giá trị tài sản theo biên bản định giá = số tiền góp. App tạo TSCĐ (Nợ 211 / Có 4111) và bảng khấu hao.</p></fieldset>
    <label class="f"><span>Chứng từ (uỷ nhiệm chi, biên bản góp vốn…)</span><input type="file" name="file" accept="application/pdf,.pdf,image/*"></label>
    <label class="f"><span>Ghi chú</span><input type="text" name="note" maxlength="200"></label>
    <div class="form-foot"><button class="btn primary" type="submit">Ghi nhận</button></div></form>`);
  const form = $('[data-el=g]', m.el);
  accBindMoney(form);
  const par = c.parValue || 10000;
  if (cp) form.shares.addEventListener('input', () => {
    form.amount.value = C.formatVnd((Number(form.shares.value) || 0) * par);
  });
  form.method.addEventListener('change', () => $('[data-el=asset]', form).classList.toggle('hidden', form.method.value !== 'asset'));
  form.group.addEventListener('change', () => {
    form.years.value = C.DEPRECIATION_RANGES[form.group.value].suggest;
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    busy(btn, async () => {
      const date = accYmd(form.date.value);
      const amount = accNum(form.amount.value);
      const method = form.method.value;
      if (!amount) return toast('Nhập số tiền / số cổ phần.', 'error');
      const lm = accLockedMsg(book, date);
      if (lm) return toast(lm, 'error');
      const r = reg.rows.find((x) => x.id === form.sh.value);
      if (r && amount > r.remaining && !confirm(`Số góp (${accMoney(amount)}) lớn hơn số còn phải góp (${accMoney(r.remaining)}). Vẫn ghi?`)) return;
      if (method === 'asset' && !form.assetName.value.trim()) return toast('Nhập tên tài sản góp vốn.', 'error');
      const g = { id: C.newId('gv_'), date, shareholderId: form.sh.value, amount, shares: cp ? Number(form.shares.value) || 0 : 0, method, cashAccount: method === 'cash' ? '1111' : method === 'bank' ? '1121' : '', note: form.note.value.trim() || undefined };
      const file = form.file.files[0];
      if (file) {
        btn.textContent = 'Đang tải chứng từ…';
        g.docUrl = await accUploadDoc(a, date, 'Gop_von', file, `gop_von_${r ? r.name : ''}`);
      }
      await a.ctx.acc.append(a.sid, 'contributions', [g]);
      if (method === 'asset') {
        await a.ctx.acc.append(a.sid, 'assets', [{ id: C.newId('ts_'), name: form.assetName.value.trim(), group: form.group.value, intangible: form.group.value === 'phan_mem', cost: amount, inServiceDate: date, months: Math.round((Number(form.years.value) || 5) * 12), accumulatedOpening: 0, expenseAccount: '6422', acquisition: 'contribution', contributionId: g.id, status: 'active' }]);
      }
      accDirty();
      m.close();
      toast('Đã ghi nhận góp vốn.', 'ok');
      route();
    }).finally(() => {
      btn.textContent = 'Ghi nhận';
    });
  };
}

function accTransferModal(a) {
  const C = DocVault;
  const book = a.book;
  const par = book.company.parValue || 10000;
  const reg = C.shareholderRegister(book, accToday());
  const opts = reg.rows.map((r) => [r.id, `${r.name} — đang có ${accMoney(r.committedShares)} CP`]);
  const m = modal('Chuyển nhượng cổ phần', `<form data-el="t">
    <p class="small muted">Ghi giảm người chuyển, ghi tăng người nhận (cả cam kết và đã góp). Không sinh bút toán tiền của công ty.</p>
    <div class="row"><label class="f"><span>Bên chuyển</span><select name="from">${accOpts(opts, opts[0] && opts[0][0])}</select></label>
      <label class="f"><span>Bên nhận</span><select name="to">${accOpts(opts, opts[1] && opts[1][0])}</select></label></div>
    <div class="row"><label class="f"><span>Số cổ phần</span><input type="number" name="shares" min="1" step="1" required></label>
      <label class="f"><span>Ngày</span><input type="date" name="date" required value="${accIso(accToday())}"></label></div>
    <p class="small">Giá trị theo mệnh giá: <b data-el="amt">0</b> ₫</p>
    <label class="f"><span>Hợp đồng chuyển nhượng (tuỳ chọn)</span><input type="file" name="file" accept="application/pdf,.pdf,image/*"></label>
    <div class="form-foot"><button class="btn primary" type="submit">Ghi nhận</button></div></form>`);
  const form = $('[data-el=t]', m.el);
  form.shares.addEventListener('input', () => {
    $('[data-el=amt]', form).textContent = accMoney((Number(form.shares.value) || 0) * par);
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      if (form.from.value === form.to.value) return toast('Chọn hai người khác nhau.', 'error');
      const shares = Math.round(Number(form.shares.value) || 0);
      const from = reg.rows.find((r) => r.id === form.from.value);
      if (from && shares > from.committedShares) return toast(`${from.name} chỉ có ${accMoney(from.committedShares)} cổ phần.`, 'error');
      const date = accYmd(form.date.value);
      const g = { id: C.newId('cn_'), date, shareholderId: form.from.value, toShareholderId: form.to.value, amount: shares * par, shares, method: 'transfer', cashAccount: '' };
      const file = form.file.files[0];
      if (file) g.docUrl = await accUploadDoc(a, date, 'Gop_von', file, 'chuyen_nhuong_co_phan');
      await a.ctx.acc.append(a.sid, 'contributions', [g]);
      await a.ctx.acc.log(a.sid, 'Chuyển nhượng cổ phần', `${shares} CP`);
      accDirty();
      m.close();
      toast('Đã ghi nhận chuyển nhượng.', 'ok');
      route();
    });
  };
}

/** Giấy chứng nhận góp vốn (TNHH) / sổ cổ phần (CP) — in ra, ký, đóng dấu. */
function accCertificate(a, r) {
  const c = a.book.company;
  const cp = c.entity === 'cp';
  const no = `${accToday().slice(0, 4)}/${String(a.book.shareholders.findIndex((s) => s.id === r.id) + 1).padStart(3, '0')}`;
  accPrint(`Giay chung nhan ${r.name}`, `<div class="cert">
    <p class="c b">CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM<br>Độc lập – Tự do – Hạnh phúc</p>
    <h1>${cp ? 'SỔ CHỨNG NHẬN CỔ PHẦN' : 'GIẤY CHỨNG NHẬN PHẦN VỐN GÓP'}</h1><p class="c i">Số: ${esc(no)}</p>
    <p><b>${esc(c.name)}</b> — Mã số doanh nghiệp: ${esc(c.taxCode)} — Địa chỉ trụ sở: ${esc(c.address)}</p>
    <p>Vốn điều lệ: ${accMoney(c.charterCapital)} đồng${cp ? ` — Mệnh giá cổ phần: ${accMoney(c.parValue)} đồng` : ''}</p>
    <p>Chứng nhận ${cp ? 'cổ đông' : 'thành viên'}: <b>${esc(r.name)}</b></p>
    <p>${r.type === 'organization' ? 'Mã số doanh nghiệp' : 'Số CCCD'}: ${esc(r.idNumber)} — Địa chỉ: ${esc(r.address)}</p>
    ${cp
      ? `<p>Đã góp <b>${accMoney(r.paidShares)}</b> cổ phần phổ thông, giá trị theo mệnh giá <b>${accMoney(r.paid)}</b> đồng, trên tổng số ${accMoney(r.committedShares)} cổ phần đăng ký mua.</p>`
      : `<p>Đã góp <b>${accMoney(r.paid)}</b> đồng, trên phần vốn góp cam kết ${accMoney(r.committed)} đồng, chiếm <b>${(r.pctCommitted * 100).toFixed(2)}%</b> vốn điều lệ.</p>`}
    <p>Các lần góp: ${r.history.filter((h) => h.method !== 'transfer').map((h) => `${accD(h.date)}: ${accMoney(h.amount)} đ`).join('; ') || '—'}</p>
    <p class="i">Ngày cấp: ${accD(accToday())}</p>
    <div class="sign"><div></div><div><b>${cp ? 'CHỦ TỊCH HĐQT / GIÁM ĐỐC' : 'NGƯỜI ĐẠI DIỆN THEO PHÁP LUẬT'}</b><div class="i">(ký, ghi rõ họ tên, đóng dấu)</div><div class="sp"></div></div></div></div>
    <p class="note">Lập bởi phần mềm từ sổ ${cp ? 'cổ đông' : 'thành viên'}; cần kiểm tra trước khi ký.</p>`);
}

// =====================================================================
// TSCĐ & chi phí trả trước
// =====================================================================
async function viewAccAssets(root, params, query) {
  const a = await accOpen(root, 'assets');
  if (!a) return;
  const C = DocVault;
  const { book, body } = a;
  const start = book.company.startDate || '19000101';
  const today = accToday();
  const statusLabel = { active: 'Đang dùng', disposed: 'Đã thanh lý', lost: 'Hỏng / mất' };
  const missing = book.invoices.filter((i) => i.direction === 'in' && i.status === 'ok' && i.category === 'asset' && !book.assets.some((x) => x.sourceInvoiceId === i.id));
  const yr = today.slice(0, 4);
  body.innerHTML = `
    <div class="acc-toolbar"><div class="muted small">Khấu hao đường thẳng theo tháng (TT 45/2013); tài sản đưa vào dùng giữa tháng tính theo ngày, tháng cuối nhận phần lẻ để tổng khấu hao = nguyên giá.</div>
      <div class="actions"><button class="btn primary acc-w" type="button" data-act="add">＋ Tài sản cố định</button><button class="btn acc-w" type="button" data-act="add-pp">＋ Chi phí trả trước</button>
        <button class="btn" type="button" data-act="xlsx">${icon('download')}Bảng khấu hao năm ${yr}</button></div></div>
    ${missing.length ? `<div class="banner warn small">${missing.length} hoá đơn phân loại TSCĐ chưa có bảng khấu hao: ${missing.map((i) => `<a href="#" data-inv="${esc(i.id)}" class="acc-w">${esc(C.invoiceLabel(i))} — ${esc(i.partyName)}</a>`).join(', ')}</div>` : ''}
    <div class="card"><h2>Tài sản cố định</h2><div class="table-wrap">${
      book.assets.length
        ? `<table class="t acc-t"><thead><tr><th>Tài sản</th><th class="right">Nguyên giá</th><th>Ngày dùng</th><th class="right">Thời gian</th><th class="right">KH / tháng</th><th class="right">Luỹ kế (${accD(today)})</th><th class="right">Còn lại</th><th>Trạng thái</th><th></th></tr></thead><tbody>${book.assets
            .map((x) => {
              const acc = C.accumulatedAt(x, start, today);
              const sch = C.depreciationSchedule(x, start);
              const monthly = sch.length > 1 ? sch[1].amount : sch[0] ? sch[0].amount : 0;
              const r = C.DEPRECIATION_RANGES[x.group];
              return `<tr data-id="${esc(x.id)}" class="${query.q === x.id ? 'acc-hl' : ''}"><td><b>${esc(x.name)}</b><div class="small muted">${esc(r ? r.label : x.group)}${x.intangible ? ' · vô hình' : ''}${x.passengerCar ? ' · ô tô < 9 chỗ' : ''} · ${esc({ invoice: 'từ hoá đơn', opening: 'số dư đầu kỳ', contribution: 'góp vốn', cash: 'mua trả tiền ngay' }[x.acquisition] || '')}</div></td>
                <td class="right nowrap">${accMoney(x.cost)}</td><td class="nowrap">${accD(x.inServiceDate)}</td><td class="right nowrap">${x.months} tháng<div class="small muted">${+(x.months / 12).toFixed(1)} năm</div></td>
                <td class="right nowrap">${accMoney(monthly)}</td><td class="right nowrap">${accMoney(acc)}</td><td class="right nowrap"><b>${accMoney(x.status === 'active' ? x.cost - acc : 0)}</b></td>
                <td>${x.status === 'active' ? '<span class="badge paid">Đang dùng</span>' : `<span class="badge archived">${esc(statusLabel[x.status])}</span><div class="small muted">${accD(x.disposalDate)}</div>`}</td>
                <td class="nowrap acc-rowact"><button class="btn sm" type="button" data-act="sch">Bảng KH</button><button class="btn sm acc-w" type="button" data-act="edit">Sửa</button>
                  ${x.status === 'active' ? '<button class="btn sm acc-w" type="button" data-act="dispose">Ghi giảm</button>' : ''}<button class="btn sm ghost danger acc-w" type="button" data-act="del">✕</button></td></tr>`;
            })
            .join('')}</tbody></table>`
        : '<p class="muted">Chưa có tài sản. Tài sản mua bằng hoá đơn: nhập hoá đơn đầu vào với phân loại “Tài sản cố định” — app tạo sẵn ở đây.</p>'
    }</div></div>
    <div class="card"><h2>Chi phí trả trước (242)</h2><p class="small muted">Công cụ dụng cụ, tiền thuê trả trước… dưới ${accMoney(C.rulesFor(Number(yr)).fixedAssetMin)} ₫: phân bổ dần vào chi phí, tối đa ${C.rulesFor(Number(yr)).prepaidMaxMonths} tháng.</p><div class="table-wrap">${
      book.prepaids.length
        ? `<table class="t acc-t"><thead><tr><th>Khoản</th><th class="right">Số tiền</th><th>Bắt đầu</th><th class="right">Số tháng</th><th class="right">Đã phân bổ</th><th class="right">Còn lại</th><th>TK chi phí</th><th></th></tr></thead><tbody>${book.prepaids
            .map((p) => {
              const sch = C.prepaidSchedule(p, start).filter((r) => r.date <= C.monthEnd(today));
              const done = sch.length ? sch[sch.length - 1].accumulated : p.allocatedOpening || 0;
              return `<tr data-pp="${esc(p.id)}" class="${query.q === p.id ? 'acc-hl' : ''}"><td><b>${esc(p.name)}</b>${p.citNonDeductible ? '<div class="small warn-t">không được trừ TNDN</div>' : ''}</td><td class="right nowrap">${accMoney(p.amount)}</td><td>${accD(p.startDate)}</td><td class="right">${p.months}</td>
                <td class="right nowrap">${accMoney(done)}</td><td class="right nowrap"><b>${accMoney(p.amount - done)}</b></td><td>${esc(p.expenseAccount)}</td>
                <td class="nowrap acc-rowact"><button class="btn sm" type="button" data-act="sch">Lịch phân bổ</button><button class="btn sm acc-w" type="button" data-act="edit">Sửa</button><button class="btn sm ghost danger acc-w" type="button" data-act="del">✕</button></td></tr>`;
            })
            .join('')}</tbody></table>`
        : '<p class="muted">Chưa có.</p>'
    }</div></div>`;

  $('[data-act=add]', body).onclick = () => accAssetModal(a, null);
  $('[data-act=add-pp]', body).onclick = () => accPrepaidModal(a, null);
  $('[data-act=xlsx]', body).onclick = () => {
    const fy = C.fiscalYearOf(today, book.company.fiscalStartMonth || 1);
    accDownload(C.buildXlsx([C.depreciationSheet(book, accExportMeta(a), fy.from, fy.to)]), `Bang_khau_hao_${fy.label}.xlsx`);
  };
  $$('[data-inv]', body).forEach((el) =>
    el.addEventListener('click', (e) => {
      e.preventDefault();
      const inv = book.invoices.find((i) => i.id === el.dataset.inv);
      accAssetModal(a, null, inv);
    })
  );
  $$('tr[data-id]', body).forEach((tr) => {
    const x = book.assets.find((y) => y.id === tr.dataset.id);
    $('[data-act=sch]', tr).onclick = () => {
      const sch = C.depreciationSchedule(x, start);
      modal(`Bảng khấu hao — ${x.name}`, `<p class="small">Nguyên giá ${accMoney(x.cost)} ₫ · ${x.months} tháng · TK chi phí ${esc(x.expenseAccount)} / Có ${x.intangible ? '2143' : '2141'}${x.accumulatedOpening ? ` · luỹ kế đầu kỳ ${accMoney(x.accumulatedOpening)}` : ''}</p>
        <div class="table-wrap" style="max-height:60vh"><table class="t"><thead><tr><th>Tháng</th><th class="right">Khấu hao</th><th class="right">Luỹ kế</th><th class="right">Còn lại</th>${sch.some((r) => r.nd) ? '<th class="right">Không được trừ</th>' : ''}</tr></thead><tbody>${sch
          .map((r) => `<tr class="${r.date <= C.monthEnd(today) ? '' : 'muted'}"><td>${r.date.slice(4, 6)}/${r.date.slice(0, 4)}</td><td class="right">${accMoney(r.amount)}</td><td class="right">${accMoney(r.accumulated)}</td><td class="right">${accMoney(r.remaining)}</td>${sch.some((y) => y.nd) ? `<td class="right">${accMoney(r.nd)}</td>` : ''}</tr>`)
          .join('')}</tbody><tfoot><tr><td><b>Tổng</b></td><td class="right"><b>${accMoney(sch.reduce((s, r) => s + r.amount, 0) + (x.accumulatedOpening || 0))}</b></td><td colspan="3"></td></tr></tfoot></table></div>`, { wide: true });
    };
    const ed = $('[data-act=edit]', tr);
    if (ed) ed.onclick = () => accAssetModal(a, x);
    const dp = $('[data-act=dispose]', tr);
    if (dp) dp.onclick = () => accDisposeModal(a, x);
    $('[data-act=del]', tr).onclick = (e) => {
      const lm = accLockedMsg(book, x.inServiceDate);
      if (lm) return toast(lm, 'error');
      if (!confirm(`Xoá tài sản ${x.name} và toàn bộ khấu hao của nó?${x.sourceInvoiceId ? '\n(Hoá đơn gốc vẫn còn, phân loại TSCĐ.)' : ''}`)) return;
      busy(e.target, async () => {
        await a.ctx.acc.remove(a.sid, 'assets', (v) => v.id === x.id);
        await a.ctx.acc.log(a.sid, 'Xoá TSCĐ', x.name);
        accDirty();
        route();
      });
    };
  });
  $$('tr[data-pp]', body).forEach((tr) => {
    const p = book.prepaids.find((y) => y.id === tr.dataset.pp);
    $('[data-act=sch]', tr).onclick = () => {
      const sch = C.prepaidSchedule(p, start);
      modal(`Lịch phân bổ — ${p.name}`, `<div class="table-wrap" style="max-height:60vh"><table class="t"><thead><tr><th>Tháng</th><th class="right">Phân bổ</th><th class="right">Luỹ kế</th><th class="right">Còn lại</th></tr></thead><tbody>${sch
        .map((r) => `<tr><td>${r.date.slice(4, 6)}/${r.date.slice(0, 4)}</td><td class="right">${accMoney(r.amount)}</td><td class="right">${accMoney(r.accumulated)}</td><td class="right">${accMoney(r.remaining)}</td></tr>`)
        .join('')}</tbody></table></div>`);
    };
    $('[data-act=edit]', tr).onclick = () => accPrepaidModal(a, p);
    $('[data-act=del]', tr).onclick = (e) => {
      const lm = accLockedMsg(book, p.startDate);
      if (lm) return toast(lm, 'error');
      if (!confirm(`Xoá khoản trả trước ${p.name}?`)) return;
      busy(e.target, async () => {
        await a.ctx.acc.remove(a.sid, 'prepaids', (v) => v.id === p.id);
        accDirty();
        route();
      });
    };
  });
  if (a.canEdit && query.add === 'asset') accAssetModal(a, null);
}

function accAssetModal(a, x, fromInvoice) {
  const C = DocVault;
  const book = a.book;
  const c = book.company;
  if (x) {
    const lm = accLockedMsg(book, x.inServiceDate);
    if (lm) return toast(lm, 'error');
  }
  const inv = fromInvoice || (x && x.sourceInvoiceId && book.invoices.find((i) => i.id === x.sourceInvoiceId));
  const acq = x ? x.acquisition : inv ? 'invoice' : c.status === 'existing' ? 'opening' : 'cash';
  const group = x ? x.group : 'thiet_bi_van_phong';
  const cost = x ? x.cost : inv ? inv.net + (inv.deductible ? 0 : inv.vat) : 0;
  const freeInvoices = book.invoices.filter((i) => i.direction === 'in' && i.category === 'asset' && (!book.assets.some((y) => y.sourceInvoiceId === i.id) || (x && x.sourceInvoiceId === i.id)));
  const m = modal(x ? `Sửa TSCĐ — ${x.name}` : 'Thêm tài sản cố định', `<form data-el="as">
    <label class="f"><span>Tên tài sản</span><input type="text" name="name" required maxlength="150" value="${esc(x ? x.name : inv ? (inv.lines[0] && inv.lines[0].name) || inv.note || '' : '')}"></label>
    <div class="row"><label class="f"><span>Nhóm</span><select name="group">${accOpts(Object.entries(C.DEPRECIATION_RANGES).map(([k, r]) => [k, `${r.label} (${r.min}–${r.max} năm)`]), group)}</select></label>
      <label class="f"><span>Nguồn hình thành</span><select name="acquisition">${accOpts([['invoice', 'Mua có hoá đơn trong sổ'], ['cash', 'Mua trả tiền ngay (không có HĐ trong sổ)'], ['opening', 'Có từ trước (số dư đầu kỳ)'], ...(x && x.acquisition === 'contribution' ? [['contribution', 'Góp vốn bằng tài sản']] : [])], acq)}</select></label></div>
    <label class="f" data-show="invoice"><span>Hoá đơn mua</span><select name="sourceInvoiceId">${accOpts([['', '— chọn hoá đơn phân loại TSCĐ —'], ...freeInvoices.map((i) => [i.id, `${C.invoiceLabel(i)} · ${accD(i.date)} · ${i.partyName} · ${accMoney(i.net)} ₫`])], inv ? inv.id : '')}</select></label>
    <div class="row"><label class="f"><span>Nguyên giá (₫)</span>${accMoneyInput('cost', cost, 'required')}</label>
      <label class="f"><span>Ngày đưa vào sử dụng</span><input type="date" name="inServiceDate" required value="${accIso(x ? x.inServiceDate : inv ? inv.date : accToday())}"></label></div>
    <div class="row"><label class="f"><span>Số năm khấu hao</span><input type="number" name="years" min="0.5" max="50" step="0.5" required value="${x ? +(x.months / 12).toFixed(2) : C.DEPRECIATION_RANGES[group].suggest}"></label>
      <label class="f"><span>Chi phí khấu hao vào</span><select name="expenseAccount">${accOpts(ACC_EXP_ACCOUNTS, x ? x.expenseAccount : '6422')}</select></label></div>
    <div class="row" data-show="opening"><label class="f"><span>Khấu hao luỹ kế tại ngày bắt đầu ghi sổ (₫)</span>${accMoneyInput('accumulatedOpening', x ? x.accumulatedOpening : 0)}</label><span></span></div>
    <label class="f" data-show="cash"><span>Trả từ</span><select name="cashAccount">${accOpts(ACC_CASH, x ? x.cashAccount : '1121')}</select></label>
    <label class="check"><input type="checkbox" name="intangible" ${x && x.intangible ? 'checked' : ''}> <span>TSCĐ vô hình (phần mềm, quyền sử dụng…)</span></label>
    <label class="check"><input type="checkbox" name="passengerCar" ${x && x.passengerCar ? 'checked' : ''}> <span>Ô tô chở người dưới 9 chỗ (phần nguyên giá trên ${accMoney(C.rulesFor(Number(accToday().slice(0, 4))).carCostCap)} ₫: khấu hao không được trừ TNDN)</span></label>
    <label class="f"><span>Ghi chú (bộ phận sử dụng…)</span><input type="text" name="note" maxlength="200" value="${esc(x && x.note ? x.note : '')}"></label>
    <div data-el="warn"></div>
    <div class="form-foot"><button class="btn primary" type="submit">Lưu</button></div></form>`, { wide: true });
  const form = $('[data-el=as]', m.el);
  accBindMoney(form);
  const show = () => {
    const v = form.acquisition.value;
    $$('[data-show]', form).forEach((el) => el.classList.toggle('hidden', el.dataset.show !== v));
  };
  const check = () => {
    const w = [];
    const months = Math.round((Number(form.years.value) || 0) * 12);
    const life = C.checkUsefulLife(form.group.value, months, C.DEPRECIATION_RANGES);
    if (life) w.push(life);
    const min = C.rulesFor(Number(accYmd(form.inServiceDate.value).slice(0, 4)) || 2026).fixedAssetMin;
    if (accNum(form.cost.value) && accNum(form.cost.value) < min) w.push(`Nguyên giá dưới ${accMoney(min)} ₫: theo TT 45 không đủ điều kiện TSCĐ — nên ghi chi phí trả trước (242) và phân bổ dần.`);
    $('[data-el=warn]', form).innerHTML = w.map((x) => `<div class="banner warn small">⚠ ${esc(x)}</div>`).join('');
  };
  form.acquisition.addEventListener('change', show);
  form.group.addEventListener('change', () => {
    form.years.value = C.DEPRECIATION_RANGES[form.group.value].suggest;
    form.intangible.checked = form.group.value === 'phan_mem';
    check();
  });
  form.sourceInvoiceId.addEventListener('change', () => {
    const i = book.invoices.find((y) => y.id === form.sourceInvoiceId.value);
    if (!i) return;
    form.cost.value = C.formatVnd(i.net + (i.deductible ? 0 : i.vat));
    form.inServiceDate.value = accIso(i.date);
    if (!form.name.value) form.name.value = (i.lines[0] && i.lines[0].name) || i.note || '';
    check();
  });
  $$('input,select', form).forEach((el) => el.addEventListener('change', check));
  show();
  check();
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const item = {
        ...(x || {}),
        id: x ? x.id : C.newId('ts_'),
        name: form.name.value.trim(),
        group: form.group.value,
        intangible: form.intangible.checked,
        cost: accNum(form.cost.value),
        inServiceDate: accYmd(form.inServiceDate.value),
        months: Math.round((Number(form.years.value) || 0) * 12),
        accumulatedOpening: form.acquisition.value === 'opening' ? accNum(form.accumulatedOpening.value) : 0,
        expenseAccount: form.expenseAccount.value,
        acquisition: form.acquisition.value,
        sourceInvoiceId: form.acquisition.value === 'invoice' ? form.sourceInvoiceId.value || undefined : undefined,
        cashAccount: form.acquisition.value === 'cash' ? form.cashAccount.value : undefined,
        passengerCar: form.passengerCar.checked,
        status: x ? x.status : 'active',
        note: form.note.value.trim() || undefined,
      };
      if (!item.name || !item.cost || !item.months) return toast('Nhập tên, nguyên giá và số năm khấu hao.', 'error');
      if (item.acquisition === 'invoice' && !item.sourceInvoiceId) return toast('Chọn hoá đơn mua (hoặc đổi nguồn hình thành).', 'error');
      if (item.acquisition === 'opening' && item.inServiceDate >= (c.startDate || '0')) return toast('Tài sản “có từ trước” phải có ngày sử dụng trước ngày bắt đầu ghi sổ.', 'error');
      if (item.accumulatedOpening > item.cost) return toast('Khấu hao luỹ kế lớn hơn nguyên giá.', 'error');
      const lm = accLockedMsg(book, item.inServiceDate);
      if (lm) return toast(lm, 'error');
      if (x) await a.ctx.acc.update(a.sid, 'assets', item);
      else await a.ctx.acc.append(a.sid, 'assets', [item]);
      await a.ctx.acc.log(a.sid, x ? 'Sửa TSCĐ' : 'Thêm TSCĐ', `${item.name} — ${accMoney(item.cost)}`);
      accDirty();
      m.close();
      toast('Đã lưu tài sản.', 'ok');
      route();
    });
  };
}

function accDisposeModal(a, x) {
  const C = DocVault;
  const m = modal(`Ghi giảm TSCĐ — ${x.name}`, `<form data-el="dp">
    <div class="row"><label class="f"><span>Lý do</span><select name="status">${accOpts([['disposed', 'Thanh lý / nhượng bán'], ['lost', 'Hỏng / mất']], 'disposed')}</select></label>
      <label class="f"><span>Ngày ghi giảm</span><input type="date" name="date" required value="${accIso(accToday())}"></label></div>
    <p class="small muted">Bút toán: Nợ 214 (hao mòn luỹ kế) + Nợ 811 (giá trị còn lại) / Có 211 (nguyên giá). Khấu hao dừng từ ngày ghi giảm.
    Có tiền bán: lập <a href="#/acc/out">hoá đơn đầu ra</a> phân loại “Thanh lý tài sản” (ghi Có 711 + 33311).</p>
    <div class="form-foot"><button class="btn primary" type="submit">Ghi giảm</button></div></form>`);
  const form = $('[data-el=dp]', m.el);
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const date = accYmd(form.date.value);
      if (date < x.inServiceDate) return toast('Ngày ghi giảm trước ngày đưa vào sử dụng.', 'error');
      const lm = accLockedMsg(a.book, date);
      if (lm) return toast(lm, 'error');
      await a.ctx.acc.update(a.sid, 'assets', { ...x, status: form.status.value, disposalDate: date });
      await a.ctx.acc.log(a.sid, 'Ghi giảm TSCĐ', `${x.name} — ${accD(date)}`);
      accDirty();
      m.close();
      toast(`Đã ghi giảm. Giá trị còn lại ${accMoney(x.cost - C.accumulatedAt(x, a.book.company.startDate || '19000101', date))} ₫ vào chi phí khác (811).`, 'ok');
      route();
    });
  };
}

function accPrepaidModal(a, p) {
  const C = DocVault;
  const book = a.book;
  if (p) {
    const lm = accLockedMsg(book, p.startDate);
    if (lm) return toast(lm, 'error');
  }
  const max = C.rulesFor(Number(accToday().slice(0, 4))).prepaidMaxMonths;
  const freeInv = book.invoices.filter((i) => i.direction === 'in' && i.category === 'prepaid' && (!book.prepaids.some((y) => y.sourceInvoiceId === i.id) || (p && p.sourceInvoiceId === i.id)));
  const m = modal(p ? `Sửa — ${p.name}` : 'Thêm chi phí trả trước', `<form data-el="pp">
    <label class="f"><span>Tên khoản</span><input type="text" name="name" required maxlength="150" value="${esc(p ? p.name : '')}" placeholder="vd. Bàn ghế văn phòng, tiền thuê nhà 12 tháng"></label>
    <label class="f"><span>Từ hoá đơn (tuỳ chọn)</span><select name="sourceInvoiceId">${accOpts([['', '— không —'], ...freeInv.map((i) => [i.id, `${C.invoiceLabel(i)} · ${i.partyName} · ${accMoney(i.net)} ₫`])], p ? p.sourceInvoiceId : '')}</select></label>
    <div class="row"><label class="f"><span>Số tiền (₫)</span>${accMoneyInput('amount', p ? p.amount : 0, 'required')}</label>
      <label class="f"><span>Ngày bắt đầu phân bổ</span><input type="date" name="startDate" required value="${accIso(p ? p.startDate : accToday())}"></label></div>
    <div class="row"><label class="f"><span>Số tháng phân bổ (tối đa ${max})</span><input type="number" name="months" min="1" max="${max}" required value="${p ? p.months : 12}"></label>
      <label class="f"><span>Phân bổ vào</span><select name="expenseAccount">${accOpts(ACC_EXP_ACCOUNTS, p ? p.expenseAccount : '6422')}</select></label></div>
    <div class="row"><label class="f"><span>Đã phân bổ trước ngày bắt đầu ghi sổ (₫)</span>${accMoneyInput('allocatedOpening', p ? p.allocatedOpening : 0)}</label><span></span></div>
    <label class="check"><input type="checkbox" name="citNonDeductible" ${p && p.citNonDeductible ? 'checked' : ''}> <span>Không được trừ khi tính thuế TNDN</span></label>
    <div class="form-foot"><button class="btn primary" type="submit">Lưu</button></div></form>`);
  const form = $('[data-el=pp]', m.el);
  accBindMoney(form);
  form.sourceInvoiceId.addEventListener('change', () => {
    const i = book.invoices.find((y) => y.id === form.sourceInvoiceId.value);
    if (!i) return;
    form.amount.value = C.formatVnd(i.net + (i.deductible ? 0 : i.vat));
    form.startDate.value = accIso(i.date);
    if (!form.name.value) form.name.value = (i.lines[0] && i.lines[0].name) || i.note || i.partyName;
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const item = {
        id: p ? p.id : C.newId('tt_'),
        name: form.name.value.trim(),
        amount: accNum(form.amount.value),
        startDate: accYmd(form.startDate.value),
        months: Number(form.months.value) || 0,
        expenseAccount: form.expenseAccount.value,
        sourceInvoiceId: form.sourceInvoiceId.value || undefined,
        allocatedOpening: accNum(form.allocatedOpening.value),
        citNonDeductible: form.citNonDeductible.checked,
      };
      if (!item.name || !item.amount || !item.months) return toast('Nhập tên, số tiền, số tháng.', 'error');
      if (item.months > max) return toast(`Phân bổ tối đa ${max} tháng.`, 'error');
      const lm = accLockedMsg(book, item.startDate);
      if (lm) return toast(lm, 'error');
      if (p) await a.ctx.acc.update(a.sid, 'prepaids', item);
      else await a.ctx.acc.append(a.sid, 'prepaids', [item]);
      accDirty();
      m.close();
      toast('Đã lưu.', 'ok');
      route();
    });
  };
}

// =====================================================================
// Kho (chế độ thương mại)
// =====================================================================
async function viewAccStock(root, params, query) {
  const a = await accOpen(root, 'stock');
  if (!a) return;
  const C = DocVault;
  const { book, build, body } = a;
  const through = accThrough(book);
  const cost = C.inventoryCosting(book, through);
  const months = [...new Set(cost.months.map((m) => m.month))].sort().reverse();
  const cur = query.m && months.includes(query.m) ? query.m : months.find((m) => m <= accToday()) || months[0];
  const catalog = C.itemCatalog(book);
  const issues = build.issues.filter((i) => /^kho_/.test(i.code));
  body.innerHTML = `
    ${book.company.trade ? '' : '<div class="banner small">Công ty chưa bật hoạt động thương mại (Thiết lập). Trang này chỉ hiện vì sổ đã có mặt hàng.</div>'}
    <div class="acc-toolbar"><div class="filters">${months.length ? `<select data-el="month">${accOpts(months.map((m) => [m, `Tháng ${Number(m.slice(4, 6))}/${m.slice(0, 4)}`]), cur)}</select>` : ''}</div>
      <div class="actions"><button class="btn acc-w" type="button" data-act="merge">Gộp tên mặt hàng</button><button class="btn" type="button" data-act="xlsx" ${cost.months.length ? '' : 'disabled'}>${icon('download')}Xuất nhập – xuất – tồn</button></div></div>
    ${issues.length ? `<div class="card"><h2>Cần xử lý trước khi khoá tháng <span class="muted small">(${issues.length})</span></h2><ul class="acc-todo">${issues.map((i) => {
      const src = i.source ? accSourceOf(book, i.source) : null;
      return `<li><span>⚠️</span><div>${src ? `<a href="${esc(src.href)}">${esc(i.message)}</a>` : esc(i.message)}</div></li>`;
    }).join('')}</ul><p class="small muted">App không đoán giá vốn khi bán vượt tồn hoặc không nhận ra mặt hàng: thiếu hoá đơn đầu vào, hoặc cùng một hàng nhưng tên khác nhau → “Gộp tên mặt hàng”.</p></div>` : ''}
    <div class="card"><h2>Nhập – xuất – tồn ${cur ? `tháng ${Number(cur.slice(4, 6))}/${cur.slice(0, 4)}` : ''}</h2><p class="small muted">Giá xuất kho: bình quân gia quyền cuối tháng = (giá trị tồn đầu + nhập trong tháng) / (số lượng tồn đầu + nhập). Giá vốn ghi Nợ 632 / Có 156 cuối tháng.</p>
      <div class="table-wrap">${
        cur
          ? `<table class="t acc-t"><thead><tr><th>Mặt hàng</th><th>ĐVT</th><th class="right">Tồn đầu</th><th class="right">Nhập</th><th class="right">Xuất</th><th class="right">Tồn cuối</th><th class="right">Đơn giá BQ</th></tr></thead><tbody>${cost.months
              .filter((m) => m.month === cur)
              .map((m) => `<tr class="${m.blocked ? 'acc-bad' : ''}"><td><b>${esc(m.name)}</b>${m.blocked ? '<div class="small ledger-out">bán vượt tồn — chưa tính giá vốn</div>' : ''}</td><td>${esc(m.unit)}</td>
                <td class="right nowrap">${+m.openQty.toFixed(3)}<div class="small muted">${accMoney(m.openValue)}</div></td><td class="right nowrap">${+m.inQty.toFixed(3)}<div class="small muted">${accMoney(m.inValue)}</div></td>
                <td class="right nowrap">${+m.outQty.toFixed(3)}<div class="small muted">${accMoney(m.outValue)}</div></td><td class="right nowrap"><b>${+m.closeQty.toFixed(3)}</b><div class="small">${accMoney(m.closeValue)}</div></td>
                <td class="right nowrap">${accMoney(m.avgPrice)}</td></tr>`)
              .join('')}</tbody><tfoot><tr><td colspan="5"><b>Tổng giá trị tồn cuối tháng</b> <span class="small muted">(TK 156: ${accMoney(build.index.balance(['156'], C.monthEnd(cur)))} ₫)</span></td>
              <td class="right"><b>${accMoney(cost.months.filter((m) => m.month === cur).reduce((s, m) => s + m.closeValue, 0))}</b></td><td></td></tr></tfoot></table>`
          : '<p class="muted">Chưa có phát sinh kho. Nhập hoá đơn đầu vào phân loại “Hàng hoá” có dòng hàng (nên dùng XML), hoặc tồn kho đầu kỳ ở Thiết lập.</p>'
      }</div></div>
    <div class="card"><h2>Danh mục mặt hàng <span class="muted small">(${catalog.length})</span></h2><p class="small muted">Tự sinh từ dòng hàng của hoá đơn đầu vào. Cùng một hàng có nhiều tên (“Giấy A4 Double A” = “Giay A4 DA”) thì gộp lại để tính đúng tồn kho.</p>
      <div class="table-wrap"><table class="t"><thead><tr><th>Tên</th><th>ĐVT</th><th>Tên gọi khác</th><th></th></tr></thead><tbody>${catalog
        .map((it) => `<tr><td>${esc(it.name)}</td><td>${esc(it.unit)}</td><td class="small">${esc(it.aliases.join(' · '))}</td><td class="small muted">${it.id.startsWith('auto:') ? 'tự sinh' : ''}</td></tr>`)
        .join('')}</tbody></table></div></div>`;
  const sel = $('[data-el=month]', body);
  if (sel) sel.onchange = () => go(withQuery('#/acc/stock', { m: sel.value }));
  $('[data-act=xlsx]', body).onclick = () => accDownload(C.buildXlsx([C.inventorySheet(cost.months, accExportMeta(a))]), `Nhap_xuat_ton_${through.slice(0, 6)}.xlsx`);
  $('[data-act=merge]', body).onclick = () => {
    const outNames = new Set();
    for (const i of book.invoices) if (i.direction === 'out' && i.category === 'goods') for (const l of i.lines) if (!C.resolveItem(catalog, l.name)) outNames.add(l.name);
    const names = [...catalog.map((it) => ({ key: `it:${it.id}`, name: it.name, unit: it.unit, item: it })), ...[...outNames].map((n) => ({ key: `nm:${n}`, name: n, unit: '' }))];
    const m = modal('Gộp tên mặt hàng', `<form data-el="mg"><p class="small muted">Chọn các tên là cùng một mặt hàng, rồi chọn tên chính. Tên trên hoá đơn đầu ra chưa nhận ra được cũng có trong danh sách.</p>
      <div class="acc-merge">${names.map((n, i) => `<label class="check"><input type="checkbox" name="pick" value="${i}"> <span>${esc(n.name)} ${n.unit ? `<span class="muted">(${esc(n.unit)})</span>` : ''}${n.item ? '' : ' <span class="badge unpaid">HĐ bán chưa nhận ra</span>'}</span></label>`).join('')}</div>
      <label class="f"><span>Tên chính</span><select name="main"></select></label>
      <div class="form-foot"><button class="btn primary" type="submit">Gộp</button></div></form>`, { wide: true });
    const form = $('[data-el=mg]', m.el);
    const picked = () => $$('input[name=pick]:checked', form).map((i) => names[Number(i.value)]);
    form.addEventListener('change', (e) => {
      if (e.target.name !== 'pick') return;
      form.main.innerHTML = accOpts(picked().filter((n) => n.item).map((n) => [n.key, n.name]), form.main.value);
    });
    form.onsubmit = (e) => {
      e.preventDefault();
      busy($('button[type=submit]', form), async () => {
        const list = picked();
        const main = list.find((n) => n.key === form.main.value);
        if (list.length < 2 || !main) return toast('Chọn ít nhất 2 tên, trong đó có một mặt hàng làm tên chính.', 'error');
        const aliases = new Set(main.item.aliases);
        for (const n of list) if (n !== main) {
          aliases.add(n.name);
          if (n.item) n.item.aliases.forEach((x) => aliases.add(x));
        }
        const merged = { id: main.item.id.startsWith('auto:') ? C.newId('mh_') : main.item.id, name: main.item.name, unit: main.item.unit, aliases: [...aliases] };
        const drop = list.filter((n) => n !== main && n.item && !n.item.id.startsWith('auto:')).map((n) => n.item.id);
        if (drop.some((id) => book.stockMoves.some((s) => s.itemId === id))) return toast('Một mặt hàng bị gộp đã có tồn đầu kỳ — sửa tồn đầu kỳ ở Thiết lập trước.', 'error');
        if (drop.length) await a.ctx.acc.remove(a.sid, 'items', (v) => drop.includes(v.id));
        if (main.item.id.startsWith('auto:')) await a.ctx.acc.append(a.sid, 'items', [merged]);
        else await a.ctx.acc.update(a.sid, 'items', merged);
        await a.ctx.acc.log(a.sid, 'Gộp mặt hàng', `${merged.name} ← ${[...aliases].join(', ')}`);
        accDirty();
        m.close();
        toast('Đã gộp mặt hàng.', 'ok');
        route();
      });
    };
  };
}

// =====================================================================
// Bút toán, sổ cái
// =====================================================================
async function viewAccJournal(root, params, query) {
  const a = await accOpen(root, 'journal');
  if (!a) return;
  const C = DocVault;
  const { book, build, body } = a;
  const pv = query.p || accDefaultPeriod(book, 'q');
  const per = accPeriodOf(pv, book);
  const regime = book.company.regime;
  const chart = C.chartOf(regime);
  body.innerHTML = `
    <div class="acc-toolbar"><div class="filters">${accPeriodSelect(book, pv)}
      <input type="search" data-f="acc" placeholder="Lọc theo TK (vd. 131, 642)" value="${esc(query.acc || '')}" style="max-width:190px">
      <input type="search" data-f="q" placeholder="Tìm diễn giải, số CT, đối tượng…" value="${esc(query.q || '')}"></div>
      <div class="actions"><button class="btn acc-w" type="button" data-act="manual">＋ Bút toán tay</button>
        <button class="btn" type="button" data-act="xlsx">${icon('download')}Sổ nhật ký chung</button>
        <button class="btn acc-w" type="button" data-act="write" title="Ghi lại tab But_toan trong Google Sheets từ chứng từ (giữ bút toán sửa tay)">Ghi bút toán vào Sheets</button></div></div>
    ${build.issues.filter((i) => i.level === 'error').map((i) => `<div class="banner warn small">✕ ${esc(i.message)}</div>`).join('')}
    <div class="card" data-el="ledger-card"><h2>Sổ cái tài khoản</h2><div class="filters"><select data-el="ledger-acc"><option value="">— chọn TK để xem sổ cái —</option>${accOpts(chart.map((x) => [x.code, `${x.code} — ${x.name}`]), query.acc || '')}</select>
      <input type="text" data-el="ledger-party" placeholder="Đối tượng (tuỳ chọn)" style="max-width:220px"></div><div data-el="ledger"></div></div>
    <div class="card"><h2>Bút toán <span class="muted small" data-el="count"></span></h2><div data-el="list"></div></div>`;
  const sel = $('[data-el=period]', body);
  sel.onchange = () => go(withQuery('#/acc/journal', { p: sel.value, acc: $('[data-f=acc]', body).value.trim(), q: $('[data-f=q]', body).value.trim() }));
  const list = $('[data-el=list]', body);
  const filtered = () => {
    const acc = $('[data-f=acc]', body).value.trim();
    const q = $('[data-f=q]', body).value.trim();
    const qs = C.slugify(q, 100);
    return build.entries
      .filter((e) => e.date >= per.from && e.date <= per.to)
      .filter((e) => !acc || e.lines.some((l) => l.account.startsWith(acc)))
      .filter((e) => !q || e.id === q || e.source.id === q || C.slugify(`${e.docNo} ${e.memo} ${e.lines.map((l) => l.party || '').join(' ')}`, 500).includes(qs));
  };
  const render = () => {
    const es = filtered();
    $('[data-el=count]', body).textContent = `(${es.length} trong ${per.label})`;
    list.innerHTML = accEntriesHtml(book, es, { highlight: [$('[data-f=acc]', body).value.trim()].filter(Boolean) });
    // nút sửa / xoá bút toán (kế toán)
    if (!a.canEdit) return;
    $$('tr.acc-e1', list).forEach((tr, i) => {
      const e = es[i];
      if (!e) return;
      const cell = tr.lastElementChild;
      const b = document.createElement('button');
      b.className = 'btn sm';
      b.type = 'button';
      b.textContent = e.auto ? 'Sửa tay' : 'Sửa';
      b.style.marginLeft = '6px';
      b.onclick = () => accManualEntry(a, e);
      cell.appendChild(b);
    });
  };
  $$('[data-f]', body).forEach((el) => el.addEventListener('input', render));
  render();

  const lacc = $('[data-el=ledger-acc]', body);
  const lparty = $('[data-el=ledger-party]', body);
  const renderLedger = () => {
    const acc = lacc.value;
    const box = $('[data-el=ledger]', body);
    if (!acc) {
      box.innerHTML = '';
      return;
    }
    const party = lparty.value.trim() || undefined;
    const L = C.accountLedger(build.index, acc, per.from, per.to, party);
    const parties = /^(131|331|141|3411|4111|138|338)/.test(acc) ? C.partyBalances(build.index, acc, per.to) : [];
    box.innerHTML = `<p>Số dư đầu kỳ: <b>${accMoney(L.opening)}</b> · cuối kỳ: <b>${accMoney(L.closing)}</b> <span class="muted small">(dương = dư Nợ, âm = dư Có)</span></p>
      ${parties.length ? `<details><summary class="small">Số dư theo đối tượng tại ${accD(per.to)} (${parties.length})</summary><table class="t"><tbody>${parties.map((p) => `<tr><td>${esc(p.party || '(không ghi)')}</td><td class="right">${accMoney(p.balance)}</td></tr>`).join('')}</tbody></table></details>` : ''}
      <div class="table-wrap" style="max-height:50vh"><table class="t acc-t"><thead><tr><th>Ngày</th><th>Số CT</th><th>Diễn giải</th><th>TK đối ứng</th><th class="right">Nợ</th><th class="right">Có</th><th class="right">Số dư</th></tr></thead><tbody>${L.lines
        .map((l) => `<tr><td class="nowrap">${accD(l.entry.date)}</td><td class="small nowrap">${esc(l.entry.docNo)}</td><td>${esc(l.entry.memo)}${l.party ? `<div class="small muted">${esc(l.party)}</div>` : ''}</td><td>${esc(l.counter)}</td>
          <td class="right nowrap">${l.debit ? accMoney(l.debit) : ''}</td><td class="right nowrap">${l.credit ? accMoney(l.credit) : ''}</td><td class="right nowrap">${accMoney(l.balance)}</td></tr>`)
        .join('')}</tbody></table></div>`;
  };
  lacc.onchange = renderLedger;
  lparty.oninput = renderLedger;
  renderLedger();

  $('[data-act=manual]', body).onclick = () => accManualEntry(a, null);
  $('[data-act=xlsx]', body).onclick = () => accDownload(C.buildXlsx([C.journalSheet(build.entries.filter((e) => e.date >= per.from && e.date <= per.to), accExportMeta(a), regime)]), `So_nhat_ky_chung_${per.label.replace(/\//g, '-')}.xlsx`);
  $('[data-act=write]', body).onclick = (e) => busy(e.target, async () => {
    const n = await a.ctx.acc.writeJournal(a.sid, build.entries);
    toast(`Đã ghi ${n} dòng bút toán tự sinh vào tab But_toan.`, 'ok');
  });
}

/** Bút toán tay: thêm mới, hoặc sửa một bút toán tự sinh (lưu cùng ID → thay thế bút toán tự sinh). */
function accManualEntry(a, e) {
  const C = DocVault;
  const book = a.book;
  if (e) {
    const lm = accLockedMsg(book, e.date);
    if (lm) return toast(lm, 'error');
  }
  const regime = book.company.regime;
  const m = modal(e ? (e.auto ? `Sửa tay bút toán ${e.docNo}` : `Sửa bút toán tay ${e.docNo}`) : 'Bút toán tay', `<form data-el="je">
    ${e && e.auto ? '<div class="banner warn small">Bút toán này do app tự sinh từ chứng từ. Lưu bản sửa tay sẽ <b>thay thế</b> bút toán tự sinh (kể cả khi chứng từ gốc đổi sau này). Sửa chứng từ gốc thường an toàn hơn.</div>' : ''}
    <div class="row3"><label class="f"><span>Ngày</span><input type="date" name="date" required value="${accIso(e ? e.date : accToday())}"></label>
      <label class="f"><span>Số chứng từ</span><input type="text" name="docNo" maxlength="40" value="${esc(e ? e.docNo : '')}"></label>
      <label class="f"><span>Mã dòng tiền B03 (nếu có tiền)</span><input type="text" name="cf" maxlength="8" value="${esc(e && e.cf ? e.cf : '')}" placeholder="vd. 02"></label></div>
    <label class="f"><span>Diễn giải</span><input type="text" name="memo" required maxlength="200" value="${esc(e ? e.memo : '')}"></label>
    <table class="t acc-lines"><thead><tr><th>TK</th><th>Đối tượng</th><th class="right">Nợ</th><th class="right">Có</th><th></th></tr></thead><tbody></tbody>
      <tfoot><tr><td colspan="2"><button class="btn sm" type="button" data-act="add">＋ Dòng</button> <span data-el="bal"></span></td><td class="right" data-el="dr"></td><td class="right" data-el="cr"></td><td></td></tr></tfoot></table>
    <datalist id="acc-chart">${C.chartOf(regime).map((x) => `<option value="${esc(x.code)}">${esc(x.name)}</option>`).join('')}</datalist>
    <div class="form-foot">${e && !e.auto ? '<button class="btn danger" type="button" data-act="del">Xoá bút toán tay</button><span style="flex:1"></span>' : ''}<button class="btn primary" type="submit">Lưu</button></div></form>`, { wide: true });
  const form = $('[data-el=je]', m.el);
  const tbody = $('tbody', form);
  const add = (l = {}) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input type="text" name="acc" list="acc-chart" value="${esc(l.account || '')}" style="width:90px"></td><td><input type="text" name="party" value="${esc(l.party || '')}"></td>
      <td>${accMoneyInput('dr', l.debit)}</td><td>${accMoneyInput('cr', l.credit)}</td><td><button class="btn sm ghost" type="button">✕</button></td>`;
    tbody.appendChild(tr);
    accBindMoney(tr);
    $$('input', tr).forEach((i) => i.addEventListener('input', sum));
    $('button', tr).onclick = () => {
      tr.remove();
      sum();
    };
  };
  const lines = () => $$('tr', tbody).map((tr) => ({ account: tr.querySelector('[name=acc]').value.trim(), party: tr.querySelector('[name=party]').value.trim() || undefined, debit: accNum(tr.querySelector('[name=dr]').value), credit: accNum(tr.querySelector('[name=cr]').value) })).filter((l) => l.account && (l.debit || l.credit));
  function sum() {
    const ls = lines();
    const dr = ls.reduce((s, l) => s + l.debit, 0);
    const cr = ls.reduce((s, l) => s + l.credit, 0);
    $('[data-el=dr]', form).textContent = accMoney(dr);
    $('[data-el=cr]', form).textContent = accMoney(cr);
    $('[data-el=bal]', form).innerHTML = dr === cr && dr ? '<span class="ledger-in">✓ cân</span>' : `<span class="ledger-out">chênh ${accMoney(dr - cr)}</span>`;
  }
  (e ? e.lines : [{}, {}]).forEach(add);
  sum();
  $('[data-act=add]', form).onclick = () => add();
  form.onsubmit = (ev) => {
    ev.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const ls = lines();
      const bad = ls.filter((l) => !C.accountOrParent(l.account, regime));
      if (bad.length) return toast(`TK không có trong danh mục: ${bad.map((l) => l.account).join(', ')}`, 'error');
      const date = accYmd(form.date.value);
      const lm = accLockedMsg(book, date);
      if (lm) return toast(lm, 'error');
      const id = e ? e.id : C.newId('bttay_');
      const entry = { id, date, docNo: form.docNo.value.trim() || `BT-${id.slice(-6)}`, memo: form.memo.value.trim(), lines: ls, source: e ? e.source : { tab: C.TAB.journal, id }, auto: false, cf: form.cf.value.trim() || undefined, tags: e && e.tags ? e.tags : undefined };
      const p = C.entryProblem(entry);
      if (p) return toast(`Bút toán chưa đúng: ${p}`, 'error');
      await a.ctx.acc.saveManualEntry(a.sid, entry);
      accDirty();
      m.close();
      toast('Đã lưu bút toán tay.', 'ok');
      route();
    });
  };
  const del = $('[data-act=del]', form);
  if (del)
    del.onclick = () => {
      if (!confirm('Xoá bút toán tay này? (Nếu nó thay thế một bút toán tự sinh, bút toán tự sinh sẽ quay lại.)')) return;
      busy(del, async () => {
        await a.ctx.acc.remove(a.sid, 'journal', (v) => v.entryId === e.id && v.auto === false);
        await a.ctx.acc.log(a.sid, 'Xoá bút toán tay', `${e.docNo} ${e.memo}`);
        accDirty();
        m.close();
        route();
      });
    };
}
