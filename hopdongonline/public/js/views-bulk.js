'use strict';
/* Tải hàng loạt: nhiều tệp một lúc, điền thông tin như bảng tính rồi tải hết lên Google Drive.
   - Mỗi tệp là một tài liệu (một dòng). Ảnh → PDF 1 trang (ghép trên trình duyệt), PDF giữ nguyên.
   - Sửa từng ô, dán cả vùng ô copy từ Excel / Google Sheets, "điền xuống" cả cột, áp dụng cho các dòng đã chọn.
   - Tên file, thư mục, chống trùng, appProperties: dùng chung docvault-core với app Doc Vault. */

const BULK_COLS = ['category', 'docType', 'type', 'name', 'date'];
const BULK_LABELS = { category: 'Loại tài liệu', docType: 'Loại giấy tờ', type: 'Type (tag)', name: 'Tên gợi nhớ', date: 'Ngày' };

// Chuẩn hoá giá trị dán từ bảng tính: nhận id, nhãn tiếng Việt / tiếng Anh hoặc tên thư mục.
function bulkMatch(list, text, extra = (x) => []) {
  const k = DocVault.slugify(text);
  if (!k) return '';
  const hit = list.find((x) => [x.id, x.label.vi, x.label.en, ...extra(x)].some((v) => DocVault.slugify(v) === k));
  return hit ? hit.id : null;
}
function bulkDate(text) {
  const t = String(text || '').trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return `${m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}`;
  m = /^(\d{4})[/.-]?(\d{2})[/.-]?(\d{2})$/.exec(t);
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

async function viewBulk(root) {
  const C = DocVault;
  const drive = await api('GET', '/gdrive').catch(() => null);
  const connected = Boolean(drive && drive.connected);
  if (connected) await dvLoadConfig();

  const rows = []; // { id, file, category, docType, type, name, date, dateSource, status, error, result, selected }
  let seq = 1;
  let uploading = false;

  root.innerHTML = `
    <div class="page-h"><div><h1>Tải hàng loạt</h1>
      <div class="sub">Thả nhiều tệp một lúc, điền thông tin như bảng tính (dán được từ Excel / Google Sheets), rồi tải tất cả lên Google Drive.</div></div>
      <div class="actions"><a class="btn" href="#/upload">Tải từng tài liệu (ghép nhiều trang)</a></div></div>
    ${connected ? '' : `<div class="banner warn small">Chưa kết nối Google Drive. <a href="#/settings">Đăng nhập Google ở Thiết lập</a> để tải lên.</div>`}
    <label class="dropzone bulk-drop" data-el="drop">
      <input type="file" accept="image/*,application/pdf,.pdf" multiple hidden>
      <b>Kéo thả nhiều ảnh / PDF vào đây, hoặc bấm để chọn</b>
      <span class="muted small">Mỗi tệp là một tài liệu riêng: ảnh được chuyển thành PDF 1 trang, PDF giữ nguyên. Dán ảnh bằng Ctrl+V cũng được.</span>
    </label>
    <div class="card bulk-card hidden" data-el="card">
      <div class="bulk-bar" data-el="bar"></div>
      <div class="bulk-scroll"><table class="bulk-table" data-el="table"></table></div>
      <div class="bulk-foot">
        <span class="muted small" data-el="summary"></span>
        <div class="actions">
          <button class="btn sm hidden" data-act="retry">Thử lại các dòng lỗi</button>
          <button class="btn sm hidden" data-act="clear-done">Bỏ các dòng đã tải</button>
          <button class="btn primary" data-act="upload" disabled>Tải lên</button>
        </div>
      </div>
      <p class="muted small" style="margin:8px 0 0">Mẹo: chọn một ô rồi <b>Ctrl+V</b> một vùng ô copy từ Excel (các cột theo thứ tự: ${BULK_COLS.map((c) => BULK_LABELS[c]).join(' · ')}).
        Ngày nhập dạng <code>24/11/2026</code>. <b>Enter</b> / <b>↑ ↓</b> để chuyển dòng. Nút <b>⤓</b> ở tiêu đề cột: chép giá trị dòng đầu (hoặc dòng chọn đầu tiên) xuống các dòng khác.</p>
    </div>
    <datalist id="bulk-tags-all">${C.CATEGORIES.flatMap((c) => dvTags(c.id))
      .filter((t, i, a) => a.findIndex((x) => x.id === t.id) === i)
      .map((t) => `<option value="${esc(t.id)}">${esc(t.label.vi)}</option>`)
      .join('')}</datalist>`;

  const el = (n) => $(`[data-el=${n}]`, root);
  const btn = (n) => $(`[data-act=${n}]`, root);
  const editable = (r) => r.status !== 'done' && r.status !== 'uploading';
  const metaOf = (r) => ({ category: r.category, docType: r.docType, type: r.type, name: r.name, date: r.date });
  const targets = () => {
    const sel = rows.filter((r) => r.selected && editable(r));
    return sel.length ? sel : rows.filter(editable);
  };

  // ---------- vẽ bảng ----------
  const catOptions = (v) => C.CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === v ? 'selected' : ''}>${esc(c.label.vi)}</option>`).join('');
  const docOptions = (v) => C.DOC_TYPES.map((d) => `<option value="${d.id}" ${d.id === v ? 'selected' : ''}>${esc(d.label.vi)}</option>`).join('');
  const statusCell = (r) =>
    r.status === 'done'
      ? `<a class="bulk-st ok" href="${esc(r.result.webViewLink)}" target="_blank" rel="noopener" title="${esc(r.result.path)}">✓ Đã tải</a>`
      : r.status === 'uploading'
        ? '<span class="bulk-st run">Đang tải…</span>'
        : r.status === 'error'
          ? `<span class="bulk-st err" title="${esc(r.error)}">✗ Lỗi</span>`
          : '<span class="bulk-st">Chờ</span>';
  const rowHtml = (r, i) => {
    const hasDoc = C.getCategory(r.category).hasDocType;
    const dis = editable(r) ? '' : 'disabled';
    let fname = '';
    try {
      fname = r.status === 'done' ? r.result.name : C.buildFileName(metaOf(r));
    } catch {
      fname = '— ngày không hợp lệ —';
    }
    return `<tr data-row="${r.id}" class="${r.selected ? 'sel' : ''} ${r.status}">
      <td><input type="checkbox" data-sel ${r.selected ? 'checked' : ''} aria-label="Chọn dòng ${i + 1}"></td>
      <td class="muted">${i + 1}</td>
      <td class="bulk-file"><a href="${esc(r.url)}" target="_blank" rel="noopener" title="${esc(r.file.name)}"><span class="dt-ico ${r.isPdf ? 'pdf' : 'doc'}"></span>${esc(r.file.name)}</a><span class="muted small">${fmtSize(r.file.size)}</span></td>
      <td><select data-col="category" ${dis}>${catOptions(r.category)}</select></td>
      <td><select data-col="docType" ${dis || (hasDoc ? '' : 'disabled')}>${hasDoc ? docOptions(r.docType) : '<option>—</option>'}</select></td>
      <td><input data-col="type" list="bulk-tags-all" value="${esc(r.type)}" placeholder="khac" maxlength="60" ${dis}></td>
      <td><input data-col="name" value="${esc(r.name)}" placeholder="xxx" maxlength="80" ${dis}></td>
      <td><input data-col="date" type="date" value="${C.isValidYmd(r.date) ? C.ymdToIso(r.date) : ''}" ${dis} title="${r.dateSource === 'exif' ? 'Ngày chụp trong ảnh' : 'Ngày tải lên'}"></td>
      <td class="bulk-fname"><code>${esc(fname)}</code></td>
      <td>${statusCell(r)}</td>
      <td><button type="button" class="btn sm ghost" data-remove title="Bỏ dòng này" ${r.status === 'uploading' ? 'disabled' : ''}>✕</button></td>
    </tr>`;
  };
  const render = () => {
    el('card').classList.toggle('hidden', !rows.length);
    const allSel = rows.length && rows.every((r) => r.selected);
    el('table').innerHTML = `<thead><tr>
        <th><input type="checkbox" data-sel-all ${allSel ? 'checked' : ''} aria-label="Chọn tất cả"></th><th>#</th><th>Tệp</th>
        ${BULK_COLS.map((c) => `<th>${BULK_LABELS[c]} <button type="button" class="fill" data-fill="${c}" title="Chép giá trị dòng đầu xuống các dòng khác">⤓</button></th>`).join('')}
        <th>Tên file trên Drive</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody>${rows.map(rowHtml).join('')}</tbody>`;
    renderBar();
    renderFoot();
  };
  const renderFoot = () => {
    const pending = rows.filter((r) => r.status !== 'done');
    const done = rows.length - pending.length;
    const errs = rows.filter((r) => r.status === 'error').length;
    const bad = pending.filter((r) => !C.isValidYmd(r.date)).length;
    el('summary').textContent = `${rows.length} tệp · ${done} đã tải${errs ? ` · ${errs} lỗi` : ''}${bad ? ` · ${bad} dòng thiếu ngày` : ''}`;
    const up = btn('upload');
    up.disabled = uploading || !connected || !pending.length || bad > 0;
    if (!uploading) up.textContent = pending.length ? `Tải lên ${pending.length} tệp` : 'Đã tải hết';
    btn('retry').classList.toggle('hidden', uploading || !errs);
    btn('clear-done').classList.toggle('hidden', uploading || !done);
  };
  // Thanh áp dụng hàng loạt
  const renderBar = () => {
    const n = rows.filter((r) => r.selected && editable(r)).length;
    el('bar').innerHTML = `<b class="small">${n ? `Áp dụng cho ${n} dòng đã chọn` : 'Áp dụng cho tất cả dòng'}:</b>
      <select data-bar="category"><option value="">Loại tài liệu…</option>${catOptions('')}</select>
      <select data-bar="docType"><option value="">Loại giấy tờ…</option>${docOptions('')}</select>
      <input data-bar="type" list="bulk-tags-all" placeholder="Type…" maxlength="60">
      <input data-bar="name" placeholder="Tên gợi nhớ…" maxlength="80">
      <input data-bar="date" type="date">
      <button class="btn sm" type="button" data-act="apply">Áp dụng</button>`;
    $('[data-act=apply]', root).onclick = () => {
      const v = Object.fromEntries($$('[data-bar]', el('bar')).map((i) => [i.dataset.bar, i.value.trim()]));
      if (!Object.values(v).some(Boolean)) return toast('Chọn hoặc nhập ít nhất một giá trị.', 'error');
      for (const r of targets()) {
        if (v.category) setCell(r, 'category', v.category);
        if (v.docType) setCell(r, 'docType', v.docType);
        if (v.type) setCell(r, 'type', v.type);
        if (v.name) setCell(r, 'name', v.name);
        if (v.date) setCell(r, 'date', v.date.replace(/-/g, ''));
      }
      render();
      toast('Đã áp dụng.', 'ok');
    };
  };

  // ---------- ghi một ô ----------
  function setCell(r, col, value) {
    if (!editable(r)) return false;
    if (col === 'category') {
      if (!C.isCategoryId(value)) return false;
      r.category = value;
      if (!C.getCategory(value).hasDocType) r.docType = null;
      else if (!r.docType) r.docType = 'khac';
    } else if (col === 'docType') {
      if (!C.getCategory(r.category).hasDocType || !C.isDocTypeId(value)) return false;
      r.docType = value;
    } else if (col === 'type') r.type = C.slugify(value);
    else if (col === 'name') r.name = String(value).trim().slice(0, 80);
    else if (col === 'date') {
      if (!C.isValidYmd(value)) return false;
      r.date = value;
    }
    if (r.status === 'error') r.status = 'idle';
    return true;
  }
  // Giá trị dán / nhập dạng chữ → giá trị ô.
  const parseCell = (col, text) =>
    col === 'category'
      ? bulkMatch(C.CATEGORIES, text, (c) => [c.folder])
      : col === 'docType'
        ? bulkMatch(C.DOC_TYPES, text)
        : col === 'date'
          ? bulkDate(text)
          : text;

  const rowOf = (node) => rows.find((r) => String(r.id) === node.closest('tr').dataset.row);
  const table = el('table');
  table.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-sel-all]')) rows.forEach((r) => (r.selected = t.checked));
    else if (t.matches('[data-sel]')) rowOf(t).selected = t.checked;
    else if (t.dataset.col) {
      const r = rowOf(t);
      const v = t.dataset.col === 'date' ? t.value.replace(/-/g, '') : t.value;
      if (!setCell(r, t.dataset.col, v) && t.dataset.col === 'date') r.date = '';
    }
    render();
  });
  // Cập nhật tên file xem trước ngay khi gõ (không vẽ lại cả bảng để không mất con trỏ).
  table.addEventListener('input', (e) => {
    const t = e.target;
    if (!['type', 'name'].includes(t.dataset.col)) return;
    const r = rowOf(t);
    setCell(r, t.dataset.col, t.value);
    try {
      $('.bulk-fname code', t.closest('tr')).textContent = C.buildFileName(metaOf(r));
    } catch {}
  });
  table.addEventListener('click', (e) => {
    const fill = e.target.closest('[data-fill]');
    if (fill) {
      const col = fill.dataset.fill;
      const list = targets();
      const src = rows.find((r) => r.selected) || rows[0];
      let n = 0;
      for (const r of list) if (r !== src && setCell(r, col, col === 'category' ? src.category : src[col] || '')) n++;
      render();
      return toast(`Đã chép "${BULK_LABELS[col]}" xuống ${n} dòng.`, 'ok');
    }
    if (e.target.closest('[data-remove]')) {
      const r = rowOf(e.target);
      URL.revokeObjectURL(r.url);
      rows.splice(rows.indexOf(r), 1);
      render();
    }
  });
  // Enter / ↑ ↓: sang ô cùng cột ở dòng dưới / trên, như bảng tính.
  table.addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t.dataset.col || !['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    if (t.tagName === 'SELECT' && e.key !== 'Enter') return;
    e.preventDefault();
    t.dispatchEvent(new Event('change', { bubbles: true }));
    const i = rows.indexOf(rowOf(t)) + (e.key === 'ArrowUp' ? -1 : 1);
    const next = rows[i] && $(`tr[data-row="${rows[i].id}"] [data-col="${t.dataset.col}"]`, table);
    if (next) next.focus();
  });
  // Dán một vùng ô từ Excel / Google Sheets: bắt đầu từ ô đang chọn, sang phải theo thứ tự cột, xuống dưới theo dòng.
  table.addEventListener('paste', (e) => {
    const t = e.target;
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!t.dataset.col || !text || !/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const matrix = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((line) => line.split('\t'));
    const r0 = rows.indexOf(rowOf(t));
    const c0 = BULK_COLS.indexOf(t.dataset.col);
    let ok = 0;
    let bad = 0;
    matrix.forEach((cells, dr) => {
      const r = rows[r0 + dr];
      if (!r) return;
      cells.forEach((cell, dc) => {
        const col = BULK_COLS[c0 + dc];
        if (!col || cell.trim() === '') return;
        const v = parseCell(col, cell);
        if (v !== null && setCell(r, col, v)) ok++;
        else bad++;
      });
    });
    render();
    toast(`Đã dán ${ok} ô${bad ? `, ${bad} ô không hiểu được (bỏ qua)` : ''}.`, bad ? '' : 'ok');
  });

  // ---------- thêm tệp ----------
  async function addFiles(list) {
    const files = [...list].filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.(pdf|jpe?g|png|webp|heic|heif)$/i.test(f.name));
    if (!files.length) return toast('Hãy chọn ảnh hoặc tệp PDF.', 'error');
    files.sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }));
    const last = rows[rows.length - 1];
    for (const file of files) {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      const exif = isPdf ? null : await C.readExifDateFromBlob(file);
      rows.push({
        id: seq++, file, isPdf, url: URL.createObjectURL(file),
        // Dòng mới lấy loại tài liệu / loại giấy tờ / type của dòng cuối (thường cùng một đợt giấy tờ).
        category: last ? last.category : 'hop_dong_va_hoa_don',
        docType: last ? last.docType : 'hoa_don',
        type: last ? last.type : '',
        name: '',
        date: exif || C.toYmd(new Date()),
        dateSource: exif ? 'exif' : 'upload',
        status: 'idle', selected: false,
      });
    }
    render();
    toast(`Đã thêm ${files.length} tệp.`, 'ok');
  }
  const input = $('input[type=file]', el('drop'));
  input.onchange = () => {
    addFiles(input.files);
    input.value = '';
  };
  const drop = el('drop');
  for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });
  const onPaste = (e) => {
    if (!root.isConnected) return document.removeEventListener('paste', onPaste);
    const files = [...(e.clipboardData ? e.clipboardData.files : [])];
    if (!files.length || e.target.closest('.bulk-table')) return;
    e.preventDefault();
    addFiles(files);
  };
  document.addEventListener('paste', onPaste);

  // ---------- tải lên ----------
  const upload = (only) =>
    busy(btn('upload'), async () => {
      const list = rows.filter((r) => r.status !== 'done' && (!only || only(r)));
      const bad = list.find((r) => !C.isValidYmd(r.date));
      if (bad) return toast(`Dòng ${rows.indexOf(bad) + 1}: ngày không hợp lệ.`, 'error');
      uploading = true;
      try {
        // Lấy quyền Google trước (bản lite mở cửa sổ đăng nhập, phải ngay khi bấm).
        const { drive: d, rootId } = await dvDrive();
        const cache = new Map();
        let n = 0;
        // Tải lần lượt: các tệp cùng thư mục được đặt tên _2, _3… đúng thứ tự, không trùng nhau.
        for (const r of list) {
          r.status = 'uploading';
          btn('upload').textContent = `Đang tải ${++n}/${list.length}…`;
          render();
          try {
            const pdf = r.isPdf ? r.file : await C.imagesToPdf([{ blob: r.file, name: r.file.name }]);
            r.result = await d.uploadDoc({ rootId, meta: metaOf(r), pdf, cache, description: `Hợp Đồng Online (tải hàng loạt). Tệp gốc: ${r.file.name}` });
            r.status = 'done';
            r.selected = false;
          } catch (err) {
            r.status = 'error';
            r.error = err.message;
          }
        }
        const errs = list.filter((r) => r.status === 'error').length;
        toast(errs ? `Đã tải ${list.length - errs}/${list.length} tệp, ${errs} lỗi — rê chuột vào "✗ Lỗi" để xem lý do.` : `Đã tải ${list.length} tệp lên Google Drive.`, errs ? 'error' : 'ok');
      } finally {
        uploading = false;
        render();
      }
    });
  btn('upload').onclick = () => upload();
  btn('retry').onclick = () => upload((r) => r.status === 'error');
  btn('clear-done').onclick = () => {
    for (const r of rows.filter((x) => x.status === 'done')) URL.revokeObjectURL(r.url);
    rows.splice(0, rows.length, ...rows.filter((r) => r.status !== 'done'));
    render();
  };

  render();
}
