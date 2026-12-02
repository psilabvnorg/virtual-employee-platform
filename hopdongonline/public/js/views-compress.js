'use strict';
/* Nén PDF / ảnh xuống dưới một dung lượng (vd. 2 MB → 1 MB, 10 MB → dưới 2 MB), ngay trên trình duyệt.
 * Dùng chung logic với app Doc Vault: DocVault.compressImage / compressPdf (docvault-core).
 * pdf.js (js/vendor/pdfjs, bản legacy) chỉ tải khi nén PDF lần đầu. Mục tiêu áp dụng cho TỪNG tệp. */

let pdfjsReady = null;
function loadPdfJs() {
  pdfjsReady ??= import(new URL('js/vendor/pdfjs/pdf.min.js', document.baseURI).href).then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL('js/vendor/pdfjs/pdf.worker.min.js', document.baseURI).href;
    return lib;
  });
  return pdfjsReady;
}

async function viewCompress(root) {
  const C = DocVault;
  const st = { items: [], target: 1024 * 1024, custom: '', results: null };

  root.innerHTML = `
    <div class="page-h"><div><h1>Nén PDF / ảnh</h1>
      <div class="sub">Giảm dung lượng file xuống mức bạn chọn, ví dụ 10 MB → dưới 2 MB. Chạy ngay trên trình duyệt, không tải file lên đâu cả.</div></div></div>
    <div class="up-progress" data-el="progress" aria-live="polite"></div>
    <div class="cmp-layout">
      <section class="card up-step" data-step="1"><h2 class="step-h"><span class="n">1</span>Chọn file</h2>
        <label class="dropzone" data-el="drop">
          <input type="file" accept="application/pdf,.pdf,image/*" multiple hidden>
          <div class="dz-stack"><i></i><i></i><i></i></div>
          <b>Kéo thả PDF hoặc ảnh vào đây, hoặc bấm để chọn</b>
          <span class="muted small">Chọn được nhiều file cùng lúc (PDF, JPG, PNG, WebP).</span>
        </label>
        <div class="cmp-list" data-el="list"></div>
        <button class="btn block step-next" type="button" data-next="2" disabled>Tiếp: chọn dung lượng →</button>
      </section>
      <section class="card cmp-side up-step" data-step="2"><h2 class="step-h"><span class="n">2</span>Chọn dung lượng &amp; nén <span class="muted small" style="font-weight:400">— mỗi file</span></h2>
        <div class="cmp-targets" data-el="targets"></div>
        <label class="f" style="margin-top:12px"><span>Hoặc nhập (MB)</span><input type="text" inputmode="decimal" data-el="custom" placeholder="vd. 1.5"></label>
        <p class="small muted" data-el="note">Mỗi file được giữ rõ nét nhất có thể mà vẫn nhỏ hơn mục tiêu.</p>
        <button class="btn primary block" data-act="run" disabled>Nén</button>
        <div data-el="after"></div>
      </section>
    </div>`;

  const el = (n) => $(`[data-el=${n}]`, root);

  // Bước đang làm sáng, bước sau mờ, bước trước ✓ (giống trang Lưu tài liệu). Bấm / focus vào bước nào thì bước đó sáng.
  const steps = [...root.querySelectorAll('.up-step')];
  let step = 0;
  const setStep = (n) => {
    step = n;
    for (const sec of steps) {
      const k = Number(sec.dataset.step);
      sec.classList.toggle('active', k === n);
      sec.classList.toggle('done', k < n || (k === n && !!st.results));
      sec.classList.toggle('todo', k > n);
    }
    el('progress').innerHTML = st.results
      ? `<b>Hoàn tất</b><span class="bars">${steps.map(() => '<i class="on"></i>').join('')}</span><span class="muted">File đã nén xong, bấm Tải về</span>`
      : `<b>Bước ${n}/${steps.length}</b><span class="bars">${steps.map((_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span><span class="muted">${n < steps.length ? `còn ${steps.length - n} bước` : 'Bước cuối'}</span>`;
  };
  for (const sec of steps) {
    const go = () => step !== Number(sec.dataset.step) && setStep(Number(sec.dataset.step));
    sec.addEventListener('pointerdown', go);
    sec.addEventListener('focusin', go);
  }
  $('[data-next="2"]', root).onclick = () => setStep(2);
  const fileInput = $('input[type=file]', root);
  const goal = () => {
    const v = Math.round(parseFloat(String(st.custom).replace(',', '.')) * 1024 * 1024);
    return st.custom && v > 0 ? v : st.target;
  };
  const defaultTarget = (max) =>
    max <= 4 * 1048576 ? (max <= 1048576 ? 500 * 1024 : 1048576) : max <= 20 * 1048576 ? 2 * 1048576 : 5 * 1048576;
  const outName = (name, kind, unchanged) => (unchanged ? name : `${name.replace(/\.[^.]+$/, '') || 'tai_lieu'}_nen.${kind === 'pdf' ? 'pdf' : 'jpg'}`);

  const render = () => {
    el('targets').innerHTML = C.COMPRESS_TARGETS.map(
      (b) => `<button type="button" class="dv-chip ${!st.custom && st.target === b ? 'on' : ''}" data-t="${b}">≤ ${C.formatBytes(b)}</button>`
    ).join('');
    const hasPdf = st.items.some((x) => x.kind === 'pdf');
    el('note').textContent =
      'Mỗi file được giữ rõ nét nhất có thể mà vẫn nhỏ hơn mục tiêu.' + (hasPdf ? ' Trang PDF được vẽ lại thành ảnh: chữ trong PDF sẽ không chọn / tìm kiếm được nữa.' : '');
    $('[data-next="2"]', root).disabled = !st.items.length;
    const run = $('[data-act=run]', root);
    run.classList.toggle('hidden', !!st.results);
    run.disabled = !st.items.length;
    run.textContent = st.items.length ? `Nén ${st.items.length > 1 ? `${st.items.length} file ` : ''}xuống dưới ${C.formatBytes(goal())}` : 'Nén';
    const rows = st.results || st.items;
    el('list').innerHTML = rows
      .map((it) => {
        const r = st.results ? it : null;
        const pct = r && !r.unchanged ? Math.round((1 - r.after / r.before) * 100) : 0;
        return `<div class="cmp-row">
          <span class="cmp-ico ${it.kind}">${it.kind === 'pdf' ? 'PDF' : 'JPG'}</span>
          <div class="cmp-meta"><b>${esc(r ? r.outName : it.name)}</b>
            <span class="small">${
              r
                ? `<s class="muted">${C.formatBytes(r.before)}</s> → <b>${C.formatBytes(r.after)}</b>${
                    r.unchanged ? ' <span class="muted">· đã đủ nhỏ, giữ nguyên</span>' : !r.reached ? ' <span class="warn-t">· đã nén tối đa, vẫn lớn hơn mục tiêu</span>' : ''
                  }`
                : `<span class="muted">${C.formatBytes(it.file.size)}</span>`
            }</span></div>
          ${pct > 0 ? `<span class="cmp-pct">−${pct}%</span>` : ''}
          ${r ? `<a class="btn sm" href="${r.url}" download="${esc(r.outName)}">Tải về</a>` : ''}
        </div>`;
      })
      .join('');
    const after = el('after');
    if (st.results) {
      const before = st.results.reduce((a, r) => a + r.before, 0);
      const now = st.results.reduce((a, r) => a + r.after, 0);
      const one = st.results.length === 1 ? st.results[0] : null;
      const pct = before ? Math.round((1 - now / before) * 100) : 0;
      after.innerHTML = `<div class="cmp-done">
          <div class="cmp-big">${C.formatBytes(before)} <span>→</span> <b>${C.formatBytes(now)}</b>${pct > 0 ? `<em>−${pct}%</em>` : ''}</div>
          ${
            one
              ? `<a class="btn primary block cmp-dl" href="${one.url}" download="${esc(one.outName)}">${icon('download')}<span>Tải về<small>${esc(one.outName)} · ${C.formatBytes(one.after)}</small></span></a>`
              : `<button class="btn primary block cmp-dl" type="button" data-act="all">${icon('download')}<span>Tải tất cả ${st.results.length} file<small>${C.formatBytes(now)}</small></span></button>`
          }
          <button class="btn block" type="button" data-act="again">Đổi dung lượng, nén lại</button>
        </div>`;
      const all = $('[data-act=all]', after);
      if (all) all.onclick = () => $$('a[download]', el('list')).forEach((a, i) => setTimeout(() => a.click(), i * 300));
      $('[data-act=again]', after).onclick = () => {
        clearResults();
        render();
      };
    } else after.innerHTML = '';
    setStep(st.results ? 2 : step || 1);
  };
  const $$ = (sel, r) => [...r.querySelectorAll(sel)];

  const clearResults = () => {
    if (st.results) st.results.forEach((r) => URL.revokeObjectURL(r.url));
    st.results = null;
  };
  const addFiles = async (list) => {
    const files = [...list];
    const items = [];
    for (const f of files) {
      const pdf = C.isPdfBytes(new Uint8Array(await f.slice(0, 5).arrayBuffer()));
      if (pdf || f.type.startsWith('image/')) items.push({ file: f, name: f.name, kind: pdf ? 'pdf' : 'image' });
    }
    if (!items.length) return toast('Hãy chọn file PDF hoặc ảnh.', 'error');
    if (items.length < files.length) toast('Đã bỏ qua các file không phải PDF / ảnh.');
    clearResults();
    st.items = items;
    st.custom = '';
    el('custom').value = '';
    st.target = defaultTarget(Math.max(...items.map((x) => x.file.size)));
    render();
    setTimeout(() => setStep(2), 150);
  };

  fileInput.onchange = () => {
    if (fileInput.files.length) addFiles(fileInput.files);
    fileInput.value = '';
  };
  const drop = el('drop');
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add('over');
  };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };
  el('targets').onclick = (e) => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    st.target = Number(b.dataset.t);
    st.custom = '';
    el('custom').value = '';
    clearResults();
    render();
  };
  el('custom').oninput = (e) => {
    st.custom = e.target.value.replace(/[^\d.,]/g, '');
    clearResults();
    render();
  };

  $('[data-act=run]', root).onclick = (e) => {
    const button = e.currentTarget;
    busy(button, async () => {
      clearResults();
      const target = goal();
      const out = [];
      for (let i = 0; i < st.items.length; i++) {
        const it = st.items[i];
        const pre = st.items.length > 1 ? `${i + 1}/${st.items.length} · ` : '';
        button.textContent = `${pre}Đang nén…`;
        const onProgress = (p) => (button.textContent = p.phase === 'read' ? `${pre}Đang đọc trang ${p.done}/${p.total}…` : `${pre}Đang nén…`);
        const r = it.kind === 'pdf' ? await C.compressPdf(await loadPdfJs(), it.file, target, { onProgress }) : await C.compressImage(it.file, target, { onProgress });
        const name = outName(it.name, it.kind, r.unchanged);
        out.push({ ...it, ...r, outName: name, url: URL.createObjectURL(r.blob) });
      }
      st.results = out;
      toast(`Đã nén ${out.length} file.`, 'ok');
    }).finally(render);
  };

  render();
}
