'use strict';
/* Thu chi: sổ Google Sheets dùng chung với app Doc Vault trên điện thoại (docvault-core/ledger → window.DocVault).
   Trình duyệt gọi thẳng Google Sheets / Drive bằng token ngắn hạn (quyền drive.file) — cùng cách trang
   "Lưu tài liệu" đang làm, nên chạy được cả bản lite (web tĩnh) lẫn bản có máy chủ.
   Vị trí sổ nằm trong _docvault_config.json (khoá "ledger"): tạo sổ ở web thì điện thoại dùng theo và ngược lại. */

const LEDGER_LAST_KEY = 'hdo-ledger-last';

async function ledgerCtx() {
  const { drive, rootId, rootName } = await dvDrive(false);
  const ledger = new DocVault.LedgerClient(drive, { sheetsApiBase: HDO_CONFIG.sheetsApiBase || undefined });
  return { drive, rootId, rootName, ledger };
}

/** Sổ đang dùng: theo _docvault_config.json, không có thì tìm file sổ do app tạo ở bất kỳ đâu. */
async function ledgerSettings(ctx) {
  const s = DocVault.ledgerSettingsOf(await dvLoadConfig(true));
  if (s && (await ctx.drive.alive(s.spreadsheetId))) return s;
  const found = await ctx.ledger.findLedger();
  if (!found) return null;
  const settings = { spreadsheetId: found.id, folderId: (found.parents || [])[0] || '', url: found.webViewLink };
  dv.config = await DocVault.saveLedgerSettings(ctx.drive, ctx.rootId, settings);
  return settings;
}

const vnd = (n) => (n === null || n === undefined ? '—' : DocVault.formatVnd(n));
const ledgerAccErr = (a) =>
  a.error === 'missing_tab' ? 'Tab của TK này đã bị xoá trong Google Sheets.' : 'Ô số dư trong Google Sheets đang báo lỗi hoặc bị gõ đè.';

async function viewLedger(root, params) {
  const C = DocVault;
  root.innerHTML = `<div class="page-h"><div><h1>Thu chi</h1>
    <div class="sub">Theo dõi số dư từng tài khoản. Mỗi khoản thu/chi được ghi vào file Google Sheets trên Drive của bạn, kèm ảnh hoá đơn PDF — dùng chung với app Doc Vault.</div></div>
    <div class="actions" data-el="head-actions"></div></div>
    ${HDO.embed === 'acc' ? accNavHtml('ledger') : ''}
    <div data-el="body"><div class="card muted">Đang tải…</div></div>`;
  const body = $('[data-el=body]', root);
  const headActions = $('[data-el=head-actions]', root);

  const status = await api('GET', '/gdrive').catch(() => null);
  if (!status || !status.connected) {
    body.innerHTML = `<div class="card"><h2>Chưa kết nối Google Drive</h2><p>Sổ thu chi là một file Google Sheets trên Drive của bạn. Hãy kết nối Google Drive trước.</p>
      <div class="actions"><a class="btn primary" href="#/settings">Kết nối ở Thiết lập</a></div></div>`;
    return;
  }
  let ctx;
  try {
    ctx = await ledgerCtx();
  } catch (err) {
    body.innerHTML = `<div class="card"><h2>Phiên Google đã hết hạn</h2><p>${esc(err.message)}</p>
      <div class="actions"><button class="btn primary" type="button" data-act="relogin">Đăng nhập lại Google</button></div></div>`;
    $('[data-act=relogin]', body).onclick = (e) => busy(e.target, async () => {
      await dvSession(true);
      route();
    });
    return;
  }

  const settings = await ledgerSettings(ctx);
  if (!settings) return renderLedgerSetup(body, ctx);

  const sheetUrl = settings.url || C.ledgerSheetUrl(settings.spreadsheetId);
  headActions.innerHTML = `<a class="btn" href="${esc(sheetUrl)}" target="_blank" rel="noopener">${icon('file')}Mở Google Sheets</a>
    <button class="btn primary" type="button" data-act="add-account">＋ Thêm tài khoản</button>`;
  $('[data-act=add-account]', headActions).onclick = () => ledgerAccountModal(ctx, settings);

  const accounts = await ctx.ledger.listAccounts(settings.spreadsheetId);
  if (!accounts.length) {
    body.innerHTML = `<div class="card empty"><h2>Chưa có tài khoản nào</h2><p class="muted">Thêm tài khoản đầu tiên cần theo dõi, ví dụ “Tiền mặt”, “VCB công ty”, “Quỹ xăng xe”.</p>
      <div class="actions"><button class="btn primary" type="button" data-act="add-first">＋ Thêm tài khoản</button></div></div>`;
    $('[data-act=add-first]', body).onclick = () => ledgerAccountModal(ctx, settings);
    return;
  }

  const wanted = params[0] || localStorage.getItem(LEDGER_LAST_KEY);
  const current = accounts.find((a) => a.id === wanted) || accounts[0];
  try { localStorage.setItem(LEDGER_LAST_KEY, current.id); } catch {}

  body.innerHTML = `
    <div class="card"><h2>Tài khoản</h2><div class="table-wrap"><table class="t">
      <thead><tr><th>Tên TK</th><th class="right">Số dư đầu kỳ</th><th class="right">Tổng thu</th><th class="right">Tổng chi</th><th class="right">Số dư cuối kỳ</th></tr></thead>
      <tbody>${accounts
        .map(
          (a) => `<tr class="${a.id === current.id ? 'ledger-on' : ''}"><td><a href="#/ledger/${esc(a.id)}"><b>${esc(a.name)}</b></a></td>
          <td class="right nowrap">${vnd(a.opening)}</td><td class="right nowrap ledger-in">${vnd(a.totalIn)}</td><td class="right nowrap ledger-out">${vnd(a.totalOut)}</td>
          <td class="right nowrap">${a.balance === null ? `<span class="ledger-out small">${esc(ledgerAccErr(a))}</span>` : `<b>${vnd(a.balance)} ₫</b>`}</td></tr>`
        )
        .join('')}</tbody></table></div></div>
    <div class="grid stats">
      <div class="stat"><div class="ico">${icon('coins')}</div><div><div class="n">${vnd(current.opening)}</div><div class="l">Số dư đầu kỳ</div></div></div>
      <div class="stat t-ok"><div class="ico">${icon('check')}</div><div><div class="n">${vnd(current.totalIn)}</div><div class="l">Tổng thu</div></div></div>
      <div class="stat t-seal"><div class="ico">${icon('receipt')}</div><div><div class="n">${vnd(current.totalOut)}</div><div class="l">Tổng chi</div></div></div>
      <div class="stat t-violet"><div class="ico">${icon('archive')}</div><div><div class="n">${current.balance === null ? '—' : vnd(current.balance) + ' ₫'}</div><div class="l">Số dư cuối kỳ · ${esc(current.name)}</div></div></div>
    </div>
    ${current.error ? `<div class="banner warn small">${esc(ledgerAccErr(current))}</div>` : ''}
    <div class="ledger-layout">
      <form class="card" data-el="tx-form"><h2>Thêm khoản thu / chi · ${esc(current.name)}</h2>
        <div class="tabs" data-el="kind"><button type="button" data-kind="thu">＋ Khoản thu</button><button type="button" data-kind="chi" class="active">− Khoản chi</button></div>
        <label class="f"><span>Số tiền (₫)</span><input type="text" name="amount" inputmode="numeric" placeholder="0" autocomplete="off" required></label>
        <label class="f"><span>Lý do</span><input type="text" name="reason" maxlength="200" list="ledger-reasons" placeholder="vd. Ăn trưa khách" required>
          <datalist id="ledger-reasons"></datalist></label>
        <div class="row">
          <label class="f"><span>Ngày</span><input type="date" name="date" value="${C.ymdToIso(C.toYmd(new Date()))}" required></label>
          <label class="f"><span>Phân loại (tuỳ chọn)</span><select name="category"><option value="">—</option>${dvTags('hop_dong_va_hoa_don')
            .map((t) => `<option value="${esc(t.id)}">${esc(t.label.vi)}</option>`)
            .join('')}</select></label>
        </div>
        <label class="f"><span>Ảnh hoá đơn <span class="muted" data-el="receipt-hint">(nên có với khoản chi)</span></span>
          <input type="file" name="receipt" accept="image/*,application/pdf,.pdf" multiple></label>
        <p class="small muted" data-el="receipt-info">Chọn một hoặc nhiều ảnh (ghép thành 1 PDF), hoặc một file PDF. Lưu vào <code>Hop_dong_va_hoa_don/năm/quý/</code> trên Drive.</p>
        <div class="form-foot"><button class="btn primary" type="submit" ${current.error ? 'disabled' : ''}>Lưu</button></div>
      </form>
      <div class="card" data-el="tx"><h2>Giao dịch gần nhất</h2><p class="muted">Đang tải…</p></div>
    </div>`;

  // ---------- giao dịch gần nhất ----------
  const txBox = $('[data-el=tx]', body);
  const reasons = new Set();
  if (current.tabTitle) {
    try {
      const txs = await ctx.ledger.listTransactions(settings.spreadsheetId, current, 100);
      txs.forEach((t) => t.reason && reasons.add(t.reason));
      txBox.innerHTML = `<h2>Giao dịch gần nhất</h2>${
        txs.length
          ? `<div class="table-wrap"><table class="t"><thead><tr><th>Ngày</th><th>Lý do</th><th>Phân loại</th><th class="right">Số tiền</th><th>Hoá đơn</th></tr></thead><tbody>${txs
              .map(
                (t) => `<tr><td class="nowrap">${esc(t.date ? fmtDate(C.ymdToIso(t.date)) : '')}</td>
                <td>${esc(t.reason)}${t.id ? '' : ' <span class="small muted">(gõ trong Sheets)</span>'}</td>
                <td class="small">${esc(t.category ? dvTagLabel(t.category) : '')}</td>
                <td class="right nowrap ${t.kind === 'thu' ? 'ledger-in' : 'ledger-out'}"><b>${t.kind === 'thu' ? '+' : t.kind === 'chi' ? '−' : ''}${vnd(t.amount)}</b></td>
                <td>${t.receiptUrl ? `<a href="${esc(t.receiptUrl)}" target="_blank" rel="noopener">Xem</a>` : ''}</td></tr>`
              )
              .join('')}</tbody></table></div>`
          : '<p class="muted">Chưa có giao dịch.</p>'
      }`;
    } catch (err) {
      txBox.innerHTML = `<h2>Giao dịch gần nhất</h2><div class="banner warn small">${esc(err.message)}</div>`;
    }
  } else txBox.innerHTML = '<h2>Giao dịch gần nhất</h2><p class="muted">—</p>';
  $('#ledger-reasons', body).innerHTML = [...reasons].slice(0, 40).map((r) => `<option value="${esc(r)}">`).join('');

  // ---------- form thêm thu / chi ----------
  const form = $('[data-el=tx-form]', body);
  let kind = 'chi';
  $$('[data-kind]', form).forEach((b) =>
    b.addEventListener('click', () => {
      kind = b.dataset.kind;
      $$('[data-kind]', form).forEach((x) => x.classList.toggle('active', x === b));
      $('[data-el=receipt-hint]', form).textContent = kind === 'chi' ? '(nên có với khoản chi)' : '(tuỳ chọn)';
    })
  );
  form.amount.addEventListener('input', () => {
    form.amount.value = C.formatVndInput(form.amount.value);
  });
  form.receipt.addEventListener('change', () => {
    const files = [...form.receipt.files];
    const pdfs = files.filter((f) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
    $('[data-el=receipt-info]', form).textContent = !files.length
      ? 'Chưa chọn ảnh hoá đơn.'
      : pdfs.length
        ? pdfs.length > 1 || files.length > 1
          ? 'Chỉ chọn MỘT file PDF, hoặc nhiều ảnh.'
          : `PDF: ${pdfs[0].name} (${fmtSize(pdfs[0].size)})`
        : `${files.length} ảnh — sẽ ghép thành 1 PDF khi lưu.`;
  });

  form.onsubmit = (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    busy(btn, async () => {
      const amount = C.parseVnd(form.amount.value);
      const reason = form.reason.value.trim();
      const date = form.date.value.replace(/-/g, '');
      if (!amount) return toast('Nhập số tiền lớn hơn 0.', 'error');
      if (!reason) return toast('Nhập lý do.', 'error');
      if (!C.isValidYmd(date)) return toast('Ngày không hợp lệ.', 'error');
      const files = [...form.receipt.files];
      const pdfs = files.filter((f) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
      if (pdfs.length && files.length > 1) return toast('Chỉ chọn MỘT file PDF, hoặc nhiều ảnh.', 'error');
      if (kind === 'chi' && !files.length && !confirm('Lưu khoản chi không có ảnh hoá đơn?')) return;

      let pdf = null;
      if (pdfs.length) {
        const head = new Uint8Array(await pdfs[0].slice(0, 5).arrayBuffer());
        if (!C.isPdfBytes(head)) return toast('File đã chọn không phải PDF.', 'error');
        pdf = pdfs[0];
      } else if (files.length) {
        btn.textContent = 'Đang ghép PDF…';
        pdf = await C.imagesToPdf(files.map((f) => ({ blob: f, name: f.name })));
      }
      const id = C.randomId();
      const category = form.category.value;
      let receipt = null;
      if (pdf) {
        btn.textContent = 'Đang tải hoá đơn…';
        const up = await C.uploadReceipt(ctx.drive, ctx.rootId, { id, accountId: current.id, date, reason, category, kind }, pdf);
        receipt = { url: up.webViewLink, name: up.name };
      }
      btn.textContent = 'Đang ghi sổ…';
      await ctx.ledger.addTransaction(settings.spreadsheetId, current, { id, date, kind, amount, reason, category: category || undefined, receipt, source: 'web' });
      toast(`Đã ghi ${kind === 'thu' ? 'khoản thu' : 'khoản chi'} ${C.formatVnd(amount)} ₫ vào Google Sheets.`, 'ok');
      route();
    }).catch((err) => toast(err.message, 'error')).finally(() => {
      btn.textContent = 'Lưu';
    });
  };
}

function renderLedgerSetup(body, ctx) {
  const C = DocVault;
  body.innerHTML = `<div class="card" style="max-width:640px"><h2>Tạo sổ thu chi</h2>
    <p>Hệ thống tạo file Google Sheets <b>${esc(C.LEDGER_FILE_NAME)}</b> trong thư mục bạn chọn. Nếu thư mục đã có sổ do app tạo thì dùng lại sổ đó.</p>
    <div data-el="folders"><p class="muted">Đang tải thư mục…</p></div>
    <p class="small muted">Chỉ hiện các thư mục do Doc Vault / Hợp Đồng Online tạo (quyền <code>drive.file</code>). App điện thoại sẽ dùng cùng sổ này.</p>
    <div class="form-foot"><button class="btn primary" type="button" data-act="create" disabled>Tạo sổ</button></div></div>`;
  (async () => {
    const subs = await ctx.drive.listAll(`${C.qstr(ctx.rootId)} in parents and mimeType=${C.qstr(C.FOLDER_MIME)} and trashed=false`, { fields: 'id,name' });
    const def = subs.find((f) => f.name === C.LEDGER_FOLDER_NAME);
    const choices = [{ id: def ? def.id : null, path: `${ctx.rootName}/${C.LEDGER_FOLDER_NAME}`, rec: true }]
      .concat(subs.filter((f) => !def || f.id !== def.id).map((f) => ({ id: f.id, path: `${ctx.rootName}/${f.name}` })))
      .concat([{ id: ctx.rootId, path: ctx.rootName }]);
    $('[data-el=folders]', body).innerHTML = choices
      .map((c, i) => `<label class="check"><input type="radio" name="ledger-folder" value="${i}" ${i === 0 ? 'checked' : ''}> 📁 ${esc(c.path)} ${c.rec ? '<span class="chip">Đề xuất</span>' : ''}</label>`)
      .join('');
    const btn = $('[data-act=create]', body);
    btn.disabled = false;
    btn.onclick = () =>
      busy(btn, async () => {
        const c = choices[Number($('input[name=ledger-folder]:checked', body).value)];
        const folderId = c.id || (await ctx.drive.findOrCreateFolder(C.LEDGER_FOLDER_NAME, ctx.rootId));
        const { file } = await ctx.ledger.ensureLedger(folderId);
        dv.config = await C.saveLedgerSettings(ctx.drive, ctx.rootId, { spreadsheetId: file.id, folderId, url: file.webViewLink || C.ledgerSheetUrl(file.id) });
        toast('Đã tạo sổ thu chi.', 'ok');
        route();
      }).catch((err) => toast(err.message, 'error'));
  })().catch((err) => {
    $('[data-el=folders]', body).innerHTML = `<div class="banner warn small">${esc(err.message)}</div>`;
  });
}

function ledgerAccountModal(ctx, settings) {
  const C = DocVault;
  const m = modal(
    'Thêm tài khoản',
    `<form data-el="acc">
      <label class="f"><span>Tên tài khoản</span><input type="text" name="name" maxlength="90" required placeholder="vd. Tiền mặt, VCB công ty, Quỹ xăng xe"></label>
      <div class="row">
        <label class="f"><span>Số dư đầu kỳ (₫)</span><input type="text" name="opening" inputmode="numeric" placeholder="0" autocomplete="off"></label>
        <label class="f"><span>Ngày bắt đầu</span><input type="date" name="startDate" value="${C.ymdToIso(C.toYmd(new Date()))}" required></label>
      </div>
      <div class="form-foot"><button class="btn primary" type="submit">Lưu</button></div></form>`
  );
  const form = $('[data-el=acc]', m.el || document);
  form.opening.addEventListener('input', () => {
    form.opening.value = C.formatVndInput(form.opening.value);
  });
  form.name.focus();
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const acc = await ctx.ledger.addAccount(settings.spreadsheetId, {
        name: form.name.value,
        opening: Number(form.opening.value.replace(/\D/g, '') || 0),
        startDate: form.startDate.value.replace(/-/g, ''),
      });
      if (m.close) m.close();
      toast(`Đã thêm tài khoản “${acc.name}”.`, 'ok');
      go(`#/ledger/${acc.id}`);
    }).catch((err) => toast(err.message, 'error'));
  };
}
