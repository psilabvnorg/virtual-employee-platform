'use strict';
/* Lưu tài liệu: cùng luồng với app Doc Vault trên điện thoại, dùng chung docvault-core (window.DocVault).
   Loại tài liệu → ảnh / PDF (thả, dán, chọn nhiều) → sắp xếp, xoay trang → gắn tag → ghép PDF trên trình duyệt
   → tải thẳng lên Google Drive, đặt tên và xếp thư mục theo đúng quy tắc chung.
   Gộp luôn trang "Ảnh → PDF" cũ: vẫn tải PDF về máy, lưu vào kho hợp đồng / hoá đơn, OCR được. */

const MAX_UPLOAD = 25 * 1024 * 1024;

function fmtSize(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
const todayYmd = () => DocVault.toYmd(new Date());

/**
 * Khối "Trang tài liệu" dùng chung (Lưu tài liệu, Kế toán → Thêm hoá đơn): kéo thả / bấm chọn nhiều ảnh,
 * dán ảnh bằng Ctrl+V, hoặc 1 file PDF; xem trước, đổi thứ tự, xoay, xoá trang; ghép ảnh thành 1 PDF.
 * `multiPdf` (thu chi): chọn được nhiều PDF, cộng thêm ảnh — mỗi PDF là một file riêng (xem toDocs), ảnh ghép thành một.
 * onChange(reason): 'add' | 'edit' | 'clear' — sau mỗi lần trang thay đổi.
 */
let docPagesSeq = 0;
function docPagesPicker(container, { onChange = () => {}, multiPdf = false } = {}) {
  const C = DocVault;
  const uid = `pk${++docPagesSeq}`;
  const pk = { items: [], picked: null, pdfs: [] }; // items: { id, file, url, rotate } · picked: File PDF có sẵn · pdfs: nhiều PDF (multiPdf)
  let nextId = 1;
  let dragId = null;
  container.innerHTML = `
    <label class="dropzone" data-pk="drop">
      <input type="file" accept="image/*,application/pdf,.pdf" multiple hidden>
      <div class="dz-stack"><i></i><i></i><i></i></div>
      <b>Kéo thả ảnh hoặc ${multiPdf ? 'các' : 'một'} file PDF vào đây, hoặc bấm để chọn</b>
      <span class="muted small">Chọn nhiều ảnh cùng lúc (JPG, PNG, WebP), <b>dán ảnh bằng Ctrl+V</b>, hoặc chọn ${multiPdf ? 'một hay nhiều file PDF có sẵn (mỗi file lưu riêng)' : 'một file PDF có sẵn'}.</span>
    </label>
    <div class="scan-bar hidden" data-pk="bar">
      <label class="small muted" for="${uid}-sort">Sắp xếp</label>
      <select id="${uid}-sort" data-pk="sort">
        <option value="">Chọn cách sắp xếp…</option>
        <option value="name">Tên tệp A → Z</option>
        <option value="name-desc">Tên tệp Z → A</option>
        <option value="time">Thời gian: cũ → mới</option>
        <option value="time-desc">Thời gian: mới → cũ</option>
        <option value="reverse">Đảo ngược thứ tự hiện tại</option>
      </select>
      <span class="muted small">Hoặc kéo thả từng ảnh để đổi chỗ.</span>
    </div>
    <div class="thumbs" data-pk="thumbs"></div>
    <div data-pk="picked"></div>`;
  const el = (name) => $(`[data-pk=${name}]`, container);
  const thumbs = el('thumbs');
  const fileInput = $('input[type=file]', container);

  const render = () => {
    thumbs.innerHTML = pk.items
      .map(
        (it, i) => `<div class="thumb-card" draggable="true" data-id="${it.id}">
          <span class="no">${i + 1}</span>
          <div class="pic"><img alt="${esc(it.file.name)}" src="${it.url}" style="rotate:${it.rotate}deg"></div>
          <div class="nm" title="${esc(it.file.name)}">${esc(it.file.name)}</div>
          <div class="tools">
            <button type="button" data-do="left" title="Đưa lên trước" ${i === 0 ? 'disabled' : ''}>←</button>
            <button type="button" data-do="rotate" title="Xoay 90°">⟳</button>
            <button type="button" data-do="remove" title="Bỏ trang này">✕</button>
            <button type="button" data-do="right" title="Đưa ra sau" ${i === pk.items.length - 1 ? 'disabled' : ''}>→</button>
          </div></div>`
      )
      .join('');
    el('picked').innerHTML = pk.picked
      ? `<div class="pdf-done"><div class="pdf-ico">PDF</div><div><b>${esc(pk.picked.name)}</b><div class="muted small">${fmtSize(pk.picked.size)} · dùng nguyên file PDF này</div></div>
         <button class="btn sm" type="button" data-pk="unpick" style="margin-left:auto">Bỏ chọn</button></div>`
      : pk.pdfs
          .map(
            (f, i) => `<div class="pdf-done"><div class="pdf-ico">PDF</div><div><b>${esc(f.name)}</b><div class="muted small">${fmtSize(f.size)} · dùng nguyên file PDF này</div></div>
         <button class="btn sm" type="button" data-unpdf="${i}" style="margin-left:auto">Bỏ chọn</button></div>`
          )
          .join('');
    $$('[data-unpdf]', container).forEach((b) => (b.onclick = () => { pk.pdfs.splice(Number(b.dataset.unpdf), 1); changed('edit'); }));
    const unpick = el('unpick');
    if (unpick) unpick.onclick = () => { pk.picked = null; changed('edit'); };
    el('bar').classList.toggle('hidden', pk.items.length < 2);
  };
  const changed = (reason) => {
    render();
    onChange(reason);
  };

  // Xếp theo tên có số (IMG_2 trước IMG_10) để đúng thứ tự chụp.
  const addImages = (imgs) => {
    imgs.sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }));
    for (const file of imgs) pk.items.push({ id: nextId++, file, url: URL.createObjectURL(file), rotate: 0 });
  };

  const addFiles = (fileList) => {
    const files = [...fileList];
    const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    const isImg = (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name);
    const pdfs = files.filter(isPdf);
    const pdf = pdfs[0];
    if (multiPdf) {
      const imgs = files.filter((f) => !isPdf(f) && isImg(f));
      if (!pdfs.length && !imgs.length) return toast('Hãy chọn tệp ảnh hoặc PDF.', 'error');
      if (pdfs.some((f) => f.size > MAX_UPLOAD * 4)) return toast('File PDF quá lớn.', 'error');
      pk.pdfs.push(...pdfs);
      addImages(imgs);
    } else if (pdf) {
      if (pdf.size > MAX_UPLOAD * 4) return toast('File PDF quá lớn.', 'error');
      pk.items.splice(0).forEach((it) => URL.revokeObjectURL(it.url));
      pk.picked = pdf;
      if (files.length > 1) toast(`Ô này chỉ nhận một file PDF: dùng “${pdf.name}”, bỏ qua ${files.length - 1} file còn lại.`, 'error');
    } else {
      const imgs = files.filter(isImg);
      if (!imgs.length) return toast('Hãy chọn tệp ảnh hoặc PDF.', 'error');
      pk.picked = null;
      addImages(imgs);
    }
    changed('add');
  };

  // Dán ảnh từ clipboard (Ctrl+V). Chỉ xử lý khi clipboard có ảnh, nên dán chữ vào ô nhập vẫn bình thường.
  const onPaste = (e) => {
    if (!container.isConnected) return document.removeEventListener('paste', onPaste);
    const files = [...(e.clipboardData ? e.clipboardData.files : [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    const stamp = new Date().toLocaleTimeString('vi-VN', { hour12: false }).replace(/:/g, '-');
    addFiles(files.map((f, i) => new File([f], `Ảnh dán ${stamp}${files.length > 1 ? ` (${i + 1})` : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type, lastModified: Date.now() })));
    toast(`Đã dán ${files.length} ảnh.`, 'ok');
  };
  document.addEventListener('paste', onPaste);

  fileInput.onchange = () => {
    addFiles(fileInput.files);
    fileInput.value = '';
  };
  const drop = el('drop');
  for (const type of ['dragenter', 'dragover'])
    drop.addEventListener(type, (e) => {
      if (dragId !== null) return;
      e.preventDefault();
      drop.classList.add('over');
    });
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });

  el('sort').onchange = (e) => {
    const mode = e.target.value;
    if (!mode) return;
    const byName = (a, b) => a.file.name.localeCompare(b.file.name, 'vi', { numeric: true });
    const byTime = (a, b) => a.file.lastModified - b.file.lastModified || byName(a, b);
    if (mode === 'reverse') pk.items.reverse();
    else if (mode === 'name') pk.items.sort(byName);
    else if (mode === 'name-desc') pk.items.sort((a, b) => byName(b, a));
    else if (mode === 'time') pk.items.sort(byTime);
    else pk.items.sort((a, b) => byTime(b, a));
    e.target.value = '';
    changed('edit');
  };

  thumbs.onclick = (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const i = pk.items.findIndex((it) => String(it.id) === b.closest('.thumb-card').dataset.id);
    const act = b.dataset.do;
    if (act === 'rotate') pk.items[i].rotate = (pk.items[i].rotate + 90) % 360;
    else if (act === 'remove') URL.revokeObjectURL(pk.items.splice(i, 1)[0].url);
    else {
      const j = act === 'left' ? i - 1 : i + 1;
      [pk.items[i], pk.items[j]] = [pk.items[j], pk.items[i]];
    }
    changed('edit');
  };
  // Kéo thả để đổi thứ tự.
  thumbs.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.thumb-card');
    if (!card) return;
    dragId = card.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
  });
  thumbs.addEventListener('dragover', (e) => dragId !== null && e.preventDefault());
  thumbs.addEventListener('drop', (e) => {
    const target = e.target.closest('.thumb-card');
    if (dragId === null || !target || target.dataset.id === dragId) return;
    e.preventDefault();
    const from = pk.items.findIndex((it) => String(it.id) === dragId);
    const [moved] = pk.items.splice(from, 1);
    const rect = target.getBoundingClientRect();
    const to = pk.items.findIndex((it) => String(it.id) === target.dataset.id);
    pk.items.splice(to + (e.clientX > rect.left + rect.width / 2 ? 1 : 0), 0, moved);
    changed('edit');
  });
  thumbs.addEventListener('dragend', () => {
    dragId = null;
    $$('.dragging', thumbs).forEach((c) => c.classList.remove('dragging'));
  });

  Object.assign(pk, {
    addFiles,
    hasContent: () => pk.items.length > 0 || !!pk.picked || pk.pdfs.length > 0,
    /** Số trang (PDF có sẵn tính 1 cho tới khi ghép). */
    get count() {
      return pk.picked ? 1 : pk.items.length;
    },
    /** Khoá đổi khi trang đổi — để biết lúc nào phải ghép lại PDF. */
    key: () => JSON.stringify([pk.items.map((it) => [it.id, it.rotate]), pk.picked && pk.picked.name, pk.pdfs.map((f) => f.name)]),
    clear() {
      pk.items.splice(0).forEach((it) => URL.revokeObjectURL(it.url));
      pk.picked = null;
      pk.pdfs.length = 0;
      changed('clear');
    },
    /** multiPdf: các file sẽ lưu — ảnh ghép thành một PDF, mỗi PDF chọn sẵn giữ riêng. */
    async toDocs(options) {
      const merged = pk.items.length ? [(await pk.toPdf(options)).blob] : [];
      return [...merged, ...pk.pdfs];
    },
    /** Ghép thành 1 PDF: { blob, pages }. */
    async toPdf({ pageSize = 'a4', quality = 'balanced', onProgress } = {}) {
      if (pk.picked) return { blob: pk.picked, pages: C.countPdfPages(new Uint8Array(await pk.picked.arrayBuffer())) || 1 };
      const blob = await C.imagesToPdf(
        pk.items.map((it) => ({ blob: it.file, rotate: it.rotate, name: it.file.name })),
        { pageSize, quality, onProgress }
      );
      return { blob, pages: pk.items.length };
    },
  });
  render();
  return pk;
}

/**
 * Chọn tag (type) của tài liệu — dùng chung: Lưu tài liệu, Kế toán → Thêm hoá đơn.
 * Tag tự thêm lưu vào _docvault_config.json trên Drive (dùng chung app Doc Vault) khi đã kết nối Drive.
 * Không dùng <form> để nhúng được trong form khác. Trả về { value, set(v), setCategory(c) }.
 */
function docTagPicker(box, { category = 'hop_dong_va_hoa_don', value = '', connected = false, onChange = () => {} } = {}) {
  const C = DocVault;
  let cat = category;
  let cur = value;
  box.innerHTML = `<div class="dv-chips" data-tp="tags"></div>
    <div class="dv-addtag"><input type="text" maxlength="60" placeholder="Thêm tag mới…" aria-label="Thêm tag mới"><button class="btn sm" type="button">＋ Thêm</button></div>`;
  const chips = $('[data-tp=tags]', box);
  const input = $('.dv-addtag input', box);
  const addBtn = $('.dv-addtag button', box);
  const render = () => {
    const tags = dvTags(cat);
    const extra = cur && !tags.some((t) => t.id === cur) ? [{ id: cur, label: { vi: cur } }] : [];
    chips.innerHTML = [...tags, ...extra]
      .map((t) => `<button type="button" class="dv-chip ${t.id === cur ? 'on' : ''}" data-tag="${esc(t.id)}" aria-pressed="${t.id === cur}">${esc(t.label.vi)}</button>`)
      .join('');
  };
  const set = (v) => {
    cur = v || '';
    render();
    onChange(cur);
  };
  chips.onclick = (e) => {
    const b = e.target.closest('[data-tag]');
    if (b) set(cur === b.dataset.tag ? '' : b.dataset.tag);
  };
  const add = () => {
    const label = input.value.trim();
    if (!label) return;
    busy(addBtn, async () => {
      if (connected) {
        const { drive: d, rootId } = await dvDrive();
        const r = await C.addTag(d, rootId, cat, label);
        dv.config = r.config;
        set(r.tag.id);
        toast(`Đã thêm tag “${label}” (dùng chung với app Doc Vault).`, 'ok');
      } else set(C.slugify(label));
      input.value = '';
    });
  };
  addBtn.onclick = add;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    }
  });
  render();
  return {
    get value() {
      return cur;
    },
    set,
    /** Đổi loại tài liệu: tag khác nhau theo loại nên bỏ tag đang chọn. */
    setCategory(c) {
      cat = c;
      set('');
    },
  };
}

async function viewUpload(root, params, query) {
  const C = DocVault;
  const drive = await api('GET', '/gdrive').catch(() => null);
  const connected = Boolean(drive && drive.connected);
  if (connected) await dvLoadConfig();

  const st = {
    category: C.isCategoryId(query.category) ? query.category : 'hop_dong_va_hoa_don',
    docType: C.isDocTypeId(query.docType) ? query.docType : 'hoa_don',
    type: C.slugify(query.type || ''),
    name: query.name || '',
    date: C.isValidYmd(query.date) ? query.date : null, // null: dùng ngày gợi ý
    suggested: { date: todayYmd(), source: 'upload' },
    built: null, // { file, url, pages, key }
  };
  let ocrRunning = false;

  root.innerHTML = `
    <div class="page-h"><div><h1>Lưu tài liệu</h1>
      <div class="sub">Ảnh chụp, bản scan hoặc PDF có sẵn → ghép 1 PDF → gắn tag → lưu vào Google Drive, đặt tên và xếp thư mục giống hệt app Doc Vault trên điện thoại.</div></div></div>
    ${
      connected
        ? ''
        : `<div class="banner warn small">Chưa kết nối Google Drive: vẫn tạo PDF, tải về máy hoặc lưu vào kho được. <a href="#/settings">Kết nối ở Thiết lập</a> để tải thẳng lên Drive.</div>`
    }
    <div class="up-progress" data-el="progress" aria-live="polite"></div>
    <div class="up-flow">
      <div class="up-col">
        <section class="card up-step" data-step="1"><h2 class="step-h"><span class="n">1</span>Loại tài liệu</h2>
          <div class="dv-cats" data-el="cats"></div>
          <div data-el="doctypes"></div>
          <button class="btn block step-next" type="button" data-next="2">Tiếp: chọn trang →</button>
        </section>
      </div>
      <div class="up-col">
        <section class="card up-step" data-step="2"><h2 class="step-h"><span class="n">2</span>Trang tài liệu</h2>
          <div data-el="pages"></div>
          <button class="btn block step-next" type="button" data-next="3" disabled>Tiếp: gắn tag &amp; tải lên →</button>
        </section>
        <div class="card hidden" data-el="ocr"></div>
      </div>
      <div class="up-col">
        <section class="card up-step" data-step="3"><h2 class="step-h"><span class="n">3</span>Gắn tag &amp; tải lên <span class="muted small" style="font-weight:400">— tag tuỳ chọn</span></h2>
          <div class="small muted" style="margin-bottom:6px">Loại (type)</div>
          <div data-el="tagpick"></div>
          <label class="f"><span>Tên gợi nhớ</span><input type="text" data-el="name" maxlength="80" placeholder="vd. buffet sen, mec trang 30B50112"></label>
          <label class="f"><span>Ngày</span><input type="date" data-el="date"><span class="small muted" data-el="date-hint"></span></label>
          <div class="dv-preview">
            <div class="small muted">Tên file trên Drive</div><code data-el="fname"></code>
            <div class="small muted" style="margin-top:6px">Thư mục</div><code data-el="folder"></code>
          </div>
          <details class="small" style="margin:10px 0"><summary>Tuỳ chọn PDF</summary>
            <label class="f"><span>Khổ trang</span><select data-el="size"><option value="a4">A4 (tự xoay dọc/ngang theo ảnh)</option><option value="image">Vừa khít từng ảnh</option></select></label>
            <label class="f"><span>Chất lượng</span><select data-el="quality">${Object.entries(C.PDF_QUALITY)
              .map(([k, q]) => `<option value="${k}" ${k === 'balanced' ? 'selected' : ''}>${q.label.vi}</option>`)
              .join('')}</select></label>
          </details>
          <button class="btn primary block" data-act="upload" disabled>Tải lên Google Drive</button>
          <button class="btn block" data-act="skip" disabled style="margin-top:8px" title="Không gắn tag: type = khac, tên = xxx">Bỏ qua tag và tải lên</button>
          <div class="actions" style="margin-top:10px">
            <button class="btn sm" data-act="download" disabled>Tải PDF về máy</button>
            <button class="btn sm ${HDO.lite ? 'hidden' : ''}" data-act="to-contract" disabled>Lưu vào kho hợp đồng</button>
            <button class="btn sm ${HDO.lite ? 'hidden' : ''}" data-act="to-invoice" disabled>Lưu thành hoá đơn</button>
            <button class="btn sm ai ${HDO.lite ? 'hidden' : ''}" data-act="ocr" disabled>${icon('sparkles')}OCR</button>
          </div>
          ${
            HDO.lite
              ? ''
              : `<div class="muted small" style="margin-top:6px">Lưu vào kho thì phần mềm tự đồng bộ lên Drive (nếu đã kết nối), không cần tải lên lần nữa. ${
                  state.me.aiEnabled ? 'OCR dùng Claude để chép chữ trong ảnh.' : 'OCR cần API key Claude (<a href="#/settings">Thiết lập</a>).'
                }</div>`
          }
          <div class="actions" style="margin-top:10px;justify-content:space-between">
            <span class="muted small" data-el="count">Chưa có trang nào</span>
            <button class="btn sm danger hidden" data-act="clear">Xoá hết</button>
          </div>
        </section>
        <div class="card hidden" data-el="result"></div>
      </div>
    </div>`;

  const el = (name) => $(`[data-el=${name}]`, root);
  const btn = (name) => $(`[data-act=${name}]`, root);

  const meta = (skip = false) => ({
    category: st.category,
    docType: st.docType,
    type: skip ? '' : st.type,
    name: skip ? '' : st.name,
    date: st.date || st.suggested.date,
  });
  let pk; // docPagesPicker — tạo ở bước 2
  const hasContent = () => pk.hasContent();

  // ---------- bước đang làm: sáng; bước sau: mờ; bước trước: ✓. Bấm / focus vào bước nào thì bước đó sáng. ----------
  const steps = [...root.querySelectorAll('.up-step')];
  let step = 0;
  const setStep = (n) => {
    if (n === step) return;
    step = n;
    for (const sec of steps) {
      const k = Number(sec.dataset.step);
      sec.classList.toggle('active', k === n);
      sec.classList.toggle('done', k < n);
      sec.classList.toggle('todo', k > n);
    }
    const left = steps.length - n;
    el('progress').innerHTML = `<b>Bước ${n}/${steps.length}</b><span class="bars">${steps.map((_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span><span class="muted">${left ? `còn ${left} bước` : 'Bước cuối'}</span>`;
  };
  for (const sec of steps) {
    const go = () => setStep(Number(sec.dataset.step));
    sec.addEventListener('pointerdown', go);
    sec.addEventListener('focusin', go);
  }
  root.querySelectorAll('[data-next]').forEach((b) => {
    b.onclick = () => {
      const n = Number(b.dataset.next);
      setStep(n);
      steps[n - 1].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
  });
  const dropBuilt = () => {
    if (st.built) URL.revokeObjectURL(st.built.url);
    st.built = null;
  };

  // ---------- 1. loại tài liệu ----------
  const renderCats = () => {
    el('cats').innerHTML = C.CATEGORIES.map(
      (c) => `<button type="button" class="dv-cat ${c.id === st.category ? 'on' : ''}" data-cat="${c.id}"><span class="i">${c.icon}</span><b>${esc(c.label.vi)}</b><span class="small muted">${esc(c.hint.vi)}</span></button>`
    ).join('');
    const cat = C.getCategory(st.category);
    el('doctypes').innerHTML = cat.hasDocType
      ? `<div class="small muted" style="margin:12px 0 6px">Loại giấy tờ</div><div class="dv-chips">${C.DOC_TYPES.map(
          (d) => `<button type="button" class="dv-chip ${d.id === st.docType ? 'on' : ''}" data-doctype="${d.id}">${d.icon} ${esc(d.label.vi)}</button>`
        ).join('')}</div>`
      : '';
  };
  el('cats').onclick = (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    const changed = st.category !== b.dataset.cat;
    st.category = b.dataset.cat;
    renderCats();
    if (changed) tags.setCategory(st.category); // tag khác nhau theo category
    renderPreview();
    if (!C.getCategory(st.category).hasDocType) setTimeout(() => setStep(2), 150); // không có loại giấy tờ → xong bước 1
  };
  el('doctypes').onclick = (e) => {
    const b = e.target.closest('[data-doctype]');
    if (!b) return;
    st.docType = b.dataset.doctype;
    renderCats();
    renderPreview();
    setTimeout(() => setStep(2), 150);
  };

  // ---------- 3. tag ----------
  const tags = docTagPicker(el('tagpick'), {
    category: st.category,
    value: st.type,
    connected,
    onChange: (v) => {
      st.type = v;
      renderPreview();
    },
  });
  el('name').value = st.name;
  el('name').oninput = (e) => {
    st.name = e.target.value;
    renderPreview();
  };
  el('date').onchange = (e) => {
    const v = e.target.value.replace(/-/g, '');
    st.date = C.isValidYmd(v) ? v : null;
    renderPreview();
  };

  const renderPreview = () => {
    const m = meta();
    el('fname').textContent = C.buildFileName(m);
    el('folder').textContent = `${connected ? drive.rootName : 'PSI_DOCS'} / ${C.folderPath(m).join(' / ')}`;
    el('date').value = C.ymdToIso(m.date);
    el('date-hint').textContent = st.date ? '' : st.suggested.source === 'exif' ? 'Ngày chụp (EXIF của ảnh đầu tiên)' : 'Hôm nay (ngày tải lên)';
  };

  // ---------- 2. trang ----------
  const renderPages = () => {
    const any = hasContent();
    for (const a of ['upload', 'skip', 'download', 'to-contract', 'to-invoice']) btn(a).disabled = !any;
    btn('ocr').disabled = !pk.items.length || ocrRunning;
    btn('upload').disabled = !any || !connected;
    btn('skip').disabled = !any || !connected;
    btn('clear').classList.toggle('hidden', !any);
    $('[data-next="3"]', root).disabled = !any;
    el('count').textContent = pk.picked
      ? `1 file PDF · ${fmtSize(pk.picked.size)}`
      : pk.items.length
        ? `${pk.items.length} trang · ${fmtSize(pk.items.reduce((a, it) => a + it.file.size, 0))}`
        : 'Chưa có trang nào';
  };

  const suggestDate = async () => {
    const first = pk.items[0];
    const exif = first ? await C.readExifDateFromBlob(first.file) : null;
    st.suggested = exif ? { date: exif, source: 'exif' } : { date: todayYmd(), source: 'upload' };
    renderPreview();
  };

  pk = docPagesPicker(el('pages'), {
    onChange: (reason) => {
      dropBuilt();
      if (reason === 'add') el('result').classList.add('hidden');
      renderPages();
      suggestDate();
      if (reason === 'add') setTimeout(() => setStep(3), 150);
    },
  });

  btn('clear').onclick = () => {
    if (!confirm('Bỏ toàn bộ trang đã chọn?')) return;
    pk.clear();
  };

  // ---------- ghép PDF ----------
  // Ghép lại khi trang hoặc tuỳ chọn PDF đổi; tên file theo tag hiện tại.
  const buildPdf = async (button) => {
    const m = meta();
    const fileName = C.buildFileName(m);
    const key = JSON.stringify([pk.key(), el('size').value, el('quality').value]);
    if (!st.built || st.built.key !== key) {
      dropBuilt();
      const label = button ? button.textContent : '';
      const { blob, pages } = await pk.toPdf({
        pageSize: el('size').value,
        quality: el('quality').value,
        onProgress: (i, n) => button && (button.textContent = `Đang ghép trang ${i}/${n}…`),
      });
      if (button) button.textContent = label;
      st.built = { blob, pages, key, url: URL.createObjectURL(blob) };
    }
    return { file: new File([st.built.blob], fileName, { type: 'application/pdf' }), pages: st.built.pages, meta: m };
  };

  // ---------- tải lên Drive ----------
  const upload = (button, skip) =>
    busy(button, async () => {
      const label = button.textContent;
      try {
        const { drive: d, rootId } = await dvDrive();
        const { file, pages } = await buildPdf(button);
        const m = meta(skip);
        button.textContent = 'Đang tải lên Drive…';
        const up = await d.uploadDoc({ rootId, meta: m, pdf: file, description: 'Hợp Đồng Online (Lưu tài liệu)' });
        showResult(up, pages, m);
        toast('Đã lưu lên Google Drive.', 'ok');
      } finally {
        button.textContent = label;
      }
    });
  btn('upload').onclick = (e) => upload(e.currentTarget, false);
  btn('skip').onclick = (e) => upload(e.currentTarget, true);

  const showResult = (up, pages, m) => {
    const box = el('result');
    box.classList.remove('hidden');
    const contractSet = C.getCategory(m.category).hasDocType;
    box.innerHTML = `<h2>Đã lưu lên Google Drive</h2>
      <div class="pdf-done"><div class="pdf-ico">PDF</div><div><b style="word-break:break-all">${esc(up.name)}</b><div class="muted small">${pages} trang · ${esc(up.path)}</div></div></div>
      <div class="stack">
        <a class="btn primary" href="${esc(up.webViewLink)}" target="_blank" rel="noopener">Mở trên Drive</a>
        ${contractSet && m.docType !== 'hoa_don' ? '<button class="btn" data-act="same-invoice">Tiếp cùng hợp đồng → Hoá đơn</button>' : ''}
        ${contractSet ? '<button class="btn" data-act="same-other">Giấy tờ khác cùng bộ (giữ tên, tag)</button>' : ''}
        <button class="btn" data-act="new">Tài liệu mới</button>
      </div>`;
    // Giữ name + type để hoá đơn và hợp đồng của cùng một khoản chi có tên khớp nhau.
    const next = (docType) => {
      if (docType) st.docType = docType;
      st.date = null;
      box.classList.add('hidden');
      pk.clear();
      renderCats();
      setStep(2);
      $('[data-pk=drop]', root).scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    const on = (name, fn) => {
      const b = $(`[data-act=${name}]`, box);
      if (b) b.onclick = fn;
    };
    on('same-invoice', () => next('hoa_don'));
    on('same-other', () => next(null));
    on('new', () => {
      st.name = '';
      el('name').value = '';
      tags.set('');
      next(null);
      setStep(1);
    });
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  // ---------- các cách lưu khác (từ trang "Ảnh → PDF" cũ) ----------
  btn('download').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const { file } = await buildPdf(e.currentTarget);
      const a = document.createElement('a');
      a.href = st.built.url;
      a.download = file.name;
      a.click();
      toast(`Đã tạo PDF (${fmtSize(file.size)}).`, 'ok');
    });
  const tooBig = (file) => {
    if (file.size <= MAX_UPLOAD) return false;
    toast('Tệp vượt 25MB nên chưa lưu được vào kho. Hãy chọn chất lượng “Nhẹ” trong Tuỳ chọn PDF rồi thử lại.', 'error');
    return true;
  };
  btn('to-contract').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const { file, meta: m } = await buildPdf(e.currentTarget);
      if (tooBig(file)) return;
      uploadModal(
        { title: st.name || file.name.replace(/\.pdf$/i, ''), type_tag: m.type, doc_name: st.name, doc_type: m.docType === 'phu_luc_hop_dong' ? 'phu_luc_hop_dong' : 'hop_dong', sign_date: C.ymdToIso(m.date) },
        (id) => go(`#/contracts/${id}`),
        file
      );
    });
  btn('to-invoice').onclick = (e) =>
    busy(e.currentTarget, async () => {
      const { file, meta: m } = await buildPdf(e.currentTarget);
      if (tooBig(file)) return;
      invoiceModal({ type_tag: m.type, doc_name: st.name, issue_date: C.ymdToIso(m.date) }, () => go('#/invoices'), file);
    });

  // ---------- OCR: gửi từng trang (tối đa 3 trang cùng lúc), ghép kết quả theo đúng thứ tự ----------
  const showOcr = (text, failed) => {
    const box = el('ocr');
    box.classList.remove('hidden');
    box.innerHTML = `<div class="draft-bar"><div><h2 style="margin:0">Văn bản nhận dạng (OCR)</h2>
        <div class="muted small">AI có thể chép sai chữ hoặc số. Hãy đối chiếu với ảnh gốc, nhất là số tiền, ngày tháng, mã số thuế.</div></div>
        <div class="actions"><button class="btn sm" data-act="ocr-copy">Sao chép</button><a class="btn sm" data-el="ocr-txt" download="van-ban-ocr.txt" href="#">Tải .txt</a>
        <button class="btn primary sm" data-act="ocr-edit">Mở trong trình soạn hợp đồng</button></div></div>
      ${failed.length ? `<div class="banner warn small">Không nhận dạng được trang: ${esc(failed.join(', '))}. Bấm OCR lại để thử lần nữa.</div>` : ''}
      <textarea class="code" data-el="ocr-text" spellcheck="false"></textarea>`;
    const area = el('ocr-text');
    area.value = text;
    $('[data-act=ocr-copy]', box).onclick = () => copyText(area.value);
    el('ocr-txt').onclick = (e) => {
      const url = URL.createObjectURL(new Blob([area.value], { type: 'text/plain;charset=utf-8' }));
      e.currentTarget.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    };
    $('[data-act=ocr-edit]', box).onclick = () => {
      state.ocrText = area.value;
      go('#/contracts/new?ocr=1');
    };
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  btn('ocr').onclick = async () => {
    const ocrBtn = btn('ocr');
    if (!state.me.aiEnabled) return toast('OCR cần API key Claude. Hãy nhập key ở trang Thiết lập.', 'error');
    if (pk.items.length > 10 && !confirm(`Nhận dạng ${pk.items.length} trang sẽ gọi AI ${pk.items.length} lần, tính phí vào API key của bạn. Tiếp tục?`)) return;
    ocrRunning = true;
    ocrBtn.disabled = true;
    const label = ocrBtn.innerHTML;
    const queue = pk.items.map((it, index) => ({ it, index }));
    const total = queue.length;
    const texts = [];
    const failed = [];
    let done = 0;
    let firstError = '';
    ocrBtn.textContent = `OCR 0/${total}…`;
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        try {
          const img = await C.imageToJpeg({ blob: job.it.file, rotate: job.it.rotate, name: job.it.file.name }, { maxDim: 2000, jpeg: 0.85 });
          let binary = '';
          for (let i = 0; i < img.bytes.length; i += 8192) binary += String.fromCharCode(...img.bytes.subarray(i, i + 8192));
          const r = await api('POST', '/ai/ocr', { image: btoa(binary) });
          texts[job.index] = r.text + (r.truncated ? '\n[trang quá dài, phần cuối bị cắt]' : '');
        } catch (err) {
          failed.push(job.index + 1);
          firstError ||= err.message;
          texts[job.index] = `[Trang ${job.index + 1}: chưa nhận dạng được]`;
        }
        done++;
        ocrBtn.textContent = `OCR ${done}/${total}…`;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    ocrRunning = false;
    ocrBtn.innerHTML = label;
    if (!root.isConnected) return;
    renderPages();
    if (failed.length === total) return toast(firstError || 'Không nhận dạng được trang nào.', 'error');
    showOcr(texts.join('\n\n'), failed.sort((a, b) => a - b));
    toast(`Đã nhận dạng ${total - failed.length}/${total} trang.`, failed.length ? '' : 'ok');
  };

  renderCats();
  renderPages();
  renderPreview();
  setStep(query.category || query.docType ? 2 : 1);
}
