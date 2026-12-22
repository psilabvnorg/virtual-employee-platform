'use strict';
/* Kế toán — hoá đơn đầu vào / đầu ra (task3.md 2.3, K3) và thu chi khác.
   Nhập: ảnh / PDF hoá đơn rồi nhập số tiền (cách chính) · "Cách khác": XML hoá đơn điện tử (chính xác nhất),
   nhập tay có dòng hàng, dán bảng kê từ cổng hoá đơn.
   Mỗi hoá đơn: 1 dòng ở tab Hoa_don_vao / Hoa_don_ra (+ dòng hàng ở Hoa_don_dong), chứng từ lên Drive,
   bút toán do engine tự sinh khi đọc sổ. */

const ACC_IN_CATS = [
  ['expense', 'Chi phí'],
  ['goods', 'Hàng hoá để bán'],
  ['asset', 'Tài sản cố định'],
  ['prepaid', 'Trả trước / CCDC (phân bổ dần)'],
];
const ACC_OUT_CATS = [
  ['service', 'Cung cấp dịch vụ'],
  ['goods', 'Bán hàng hoá'],
  ['other', 'Doanh thu khác'],
  ['asset_disposal', 'Thanh lý tài sản'],
];
const ACC_RATES = [
  ['10', '10%'],
  ['8', '8%'],
  ['5', '5%'],
  ['0', '0%'],
  ['KCT', 'Không chịu thuế'],
  ['KKKNT', 'Không kê khai'],
];
const accCatLabel = (dir, cat) => ((dir === 'in' ? ACC_IN_CATS : ACC_OUT_CATS).find(([k]) => k === cat) || [, cat])[1];
const accRateNum = (r) => (/^\d+$/.test(r) ? Number(r) : 0);
const accVatOf = (net, rate) => Math.round((net * accRateNum(rate)) / 100);
/** Số tiền người dùng nhập đã gồm VAT → tiền thuế trong đó. */
const accVatIn = (gross, rate) => DocVault.vatIncluded(gross, rate);
const accPayOpts = (dir) => [
  ['', dir === 'in' ? 'Chưa trả — ghi công nợ 331' : 'Chưa thu — ghi công nợ 131'],
  ['1121', dir === 'in' ? 'Đã trả bằng chuyển khoản' : 'Đã thu bằng chuyển khoản'],
  ['1111', dir === 'in' ? 'Đã trả bằng tiền mặt' : 'Đã thu bằng tiền mặt'],
];

/** Gợi ý phân loại theo lần trước của cùng đối tác. */
function accSuggest(book, dir, partyTaxCode, partyName, hasLines) {
  const prev = book.invoices
    .filter((i) => i.direction === dir && ((partyTaxCode && i.partyTaxCode === partyTaxCode) || (!partyTaxCode && partyName && i.partyName === partyName)))
    .sort((x, y) => y.date.localeCompare(x.date))[0];
  if (prev) return { category: prev.category, expenseType: prev.expenseType, account: prev.account };
  const trade = book.company.trade;
  if (dir === 'in') return { category: trade && hasLines && !book.company.service ? 'goods' : 'expense', expenseType: 'khac' };
  return { category: trade && !book.company.service ? 'goods' : 'service' };
}

/** Bản nháp hoá đơn (trước khi ghi sổ) — thêm thông tin phân loại phụ và thanh toán. */
function accDraft(book, dir, base) {
  const s = accSuggest(book, dir, base.partyTaxCode, base.partyName, (base.lines || []).length > 0);
  return {
    id: DocVault.newId(dir === 'in' ? 'hdv_' : 'hdr_'),
    direction: dir,
    series: '',
    number: '',
    date: accToday(),
    partyTaxCode: '',
    partyName: '',
    net: 0,
    vat: 0,
    total: 0,
    rate: accDefaultVat(book.company),
    lines: [],
    deductible: dir === 'in',
    citNonDeductible: false,
    status: 'ok',
    ...s,
    ...base,
    pay: '',
    payDate: base.date || accToday(),
    assetGroup: 'thiet_bi_van_phong',
    assetYears: DocVault.DEPRECIATION_RANGES.thiet_bi_van_phong.suggest,
    prepaidMonths: 12,
    checked: true,
  };
}

/** Hoá đơn sạch để ghi sổ (bỏ các trường phụ của bản nháp). */
function accInvoiceOf(d) {
  const { pay, payDate, assetGroup, assetYears, prepaidMonths, checked, touched, xml, pdf, problem, dup, note2, fileName, docName, tag, ...inv } = d;
  return inv;
}

function accDraftProblems(book, d, drafts) {
  const C = DocVault;
  const inv = accInvoiceOf(d);
  const p = C.invoiceProblem(inv);
  // Hoá đơn nhập từ ảnh / PDF được phép thiếu ký hiệu, số, đối tác: chỉ cảnh báo (engine: invoiceWarnings).
  const out = { error: p, warnings: [] };
  const key = C.invoiceKey(inv, book.company.taxCode);
  if (book.invoices.some((x) => C.invoiceKey(x, book.company.taxCode) === key)) out.dup = 'Đã có trong sổ';
  else if (drafts && drafts.some((x) => x !== d && x.checked && C.invoiceKey(accInvoiceOf(x), book.company.taxCode) === key && drafts.indexOf(x) < drafts.indexOf(d))) out.dup = 'Trùng hoá đơn khác trong danh sách';
  out.warnings = C.invoiceWarnings({ ...book, invoices: book.invoices }, inv).filter((w) => !/đã có trong sổ/.test(w));
  if (!d.partyName && !d.partyTaxCode) out.warnings.push(`Chưa có tên / MST ${d.direction === 'in' ? 'người bán' : 'người mua'}.`);
  const limit = C.rulesFor(Number((d.date || '2026').slice(0, 4))).cashVatLimit;
  if (d.direction === 'in' && d.pay === '1111' && d.total >= limit && d.vat) out.warnings.push(`Trả tiền mặt hoá đơn từ ${accMoney(limit)} ₫: thuế GTGT không được khấu trừ.`);
  return out;
}

/** Hồ sơ hoá đơn trong kho tài liệu — cùng loại / tên file / thư mục với "Lưu tài liệu" (Hop_dong_va_hoa_don/<năm>/Q<n>). */
const accDocMeta = (inv, d = {}) => ({ category: 'hop_dong_va_hoa_don', docType: 'hoa_don', type: d.tag || '', name: d.docName || inv.partyName || inv.note || '', date: inv.date });
/**
 * Lưu chứng từ hoá đơn bằng đúng hàm của "Lưu tài liệu" (drive.uploadDoc: đặt tên, xếp thư mục, appProperties
 * để app Doc Vault tìm thấy). XML đi kèm lưu cùng thư mục, cùng tên. Trả về link hồ sơ.
 */
async function accStoreDoc(a, inv, d, blob, ext, cache) {
  const description = `Kế toán · ${inv.direction === 'in' ? 'Hoá đơn đầu vào' : 'Hoá đơn đầu ra'} ${DocVault.invoiceLabel(inv)}`;
  return accStoreFile(a, accDocMeta(inv, d), blob, ext, { description, props: { ketoan_hd: inv.id } }, cache);
}
/** Lưu một chứng từ vào kho tài liệu (cùng tên file / thư mục như "Lưu tài liệu"); trả về link hồ sơ. */
async function accStoreFile(a, meta, blob, ext, { description, props }, cache) {
  const C = DocVault;
  if (ext === 'pdf') return (await a.ctx.drive.uploadDoc({ rootId: a.ctx.rootId, meta, pdf: blob, description, extraAppProperties: props, cache })).webViewLink;
  const folderId = await a.ctx.drive.ensurePath(a.ctx.rootId, C.folderPath(meta), cache);
  const name = C.uniqueName(C.buildFileName(meta).replace(/\.pdf$/, '.xml'), await a.ctx.drive.namesIn(folderId));
  const f = await a.ctx.drive.uploadFile({ name, parentId: folderId, data: blob, mimeType: 'application/xml', appProperties: props, description });
  return f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`;
}

/** Ghi các bản nháp vào sổ: hồ sơ vào kho tài liệu, dòng hoá đơn, dòng hàng, TSCĐ / trả trước, thanh toán. */
async function accSaveDrafts(a, drafts, onProgress = () => {}) {
  const C = DocVault;
  const cache = new Map();
  const invRows = { in: [], out: [] };
  const lines = [];
  const assets = [];
  const prepaids = [];
  const payments = [];
  let n = 0;
  for (const d of drafts) {
    onProgress(`Đang tải chứng từ ${++n}/${drafts.length}…`);
    const inv = accInvoiceOf(d);
    if (d.xml) inv.xmlUrl = await accStoreDoc(a, inv, d, new Blob([d.xml], { type: 'application/xml' }), 'xml', cache);
    if (d.pdf) {
      let blob = d.pdf;
      if (!/pdf$/i.test(blob.type || '') && !/\.pdf$/i.test(blob.name || '')) blob = await C.imagesToPdf([{ blob: d.pdf, name: d.pdf.name }]);
      inv.pdfUrl = await accStoreDoc(a, inv, d, blob, 'pdf', cache);
    }
    invRows[inv.direction].push(C.invoiceRow(inv));
    inv.lines.forEach((l, i) => lines.push({ invoiceId: inv.id, stt: i + 1, ...l }));
    const cost = inv.net + (inv.deductible ? 0 : inv.vat);
    if (inv.status === 'ok' && inv.direction === 'in' && inv.category === 'asset' && !a.book.assets.some((x) => x.sourceInvoiceId === inv.id)) {
      assets.push({
        id: C.newId('ts_'),
        name: (inv.lines[0] && inv.lines[0].name) || inv.note || `TSCĐ mua của ${inv.partyName}`,
        group: d.assetGroup || 'khac',
        intangible: d.assetGroup === 'phan_mem',
        cost,
        inServiceDate: inv.date,
        months: Math.round((Number(d.assetYears) || 3) * 12),
        accumulatedOpening: 0,
        expenseAccount: '6422',
        acquisition: 'invoice',
        sourceInvoiceId: inv.id,
        status: 'active',
      });
    }
    if (inv.status === 'ok' && inv.direction === 'in' && inv.category === 'prepaid' && !a.book.prepaids.some((x) => x.sourceInvoiceId === inv.id)) {
      prepaids.push({
        id: C.newId('tt_'),
        name: (inv.lines[0] && inv.lines[0].name) || inv.note || `Trả trước — ${inv.partyName}`,
        amount: cost,
        startDate: inv.date,
        months: Number(d.prepaidMonths) || 12,
        expenseAccount: C.expenseAccountFor(inv.expenseType, a.book.company.expenseMap),
        sourceInvoiceId: inv.id,
        allocatedOpening: 0,
        citNonDeductible: !!inv.citNonDeductible,
      });
    }
    if (d.pay) payments.push({ id: C.newId('pt_'), date: d.payDate || inv.date, invoiceId: inv.id, amount: inv.total, cashAccount: d.pay });
  }
  onProgress('Đang ghi sổ…');
  const acc = a.ctx.acc;
  let dups = 0;
  if (invRows.in.length) dups += (await acc.append(a.sid, 'purchases', invRows.in)).duplicates;
  if (invRows.out.length) dups += (await acc.append(a.sid, 'sales', invRows.out)).duplicates;
  if (lines.length) await acc.append(a.sid, 'lines', lines);
  if (assets.length) await acc.append(a.sid, 'assets', assets);
  if (prepaids.length) await acc.append(a.sid, 'prepaids', prepaids);
  if (payments.length) await acc.append(a.sid, 'payments', payments);
  accDirty();
  return { saved: drafts.length - dups, assets: assets.length, prepaids: prepaids.length };
}

// ---------- trang danh sách ----------
async function viewAccInvoices(root, params, query) {
  const dir = params[0] === 'out' ? 'out' : 'in';
  const a = await accOpen(root, dir);
  if (!a) return;
  const C = DocVault;
  const { book, body } = a;
  const party = dir === 'in' ? 'Người bán' : 'Người mua';
  const all = book.invoices.filter((i) => i.direction === dir);
  const years = [...new Set(all.map((i) => i.date.slice(0, 4)))].sort().reverse();
  const f = { period: query.p || 'all', status: query.st || '', q: query.q || '' };
  body.innerHTML = `
    <div class="acc-toolbar">
      <div class="filters">
        <select data-f="period"><option value="all">Mọi kỳ</option>${years.map((y) => `<optgroup label="${y}">${accOpts([[`y:${y}`, `Năm ${y}`], ...[4, 3, 2, 1].map((q) => [`q:${y}:${q}`, `Quý ${q}/${y}`])], f.period)}</optgroup>`).join('')}</select>
        <select data-f="status">${accOpts([['', 'Mọi trạng thái'], ['unpaid', dir === 'in' ? 'Chưa trả hết' : 'Chưa thu hết'], ['paid', dir === 'in' ? 'Đã trả' : 'Đã thu'], ['pending', 'Chờ kế toán xử lý'], ['warn', 'Có cảnh báo']], f.status)}</select>
        <input type="search" data-f="q" placeholder="Tìm số HĐ, ${party.toLowerCase()}, MST…" value="${esc(f.q)}">
      </div>
      <div class="actions acc-w">
        <button class="btn primary" type="button" data-act="photo">＋ Thêm hoá đơn</button>
        <details class="acc-more"><summary class="btn">Cách khác ▾</summary><div class="acc-more-menu">
          <button type="button" data-act="xml">Kéo thả XML hoá đơn điện tử<span class="small muted">chính xác nhất: tự có ký hiệu, số, MST, dòng hàng</span></button>
          <button type="button" data-act="manual">Nhập tay đầy đủ<span class="small muted">có dòng hàng (nhập / xuất kho)</span></button>
          <button type="button" data-act="paste">Dán bảng kê<span class="small muted">từ hoadondientu.gdt.gov.vn</span></button>
        </div></details>
      </div>
    </div>
    <div class="card"><div class="table-wrap" data-el="list"></div></div>`;

  const list = $('[data-el=list]', body);
  const render = () => {
    const per = f.period === 'all' ? null : accPeriodOf(f.period, book);
    const q = C.slugify(f.q, 100);
    const rows = all
      .filter((i) => !per || (i.date >= per.from && i.date <= per.to))
      .filter((i) => !q || i.id === f.q || C.slugify(`${i.series} ${i.number} ${i.partyName} ${i.partyTaxCode} ${i.note || ''}`, 400).includes(q))
      .map((i) => ({ i, left: i.status === 'pending' ? 0 : C.invoiceOutstanding(book, i), warn: C.invoiceWarnings(book, i) }))
      .filter((r) => !f.status || (f.status === 'pending' ? r.i.status === 'pending' : f.status === 'unpaid' ? r.left > 0 : f.status === 'paid' ? r.i.status === 'ok' && r.left <= 0 : r.warn.length > 0))
      .sort((x, y) => y.i.date.localeCompare(x.i.date) || y.i.number.localeCompare(x.i.number));
    if (!rows.length) {
      list.innerHTML = all.length
        ? '<p class="muted">Không có hoá đơn nào khớp bộ lọc.</p>'
        : `<div class="empty"><h2>Chưa có hoá đơn ${dir === 'in' ? 'đầu vào' : 'đầu ra'}</h2><p class="muted">Bấm “＋ Thêm hoá đơn (ảnh / PDF)”: chụp hoặc chọn file hoá đơn, nhập tiền hàng và thuế suất — app tự định khoản. Có file XML hoá đơn điện tử thì dùng “Cách khác”.</p></div>`;
      return;
    }
    const sum = (k) => rows.reduce((s, r) => s + (r.i.status === 'ok' ? r.i[k] : 0), 0);
    list.innerHTML = `<table class="t acc-t"><thead><tr><th>Ngày</th><th>Ký hiệu – Số</th><th>${party}</th><th>Phân loại</th><th class="right">Tiền hàng</th><th class="right">Thuế</th><th class="right">Tổng</th>
      <th class="right">${dir === 'in' ? 'Còn phải trả' : 'Còn phải thu'}</th><th>Chứng từ</th><th></th></tr></thead><tbody>${rows
      .map(({ i, left, warn }) => {
        const locked = !!accLockedMsg(book, i.date);
        return `<tr data-id="${esc(i.id)}" class="${f.q === i.id ? 'acc-hl' : ''}">
          <td class="nowrap">${accD(i.date)}${locked ? ' 🔒' : ''}</td>
          <td class="nowrap"><b>${esc(C.invoiceLabel(i))}</b>${i.status === 'pending' ? '<div><span class="badge signed">chờ xử lý</span></div>' : ''}</td>
          <td>${esc(i.partyName)}<div class="small muted">${esc(i.partyTaxCode)}</div></td>
          <td class="small">${esc(accCatLabel(dir, i.category))}${i.category === 'expense' && i.expenseType ? `<div class="muted">${esc((C.EXPENSE_CATEGORIES.find((x) => x.id === i.expenseType) || {}).label || i.expenseType)}</div>` : ''}
            ${dir === 'in' && !i.deductible && i.vat ? '<div class="warn-t">không khấu trừ GTGT</div>' : ''}${i.citNonDeductible ? '<div class="warn-t">không được trừ TNDN</div>' : ''}</td>
          <td class="right nowrap">${accMoney(i.net)}</td><td class="right nowrap">${accMoney(i.vat)}<div class="small muted">${esc(i.rate === 'multi' ? 'nhiều TS' : (ACC_RATES.find(([k]) => k === i.rate) || [, i.rate])[1])}</div></td>
          <td class="right nowrap"><b>${accMoney(i.total)}</b></td>
          <td class="right nowrap">${i.status === 'pending' ? '—' : left > 0 ? `<span class="ledger-out"><b>${accMoney(left)}</b></span>` : '<span class="ledger-in">✓</span>'}</td>
          <td class="nowrap small">${i.pdfUrl ? `<a href="${esc(i.pdfUrl)}" target="_blank" rel="noopener">PDF</a> ` : ''}${i.xmlUrl ? `<a href="${esc(i.xmlUrl)}" target="_blank" rel="noopener">XML</a>` : ''}</td>
          <td class="nowrap acc-rowact">${warn.length ? `<span class="acc-warn" title="${esc(warn.join('\n'))}">⚠</span>` : ''}
            <button class="btn sm" type="button" data-act="entry">Bút toán</button>
            ${i.status === 'ok' && left > 0 ? `<button class="btn sm acc-w" type="button" data-act="pay">${dir === 'in' ? 'Trả tiền' : 'Thu tiền'}</button>` : ''}
            ${i.status === 'ok' && left <= 0 && book.payments.some((p) => p.invoiceId === i.id) ? '<button class="btn sm acc-w" type="button" data-act="pay">Thanh toán</button>' : ''}
            <button class="btn sm acc-w" type="button" data-act="edit">${i.status === 'pending' ? 'Xử lý' : 'Sửa'}</button>
            <button class="btn sm ghost danger acc-w" type="button" data-act="del" title="Xoá">✕</button></td></tr>`;
      })
      .join('')}</tbody><tfoot><tr><td colspan="4"><b>${rows.length} hoá đơn</b></td><td class="right nowrap"><b>${accMoney(sum('net'))}</b></td><td class="right nowrap"><b>${accMoney(sum('vat'))}</b></td>
      <td class="right nowrap"><b>${accMoney(sum('total'))}</b></td><td class="right nowrap"><b>${accMoney(rows.reduce((s, r) => s + Math.max(0, r.left), 0))}</b></td><td colspan="2"></td></tr></tfoot></table>`;
    $$('tr[data-id]', list).forEach((tr) => {
      const inv = all.find((x) => x.id === tr.dataset.id);
      const act = (k, fn) => {
        const b = $(`[data-act=${k}]`, tr);
        if (b) b.onclick = fn;
      };
      act('entry', () => {
        const es = a.build.entries.filter((e) => e.source.id === inv.id || book.payments.some((p) => p.invoiceId === inv.id && e.source.id === p.id));
        accEntriesModal(a, `Bút toán của HĐ ${C.invoiceLabel(inv)}`, es);
      });
      act('pay', () => accPaymentModal(a, inv));
      act('edit', () => {
        const m = accLockedMsg(book, inv.date);
        if (m) return toast(m, 'error');
        accInvoiceForm(a, dir, inv);
      });
      act('del', (e) => {
        const m = accLockedMsg(book, inv.date);
        if (m) return toast(m, 'error');
        const linked = book.assets.filter((x) => x.sourceInvoiceId === inv.id).length + book.prepaids.filter((x) => x.sourceInvoiceId === inv.id).length;
        if (!confirm(`Xoá hoá đơn ${C.invoiceLabel(inv)} — ${inv.partyName}?\nCác lần thanh toán${linked ? ', TSCĐ / chi phí trả trước tạo từ hoá đơn' : ''} cũng bị xoá. File chứng từ trên Drive được giữ lại.`)) return;
        busy(e.target, async () => {
          const acc = a.ctx.acc;
          await acc.remove(a.sid, dir === 'in' ? 'purchases' : 'sales', (v) => v.id === inv.id);
          await acc.remove(a.sid, 'lines', (v) => v.invoiceId === inv.id);
          await acc.remove(a.sid, 'payments', (v) => v.invoiceId === inv.id);
          if (linked) {
            await acc.remove(a.sid, 'assets', (v) => v.sourceInvoiceId === inv.id);
            await acc.remove(a.sid, 'prepaids', (v) => v.sourceInvoiceId === inv.id);
          }
          await acc.log(a.sid, 'Xoá hoá đơn', `${C.invoiceLabel(inv)} — ${inv.partyName} — ${accMoney(inv.total)}`);
          accDirty();
          toast('Đã xoá hoá đơn.', 'ok');
          route();
        });
      });
    });
  };
  const sync = () => {
    f.period = $('[data-f=period]', body).value;
    f.status = $('[data-f=status]', body).value;
    f.q = $('[data-f=q]', body).value.trim();
    render();
  };
  $$('[data-f]', body).forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', sync));
  render();
  const more = $('.acc-more', body);
  const pick = (fn) => () => {
    more.open = false;
    fn();
  };
  const gate = (fn) => () => accDemoGate(a).then((ok) => ok && fn());
  $('[data-act=photo]', body).onclick = gate(() => accPhotoInvoiceModal(a, dir));
  $('[data-act=xml]', body).onclick = pick(gate(() => accXmlModal(a, dir)));
  $('[data-act=manual]', body).onclick = pick(gate(() => accInvoiceForm(a, dir, null)));
  $('[data-act=paste]', body).onclick = pick(gate(() => accPasteModal(a, dir)));
  if (a.canEdit && query.add === 'photo') gate(() => accPhotoInvoiceModal(a, dir))();
  if (a.canEdit && query.add === 'xml') gate(() => accXmlModal(a, dir))();
}

// ---------- thêm hoá đơn: 1 màn hình — ảnh / PDF + số tiền ----------
/**
 * Thêm một hoá đơn = 3 việc, một nút:
 *   ① lưu hồ sơ: ghép ảnh → 1 PDF, lưu vào kho tài liệu bằng đúng code của "Lưu tài liệu"
 *     (docPagesPicker + docTagPicker + drive.uploadDoc → Hop_dong_va_hoa_don/<năm>/Q<n>/…-hoa_don.pdf)
 *   ② ghi sổ: dòng hoá đơn (+ thanh toán) vào sổ kế toán; tab Nhat_ky_giao_dich (mọi giao dịch + link hồ sơ) tự cập nhật
 *   ③ hạch toán: engine tự định khoản → bảng cân đối kế toán, kết quả kinh doanh, tờ khai thuế.
 */
/** Khối chọn trang chứng từ (docPagesPicker của "Lưu tài liệu") + xem trước trang 1. Trả về picker (+ dispose). */
function accPagesView(pagesEl, viewEl, onAdd = () => {}, { multiPdf = false } = {}) {
  let viewUrl = '';
  const free = () => {
    if (viewUrl) URL.revokeObjectURL(viewUrl);
    viewUrl = '';
  };
  const pk = docPagesPicker(pagesEl, {
    multiPdf,
    onChange: (reason) => {
      free();
      viewEl.classList.toggle('hidden', !pk.hasContent());
      const shown = pk.picked || pk.pdfs[pk.pdfs.length - 1]; // nhiều PDF: xem file chọn sau cùng
      if (shown) {
        viewUrl = URL.createObjectURL(shown);
        viewEl.innerHTML = `<iframe title="Chứng từ" src="${viewUrl}"></iframe>`;
      } else if (pk.items.length) {
        const it = pk.items[0];
        viewEl.innerHTML = `<img alt="Trang 1" src="${it.url}" style="rotate:${it.rotate}deg">`;
      } else viewEl.innerHTML = '';
      if (reason === 'add') onAdd();
      pk.onPages?.();
    },
  });
  pk.dispose = free;
  return pk;
}

function accPhotoInvoiceModal(a, dir) {
  const C = DocVault;
  const book = a.book;
  const party = dir === 'in' ? 'người bán' : 'người mua';
  const base = accDraft(book, dir, {});
  const cats = dir === 'in' ? ACC_IN_CATS : ACC_OUT_CATS;
  const known = [...new Map(book.invoices.filter((i) => i.direction === dir && i.partyName).map((i) => [i.partyName, i.partyTaxCode])).entries()];
  const m = modal(
    `Thêm hoá đơn ${dir === 'in' ? 'đầu vào' : 'đầu ra'}`,
    `<div class="acc-photo"><div class="acc-photo-grid">
      <section>
        <div data-el="pages"></div>
        <div data-el="ocr"></div>
        <div class="acc-photo-view hidden" data-el="view"></div>
      </section>
      <form data-el="inv">
        <div class="row">
          <label class="f"><span>Ngày hoá đơn *</span><input type="date" name="date" required value="${accIso(base.date)}"></label>
          <label class="f"><span>Phân loại *</span><select name="category">${accOpts(cats, base.category)}</select></label>
        </div>
        <div data-el="rates"></div>
        <button class="btn sm" type="button" data-act="add-rate">＋ Thêm thuế suất</button>
        <p class="acc-total">Tổng thanh toán: <b data-el="total">0</b> ₫</p>
        <div class="row">
          <label class="f"><span>Thanh toán *</span><select name="pay">${accOpts(accPayOpts(dir), '')}</select></label>
          <label class="f" data-el="paydate"><span>Ngày thanh toán</span><input type="date" name="payDate" value="${accIso(base.date)}"></label>
        </div>
        <div class="acc-store">
          <div class="small"><b>Lưu hồ sơ</b> <span class="muted">— như “Lưu tài liệu”</span></div>
          <label class="f"><span>Tên gợi nhớ</span><input type="text" name="docName" maxlength="80" placeholder="mặc định: tên ${party}"></label>
          <div class="small muted" style="margin-bottom:6px">Tag</div>
          <div data-el="tags"></div>
          <div class="dv-preview"><div class="small muted">Tên file · thư mục</div><code data-el="fname"></code></div>
        </div>
        <details class="small" data-el="more"><summary>Đối tác, số hoá đơn, loại chi phí <span class="muted">(không bắt buộc)</span></summary>
          <div class="row">
            <label class="f"><span>Tên ${party}</span><input type="text" name="partyName" list="acc-photo-names" autocomplete="off"></label>
            <label class="f"><span>MST ${party}</span><input type="text" name="partyTaxCode" autocomplete="off"></label>
          </div>
          <datalist id="acc-photo-names">${known.map(([n, t]) => `<option value="${esc(n)}">${esc(t || '')}</option>`).join('')}</datalist>
          <div class="row">
            <label class="f"><span>Ký hiệu</span><input type="text" name="series" placeholder="1C26TAA"></label>
            <label class="f"><span>Số hoá đơn</span><input type="text" name="number"></label>
          </div>
          <label class="f" data-show="expense"><span>Loại chi phí</span><select name="expenseType">${accOpts(C.EXPENSE_CATEGORIES.map((x) => [x.id, `${x.label} (${x.account})`]), base.expenseType || 'khac')}</select></label>
          <label class="f"><span>Ghi chú / diễn giải</span><input type="text" name="note" maxlength="200"></label>
        </details>
        <div data-el="warn"></div>
        <ol class="acc-steps small muted"><li>Lưu hồ sơ PDF vào kho tài liệu</li><li>Ghi sổ + Nhật ký giao dịch (kèm link hồ sơ)</li><li>Hạch toán lên bảng cân đối, kết quả kinh doanh, tờ khai thuế</li></ol>
        <div class="form-foot acc-photo-foot">
          <button class="btn" type="button" data-act="later" title="Lưu hồ sơ, đánh dấu “chờ xử lý” — chưa vào bút toán">Lưu ảnh, nhập số tiền sau</button>
          <button class="btn primary" type="submit">Lưu &amp; ghi sổ</button>
        </div>
      </form>
    </div></div>`,
    { wide: true }
  );
  const el = (n) => $(`[data-el=${n}]`, m.el);
  const form = el('inv');

  // ---------- trang hoá đơn (khối dùng chung với Lưu tài liệu) + xem trước trang 1 ----------
  const pk = accPagesView(el('pages'), el('view'), () => {
    const first = $('input[data-r=gross]', form);
    if (first && !first.value) first.focus();
  });

  // ---------- lưu hồ sơ: tên gợi nhớ + tag (khối dùng chung) → xem trước tên file / thư mục ----------
  const docMeta = () => accDocMeta({ date: accYmd(form.date.value) || accToday(), partyName: form.partyName.value.trim(), note: form.note.value.trim() }, { docName: form.docName.value.trim(), tag: tags.value });
  const renderName = () => {
    try {
      const meta = docMeta();
      el('fname').textContent = `${C.folderPath(meta).join(' / ')} / ${C.buildFileName(meta)}`;
    } catch {
      el('fname').textContent = '—';
    }
  };
  const tags = docTagPicker(el('tags'), { category: 'hop_dong_va_hoa_don', connected: !a.ctx.local, onChange: renderName });
  for (const n of ['date', 'docName', 'partyName', 'note']) form[n].addEventListener('input', renderName);

  // ---------- số tiền: 1 dòng mặc định, "＋ Thêm thuế suất" cho hoá đơn nhiều thuế suất ----------
  const ratesBox = el('rates');
  const addRate = (rate = '10') => {
    const row = document.createElement('div');
    row.className = 'row3 acc-rate-row';
    row.innerHTML = `<label class="f"><span>Số tiền (đã gồm VAT) *</span>${accMoneyInput('', 0, 'data-r="gross"')}</label>
      <label class="f"><span>Thuế suất *</span><select data-r="rate">${accOpts(ACC_RATES, rate)}</select></label>
      <label class="f"><span>Tiền thuế</span>${accMoneyInput('', 0, 'data-r="vat"')}</label>
      ${ratesBox.children.length ? '<button class="btn sm ghost" type="button" data-r="del" title="Bỏ dòng thuế suất này">✕</button>' : ''}`;
    ratesBox.appendChild(row);
    accBindMoney(row);
    // Tiền thuế tự tách từ số tiền đã gồm VAT; sửa tay được (lệch làm tròn) — đổi số tiền / thuế suất thì tính lại.
    const gross = $('[data-r=gross]', row);
    const vat = $('[data-r=vat]', row);
    const sel = $('[data-r=rate]', row);
    const auto = () => {
      vat.value = C.formatVnd(accVatIn(accNum(gross.value), sel.value)) || '0';
      recalc();
    };
    gross.addEventListener('input', auto);
    sel.addEventListener('change', auto);
    vat.addEventListener('input', recalc);
    const del = $('[data-r=del]', row);
    if (del) del.onclick = () => { row.remove(); recalc(); };
    return row;
  };
  const readRates = () =>
    $$('.acc-rate-row', ratesBox).map((row) => {
      const vat = accNum($('[data-r=vat]', row).value);
      return { net: accNum($('[data-r=gross]', row).value) - vat, rate: $('[data-r=rate]', row).value, vat };
    });
  function recalc() {
    el('total').textContent = accMoney(readRates().reduce((s, r) => s + r.net + r.vat, 0));
  }
  addRate(base.rate || accDefaultVat(book.company));
  $('[data-act=add-rate]', m.el).onclick = () => addRate(readRates().some((r) => r.rate === '10') ? '8' : '10');
  el('rates').insertAdjacentHTML('beforebegin', `<p class="small muted">Thuế suất mặc định ${accDefaultVat(book.company)}% — đổi ở Thiết lập.</p>`);

  const showSub = () => $$('[data-show]', form).forEach((x) => x.classList.toggle('hidden', x.dataset.show !== form.category.value));
  form.category.addEventListener('change', showSub);
  showSub();
  const showPayDate = () => el('paydate').classList.toggle('hidden', !form.pay.value);
  form.pay.addEventListener('change', showPayDate);
  showPayDate();
  form.date.addEventListener('change', () => {
    if (!form.pay.value) form.payDate.value = form.date.value;
    renderName();
  });
  // Gợi ý từ các hoá đơn trước: chọn tên → điền MST, gợi ý phân loại như lần trước.
  form.partyName.addEventListener('change', () => {
    const hit = known.find(([n]) => n === form.partyName.value.trim());
    if (hit && hit[1] && !form.partyTaxCode.value) form.partyTaxCode.value = hit[1];
    const s = accSuggest(book, dir, form.partyTaxCode.value.trim(), form.partyName.value.trim(), false);
    form.category.value = s.category;
    if (s.expenseType) form.expenseType.value = s.expenseType;
    showSub();
  });
  renderName();

  // ---------- lưu ----------
  const draftOf = (status) => {
    const rs = readRates().filter((r) => r.net || r.vat);
    const net = rs.reduce((s, r) => s + r.net, 0);
    const vat = rs.reduce((s, r) => s + r.vat, 0);
    const rates = [...new Set(rs.map((r) => r.rate))];
    const cat = form.category.value;
    const d = accDraft(book, dir, {
      series: form.series.value.trim(),
      number: form.number.value.trim(),
      date: accYmd(form.date.value) || accToday(),
      partyName: form.partyName.value.trim(),
      partyTaxCode: form.partyTaxCode.value.trim(),
      category: cat,
      expenseType: cat === 'expense' ? form.expenseType.value : undefined,
      net,
      vat,
      total: net + vat,
      rate: rates.length > 1 ? 'multi' : rates[0] || '10',
      // Nhiều thuế suất: mỗi thuế suất 1 dòng tổng (SL 0 → không vào kho) để tách đúng trên tờ khai GTGT.
      lines: rates.length > 1 ? rs.map((r) => ({ name: `Tiền hàng thuế suất ${(ACC_RATES.find(([k]) => k === r.rate) || [, r.rate])[1]}`, unit: '', qty: 0, price: 0, net: r.net, rate: r.rate, vat: r.vat })) : [],
      note: form.note.value.trim() || undefined,
      status,
    });
    d.pay = status === 'ok' ? form.pay.value : '';
    d.payDate = accYmd(form.payDate.value) || d.date;
    d.docName = form.docName.value.trim();
    d.tag = tags.value;
    return d;
  };
  const save = (button, status) =>
    busy(button, async () => {
      const label = button.textContent;
      try {
        if (!pk.hasContent()) return toast('Chọn hoặc dán ảnh / PDF hoá đơn trước.', 'error');
        const d = draftOf(status);
        const lockMsg = accLockedMsg(book, d.date);
        if (lockMsg) return toast(lockMsg, 'error');
        if (status === 'ok') {
          if (!d.net && !d.vat) return toast('Nhập số tiền (đã gồm VAT) để ghi sổ — hoặc bấm “Lưu ảnh, nhập số tiền sau”.', 'error');
          if (d.net < 0) return toast('Tiền thuế lớn hơn số tiền — kiểm tra lại.', 'error');
          const p = accDraftProblems(book, d);
          if (p.error) return toast(`Chưa ghi sổ được: ${p.error}.`, 'error');
          const warn = el('warn');
          if (p.warnings.length && !warn.dataset.shown) {
            warn.dataset.shown = '1';
            warn.innerHTML = `<div class="banner warn small">${p.warnings.map((w) => `⚠ ${esc(w)}`).join('<br>')}<br>Bấm “Lưu &amp; ghi sổ” lần nữa để vẫn ghi.</div>`;
            return;
          }
        }
        button.textContent = 'Đang ghép PDF…';
        const { blob } = await pk.toPdf({ onProgress: (i, n) => (button.textContent = `Đang ghép trang ${i}/${n}…`) });
        d.pdf = new File([blob], 'hoa_don.pdf', { type: 'application/pdf' });
        await accSaveDrafts(a, [d], (t) => (button.textContent = t));
        toast(status === 'ok' ? `Đã lưu hồ sơ và ghi hoá đơn ${C.invoiceLabel(d)} — ${accMoney(d.total)} ₫ vào sổ.` : 'Đã lưu hồ sơ hoá đơn — “chờ xử lý”, nhập số tiền sau.', 'ok');
        pk.dispose();
        m.close();
        route();
      } finally {
        button.textContent = label;
      }
    });
  let tagTouched = false;
  el('tags').addEventListener('click', (e) => e.isTrusted && e.target.closest('button') && (tagTouched = true));
  accOcrPanel(el('ocr'), {
    a,
    form,
    pk,
    auto: true,
    flow: () => (dir === 'in' ? 'Chi' : 'Thu'),
    apply: (f, set) => {
      set(form.date, f.date && accIso(f.date));
      set(form.partyName, f.party);
      set(form.partyTaxCode, f.partyTaxCode);
      set(form.series, f.invoiceSeries);
      set(form.number, f.invoiceNumber);
      set(form.note, f.memo);
      const rows = $$('.acc-rate-row', ratesBox);
      if (rows.length === 1) {
        set($('[data-r=rate]', rows[0]), f.vatRate);
        if (set($('[data-r=gross]', rows[0]), f.amount && C.formatVnd(f.amount))) set($('[data-r=vat]', rows[0]), f.vatAmount && C.formatVnd(f.vatAmount));
      }
      if (f.tag && !tagTouched) tags.set(f.tag);
      if (f.party || f.number) el('more').open = true;
    },
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    save($('button[type=submit]', form), 'ok');
  };
  $('[data-act=later]', m.el).onclick = (e) => save(e.currentTarget, 'pending');
}

// ---------- nhập XML ----------
function accXmlModal(a, dir) {
  const C = DocVault;
  const m = modal(
    `Nhập hoá đơn ${dir === 'in' ? 'đầu vào' : 'đầu ra'} từ file XML`,
    `<label class="dropzone acc-drop" data-el="drop"><input type="file" accept=".xml,text/xml,application/xml" multiple hidden>
      <b>Kéo thả file XML hoá đơn điện tử vào đây, hoặc bấm để chọn</b>
      <span class="muted small">Chọn nhiều file cùng lúc được. App đọc ký hiệu, số, ngày, MST, từng dòng hàng, thuế suất, tổng tiền (theo TT 78). File XML được lưu lên Drive cạnh sổ.</span></label>
    <div data-el="review"></div>`,
    { wide: true }
  );
  const drop = $('[data-el=drop]', m.el);
  const input = $('input', drop);
  const drafts = [];
  const handle = async (files) => {
    const errs = [];
    for (const file of files) {
      try {
        const text = await file.text();
        const p = C.parseEInvoiceXml(text);
        const own = (a.book.company.taxCode || '').replace(/\D/g, '');
        let d = dir;
        if (own && p.sellerTaxCode.replace(/\D/g, '') === own) d = 'out';
        else if (own && p.buyerTaxCode.replace(/\D/g, '') === own) d = 'in';
        const base = {
          series: p.series,
          number: p.number,
          date: p.date,
          partyTaxCode: d === 'in' ? p.sellerTaxCode : p.buyerTaxCode,
          partyName: d === 'in' ? p.sellerName : p.buyerName,
          ownTaxCode: (d === 'in' ? p.buyerTaxCode : p.sellerTaxCode) || undefined,
          net: p.net,
          vat: p.vat,
          total: p.total,
          rate: p.rate,
          lines: p.lines,
        };
        const draft = accDraft(a.book, d, base);
        draft.xml = text;
        draft.fileName = file.name;
        draft.note2 = [...p.warnings, d !== dir ? `MST công ty là ${d === 'in' ? 'người mua' : 'người bán'} → đây là hoá đơn ${d === 'in' ? 'ĐẦU VÀO' : 'ĐẦU RA'}.` : '', p.currency && p.currency !== 'VND' ? `Ngoại tệ ${p.currency}, quy đổi theo tỉ giá ${p.exchangeRate}.` : ''].filter(Boolean);
        drafts.push(draft);
      } catch (err) {
        errs.push(`${file.name}: ${err.message}`);
      }
    }
    if (errs.length) toast(`Không đọc được ${errs.length} file: ${errs.join(' · ')}`, 'error');
    accReviewTable(a, $('[data-el=review]', m.el), drafts, () => {
      m.close();
      route();
    });
  };
  input.onchange = () => handle([...input.files]);
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    handle([...e.dataTransfer.files].filter((f) => /xml$/i.test(f.name) || /xml/.test(f.type)));
  });
}

// ---------- dán bảng kê ----------
function accPasteModal(a, dir) {
  const C = DocVault;
  const m = modal(
    'Dán bảng kê hoá đơn',
    `<p class="small muted">Tải bảng kê ${dir === 'in' ? 'hoá đơn mua vào' : 'hoá đơn bán ra'} từ <b>hoadondientu.gdt.gov.vn</b>, mở bằng Excel, chọn cả bảng (gồm dòng tiêu đề), Ctrl+C rồi dán vào đây.
     Bảng kê không có dòng hàng — với hoá đơn hàng hoá nên nhập bằng XML.</p>
     <textarea rows="8" data-el="paste" style="width:100%;font-family:monospace"></textarea>
     <div class="form-foot"><button class="btn primary" type="button" data-act="read">Đọc bảng kê</button></div><div data-el="review"></div>`,
    { wide: true }
  );
  $('[data-act=read]', m.el).onclick = () => {
    const r = C.parseInvoiceListing($('[data-el=paste]', m.el).value, dir);
    if (!r.rows.length) return toast(r.warnings[0] || 'Không đọc được dòng nào.', 'error');
    if (r.warnings.length) toast(r.warnings.join(' · '), 'error');
    const drafts = r.rows.map((x) => {
      const ratio = x.net ? x.vat / x.net : 0;
      const rate = !x.vat ? 'KCT' : ['10', '8', '5'].reduce((best, k) => (Math.abs(ratio - Number(k) / 100) < Math.abs(ratio - Number(best) / 100) ? k : best), '10');
      return accDraft(a.book, dir, { ...x, rate });
    });
    accReviewTable(a, $('[data-el=review]', m.el), drafts, () => {
      m.close();
      route();
    });
  };
}

// ---------- bảng xem lại trước khi lưu ----------
function accReviewTable(a, box, drafts, done) {
  const C = DocVault;
  const book = a.book;
  if (!drafts.length) {
    box.innerHTML = '';
    return;
  }
  const groups = Object.entries(C.DEPRECIATION_RANGES).map(([k, r]) => [k, `${r.label} (${r.min}–${r.max} năm)`]);
  const draw = () => {
    for (const d of drafts) {
      const p = accDraftProblems(book, d, drafts);
      d.problem = p;
      if ((p.error || p.dup) && d.checked === true && !d.touched) d.checked = false;
    }
    const ok = drafts.filter((d) => d.checked && !d.problem.error && !d.problem.dup);
    box.innerHTML = `<div class="bulk-scroll" style="margin-top:14px"><table class="bulk-table acc-review"><thead><tr><th></th><th>Hoá đơn</th><th>Đối tác</th><th class="right">Tổng</th><th>Thuế suất</th><th>Phân loại</th><th>Khấu trừ GTGT</th><th>Thanh toán</th><th>Ghi chú</th></tr></thead><tbody>${drafts
      .map((d, i) => {
        const cats = d.direction === 'in' ? ACC_IN_CATS : ACC_OUT_CATS;
        let sub = '';
        if (d.direction === 'in' && d.category === 'expense') sub = `<select data-k="expenseType">${accOpts(C.EXPENSE_CATEGORIES.map((x) => [x.id, `${x.label} (${x.account})`]), d.expenseType)}</select>`;
        if (d.category === 'asset' && d.direction === 'in') sub = `<select data-k="assetGroup">${accOpts(groups, d.assetGroup)}</select><label class="small">Số năm KH <input type="number" min="1" max="50" step="0.5" data-k="assetYears" value="${d.assetYears}" style="width:70px"></label>`;
        if (d.category === 'prepaid') sub = `<label class="small">Phân bổ <input type="number" min="1" max="36" data-k="prepaidMonths" value="${d.prepaidMonths}" style="width:64px"> tháng</label>`;
        if (d.category === 'goods') sub = `<span class="small muted">${d.lines.length ? `${d.lines.length} dòng hàng → kho` : '⚠ không có dòng hàng (kho không nhận)'}</span>`;
        const notes = [...(d.note2 || []), ...(d.problem.warnings || [])];
        return `<tr data-i="${i}" class="${d.problem.error ? 'error' : d.problem.dup ? 'error' : ''}">
          <td><input type="checkbox" data-k="checked" ${d.checked ? 'checked' : ''} ${d.problem.error ? 'disabled' : ''}></td>
          <td class="nowrap"><b>${esc(C.invoiceLabel(d))}</b><div class="small muted">${accD(d.date)} · ${d.direction === 'in' ? 'đầu vào' : 'đầu ra'}</div></td>
          <td>${esc(d.partyName)}<div class="small muted">${esc(d.partyTaxCode)}</div></td>
          <td class="right nowrap"><b>${accMoney(d.total)}</b><div class="small muted">thuế ${accMoney(d.vat)}</div></td>
          <td>${d.rate === 'multi' ? '<span class="small">nhiều thuế suất</span>' : `<select data-k="rate">${accOpts(ACC_RATES, d.rate)}</select>`}</td>
          <td><select data-k="category">${accOpts(cats, d.category)}</select>${sub}</td>
          <td>${d.direction === 'in' ? `<input type="checkbox" data-k="deductible" ${d.deductible ? 'checked' : ''}>` : ''}</td>
          <td><select data-k="pay">${accOpts(accPayOpts(d.direction), d.pay)}</select>${d.pay ? `<input type="date" data-k="payDate" value="${accIso(d.payDate)}">` : ''}</td>
          <td class="small">${d.problem.error ? `<b class="ledger-out">✕ ${esc(d.problem.error)}</b>` : ''}${d.problem.dup ? `<b class="ledger-out">${esc(d.problem.dup)}</b>` : ''}
            ${notes.map((w) => `<div class="warn-t">⚠ ${esc(w)}</div>`).join('')}</td></tr>`;
      })
      .join('')}</tbody></table></div>
      <div class="bulk-foot"><span class="muted small">${ok.length}/${drafts.length} hoá đơn sẽ được ghi sổ. Bút toán tự sinh theo phân loại; sửa được sau.</span>
      <button class="btn primary" type="button" data-act="save" ${ok.length ? '' : 'disabled'}>Ghi ${ok.length} hoá đơn vào sổ</button></div>`;
    $$('tr[data-i]', box).forEach((tr) => {
      const d = drafts[Number(tr.dataset.i)];
      $$('[data-k]', tr).forEach((el) =>
        el.addEventListener('change', () => {
          const k = el.dataset.k;
          if (el.type === 'checkbox') d[k] = el.checked;
          else if (el.type === 'date') d[k] = accYmd(el.value);
          else d[k] = el.value;
          if (k === 'checked') d.touched = true;
          if (k === 'rate') {
            d.vat = accVatOf(d.net, d.rate);
            d.total = d.net + d.vat;
          }
          if (k === 'assetGroup') d.assetYears = C.DEPRECIATION_RANGES[d.assetGroup].suggest;
          if (k === 'pay' && d.direction === 'in' && d.pay === '1111' && d.total >= C.rulesFor(Number(d.date.slice(0, 4))).cashVatLimit && d.vat) d.deductible = false;
          draw();
        })
      );
    });
    $('[data-act=save]', box).onclick = (e) => {
      const btn = e.target;
      busy(btn, async () => {
        const r = await accSaveDrafts(a, ok, (t) => {
          btn.textContent = t;
        });
        toast(`Đã ghi ${r.saved} hoá đơn vào sổ${r.assets ? `, tạo ${r.assets} TSCĐ` : ''}${r.prepaids ? `, ${r.prepaids} khoản trả trước` : ''}.`, 'ok');
        done();
      }).finally(() => {
        btn.textContent = `Ghi ${ok.length} hoá đơn vào sổ`;
      });
    };
  };
  draw();
}

// ---------- nhập tay / sửa ----------
function accInvoiceForm(a, dir, existing) {
  const C = DocVault;
  const book = a.book;
  const d = existing ? { ...accDraft(book, dir, {}), ...existing, lines: existing.lines.map((l) => ({ ...l })) } : accDraft(book, dir, {});
  if (existing) d.pay = '';
  const cats = dir === 'in' ? ACC_IN_CATS : ACC_OUT_CATS;
  const hasAsset = existing && book.assets.some((x) => x.sourceInvoiceId === existing.id);
  const hasPrepaid = existing && book.prepaids.some((x) => x.sourceInvoiceId === existing.id);
  const m = modal(
    existing ? `${existing.status === 'pending' ? 'Xử lý' : 'Sửa'} hoá đơn ${C.invoiceLabel(existing)}` : `Nhập tay hoá đơn ${dir === 'in' ? 'đầu vào' : 'đầu ra'}`,
    `<form data-el="inv">
      ${existing && existing.status === 'pending' ? `<div class="banner small">Hoá đơn đã lưu ảnh / PDF, chờ kế toán nhập số liệu — nhập tiền hàng, thuế suất rồi lưu để vào sổ. ${existing.pdfUrl ? `<a href="${esc(existing.pdfUrl)}" target="_blank" rel="noopener">Xem ảnh / PDF</a>` : ''}</div>` : ''}
      <div class="row3">
        <label class="f"><span>Ký hiệu</span><input type="text" name="series" value="${esc(d.series)}" placeholder="1C26TAA"></label>
        <label class="f"><span>Số hoá đơn</span><input type="text" name="number" value="${esc(d.number)}"></label>
        <label class="f"><span>Ngày hoá đơn</span><input type="date" name="date" required value="${accIso(d.date)}"></label>
      </div>
      <div class="row">
        <label class="f"><span>MST ${dir === 'in' ? 'người bán' : 'người mua'}</span><input type="text" name="partyTaxCode" value="${esc(d.partyTaxCode)}" list="acc-parties"></label>
        <label class="f"><span>Tên ${dir === 'in' ? 'người bán' : 'người mua'}</span><input type="text" name="partyName" value="${esc(d.partyName)}"></label>
      </div>
      <datalist id="acc-parties">${[...new Map(book.invoices.filter((i) => i.direction === dir && i.partyTaxCode).map((i) => [i.partyTaxCode, i.partyName])).entries()]
        .map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</datalist>
      <div class="row">
        <label class="f"><span>Phân loại</span><select name="category">${accOpts(cats, d.category)}</select></label>
        <label class="f" data-show="expense"><span>Loại chi phí</span><select name="expenseType">${accOpts(C.EXPENSE_CATEGORIES.map((x) => [x.id, `${x.label} (${x.account})`]), d.expenseType)}</select></label>
        <label class="f" data-show="asset"><span>Nhóm TSCĐ</span><select name="assetGroup" ${hasAsset ? 'disabled' : ''}>${accOpts(Object.entries(C.DEPRECIATION_RANGES).map(([k, r]) => [k, `${r.label} (${r.min}–${r.max} năm)`]), d.assetGroup)}</select></label>
        <label class="f" data-show="prepaid"><span>Số tháng phân bổ</span><input type="number" name="prepaidMonths" min="1" max="36" value="${d.prepaidMonths}" ${hasPrepaid ? 'disabled' : ''}></label>
      </div>
      <div class="row" data-show="asset"><label class="f"><span>Số năm khấu hao</span><input type="number" name="assetYears" min="1" max="50" step="0.5" value="${d.assetYears}" ${hasAsset ? 'disabled' : ''}></label>
        <p class="small muted" style="align-self:end">${hasAsset ? 'TSCĐ đã tạo — sửa ở trang TSCĐ.' : 'App tạo TSCĐ và bảng khấu hao từ hoá đơn này.'}</p></div>
      <div data-el="lines-box" data-show="goods"><div class="small"><b>Dòng hàng</b> <span class="muted">(để nhập / xuất kho)</span></div>
        <table class="t acc-lines"><thead><tr><th>Tên hàng</th><th>ĐVT</th><th class="right">SL</th><th class="right">Đơn giá</th><th>TS</th><th class="right">Thành tiền</th><th></th></tr></thead><tbody></tbody></table>
        <button class="btn sm" type="button" data-act="add-line">＋ Dòng hàng</button></div>
      <div class="row3">
        <label class="f"><span>Tiền hàng (chưa thuế)</span>${accMoneyInput('net', d.net, 'required')}</label>
        <label class="f"><span>Thuế suất</span><select name="rate">${accOpts(d.rate === 'multi' ? [['multi', 'Nhiều thuế suất'], ...ACC_RATES] : ACC_RATES, d.rate)}</select></label>
        <label class="f"><span>Tiền thuế GTGT</span>${accMoneyInput('vat', d.vat)}</label>
      </div>
      <p class="acc-total">Tổng thanh toán: <b data-el="total">${accMoney(d.total)}</b> ₫</p>
      <div class="row">
        ${dir === 'in' ? `<label class="check"><input type="checkbox" name="deductible" ${d.deductible ? 'checked' : ''}> <span>Thuế GTGT được khấu trừ</span></label>` : '<span></span>'}
        <label class="check"><input type="checkbox" name="citNonDeductible" ${d.citNonDeductible ? 'checked' : ''}> <span>Chi phí <b>không được trừ</b> khi tính thuế TNDN</span></label>
      </div>
      ${existing ? '' : `<div class="row"><label class="f"><span>Thanh toán</span><select name="pay">${accOpts(accPayOpts(dir), '')}</select></label>
        <label class="f"><span>Ngày thanh toán</span><input type="date" name="payDate" value="${accIso(d.date)}"></label></div>`}
      <label class="f"><span>Ghi chú / diễn giải</span><input type="text" name="note" maxlength="200" value="${esc(d.note || '')}"></label>
      <label class="f"><span>File hoá đơn (PDF hoặc ảnh)${existing && (existing.pdfUrl || existing.xmlUrl) ? ' — đã có, chọn file mới nếu muốn thay' : ''}</span><input type="file" name="file" accept="application/pdf,.pdf,image/*"></label>
      <div data-el="warn"></div>
      <div class="form-foot"><button class="btn primary" type="submit">${existing ? 'Lưu thay đổi' : 'Ghi vào sổ'}</button></div></form>`,
    { wide: true }
  );
  const form = $('[data-el=inv]', m.el);
  accBindMoney(form);
  const tbody = $('.acc-lines tbody', form);
  const addLine = (l = {}) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input type="text" name="ln" value="${esc(l.name || '')}"></td><td><input type="text" name="lu" value="${esc(l.unit || '')}" style="width:60px"></td>
      <td><input type="number" name="lq" step="any" min="0" value="${l.qty ?? ''}" style="width:80px"></td><td>${accMoneyInput('lp', l.price)}</td>
      <td><select name="lr">${accOpts(ACC_RATES, l.rate || (d.rate === 'multi' ? '10' : d.rate))}</select></td><td class="right nowrap" data-el="ln-net"></td><td><button class="btn sm ghost" type="button">✕</button></td>`;
    tbody.appendChild(tr);
    accBindMoney(tr);
    $$('input,select', tr).forEach((i) => i.addEventListener('input', recalc));
    $('button', tr).onclick = () => {
      tr.remove();
      recalc();
    };
  };
  const readLines = () =>
    $$('tr', tbody)
      .map((tr) => {
        const qty = Number(tr.querySelector('[name=lq]').value) || 0;
        const price = accNum(tr.querySelector('[name=lp]').value);
        const rate = tr.querySelector('[name=lr]').value;
        const net = Math.round(qty * price);
        return { name: tr.querySelector('[name=ln]').value.trim(), unit: tr.querySelector('[name=lu]').value.trim(), qty, price, net, rate, vat: accVatOf(net, rate) };
      })
      .filter((l) => l.name);
  let vatTouched = !!existing;
  form.vat.addEventListener('input', () => {
    vatTouched = true;
    recalc();
  });
  form.rate.addEventListener('change', () => {
    vatTouched = false;
  });
  function recalc() {
    const cat = form.category.value;
    const lines = cat === 'goods' ? readLines() : [];
    $$('tr', tbody).forEach((tr) => {
      const q = Number(tr.querySelector('[name=lq]').value) || 0;
      const p = accNum(tr.querySelector('[name=lp]').value);
      $('[data-el=ln-net]', tr).textContent = accMoney(Math.round(q * p));
    });
    if (lines.length) {
      const net = lines.reduce((s, l) => s + l.net, 0);
      const vat = lines.reduce((s, l) => s + l.vat, 0);
      const rates = [...new Set(lines.map((l) => l.rate))];
      form.net.value = C.formatVnd(net);
      form.vat.value = C.formatVnd(vat);
      if (rates.length > 1) {
        if (!$('option[value=multi]', form.rate)) form.rate.insertAdjacentHTML('afterbegin', '<option value="multi">Nhiều thuế suất</option>');
        form.rate.value = 'multi';
      } else form.rate.value = rates[0];
      form.net.readOnly = form.vat.readOnly = true;
    } else {
      form.net.readOnly = form.vat.readOnly = false;
      if (!vatTouched && form.rate.value !== 'multi') form.vat.value = C.formatVnd(accVatOf(accNum(form.net.value), form.rate.value)) || '0';
    }
    $('[data-el=total]', form).textContent = accMoney(accNum(form.net.value) + accNum(form.vat.value));
  }
  const showSub = () => {
    const cat = form.category.value;
    $$('[data-show]', form).forEach((el) => el.classList.toggle('hidden', el.dataset.show !== cat));
    if (cat === 'goods' && !$$('tr', tbody).length) addLine();
    recalc();
  };
  form.category.addEventListener('change', showSub);
  form.net.addEventListener('input', recalc);
  form.rate.addEventListener('change', recalc);
  form.assetGroup.addEventListener('change', () => {
    form.assetYears.value = C.DEPRECIATION_RANGES[form.assetGroup.value].suggest;
  });
  if (!existing) {
    form.partyTaxCode.addEventListener('change', () => {
      const prev = book.invoices.find((i) => i.direction === dir && i.partyTaxCode === form.partyTaxCode.value.trim());
      if (prev && !form.partyName.value) form.partyName.value = prev.partyName;
      const s = accSuggest(book, dir, form.partyTaxCode.value.trim(), form.partyName.value, false);
      form.category.value = s.category;
      if (s.expenseType) form.expenseType.value = s.expenseType;
      showSub();
    });
  }
  d.lines.forEach(addLine);
  showSub();
  $('[data-act=add-line]', form).onclick = () => addLine();

  form.onsubmit = (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    busy(btn, async () => {
      const cat = form.category.value;
      const lines = cat === 'goods' ? readLines() : existing && cat === existing.category ? d.lines : [];
      const net = accNum(form.net.value);
      const vat = accNum(form.vat.value);
      const next = {
        ...d,
        series: form.series.value.trim(),
        number: form.number.value.trim(),
        date: accYmd(form.date.value),
        partyTaxCode: form.partyTaxCode.value.trim(),
        partyName: form.partyName.value.trim(),
        category: cat,
        expenseType: cat === 'expense' ? form.expenseType.value : undefined,
        net,
        vat,
        total: net + vat,
        rate: form.rate.value,
        lines,
        deductible: dir === 'in' ? form.deductible.checked : false,
        citNonDeductible: form.citNonDeductible.checked,
        note: form.note.value.trim() || undefined,
        status: 'ok',
        assetGroup: form.assetGroup.value,
        assetYears: Number(form.assetYears.value) || 3,
        prepaidMonths: Number(form.prepaidMonths.value) || 12,
        pay: existing ? '' : form.pay.value,
        payDate: existing ? '' : accYmd(form.payDate.value),
      };
      const lockMsg = accLockedMsg(book, next.date);
      if (lockMsg) return toast(lockMsg, 'error');
      const probe = accDraftProblems(existing ? { ...book, invoices: book.invoices.filter((x) => x.id !== existing.id) } : book, next);
      if (probe.error) return toast(`Chưa lưu được: ${probe.error}.`, 'error');
      if (probe.dup && !confirm(`Hoá đơn ${C.invoiceLabel(next)} của ${next.partyName} đã có trong sổ. Vẫn lưu?`)) return;
      if (probe.warnings.length && !$('[data-el=warn]', form).dataset.shown) {
        $('[data-el=warn]', form).dataset.shown = '1';
        $('[data-el=warn]', form).innerHTML = `<div class="banner warn small">${probe.warnings.map((w) => `⚠ ${esc(w)}`).join('<br>')}<br>Bấm lưu lần nữa để ghi sổ.</div>`;
        return;
      }
      const file = form.file.files[0];
      if (existing) {
        const inv = accInvoiceOf(next);
        if (file) {
          let blob = file;
          if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) blob = await C.imagesToPdf([{ blob: file, name: file.name }]);
          inv.pdfUrl = await accStoreDoc(a, inv, next, blob, 'pdf');
        }
        await a.ctx.acc.updateInvoice(a.sid, inv);
        // TSCĐ / trả trước chưa có → tạo từ hoá đơn vừa sửa
        const extra = { ...next, xml: undefined, pdf: undefined };
        if ((cat === 'asset' && !hasAsset) || (cat === 'prepaid' && !hasPrepaid)) {
          const cost = inv.net + (inv.deductible ? 0 : inv.vat);
          if (cat === 'asset')
            await a.ctx.acc.append(a.sid, 'assets', [{ id: C.newId('ts_'), name: (inv.lines[0] && inv.lines[0].name) || inv.note || `TSCĐ mua của ${inv.partyName}`, group: extra.assetGroup, intangible: extra.assetGroup === 'phan_mem', cost, inServiceDate: inv.date, months: Math.round(extra.assetYears * 12), accumulatedOpening: 0, expenseAccount: '6422', acquisition: 'invoice', sourceInvoiceId: inv.id, status: 'active' }]);
          else
            await a.ctx.acc.append(a.sid, 'prepaids', [{ id: C.newId('tt_'), name: (inv.lines[0] && inv.lines[0].name) || inv.note || `Trả trước — ${inv.partyName}`, amount: cost, startDate: inv.date, months: extra.prepaidMonths, expenseAccount: C.expenseAccountFor(inv.expenseType, book.company.expenseMap), sourceInvoiceId: inv.id, allocatedOpening: 0, citNonDeductible: !!inv.citNonDeductible }]);
        }
        await a.ctx.acc.log(a.sid, existing.status === 'pending' ? 'Xử lý hoá đơn chờ' : 'Sửa hoá đơn', `${C.invoiceLabel(inv)} — ${inv.partyName} — ${accMoney(inv.total)}`);
        accDirty();
        toast('Đã lưu hoá đơn.', 'ok');
      } else {
        if (file) next.pdf = file;
        await accSaveDrafts(a, [next], (t) => {
          btn.textContent = t;
        });
        toast(`Đã ghi hoá đơn ${C.invoiceLabel(next)} vào sổ.`, 'ok');
      }
      m.close();
      route();
    }).finally(() => {
      btn.textContent = existing ? 'Lưu thay đổi' : 'Ghi vào sổ';
    });
  };
}

// ---------- thanh toán ----------
function accPaymentModal(a, inv) {
  const C = DocVault;
  const book = a.book;
  const dir = inv.direction;
  const pays = book.payments.filter((p) => p.invoiceId === inv.id).sort((x, y) => x.date.localeCompare(y.date));
  const left = C.invoiceOutstanding(book, inv);
  const limit = C.rulesFor(Number(inv.date.slice(0, 4))).cashVatLimit;
  const m = modal(
    `${dir === 'in' ? 'Trả tiền' : 'Thu tiền'} HĐ ${C.invoiceLabel(inv)} — ${inv.partyName}`,
    `<p>Tổng hoá đơn <b>${accMoney(inv.total)} ₫</b> · đã ${dir === 'in' ? 'trả' : 'thu'} <b>${accMoney(inv.total - left)} ₫</b> · còn <b class="${left > 0 ? 'ledger-out' : 'ledger-in'}">${accMoney(left)} ₫</b></p>
    ${pays.length ? `<table class="t"><thead><tr><th>Ngày</th><th>TK tiền</th><th class="right">Số tiền</th><th></th></tr></thead><tbody>${pays
      .map((p) => `<tr data-id="${esc(p.id)}"><td>${accD(p.date)}${accLockedMsg(book, p.date) ? ' 🔒' : ''}</td><td>${esc((ACC_CASH.find(([k]) => k === p.cashAccount) || [, p.cashAccount])[1])}</td><td class="right">${accMoney(p.amount)}</td>
        <td><button class="btn sm ghost danger acc-w" type="button" data-act="del">✕</button></td></tr>`)
      .join('')}</tbody></table>` : ''}
    ${left > 0 ? `<form data-el="pay" class="acc-w" style="margin-top:12px"><div class="row3">
      <label class="f"><span>Ngày</span><input type="date" name="date" required value="${accIso(accToday() < inv.date ? inv.date : accToday())}"></label>
      <label class="f"><span>Số tiền</span>${accMoneyInput('amount', left, 'required')}</label>
      <label class="f"><span>${dir === 'in' ? 'Trả từ' : 'Thu vào'}</span><select name="cash">${accOpts(ACC_CASH, '1121')}</select></label></div>
      <label class="f"><span>Ghi chú</span><input type="text" name="note" maxlength="200"></label>
      <div data-el="cashwarn"></div>
      <div class="form-foot"><button class="btn primary" type="submit">Ghi nhận</button></div></form>` : ''}`
  );
  accBindMoney(m.el);
  $$('[data-act=del]', m.el).forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.closest('tr').dataset.id;
      const p = pays.find((x) => x.id === id);
      const lm = accLockedMsg(book, p.date);
      if (lm) return toast(lm, 'error');
      if (!confirm('Xoá lần thanh toán này?')) return;
      busy(b, async () => {
        await a.ctx.acc.remove(a.sid, 'payments', (v) => v.id === id);
        accDirty();
        m.close();
        toast('Đã xoá.', 'ok');
        route();
      });
    })
  );
  const form = $('[data-el=pay]', m.el);
  if (!form) return;
  const warn = () => {
    const hit = dir === 'in' && form.cash.value === '1111' && inv.total >= limit && inv.vat && inv.deductible;
    $('[data-el=cashwarn]', form).innerHTML = hit
      ? `<label class="check banner warn small"><input type="checkbox" name="undeduct" checked> <span>Hoá đơn từ ${accMoney(limit)} ₫ trả bằng tiền mặt: thuế GTGT không được khấu trừ. Bỏ khấu trừ thuế của hoá đơn này (khuyên dùng).</span></label>`
      : '';
  };
  form.cash.addEventListener('change', warn);
  warn();
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const date = accYmd(form.date.value);
      const amount = accNum(form.amount.value);
      if (!amount || amount < 0) return toast('Nhập số tiền.', 'error');
      if (amount > left && !confirm(`Số tiền lớn hơn số còn phải ${dir === 'in' ? 'trả' : 'thu'} (${accMoney(left)}). Vẫn ghi?`)) return;
      const lm = accLockedMsg(book, date);
      if (lm) return toast(lm, 'error');
      await a.ctx.acc.append(a.sid, 'payments', [{ id: C.newId('pt_'), date, invoiceId: inv.id, amount, cashAccount: form.cash.value, note: form.note.value.trim() || undefined }]);
      if (form.undeduct && form.undeduct.checked) await a.ctx.acc.updateInvoice(a.sid, { ...inv, deductible: false });
      accDirty();
      m.close();
      toast('Đã ghi nhận thanh toán.', 'ok');
      route();
    });
  };
}

// =====================================================================
// Thu chi khác (lương, BHXH, nộp thuế, lãi / phí ngân hàng, vay…)
// =====================================================================
const ACC_TAX_ACCOUNTS = [
  ['33311', 'Thuế GTGT (33311)'],
  ['3334', 'Thuế TNDN (3334)'],
  ['3335', 'Thuế TNCN (3335)'],
  ['3338', 'Thuế khác (3338)'],
  ['3339', 'Phí, lệ phí, môn bài (3339)'],
];
const ACC_EXP_ACCOUNTS = [
  ['6422', 'Chi phí quản lý doanh nghiệp (6422)'],
  ['6421', 'Chi phí bán hàng (6421)'],
  ['154', 'Chi phí SXKD dở dang (154)'],
];

async function viewAccOther(root, params, query) {
  const a = await accOpen(root, 'other');
  if (!a) return;
  const C = DocVault;
  const { book, body } = a;
  const types = Object.entries(C.OTHER_TYPES);
  body.innerHTML = `<div class="ledger-layout">
    <form class="card acc-w" data-el="form"><h2>Thêm thu / chi khác</h2>
      <p class="small muted">Các khoản không có hoá đơn: lương, bảo hiểm, nộp thuế, lãi / phí ngân hàng, vay, tạm ứng… App tự định khoản.</p>
      <label class="f"><span>Loại</span><select name="type">${accOpts(types.map(([k, v]) => [k, v.label]), 'chi_phi')}</select></label>
      <div class="row"><label class="f"><span>Số tiền (₫)</span>${accMoneyInput('amount', 0, 'required')}</label>
        <label class="f"><span>Ngày</span><input type="date" name="date" required value="${accIso(accToday())}"></label></div>
      <label class="f"><span>Diễn giải</span><input type="text" name="memo" maxlength="200" placeholder="vd. Lương tháng 11/2026"></label>
      <label class="f" data-show="cash"><span data-el="cash-label">TK tiền</span><select name="cashAccount">${accOpts(ACC_CASH, '1121')}</select></label>
      <label class="f" data-show="to"><span>Chuyển vào TK</span><select name="toCashAccount">${accOpts(ACC_CASH, '1111')}</select></label>
      <label class="f" data-show="exp"><span>TK chi phí</span><select name="expAccount">${accOpts(ACC_EXP_ACCOUNTS, '6422')}</select></label>
      <label class="f" data-show="tax"><span>Loại thuế</span><select name="taxAccount">${accOpts(ACC_TAX_ACCOUNTS, '33311')}</select></label>
      <div class="row" data-show="manual"><label class="f"><span>TK Nợ</span><input type="text" name="debitAccount" maxlength="8"></label>
        <label class="f"><span>TK Có</span><input type="text" name="creditAccount" maxlength="8"></label></div>
      <label class="f" data-show="party"><span>Đối tượng (người vay / nhận tạm ứng / NCC…)</span><input type="text" name="party" maxlength="100"></label>
      <label class="check" data-show="nd"><input type="checkbox" name="citNonDeductible"> <span>Chi phí <b>không được trừ</b> khi tính thuế TNDN</span></label>
      <label class="f"><span>Chứng từ (tuỳ chọn: uỷ nhiệm chi, bảng lương…)</span><input type="file" name="file" accept="application/pdf,.pdf,image/*"></label>
      <div class="form-foot"><button class="btn primary" type="submit">Ghi vào sổ</button></div></form>
    <div class="card"><div class="acc-toolbar"><h2>Đã ghi</h2><div class="filters"><select data-f="period"><option value="all">Mọi kỳ</option>${[...new Set(book.others.map((o) => o.date.slice(0, 4)))].sort().reverse().map((y) => accOpts([[`y:${y}`, `Năm ${y}`], ...[4, 3, 2, 1].map((q) => [`q:${y}:${q}`, `Quý ${q}/${y}`])], query.p)).join('')}</select>
      <input type="search" data-f="q" placeholder="Tìm…" value="${esc(query.q || '')}"></div></div><div class="table-wrap" data-el="list"></div></div></div>`;
  const form = $('[data-el=form]', body);
  accBindMoney(form);
  const show = () => {
    const t = form.type.value;
    const info = C.OTHER_TYPES[t];
    const vis = {
      cash: info.cash,
      to: t === 'chuyen_tien',
      exp: ['chi_phi', 'tinh_luong', 'trich_bh'].includes(t),
      tax: ['nop_thue', 'le_phi'].includes(t),
      manual: t === 'tu_nhap',
      party: ['vay', 'tra_no_vay', 'tam_ung', 'chi_phi', 'tu_nhap'].includes(t),
      nd: /^(chi_phi|phi_ngan_hang|tra_lai_vay|chi_khac|tu_nhap)$/.test(t),
    };
    $$('[data-show]', form).forEach((el) => el.classList.toggle('hidden', !vis[el.dataset.show]));
    $('[data-el=cash-label]', form).textContent = t === 'chuyen_tien' ? 'Chuyển từ TK' : /^(lai_tien_gui|vay|thu_khac)$/.test(t) ? 'Nhận vào TK' : 'Chi từ TK';
    form.citNonDeductible.checked = !!info.nd;
    if (t === 'le_phi') form.taxAccount.value = '3339';
    if (t === 'phi_ngan_hang' || t === 'lai_tien_gui') form.cashAccount.value = '1121';
  };
  form.type.addEventListener('change', show);
  show();
  form.onsubmit = (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    busy(btn, async () => {
      const t = form.type.value;
      const amount = accNum(form.amount.value);
      const date = accYmd(form.date.value);
      if (!amount || amount < 0) return toast('Nhập số tiền.', 'error');
      const lm = accLockedMsg(book, date);
      if (lm) return toast(lm, 'error');
      const tx = {
        id: C.newId('tck_'),
        date,
        type: t,
        amount,
        memo: form.memo.value.trim() || C.OTHER_TYPES[t].label,
        cashAccount: form.cashAccount.value,
      };
      if (t === 'chuyen_tien') {
        tx.toCashAccount = form.toCashAccount.value;
        if (tx.toCashAccount === tx.cashAccount) return toast('Chọn hai TK tiền khác nhau.', 'error');
      }
      if (['chi_phi', 'tinh_luong', 'trich_bh'].includes(t)) tx.account = form.expAccount.value;
      if (['nop_thue', 'le_phi'].includes(t)) tx.account = form.taxAccount.value;
      if (t === 'tu_nhap') {
        tx.debitAccount = form.debitAccount.value.trim();
        tx.creditAccount = form.creditAccount.value.trim();
        for (const acc of [tx.debitAccount, tx.creditAccount]) if (!C.accountOrParent(acc, book.company.regime)) return toast(`TK "${acc}" không có trong danh mục.`, 'error');
      }
      if (form.party.value.trim() && !form.party.closest('.hidden')) tx.party = form.party.value.trim();
      if (!form.citNonDeductible.closest('.hidden')) tx.citNonDeductible = form.citNonDeductible.checked;
      try {
        C.postOther(tx, book);
      } catch (err) {
        return toast(err.message, 'error');
      }
      const file = form.file.files[0];
      if (file) {
        btn.textContent = 'Đang tải chứng từ…';
        tx.docUrl = await accUploadDoc(a, date, 'Chung_tu_khac', file, tx.memo);
      }
      await a.ctx.acc.append(a.sid, 'others', [tx]);
      accDirty();
      toast('Đã ghi vào sổ.', 'ok');
      route();
    }).finally(() => {
      btn.textContent = 'Ghi vào sổ';
    });
  };

  const list = $('[data-el=list]', body);
  const render = () => {
    const per = accPeriodOf($('[data-f=period]', body).value, book);
    const q = $('[data-f=q]', body).value.trim();
    const qs = C.slugify(q, 100);
    const rows = book.others
      .filter((o) => !per || (o.date >= per.from && o.date <= per.to))
      .filter((o) => !q || o.id === q || C.slugify(`${o.memo} ${o.party || ''} ${C.OTHER_TYPES[o.type] ? C.OTHER_TYPES[o.type].label : o.type}`, 400).includes(qs))
      .sort((x, y) => y.date.localeCompare(x.date));
    if (!rows.length) {
      list.innerHTML = '<p class="muted">Chưa có khoản nào.</p>';
      return;
    }
    list.innerHTML = `<table class="t acc-t"><thead><tr><th>Ngày</th><th>Loại</th><th>Diễn giải</th><th class="right">Số tiền</th><th>Bút toán</th><th></th></tr></thead><tbody>${rows
      .map((o) => {
        let lines = '';
        try {
          lines = C.postOther(o, book).lines.map((l) => (l.debit ? `Nợ ${l.account}` : `Có ${l.account}`)).join(' / ');
        } catch (err) {
          lines = `<span class="ledger-out">${esc(err.message)}</span>`;
        }
        return `<tr data-id="${esc(o.id)}" class="${q === o.id ? 'acc-hl' : ''}"><td class="nowrap">${accD(o.date)}${accLockedMsg(book, o.date) ? ' 🔒' : ''}</td>
          <td class="small">${esc(C.OTHER_TYPES[o.type] ? C.OTHER_TYPES[o.type].label : o.type)}${o.ledgerTxId ? '<div class="muted">từ sổ Thu chi</div>' : ''}</td>
          <td>${esc(o.memo)}${o.party ? `<div class="small muted">${esc(o.party)}</div>` : ''}${o.docUrl ? ` <a class="small" href="${esc(o.docUrl)}" target="_blank" rel="noopener">chứng từ</a>` : ''}</td>
          <td class="right nowrap"><b>${accMoney(o.amount)}</b></td><td class="small nowrap">${lines}</td>
          <td><button class="btn sm ghost danger acc-w" type="button" data-act="del">✕</button></td></tr>`;
      })
      .join('')}</tbody></table>`;
    $$('[data-act=del]', list).forEach((b) =>
      b.addEventListener('click', () => {
        const o = book.others.find((x) => x.id === b.closest('tr').dataset.id);
        const lm = accLockedMsg(book, o.date);
        if (lm) return toast(lm, 'error');
        if (!confirm(`Xoá "${o.memo}" — ${accMoney(o.amount)} ₫?`)) return;
        busy(b, async () => {
          await a.ctx.acc.remove(a.sid, 'others', (v) => v.id === o.id);
          await a.ctx.acc.log(a.sid, 'Xoá thu chi khác', `${o.memo} — ${accMoney(o.amount)}`);
          accDirty();
          route();
        });
      })
    );
  };
  $$('[data-f]', body).forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', render));
  render();
}

// ---------- chế độ đơn giản: ＋ Thu / ＋ Chi ----------
// Mỗi lựa chọn ghi vào đúng chỗ trong sổ kế toán, để bật chế độ đầy đủ là có ngay bút toán / báo cáo:
// có hoá đơn → hoá đơn vào / ra + thanh toán ngay; còn lại → Thu chi khác. Logic ở engine (cashbook.ts), dùng chung với app điện thoại.
// ---------- tài khoản tiền (task6.md §3): chọn / thêm / quản lý — dùng chung cho modal thu chi và trang Nhật ký ----------
const ACC_LAST_ACCOUNT = (flow) => `hdo-acc-last-account-${flow}`;
const accAccountsOf = (a) => a.store.bookSync().cashAccounts || [];
const accAccountName = (acc) => `${DocVault.cashAccountLabel(acc)}${acc && acc.owner === 'personal' ? ' · Cá nhân' : acc && acc.kind === 'bank' ? ' · Công ty' : ''}`;

/** Hàng nút chọn tài khoản: [Tiền mặt] [VCB •3456 · Công ty] [TCB •7788 · Cá nhân] [＋ Thêm]. */
function accAccountPicker(box, a, { value, onChange, canAdd = true }) {
  const C = DocVault;
  let cur = value;
  const paint = () => {
    const list = C.cashAccountList({ cashAccounts: accAccountsOf(a) });
    if (cur && cur !== '' && !list.some((x) => x.id === cur)) cur = C.defaultAccountId({ cashAccounts: accAccountsOf(a) });
    box.innerHTML = `<div class="acc-accts" role="radiogroup">${list
      .map((x) => `<button type="button" role="radio" aria-checked="${x.id === cur}" class="acc-acct ${x.id === cur ? 'sel' : ''} ${x.owner === 'personal' ? 'personal' : ''}" data-id="${esc(x.id)}">${x.kind === 'cash' ? '💵' : x.owner === 'personal' ? '👤' : '🏦'} ${esc(accAccountName(x))}</button>`)
      .join('')}${cur === '' ? `<button type="button" role="radio" aria-checked="true" class="acc-acct sel unassigned" data-id="">Ngân hàng (chưa gán)</button>` : ''}${canAdd ? '<button type="button" class="acc-acct add" data-act="add-acct">＋ Thêm tài khoản</button>' : ''}</div>`;
    $$('[data-id]', box).forEach((b) => (b.onclick = () => {
      cur = b.dataset.id;
      paint();
      onChange && onChange(cur);
    }));
    const add = $('[data-act=add-acct]', box);
    if (add) add.onclick = () => accAccountModal(a, null, (acc) => {
      cur = acc.id;
      paint();
      onChange && onChange(cur);
    });
  };
  paint();
  return { get value() { return cur; }, refresh: paint };
}

/** Thêm / sửa tài khoản tiền. */
function accAccountModal(a, acc, onSaved) {
  const C = DocVault;
  const x = acc || { owner: 'company', kind: 'bank' };
  const m = modal(acc ? 'Sửa tài khoản tiền' : 'Thêm tài khoản tiền', `<form data-el="acct">
      <div class="f"><span>Tài khoản của</span><div class="acc-seg" role="radiogroup">
        <button type="button" role="radio" data-owner="company" class="${x.owner !== 'personal' ? 'sel' : ''}">🏦 Công ty</button>
        <button type="button" role="radio" data-owner="personal" class="${x.owner === 'personal' ? 'sel' : ''}">👤 Cá nhân (giám đốc / chủ)</button></div></div>
      <p class="small muted" data-el="owner-note"></p>
      <label class="f"><span>Ngân hàng *</span><input type="text" name="bank" list="acc-banks" required autocomplete="off" placeholder="gõ để tìm: Vietcombank, Techcombank…" value="${esc(C.bankShort(x.bank) || '')}">
        <datalist id="acc-banks">${C.BANKS.map((b) => `<option value="${esc(b.short)}">${esc(b.name)}</option>`).join('')}</datalist></label>
      <div class="row">
        <label class="f"><span>Số tài khoản *</span><input type="text" name="number" inputmode="numeric" required maxlength="30" value="${esc(x.number || '')}"></label>
        <label class="f"><span>Chủ tài khoản</span><input type="text" name="holder" maxlength="80" placeholder="không bắt buộc" value="${esc(x.holder || '')}"></label>
      </div>
      <div class="row">
        <label class="f"><span>Tên gợi nhớ</span><input type="text" name="label" maxlength="40" placeholder="tự đặt: Vietcombank •3456" value="${esc(acc ? x.label || '' : '')}"></label>
        <label class="f"><span>Số dư lúc bắt đầu ghi sổ</span>${accMoneyInput('opening', x.openingBalance || 0, 'placeholder="0"')}</label>
      </div>
      <div class="form-foot">${acc ? `<button class="btn" type="button" data-act="archive">${x.archived ? 'Dùng lại tài khoản này' : 'Ẩn tài khoản này'}</button>` : ''}<button class="btn primary" type="submit">Lưu</button></div>
    </form>`);
  const form = $('[data-el=acct]', m.el);
  accBindMoney(form);
  let owner = x.owner === 'personal' ? 'personal' : 'company';
  const note = () => ($('[data-el=owner-note]', m.el).textContent = owner === 'personal'
    ? 'Tiền thu / chi qua tài khoản cá nhân không tính vào tiền của công ty — sổ ghi là khoản công ty nợ chủ (hoặc chủ đang giữ tiền của công ty).'
    : '');
  $$('[data-owner]', form).forEach((b) => (b.onclick = () => {
    owner = b.dataset.owner;
    $$('[data-owner]', form).forEach((y) => y.classList.toggle('sel', y === b));
    note();
  }));
  note();
  const bankCode = (v) => {
    const t = v.trim().toLowerCase();
    const hit = C.BANKS.find((b) => b.short.toLowerCase() === t || b.code.toLowerCase() === t || b.name.toLowerCase() === t);
    return hit ? hit.code : v.trim();
  };
  const save = (archived) => C.saveCashAccount(a.store, {
    ...(acc || {}),
    owner,
    kind: 'bank',
    bank: bankCode(form.bank.value),
    number: form.number.value,
    holder: form.holder.value,
    label: form.label.value,
    openingBalance: accNum(form.opening.value),
    archived,
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    busy($('button[type=submit]', form), async () => {
      const saved = await save(acc ? !!acc.archived : false);
      accDirty();
      toast(`Đã lưu tài khoản ${C.cashAccountLabel(saved)}.`, 'ok');
      m.close();
      onSaved && onSaved(saved);
    });
  };
  const arch = $('[data-act=archive]', form);
  if (arch) arch.onclick = () => busy(arch, async () => {
    const saved = await save(!x.archived);
    accDirty();
    m.close();
    onSaved && onSaved(saved);
  });
}

/** Danh sách tài khoản tiền (sửa tên, ẩn, số dư đầu). */
function accAccountsManage(a, onDone) {
  const C = DocVault;
  const m = modal('Tài khoản tiền', `<p class="small muted">Tiền mặt luôn có sẵn. Tài khoản ẩn vẫn giữ lịch sử thu chi, chỉ không hiện khi chọn.</p><div data-el="list"></div>
    <div class="form-foot"><button class="btn primary" type="button" data-act="add">＋ Thêm tài khoản</button></div>`);
  const paint = () => {
    const list = C.cashAccountList({ cashAccounts: accAccountsOf(a) }, { archived: true }).filter((x) => x.id !== C.CASH_ACCOUNT_ID);
    $('[data-el=list]', m.el).innerHTML = list.length
      ? `<table class="t"><tbody>${list.map((x) => `<tr class="${x.archived ? 'muted' : ''}"><td>${x.owner === 'personal' ? '👤' : '🏦'} <b>${esc(C.cashAccountLabel(x))}</b>${x.archived ? ' <span class="badge">đã ẩn</span>' : ''}
          <div class="small muted">${esc([C.bankShort(x.bank), x.number, x.holder, x.owner === 'personal' ? 'cá nhân' : 'công ty'].filter(Boolean).join(' · '))}</div></td>
          <td class="right"><button class="btn sm" type="button" data-edit="${esc(x.id)}">Sửa</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Chưa có tài khoản ngân hàng nào.</p>';
    $$('[data-edit]', m.el).forEach((b) => (b.onclick = () => accAccountModal(a, list.find((x) => x.id === b.dataset.edit), () => { paint(); onDone && onDone(); })));
  };
  $('[data-act=add]', m.el).onclick = () => accAccountModal(a, null, () => { paint(); onDone && onDone(); });
  paint();
}

/**
 * ＋ Thu / ＋ Chi, và sửa khoản đã có (edit = ID gốc, task6.md §2). Sửa: điền sẵn từ bản ghi gốc, đổi được loại / số
 * tiền / ngày / nội dung / tài khoản / thuế suất, xem / bỏ / thêm file đính kèm, hoặc xoá.
 * File đính kèm (tuỳ chọn): hoá đơn / chứng từ và hợp đồng / giấy tờ liên quan — bảng cashFiles (cash-files.ts),
 * dùng chung với điện thoại.
 */
function accSimpleTxModal(a, flow, edit = null) {
  const C = DocVault;
  const book = a.book;
  const cur = edit ? C.cashTxCurrent(a.store, edit) : null;
  if (edit && !cur) return toast('Khoản này không sửa được ở đây — sửa ở chế độ kế toán đầy đủ.', 'error');
  const v = cur ? cur.input : null;
  if (v) flow = v.flow;
  // Tag đang có của khoản đang sửa (gồm tag đọc từ tên file của khoản cũ)
  const savedTag = edit ? (C.cashJournal(book).find((r) => r.base === edit) || {}).tag || '' : '';
  const m = modal(
    edit ? (flow === 'Chi' ? 'Sửa khoản chi' : 'Sửa khoản thu') : flow === 'Chi' ? 'Thêm khoản chi' : 'Thêm khoản thu',
    `<div class="acc-photo"><div class="acc-photo-grid">
      <section>
        ${edit ? '<div data-el="files"></div>' : ''}
        <div class="small"><b>${edit ? 'Thêm hoá đơn / chứng từ' : 'Hoá đơn / chứng từ'}</b> <span class="muted">(tuỳ chọn)</span></div>
        <div data-el="pages"></div>
        <div data-el="ocr"></div>
        <div class="acc-photo-view hidden" data-el="view"></div>
        <div class="small" style="margin-top:14px"><b>${edit ? 'Thêm hợp đồng / giấy tờ liên quan' : 'Hợp đồng / giấy tờ liên quan'}</b> <span class="muted">(tuỳ chọn — hợp đồng, phụ lục, CO-CQ của khoản này)</span></div>
        <div data-el="cpages"></div>
        <div class="acc-photo-view hidden" data-el="cview"></div>
        <div class="row hidden" data-el="cmeta">
          <label class="f"><span>Loại giấy tờ</span><select name="cType">${C.CONTRACT_DOC_TYPES.map((k) => `<option value="${k}">${esc(dvDocTypeLabel(k))}</option>`).join('')}</select></label>
          <label class="f"><span>Tên gợi nhớ</span><input type="text" name="cName" maxlength="80" placeholder="mặc định: nội dung"></label>
        </div>
        <div class="dv-preview hidden" data-el="cprev"><div class="small muted">Tên file · thư mục</div><code data-el="cfname"></code></div>
      </section>
      <form data-el="tx">
        ${edit ? `<div class="f"><span>Thu hay chi</span><div class="acc-seg" role="radiogroup"><button type="button" data-flow="Thu" class="${flow === 'Thu' ? 'sel' : ''}">Thu</button><button type="button" data-flow="Chi" class="${flow === 'Chi' ? 'sel' : ''}">Chi</button></div></div>` : ''}
        <label class="f"><span>Loại *</span><select name="kind"></select></label>
        <div class="row">
          <label class="f"><span>Ngày *</span><input type="date" name="date" required value="${accIso(v ? v.date : accToday())}"></label>
          <label class="f"><span data-el="amtlabel">Số tiền *</span>${accMoneyInput('amount', v ? v.amount : 0, 'required')}</label>
        </div>
        <div class="f"><span data-el="acct-label"></span><div data-el="accts"></div><p class="small acc-warn" data-el="warn"></p></div>
        <label class="f"><span>Nội dung *</span><input type="text" name="memo" maxlength="200" required value="${esc(v ? v.memo : '')}" placeholder="${flow === 'Chi' ? 'VD: mua văn phòng phẩm' : 'VD: thu tiền dịch vụ tháng 12'}"></label>
        <label class="f"><span data-el="party-label"></span><input type="text" name="party" maxlength="120" placeholder="không bắt buộc" value="${esc(v ? v.party || '' : '')}"></label>
        <div data-show="inv"><label class="f"><span>Thuế GTGT trong hoá đơn <span class="muted">(mặc định ở Thiết lập)</span></span><select name="vat">${accOpts(C.CASH_VAT_RATES, v && v.vatRate ? v.vatRate : accDefaultVat(book.company))}</select></label>
          <p class="small muted" data-el="split"></p></div>
        <div class="acc-store">
          <div class="small"><b>Lưu hồ sơ</b> <span class="muted">— như “Lưu tài liệu”</span></div>
          <label class="f"><span>Tên gợi nhớ</span><input type="text" name="docName" maxlength="80" placeholder="mặc định: nội dung"></label>
          <div class="small muted" style="margin-bottom:6px">Tag</div>
          <div data-el="tags"></div>
          <div class="dv-preview"><div class="small muted">Tên file · thư mục</div><code data-el="fname"></code></div>
        </div>
        <div class="form-foot">${edit ? '<button class="btn danger" type="button" data-act="del">Xoá khoản này</button>' : ''}<button class="btn primary" type="submit">${edit ? 'Lưu thay đổi' : 'Lưu'}</button></div>
      </form>
    </div></div>`,
    { wide: true }
  );
  const el = (n) => $(`[data-el=${n}]`, m.el);
  const form = el('tx');
  accBindMoney(form);
  const pk = accPagesView(el('pages'), el('view'), () => {
    if (!form.amount.value || form.amount.value === '0') form.amount.focus();
  }, { multiPdf: true });
  // Hợp đồng / giấy tờ liên quan: cùng ô kéo thả / dán ảnh như hoá đơn
  const cpk = accPagesView(el('cpages'), el('cview'), () => renderName(), { multiPdf: true });
  const cType = $('[name=cType]', m.el);
  const cName = $('[name=cName]', m.el);
  // File đã đính kèm (sửa): mở / bỏ khỏi khoản — bỏ ngay, đồng bộ sang điện thoại; file trên Drive giữ nguyên.
  const paintFiles = () => {
    const box = el('files');
    if (!box) return;
    const files = C.cashTxFiles(a.store, edit);
    box.innerHTML = files.length
      ? `<div class="small"><b>File đính kèm</b></div><ul class="acc-files">${files
          .map((f, i) => `<li><span>${f.kind === 'contract' ? '📝' : '🧾'}</span>
            <a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.name || `${f.kind === 'contract' ? 'Hợp đồng' : 'Hoá đơn'} ${i + 1}`)}</a>
            <span class="muted small">${f.kind === 'contract' ? 'hợp đồng / giấy tờ' : 'hoá đơn / chứng từ'}</span>
            <button class="btn sm" type="button" data-rm="${esc(f.id)}" aria-label="Bỏ file">✕</button></li>`)
          .join('')}</ul>`
      : '';
    $$('[data-rm]', box).forEach((b) => (b.onclick = () => {
      const f = files.find((x) => x.id === b.dataset.rm);
      if (!f || !confirm(`Bỏ “${f.name || (f.kind === 'contract' ? 'hợp đồng' : 'hoá đơn')}” khỏi khoản này? File vẫn còn trên Drive.`)) return;
      busy(b, async () => {
        await C.removeCashFile(a.store, edit, f.id);
        accDirty();
        paintFiles();
        toast('Đã bỏ file khỏi khoản thu chi.', 'ok');
      });
    }));
  };
  paintFiles();
  const fillKinds = (sel) => {
    const kinds = C.CASH_KINDS[flow];
    form.kind.innerHTML = accOpts(kinds, kinds.some(([k]) => k === sel) ? sel : 'inv');
  };
  fillKinds(v ? v.kind : 'inv');
  const isInv = () => form.kind.value === 'inv';
  const last = (() => {
    try {
      return localStorage.getItem(ACC_LAST_ACCOUNT(flow));
    } catch {
      return null;
    }
  })();
  // Khoản cũ chưa gán tài khoản (1121): giữ "chưa gán" cho tới khi người dùng chọn.
  const picker = accAccountPicker(el('accts'), a, {
    value: v ? (v.accountId === undefined ? '' : v.accountId) : C.defaultAccountId({ cashAccounts: accAccountsOf(a) }, last),
    onChange: () => showWarn(),
  });
  // Trường AI đọc được mà form không có ô riêng (ký hiệu, số, MST, tiền thuế in trên hoá đơn)
  let ocr = null;
  const ocrExtra = () =>
    ocr && isInv()
      ? {
          ...(ocr.invoiceSeries ? { invoiceSeries: ocr.invoiceSeries } : {}),
          ...(ocr.invoiceNumber ? { invoiceNumber: ocr.invoiceNumber } : {}),
          ...(ocr.partyTaxCode && form.party.value.trim() === ocr.party ? { partyTaxCode: ocr.partyTaxCode } : {}),
          ...(ocr.vatAmount && accNum(form.amount.value) === ocr.amount && form.vat.value === ocr.vatRate ? { vatAmount: ocr.vatAmount } : {}),
        }
      : {};
  const inputOf = () => {
    const accountId = picker.value;
    return {
      id: edit || C.newId(),
      flow,
      kind: form.kind.value,
      date: accYmd(form.date.value) || accToday(),
      amount: accNum(form.amount.value),
      memo: form.memo.value.trim(),
      party: form.party.value.trim(),
      ...(accountId ? { accountId } : { cashAccount: v ? v.cashAccount : '1121' }),
      vatRate: form.vat.value,
      ...ocrExtra(),
      ...(tags.value || savedTag ? { tag: tags.value } : {}),
    };
  };
  const metaOf = (input = inputOf()) => C.cashDocMeta(input, { tag: tags.value, docName: form.docName.value });
  const contractMetaOf = (input = inputOf()) => C.cashFileMeta(input, { kind: 'contract', docType: cType.value, name: cName.value }, tags.value);
  const pathOf = (meta) => `${C.folderPath(meta).join(' / ')} / ${C.buildFileName(meta)}`;
  const renderName = () => {
    try {
      el('fname').textContent = pathOf(metaOf());
    } catch {
      el('fname').textContent = '—';
    }
    const has = cpk.hasContent();
    el('cmeta').classList.toggle('hidden', !has);
    el('cprev').classList.toggle('hidden', !has);
    try {
      if (has) el('cfname').textContent = pathOf(contractMetaOf());
    } catch {
      el('cfname').textContent = '—';
    }
  };
  const tags = docTagPicker(el('tags'), { category: 'hop_dong_va_hoa_don', value: savedTag, connected: !a.ctx.local, onChange: renderName });
  const showWarn = () => {
    el('warn').textContent = C.cashTxWarnings(inputOf(), accAccountsOf(a)).join(' ');
  };
  // Số tiền nhập vào đã gồm VAT: hiện phần tách tiền hàng + thuế ngay dưới.
  const showSplit = () => {
    const amount = accNum(form.amount.value);
    const vat = accVatIn(amount, form.vat.value);
    el('split').textContent = amount && vat ? `= tiền hàng ${accMoney(amount - vat)} ₫ + VAT ${accMoney(vat)} ₫` : '';
    showWarn();
  };
  const showSub = () => {
    $$('[data-show]', form).forEach((x) => x.classList.toggle('hidden', x.dataset.show !== (isInv() ? 'inv' : 'other')));
    el('amtlabel').textContent = isInv() ? 'Số tiền (đã gồm VAT) *' : 'Số tiền *';
    el('acct-label').textContent = flow === 'Chi' ? 'Chi từ tài khoản' : 'Nhận vào tài khoản';
    el('party-label').textContent = flow === 'Chi' ? 'Trả cho' : 'Nhận từ';
    showSplit();
    renderName();
  };
  $$('[data-flow]', form).forEach((b) => (b.onclick = () => {
    flow = b.dataset.flow;
    $$('[data-flow]', form).forEach((y) => y.classList.toggle('sel', y === b));
    fillKinds(form.kind.value);
    showSub();
  }));
  form.kind.addEventListener('change', showSub);
  form.amount.addEventListener('input', showSplit);
  form.vat.addEventListener('change', showSplit);
  form.date.addEventListener('input', showWarn);
  for (const n of ['date', 'docName', 'memo', 'party']) form[n].addEventListener('input', renderName);
  cType.addEventListener('change', renderName);
  cName.addEventListener('input', renderName);
  showSub();
  let tagTouched = false;
  el('tags').addEventListener('click', (e) => e.isTrusted && e.target.closest('button') && (tagTouched = true));
  accOcrPanel(el('ocr'), {
    a,
    form,
    pk,
    auto: !edit,
    flow: () => flow,
    reset: () => (ocr = null),
    apply: (f, set) => {
      ocr = f;
      if (!f.hasInvoice && C.CASH_KINDS[flow].some(([k]) => k === 'chi_phi')) set(form.kind, 'chi_phi');
      set(form.date, f.date && accIso(f.date));
      set(form.amount, f.amount && C.formatVnd(f.amount));
      set(form.vat, f.vatRate);
      set(form.party, f.party);
      if (!form.memo.value.trim() || form.memo.classList.contains('ai-filled')) set(form.memo, f.memo);
      if (f.tag && !tagTouched && !savedTag) tags.set(f.tag);
      if (f.hasInvoice && !f.vatRate && isInv()) f.warnings.push('Chưa đọc được thuế suất — kiểm tra ô Thuế GTGT.');
    },
  });

  const del = $('[data-act=del]', form);
  if (del) del.onclick = () => {
    if (!confirm(`Xoá khoản “${v.memo}” ${accMoney(v.amount)} ₫? Chứng từ đã lưu trên Drive không bị xoá.`)) return;
    busy(del, async () => {
      await C.deleteCashTx(a.store, a.store.bookSync().company, edit);
      accDirty();
      toast('Đã xoá khoản thu chi.', 'ok');
      pk.dispose();
      cpk.dispose();
      m.close();
      route();
    });
  };

  form.onsubmit = (e) => {
    e.preventDefault();
    const btn = $('button[type=submit]', form);
    busy(btn, async () => {
      const input = inputOf();
      const dir = flow === 'Chi' ? 'in' : 'out';
      if (isInv() && (!v || v.kind !== 'inv' || v.flow !== flow)) Object.assign(input, accSuggest(book, dir, '', input.party, false)); // phân loại như lần trước với đối tác này
      if (C.expenseTypeForTag(input.tag)) delete input.expenseType; // tag đã chọn quyết định loại chi phí
      try {
        C.cashTxRecords(book.company, input, accAccountsOf(a)); // kiểm tra trước khi tải file
      } catch (err) {
        return toast(err.message, 'error');
      }
      const lm = accLockedMsg(book, input.date) || (v && accLockedMsg(book, v.date));
      if (lm) return toast(lm, 'error');
      const label = btn.textContent;
      const amount = input.amount;
      try {
        // Hoá đơn và hợp đồng (tuỳ chọn) → PDF → kho hồ sơ; ghi sổ xong mới gắn vào khoản (bảng cashFiles).
        const uploads = [];
        for (const [kind, p, meta] of [['invoice', pk, () => metaOf(input)], ['contract', cpk, () => contractMetaOf(input)]]) {
          if (!p.hasContent()) continue;
          btn.textContent = 'Đang ghép PDF…';
          const docs = await p.toDocs({ onProgress: (i, n) => (btn.textContent = `Đang ghép trang ${i}/${n}…`) });
          for (const [n, blob] of docs.entries()) {
            const nth = docs.length > 1 ? ` ${n + 1}/${docs.length}` : '';
            btn.textContent = `${kind === 'contract' ? 'Đang lưu hợp đồng' : 'Đang lưu hồ sơ'}${nth}…`;
            const up = await a.ctx.drive.uploadDoc({
              rootId: a.ctx.rootId,
              meta: meta(),
              pdf: blob,
              description: `Thu chi · ${flow} — ${input.memo}${kind === 'contract' ? ' (hợp đồng / giấy tờ liên quan)' : ''}`,
              extraAppProperties: { ketoan_tc: input.id },
            });
            uploads.push({ kind, url: up.webViewLink, name: up.name, docType: kind === 'contract' ? cType.value : undefined });
          }
        }
        btn.textContent = 'Đang ghi sổ…';
        if (edit) {
          const patch = { ...input };
          delete patch.id;
          await C.editCashTx(a.store, a.store.bookSync().company, edit, patch, accAccountsOf(a));
        } else await C.appendCashTx(a.ctx.acc, a.sid, book.company, input, 'web', accAccountsOf(a));
        for (const u of uploads) await C.addCashFile(a.store, input.id, u);
        const pdf = uploads.length > 0;
        if (input.accountId) {
          try {
            localStorage.setItem(ACC_LAST_ACCOUNT(flow), input.accountId);
          } catch {}
        }
        accDirty();
        toast(edit ? `Đã lưu thay đổi (${accMoney(amount)} ₫).` : `Đã ghi khoản ${flow === 'Chi' ? 'chi' : 'thu'} ${accMoney(amount)} ₫${pdf ? ' và lưu hồ sơ' : ''}.`, 'ok');
        pk.dispose();
        cpk.dispose();
        m.close();
        route();
      } finally {
        btn.textContent = label;
      }
    }).catch((err) => toast(err.message, 'error'));
  };
}
