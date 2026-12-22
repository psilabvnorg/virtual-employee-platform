'use strict';
/* Đọc hoá đơn bằng AI (api/extract → Claude) rồi điền sẵn form thu chi / hoá đơn.
 * Chỉ điền ô người dùng chưa sửa; không tự lưu, không chặn nút Lưu. Logic kiểm tra ở docvault-core (extract.ts). */

const ACC_OCR_OFF = 'hdo-ocr-off';
const accOcrEnabled = () => {
  try {
    return !localStorage.getItem(ACC_OCR_OFF);
  } catch {
    return true;
  }
};
/** HDO_CONFIG.extractUrl: '' = tự chọn, 'off' = tắt. */
function accOcrUrl() {
  const c = HDO_CONFIG.extractUrl;
  if (c) return c === 'off' ? '' : c;
  return location.pathname.includes('/online-contract/') ? '/api/extract' : DocVault.DEFAULT_EXTRACT_URL;
}

async function accOcrJpeg(source, rotate = 0) {
  const bmp = await createImageBitmap(source);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = rotate % 180 ? h : w;
  canvas.height = rotate % 180 ? w : h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  bmp.close();
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

/** Tối đa 3 trang đầu: ảnh đã chọn, hoặc các trang của file PDF có sẵn. */
async function accOcrImages(pk) {
  const out = [];
  const pdf = pk.picked || pk.pdfs[0];
  if (!pdf) {
    for (const it of pk.items.slice(0, 3)) out.push(await accOcrJpeg(it.file, it.rotate));
    return out;
  }
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()), isEvalSupported: false }).promise;
  try {
    for (let n = 1; n <= Math.min(doc.numPages, 3); n++) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1600 / Math.max(size.width, size.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#ffffff' }).promise;
      out.push(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
    }
  } finally {
    await doc.destroy();
  }
  return out;
}

/**
 * Khung trạng thái + công tắc đặt dưới ô chọn hoá đơn.
 * apply(fields, set) điền form; set(element, value) chỉ ghi vào ô chưa sửa tay và trả về true nếu đã ghi.
 */
function accOcrPanel(box, { a, form, pk, auto, flow, apply, reset = () => {} }) {
  const url = accOcrUrl();
  if (a.ctx.local || !url) return; // sổ chỉ trên máy này (chưa kết nối Google) → không đọc
  box.innerHTML = `<label class="small ocr-toggle"><input type="checkbox" ${accOcrEnabled() ? 'checked' : ''}> Đọc hoá đơn bằng AI <span class="muted">(ảnh được gửi tới Claude của Anthropic)</span></label>
    <div class="small" data-ocr="status" aria-live="polite"></div>
    <button class="btn sm hidden" type="button" data-ocr="run">Đọc lại từ ảnh</button>`;
  const toggle = $('input', box);
  const status = $('[data-ocr=status]', box);
  const button = $('[data-ocr=run]', box);
  const touched = new WeakSet();
  const onUser = (e) => {
    if (!e.isTrusted) return;
    touched.add(e.target);
    e.target.classList.remove('ai-filled');
  };
  form.addEventListener('input', onUser, true);
  form.addEventListener('change', onUser, true);
  const set = (input, value) => {
    if (!input || touched.has(input) || value === undefined || value === '') return false;
    if (input.options && ![...input.options].some((o) => o.value === value)) return false;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.classList.add('ai-filled');
    return true;
  };

  let abort = null;
  let lastKey = '';
  let timer = 0;
  const keyOf = () => [...pk.items.map((i) => `${i.id}:${i.rotate}`), ...[pk.picked, ...pk.pdfs].filter(Boolean).map((f) => `${f.name}:${f.size}`)].join('|');
  const run = async (interactive) => {
    abort?.abort();
    const ctl = (abort = new AbortController());
    status.textContent = 'Đang đọc hoá đơn…';
    try {
      const images = await accOcrImages(pk);
      if (!images.length) return (status.textContent = '');
      const session = await dvSession(false, interactive);
      const company = a.book.company;
      const fields = await DocVault.requestExtraction(
        { url, token: session.accessToken, signal: ctl.signal },
        { images, flow: flow(), tags: dvTags('hop_dong_va_hoa_don').map((t) => ({ id: t.id, label: t.label.vi })), company: { name: company.name, taxCode: company.taxCode } }
      );
      if (ctl.signal.aborted || !form.isConnected) return;
      apply(fields, set);
      status.innerHTML = `<div class="ocr-done">✨ AI đã điền, hãy kiểm tra lại trước khi lưu.</div>${fields.warnings.map((w) => `<div class="acc-warn">⚠ ${esc(w)}</div>`).join('')}`;
    } catch (err) {
      if (!ctl.signal.aborted) status.textContent = `Chưa đọc được hoá đơn: ${err.message}`;
    }
  };
  const changed = () => {
    const key = keyOf();
    if (key === lastKey) return;
    lastKey = key;
    clearTimeout(timer);
    abort?.abort();
    reset();
    status.textContent = '';
    button.classList.toggle('hidden', !key || !toggle.checked);
    if (key && toggle.checked && auto) timer = setTimeout(() => run(false), 1200);
  };
  button.onclick = () => run(true);
  toggle.onchange = () => {
    try {
      toggle.checked ? localStorage.removeItem(ACC_OCR_OFF) : localStorage.setItem(ACC_OCR_OFF, '1');
    } catch {}
    if (!toggle.checked) abort?.abort();
    status.textContent = '';
    button.classList.toggle('hidden', !keyOf() || !toggle.checked);
  };
  pk.onPages = changed;
}
