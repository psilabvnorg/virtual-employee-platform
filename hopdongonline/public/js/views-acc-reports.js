'use strict';
/* Kế toán — báo cáo tài chính (B01 / B02 / B03 / F01 / B09) và khoá sổ cuối kỳ (task3.md 2.6, 6.1, K6).
   Mọi con số trên báo cáo bấm được → danh sách bút toán tạo nên nó → chứng từ gốc. */

const ACC_REPORT_TABS = [
  ['balance', 'Tình hình tài chính'],
  ['income', 'Kết quả kinh doanh'],
  ['cashflow', 'Lưu chuyển tiền tệ'],
  ['trial', 'Cân đối tài khoản'],
  ['notes', 'Thuyết minh'],
];

const accSheetTitle = (label) => `BC_${String(label).replace(/[\/\\?*\[\]:]/g, '-')}`;

/** Trạng thái bản báo cáo: "Bản nháp" hoặc "Đã chốt ngày … bởi …" (theo nhật ký sổ). */
function accReportStatus(book, per, log) {
  const snap = [...(log || [])].reverse().find((l) => l.action === 'Chốt báo cáo' && l.detail.startsWith(`${per.label} `));
  const locked = book.company.lockedThrough && per.to <= book.company.lockedThrough;
  if (snap && locked) return { final: true, text: `Đã chốt ngày ${fmtDateTime(snap.at)}${snap.user ? ` bởi ${snap.user}` : ''}` };
  if (locked) return { final: false, text: 'Kỳ đã khoá sổ — chưa lưu bản chốt' };
  return { final: false, text: 'Bản nháp (kỳ chưa khoá sổ)' };
}

function accReportHtml(r, { clickable = true } = {}) {
  const hidden = (row) => row.hidden;
  return `<div class="table-wrap"><table class="t acc-report"><thead><tr><th>Chỉ tiêu</th><th>Mã số</th>${r.columns.map((c) => `<th class="right">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${r.rows
    .map((row, i) => {
      if (hidden(row)) return '';
      if (row.heading) return `<tr class="acc-rh"><td colspan="${2 + r.columns.length}">${esc(row.label)}</td></tr>`;
      const drill = clickable && (row.accounts.length || row.cashFlow.length);
      return `<tr data-row="${i}" class="${row.bold || row.total ? 'acc-rb' : ''} ${row.italic ? 'acc-ri' : ''} ${drill ? 'acc-drill' : ''}">
        <td>${esc(row.label)}</td><td class="nowrap small">${esc(row.code)}</td>${row.values.map((v) => `<td class="right nowrap">${v ? accMoney(v) : '—'}</td>`).join('')}</tr>`;
    })
    .join('')}</tbody></table></div>
    ${r.checks.filter((c) => !c.ok).map((c) => `<div class="banner warn small">⚠ Chưa khớp: ${esc(c.label)} — ${accMoney(c.left)} ≠ ${accMoney(c.right)} (cột ${c.column + 1})</div>`).join('')}
    ${r.checks.length && r.checks.every((c) => c.ok) ? `<p class="small ledger-in">✓ ${[...new Set(r.checks.map((c) => c.label))].map(esc).join(' · ')}</p>` : ''}`;
}

function accTrialHtml(t) {
  const cols = ['openDr', 'openCr', 'movDr', 'movCr', 'closeDr', 'closeCr'];
  return `<div class="table-wrap"><table class="t acc-report"><thead><tr><th rowspan="2">TK</th><th rowspan="2">Tên tài khoản</th><th colspan="2" class="c">Số dư đầu kỳ</th><th colspan="2" class="c">Phát sinh trong kỳ</th><th colspan="2" class="c">Số dư cuối kỳ</th></tr>
    <tr>${['Nợ', 'Có', 'Nợ', 'Có', 'Nợ', 'Có'].map((x) => `<th class="right">${x}</th>`).join('')}</tr></thead><tbody>${t.rows
    .map((r) => `<tr data-acc="${esc(r.account)}" class="acc-drill ${r.level === 1 ? 'acc-rb' : ''}"><td>${esc(r.account)}</td><td>${esc(r.name)}</td>${cols.map((k) => `<td class="right nowrap">${r[k] ? accMoney(r[k]) : ''}</td>`).join('')}</tr>`)
    .join('')}</tbody><tfoot><tr class="acc-rb"><td></td><td>Tổng cộng</td>${cols.map((k) => `<td class="right nowrap">${accMoney(t.total[k])}</td>`).join('')}</tr></tfoot></table></div>
    <p class="small ${t.balanced.open && t.balanced.movement && t.balanced.close ? 'ledger-in' : 'ledger-out'}">${t.balanced.open && t.balanced.movement && t.balanced.close ? '✓ Cân ở cả số dư đầu kỳ, phát sinh và số dư cuối kỳ' : '⚠ Bảng cân đối tài khoản chưa cân'}</p>`;
}

function accNotesHtml(n) {
  return n.sections
    .map((s) => `<h3>${esc(s.title)}</h3>${s.text ? `<p>${esc(s.text)}</p>` : ''}${s.table
      ? `<div class="table-wrap"><table class="t"><thead><tr>${s.table.head.map((h, i) => `<th class="${i ? 'right' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.table.rows
          .map((r) => `<tr>${r.map((v, i) => `<td class="${i ? 'right nowrap' : ''}">${typeof v === 'number' ? accMoney(v) : esc(v)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`
      : ''}`)
    .join('');
}

/** Bản in (PDF) của cả bộ báo cáo: mỗi báo cáo một trang. */
function accStatementsPrintHtml(a, fs, status) {
  const c = a.book.company;
  const page = (title, sub, inner) => `<section style="page-break-after:always">${accPrintHead(a)}<h1>${esc(title)}</h1>${sub.map((s) => `<p class="c i">${esc(s)}</p>`).join('')}${inner}
    <div class="sign"><div><b>Người lập biểu</b><div class="i">(ký, họ tên)</div><div class="sp"></div></div><div><b>Kế toán trưởng</b><div class="i">(ký, họ tên)</div><div class="sp"></div></div><div><b>Người đại diện theo pháp luật</b><div class="i">(ký, họ tên, đóng dấu)</div><div class="sp"></div></div></div>
    <p class="note">${esc(status)} — Lập bởi phần mềm, cần kế toán kiểm tra trước khi ký, nộp.</p></section>`;
  const rep = (r) => {
    const rows = r.rows
      .filter((x) => !x.hidden)
      .map((x) => (x.heading ? `<tr class="h"><td colspan="${2 + r.columns.length}">${esc(x.label)}</td></tr>` : `<tr class="${x.bold || x.total ? 'b' : ''}"><td>${esc(x.label)}</td><td class="c">${esc(x.code)}</td>${x.values.map((v) => `<td class="r">${v ? accMoney(v) : ''}</td>`).join('')}</tr>`))
      .join('');
    return page(r.title, [r.subtitle || '', `Kỳ: ${fs.period.label} (${accD(fs.period.from)} – ${accD(fs.period.to)}) · Mẫu ${r.id}${r.submit ? '' : ` — ${r.submitNote || 'không phải nộp'}`}`, 'Đơn vị tính: đồng'].filter(Boolean),
      `<table><thead><tr><th>Chỉ tiêu</th><th>Mã số</th>${r.columns.map((col) => `<th>${esc(col.label)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`);
  };
  const t = fs.trial;
  const cols = ['openDr', 'openCr', 'movDr', 'movCr', 'closeDr', 'closeCr'];
  const trial = page(t.template.title, [`Kỳ: ${fs.period.label} · Mẫu ${t.template.id}`, 'Đơn vị tính: đồng'],
    `<table><thead><tr><th>TK</th><th>Tên tài khoản</th><th>Dư Nợ đầu</th><th>Dư Có đầu</th><th>PS Nợ</th><th>PS Có</th><th>Dư Nợ cuối</th><th>Dư Có cuối</th></tr></thead><tbody>${t.rows
      .map((r) => `<tr class="${r.level === 1 ? 'b' : ''}"><td>${esc(r.account)}</td><td>${esc(r.name)}</td>${cols.map((k) => `<td class="r">${r[k] ? accMoney(r[k]) : ''}</td>`).join('')}</tr>`)
      .join('')}<tr class="b"><td></td><td>Tổng cộng</td>${cols.map((k) => `<td class="r">${accMoney(t.total[k])}</td>`).join('')}</tr></tbody></table>`);
  const notes = page(fs.notes.title, [`Năm tài chính ${fs.period.label}`], fs.notes.sections
    .map((s) => `<p class="b">${esc(s.title)}</p>${s.text ? `<p>${esc(s.text)}</p>` : ''}${s.table ? `<table><thead><tr>${s.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.table.rows.map((r) => `<tr>${r.map((v) => `<td class="${typeof v === 'number' ? 'r' : ''}">${typeof v === 'number' ? accMoney(v) : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}`)
    .join(''));
  return rep(fs.balance) + rep(fs.income) + rep(fs.cashflow) + trial + notes + `<p class="note">${esc(c.name)} — ${esc(fs.set.label)}</p>`;
}

async function viewAccReports(root, params, query) {
  const a = await accOpen(root, 'reports');
  if (!a) return;
  const C = DocVault;
  const { book, build, body } = a;
  const pv = query.p || accDefaultPeriod(book, 'y');
  const per = accPeriodOf(pv, book) || accPeriodOf(accDefaultPeriod(book, 'y'), book);
  const tab = ACC_REPORT_TABS.some(([k]) => k === query.r) ? query.r : 'balance';
  const fs = C.financialStatements(book, build.index, per);
  const log = await a.ctx.acc.readLog(a.sid).catch(() => []);
  const st = accReportStatus(book, per, log);
  const locked = book.company.lockedThrough && per.to <= book.company.lockedThrough;
  const r = fs[tab];
  body.innerHTML = `
    <div class="acc-toolbar"><div class="filters">${accPeriodSelect(book, pv)}<span class="badge ${st.final ? 'paid' : 'signed'} acc-status">${esc(st.text)}</span></div>
      <div class="actions"><button class="btn" type="button" data-act="xlsx">${icon('download')}Xuất Excel</button><button class="btn" type="button" data-act="pdf">In / Xuất PDF</button>
        <button class="btn primary acc-w" type="button" data-act="snap" ${locked ? '' : 'disabled title="Khoá sổ kỳ này trước (trang Khoá sổ)"'}>Lưu bản chốt lên Drive</button></div></div>
    ${fs.set.note ? `<div class="banner small">${esc(fs.set.note)}</div>` : ''}
    ${build.issues.filter((i) => i.level === 'error' && (!i.date || i.date <= per.to)).length ? `<div class="banner warn small">⚠ Sổ còn ${build.issues.filter((i) => i.level === 'error').length} lỗi chứng từ chưa được ghi sổ — số liệu có thể thiếu. Xem ở trang <a href="#/acc/close?p=${esc(pv)}">Khoá sổ</a>.</div>` : ''}
    <div class="tabs acc-rtabs">${ACC_REPORT_TABS.map(([k, l]) => `<button type="button" data-r="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>
    <div class="card acc-report-card"><div class="acc-rhead"><h2>${esc(tab === 'trial' ? fs.trial.template.title : tab === 'notes' ? fs.notes.title : r.title)}</h2>
      <div class="small muted">${tab === 'trial' ? `Mẫu ${esc(fs.trial.template.id)}` : tab === 'notes' ? `Mẫu ${esc(fs.notes.id)}` : `Mẫu ${esc(r.id)}${r.submit ? '' : ` · <b>${esc(r.submitNote || 'không phải nộp')}</b>`}`} · Kỳ ${esc(per.label)} (${accD(per.from)} – ${accD(per.to)}) · Đơn vị tính: đồng
      ${tab !== 'notes' ? ' · <b>bấm một dòng để xem bút toán tạo nên nó</b>' : ''}</div></div>
      <div data-el="report">${tab === 'trial' ? accTrialHtml(fs.trial) : tab === 'notes' ? accNotesHtml(fs.notes) : accReportHtml(r)}</div></div>`;
  const sel = $('[data-el=period]', body);
  sel.onchange = () => go(withQuery('#/acc/reports', { p: sel.value, r: tab }));
  $$('[data-r]', body).forEach((b) => (b.onclick = () => go(withQuery('#/acc/reports', { p: pv, r: b.dataset.r }))));
  const box = $('[data-el=report]', body);
  if (tab === 'trial') {
    $$('tr[data-acc]', box).forEach((tr) =>
      tr.addEventListener('click', () => {
        const acc = tr.dataset.acc;
        accEntriesModal(a, `Bút toán TK ${acc} — ${per.label}`, build.index.entriesFor([acc], per.from, per.to), [acc]);
      })
    );
  } else if (tab !== 'notes') {
    $$('tr[data-row]', box).forEach((tr) =>
      tr.addEventListener('click', () => {
        const row = r.rows[Number(tr.dataset.row)];
        if (!row.accounts.length && !row.cashFlow.length) return;
        const col = r.columns[0];
        const es = C.drillDown(build.index, row, col.from, col.to, r.kind);
        const what = row.cashFlow.length ? `mã dòng tiền ${row.cashFlow.join(', ')}` : `TK ${row.accounts.join(', ')}`;
        accEntriesModal(a, `[${row.code}] ${row.label} — ${col.label} (${what})`, es, row.accounts);
      })
    );
  }
  $('[data-act=xlsx]', body).onclick = () => accDownload(C.statementsWorkbook(fs, accExportMeta(a, st.text)), `BCTC_${per.label.replace(/\//g, '-')}.xlsx`);
  $('[data-act=pdf]', body).onclick = () => accPrint(`BCTC ${per.label}`, accStatementsPrintHtml(a, fs, st.text));
  $('[data-act=snap]', body).onclick = (e) => {
    const btn = e.target;
    busy(btn, async () => {
      const when = new Date().toLocaleString('vi-VN', { hour12: false });
      const status = `Đã chốt ngày ${when}${a.ctx.acc.user ? ` bởi ${a.ctx.acc.user}` : ''}`;
      btn.textContent = 'Đang lưu…';
      const bytes = C.statementsWorkbook(fs, accExportMeta(a, status));
      const file = await C.uploadReport(a.ctx.drive, a.ctx.rootId, Number(per.to.slice(0, 4)), `BCTC_${per.label.replace(/\//g, '-')}_${accToday()}.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      const values = [[book.company.name, `MST ${book.company.taxCode}`], [status], []];
      for (const rep of [fs.balance, fs.income, fs.cashflow]) values.push(...C.reportValues(rep), []);
      await a.ctx.acc.writeSnapshot(a.sid, accSheetTitle(per.label), values);
      await a.ctx.acc.log(a.sid, 'Chốt báo cáo', `${per.label} — ${file.name}`);
      toast(a.ctx.local ? `Đã lưu bản chốt: file Excel trong thư mục Ke_toan/<năm>/Bao_cao và tab ${accSheetTitle(per.label)} trong So_ke_toan.xlsx.` : 'Đã lưu bản chốt: file Excel trên Drive (Ke_toan/<năm>/Bao_cao) và tab ' + accSheetTitle(per.label) + ' trong Google Sheets.', 'ok');
      route();
    }).finally(() => {
      btn.textContent = 'Lưu bản chốt lên Drive';
    });
  };
}

// =====================================================================
// Khoá sổ cuối kỳ
// =====================================================================
async function viewAccClose(root, params, query) {
  const a = await accOpen(root, 'close');
  if (!a) return;
  const C = DocVault;
  const { book, build, body } = a;
  const c = book.company;
  const idx = build.index;
  // mặc định: quý tiếp theo sau ngày đã khoá
  let pv = query.p;
  if (!pv) {
    const next = c.lockedThrough ? C.addDays(c.lockedThrough, 1) : c.startDate || accToday();
    const q = C.quarterOfDate(next > accToday() ? accToday() : next);
    pv = `q:${q.year}:${q.quarter}`;
  }
  const per = accPeriodOf(pv, book);
  const inP = (d) => d >= per.from && d <= per.to;
  const invs = book.invoices.filter((i) => inP(i.date));
  const pending = invs.filter((i) => i.status === 'pending');
  const tagged = (tag) => build.entries.filter((e) => inP(e.date) && e.tags && e.tags.includes(tag));
  const sumOf = (es) => es.reduce((s, e) => s + e.lines.reduce((t, l) => t + l.debit, 0), 0);
  const errors = build.issues.filter((i) => i.level === 'error' && (!i.date || i.date <= per.to));
  const warns = build.issues.filter((i) => i.level === 'warning' && (!i.date || inP(i.date)));
  const fy = C.fiscalYearOf(per.to, c.fiscalStartMonth || 1);
  const yearEnd = per.to === fy.to;
  const quarterEnd = /^(03|06|09|12)$/.test(per.to.slice(4, 6)) && per.to === C.monthEnd(per.to);
  const inv = C.invariants(book, build, per.from < fy.from ? fy.from : per.from, per.to);
  const neg = [];
  for (const mo of C.monthsBetween(per.from, per.to)) {
    const end = C.monthEnd(mo);
    for (const acc of ['111', '112']) {
      const b = idx.balance([acc], end);
      if (b < 0) neg.push(`TK ${acc} âm ${accMoney(-b)} ₫ tại ${accD(end)}`);
    }
  }
  const odd = [
    ...C.partyBalances(idx, '131', per.to).filter((p) => p.balance < 0).map((p) => `Khách ${p.party || '(không ghi)'} trả thừa / trả trước ${accMoney(-p.balance)} ₫ (131 dư Có)`),
    ...C.partyBalances(idx, '331', per.to).filter((p) => p.balance > 0).map((p) => `Đã trả trước cho NCC ${p.party || '(không ghi)'} ${accMoney(p.balance)} ₫ (331 dư Nợ)`),
  ];
  let vat = null;
  if (quarterEnd) {
    try {
      const q = C.quarterOfDate(per.to);
      vat = C.vatReturn(book, q.year, q.quarter);
    } catch {}
  }
  const already = c.lockedThrough && per.to <= c.lockedThrough;
  const blocking = errors.length + pending.length + neg.length + inv.filter((x) => !x.ok).length;
  const step = (ok, title, detail) => `<li class="${ok === true ? 'done' : ok === false ? 'bad' : ''}"><b>${title}</b>${detail ? `<div class="small">${detail}</div>` : ''}</li>`;
  const auto = (tag, title) => {
    const es = tagged(tag);
    return step(true, title, es.length ? `${es.length} bút toán tự sinh, tổng ${accMoney(sumOf(es))} ₫ <a href="#" data-tag="${tag}">xem</a>` : 'không phát sinh trong kỳ');
  };
  body.innerHTML = `
    <div class="acc-toolbar"><div class="filters">${accPeriodSelect(book, pv)}</div>
      <div class="muted small">${c.lockedThrough ? `🔒 Đã khoá sổ tới <b>${accD(c.lockedThrough)}</b>` : 'Chưa khoá kỳ nào'}</div></div>
    <div class="acc-2col">
      <div class="card"><h2>Khoá sổ ${esc(per.label)} <span class="muted small">(${accD(per.from)} – ${accD(per.to)})</span></h2>
        <ol class="acc-steps">
          ${step(pending.length ? false : true, `Hoá đơn trong kỳ: ${invs.filter((i) => i.direction === 'in').length} đầu vào, ${invs.filter((i) => i.direction === 'out').length} đầu ra`,
            `${pending.length ? `<span class="ledger-out">${pending.length} hoá đơn chờ kế toán xử lý</span> · ` : ''}Đối chiếu số lượng với bảng kê tải từ hoadondientu.gdt.gov.vn (<a href="#/acc/in?p=${esc(pv)}">đầu vào</a> · <a href="#/acc/out?p=${esc(pv)}">đầu ra</a>).`)}
          ${auto('khau_hao', 'Trích khấu hao TSCĐ (Nợ 642x / Có 214)')}
          ${auto('phan_bo', 'Phân bổ chi phí trả trước (Nợ 642x / Có 242)')}
          ${c.trade || book.items.length ? auto('gia_von', 'Giá vốn hàng bán — bình quân cuối tháng (Nợ 632 / Có 156)') : ''}
          ${quarterEnd ? auto('khau_tru_gtgt', 'Kết chuyển thuế GTGT: khấu trừ 133 với 33311') + (vat ? `<li class="sub small">Tờ khai 01/GTGT ${vat.quarter}/${vat.year}: ${vat.c['40'] > 0 ? `phải nộp <b>${accMoney(vat.c['40'])} ₫</b>` : `còn được khấu trừ chuyển kỳ sau <b>${accMoney(vat.c['43'])} ₫</b>`} · hạn nộp ${accD(vat.deadline)}</li>` : '') : ''}
          ${yearEnd ? auto('thue_tndn', `Thuế TNDN năm ${fy.label} (Nợ 821 / Có 3334)`) + auto('ket_chuyen', 'Kết chuyển doanh thu, chi phí → 911 → lãi / lỗ 4212') : ''}
          ${step(!inv.some((x) => !x.ok) && !neg.length, 'Kiểm tra số liệu', `<ul class="acc-checks">${inv.map((x) => `<li class="${x.ok ? 'ledger-in' : 'ledger-out'}">${x.ok ? '✓' : '✕'} ${esc(x.name)} <span class="muted">— ${esc(x.detail)}</span></li>`).join('')}
            <li class="${neg.length ? 'ledger-out' : 'ledger-in'}">${neg.length ? `✕ Tiền âm: ${esc(neg.join('; '))}` : '✓ Tiền mặt, tiền gửi không âm ở cuối các tháng'}</li>
            ${odd.map((o) => `<li class="warn-t">⚠ ${esc(o)}</li>`).join('')}</ul>`)}
          ${errors.length ? step(false, `${errors.length} chứng từ lỗi chưa ghi sổ được`, `<ul class="acc-checks">${errors.map((i) => {
            const src = i.source ? accSourceOf(book, i.source) : null;
            return `<li class="ledger-out">✕ ${src ? `<a href="${esc(src.href)}">${esc(i.message)}</a>` : esc(i.message)}</li>`;
          }).join('')}</ul>`) : ''}
          ${warns.length ? step(null, `${warns.length} cảnh báo`, `<ul class="acc-checks">${warns.map((i) => `<li class="warn-t">⚠ ${esc(i.message)}</li>`).join('')}</ul>`) : ''}
        </ol>
        <p class="small muted">Các bút toán cuối kỳ do app tự sinh mỗi khi đọc sổ — không cần bấm “chạy”. Khoá kỳ thì app ghi toàn bộ bút toán ra tab <code>But_toan</code> trong Google Sheets và chặn sửa chứng từ có ngày trong kỳ (mở khoá phải ghi lý do vào nhật ký).</p>
        <div class="form-foot acc-w">${already
          ? `<span class="ledger-in">🔒 Kỳ này đã khoá.</span><a class="btn primary" href="#/acc/reports?p=${esc(pv)}">Lập báo cáo ${esc(per.label)} →</a>`
          : `<button class="btn primary" type="button" data-act="lock">${blocking ? '⚠ ' : ''}Khoá sổ tới ${accD(per.to)}</button>`}</div></div>
      <div>
        <div class="card acc-w"><h2>Mở khoá</h2>${c.lockedThrough
          ? `<form data-el="unlock"><p class="small muted">Mở khoá để sửa chứng từ của kỳ đã khoá. Lý do được ghi vào nhật ký sổ. Báo cáo đã chốt của kỳ được mở sẽ trở về “bản nháp” cho tới khi chốt lại.</p>
              <div class="row"><label class="f"><span>Mở khoá từ ngày</span><input type="date" name="from" required value="${accIso(C.monthStart(c.lockedThrough))}"></label><span></span></div>
              <label class="f"><span>Lý do (bắt buộc)</span><input type="text" name="reason" required maxlength="200" placeholder="vd. Nhận thêm hoá đơn đầu vào tháng 10"></label>
              <div class="form-foot"><button class="btn danger" type="submit">Mở khoá</button></div></form>`
          : '<p class="muted">Chưa khoá kỳ nào.</p>'}</div>
        <div class="card"><h2>Nhật ký khoá / mở khoá</h2>${(await a.ctx.acc.readLog(a.sid).catch(() => []))
          .filter((l) => /khoá|Chốt/.test(l.action))
          .slice(-15)
          .reverse()
          .map((l) => `<div class="small acc-log"><b>${esc(l.action)}</b> ${esc(l.detail)}<div class="muted">${esc(fmtDateTime(l.at))} · ${esc(l.user)}</div></div>`)
          .join('') || '<p class="muted small">Chưa có.</p>'}</div>
      </div>
    </div>`;
  const sel = $('[data-el=period]', body);
  sel.onchange = () => go(withQuery('#/acc/close', { p: sel.value }));
  $$('[data-tag]', body).forEach((el) =>
    el.addEventListener('click', (e) => {
      e.preventDefault();
      accEntriesModal(a, `Bút toán tự sinh — ${el.closest('li').querySelector('b').textContent}`, tagged(el.dataset.tag));
    })
  );
  const lock = $('[data-act=lock]', body);
  if (lock)
    lock.onclick = () => {
      if (blocking && !confirm(`Còn ${blocking} vấn đề chưa xử lý (xem danh sách). Vẫn khoá sổ tới ${accD(per.to)}?`)) return;
      if (!blocking && !confirm(`Khoá sổ tới hết ngày ${accD(per.to)}? Sau khi khoá, không sửa được chứng từ có ngày trong kỳ.`)) return;
      busy(lock, async () => {
        lock.textContent = 'Đang ghi bút toán vào Sheets…';
        await a.ctx.acc.writeJournal(a.sid, build.entries);
        await a.ctx.acc.setLock(a.sid, per.to, blocking ? `khoá khi còn ${blocking} vấn đề` : '');
        accDirty();
        toast(`Đã khoá sổ tới ${accD(per.to)}.`, 'ok');
        go(withQuery('#/acc/reports', { p: pv }));
      }).finally(() => {
        lock.textContent = `Khoá sổ tới ${accD(per.to)}`;
      });
    };
  const unlock = $('[data-el=unlock]', body);
  if (unlock)
    unlock.onsubmit = (e) => {
      e.preventDefault();
      busy($('button[type=submit]', unlock), async () => {
        const from = accYmd(unlock.from.value);
        const reason = unlock.reason.value.trim();
        if (!reason) return toast('Ghi lý do mở khoá.', 'error');
        if (from > c.lockedThrough) return toast('Ngày này chưa bị khoá.', 'error');
        const through = c.startDate && from <= c.startDate ? '' : C.prevDay(from);
        await a.ctx.acc.setLock(a.sid, through, reason);
        accDirty();
        toast(through ? `Đã mở khoá: sổ còn khoá tới ${accD(through)}.` : 'Đã mở khoá toàn bộ sổ.', 'ok');
        route();
      });
    };
}
