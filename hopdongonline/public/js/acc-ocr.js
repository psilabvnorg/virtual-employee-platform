'use strict';
/* Đọc hoá đơn bằng AI (Claude, API key do người dùng nhập) rồi điền sẵn form thu chi / hoá đơn.
 * Chỉ điền ô người dùng chưa sửa; không tự lưu, không chặn nút Lưu. Logic kiểm tra ở docvault-core (extract.ts). */

const ACC_OCR_OFF = 'hdo-ocr-off';
const accOcrEnabled = () => {
  try {
    return !localStorage.getItem(ACC_OCR_OFF);
  } catch {
    return true;
  }
};
const ACC_OCR_KEY = 'hdo-claude-api-key'; // chỉ lưu trên trình duyệt này, không đồng bộ lên Drive
const accOcrKey = () => {
  try {
    return localStorage.getItem(ACC_OCR_KEY) || '';
  } catch {
    return '';
  }
};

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
  box.innerHTML = `<label class="small ocr-toggle"><input type="checkbox"> Đọc hoá đơn bằng AI <span class="muted">(ảnh được gửi tới Claude của Anthropic)</span></label>
    <div class="ocr-key" data-ocr="nokey">
      <p class="small muted">Nhập API key Claude của bạn để tự điền từ ảnh hoá đơn. Lấy key tại
        <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>. Key chỉ lưu trên trình duyệt này; phí tính vào tài khoản của bạn.</p>
      <div class="ocr-key-row"><input type="password" data-ocr="key" placeholder="sk-ant-…" autocomplete="off" spellcheck="false" aria-label="API key Claude"><button class="btn sm" type="button" data-ocr="save">Lưu key</button></div>
    </div>
    <button class="btn sm ghost hidden" type="button" data-ocr="forget">Xoá API key khỏi trình duyệt này</button>
    <div class="small" data-ocr="status" aria-live="polite"></div>
    <button class="btn sm hidden" type="button" data-ocr="run">Đọc lại từ ảnh</button>`;
  const toggle = $('input[type=checkbox]', box);
  const keyInput = $('[data-ocr=key]', box);
  const status = $('[data-ocr=status]', box);
  const button = $('[data-ocr=run]', box);
  const touched = new WeakSet();
  const onUser = (e) => {
    if (!e.isTrusted || box.contains(e.target)) return;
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
  const run = async () => {
    abort?.abort();
    const ctl = (abort = new AbortController());
    status.textContent = 'Đang đọc hoá đơn…';
    try {
      const images = await accOcrImages(pk);
      if (!images.length) return (status.textContent = '');
      const company = a.book.company;
      const fields = await DocVault.requestExtraction(
        { apiKey: accOcrKey(), signal: ctl.signal },
        { images, flow: flow(), tags: dvTags('hop_dong_va_hoa_don').map((t) => ({ id: t.id, label: t.label.vi })), company: { name: company.name, taxCode: company.taxCode } }
      );
      if (ctl.signal.aborted || !form.isConnected) return;
      apply(fields, set);
      status.innerHTML = `<div class="ocr-done">✨ AI đã điền, hãy kiểm tra lại trước khi lưu.</div>${fields.warnings.map((w) => `<div class="acc-warn">⚠ ${esc(w)}</div>`).join('')}`;
    } catch (err) {
      if (!ctl.signal.aborted) status.textContent = `Chưa đọc được hoá đơn: ${err.message}`;
    }
  };
  // Chưa có key: công tắc bị khoá và hiện ô nhập.
  const sync = () => {
    const has = !!accOcrKey();
    toggle.disabled = !has;
    toggle.checked = has && accOcrEnabled();
    $('[data-ocr=nokey]', box).classList.toggle('hidden', has);
    $('[data-ocr=forget]', box).classList.toggle('hidden', !has);
    button.classList.toggle('hidden', !keyOf() || !toggle.checked);
  };
  const changed = () => {
    const key = keyOf();
    if (key === lastKey) return;
    lastKey = key;
    clearTimeout(timer);
    abort?.abort();
    reset();
    status.textContent = '';
    sync();
    if (key && toggle.checked && auto) timer = setTimeout(run, 1200);
  };
  button.onclick = () => run();
  const save = () => {
    const key = keyInput.value.trim();
    if (!DocVault.looksLikeApiKey(key)) return toast('API key Claude bắt đầu bằng “sk-ant-”.', 'error');
    try {
      localStorage.setItem(ACC_OCR_KEY, key);
      localStorage.removeItem(ACC_OCR_OFF);
    } catch {
      return toast('Trình duyệt không cho lưu key.', 'error');
    }
    keyInput.value = '';
    sync();
    if (keyOf()) run();
  };
  $('[data-ocr=save]', box).onclick = save;
  keyInput.onkeydown = (e) => e.key === 'Enter' && (e.preventDefault(), save());
  $('[data-ocr=forget]', box).onclick = () => {
    abort?.abort();
    try {
      localStorage.removeItem(ACC_OCR_KEY);
    } catch {}
    status.textContent = '';
    sync();
  };
  toggle.onchange = () => {
    try {
      toggle.checked ? localStorage.removeItem(ACC_OCR_OFF) : localStorage.setItem(ACC_OCR_OFF, '1');
    } catch {}
    if (!toggle.checked) abort?.abort();
    status.textContent = '';
    sync();
  };
  pk.onPages = changed;
  sync();
}

/** Thẻ "Đọc hoá đơn bằng AI" ở trang Thiết lập: nhập / xoá API key, bật / tắt. */
function accOcrSettings(box) {
  const has = !!accOcrKey();
  box.innerHTML = `<h2>Claude API — đọc hoá đơn bằng AI</h2>
    <div class="key-status ${has ? 'on' : ''}"><span class="dot"></span><div>${has ? 'Đã lưu API key trên trình duyệt này' : 'Chưa có API key — tính năng tự điền đang tắt'}</div></div>
    ${
      has
        ? `<label class="small ocr-toggle"><input type="checkbox" ${accOcrEnabled() ? 'checked' : ''}> Tự điền từ ảnh hoá đơn <span class="muted">(ảnh được gửi tới Claude của Anthropic)</span></label>
           <button class="btn sm danger" type="button" data-act="forget">Xoá API key</button>`
        : `<form class="ocr-key-row"><input type="password" name="key" placeholder="sk-ant-…" autocomplete="off" spellcheck="false" aria-label="API key Claude"><button class="btn primary sm" type="submit">Lưu key</button></form>`
    }
    <p class="small muted" style="margin:12px 0 0">Lấy key tại <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>. Key chỉ lưu trên trình duyệt này (không đồng bộ lên Drive); phí tính vào tài khoản của bạn.</p>`;
  const write = (fn) => {
    try {
      fn();
    } catch {
      return toast('Trình duyệt không cho lưu.', 'error');
    }
    accOcrSettings(box);
  };
  const form = $('form', box);
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    const key = form.key.value.trim();
    if (!DocVault.looksLikeApiKey(key)) return toast('API key Claude bắt đầu bằng “sk-ant-”.', 'error');
    write(() => {
      localStorage.setItem(ACC_OCR_KEY, key);
      localStorage.removeItem(ACC_OCR_OFF);
    });
  };
  const toggle = $('input[type=checkbox]', box);
  if (toggle) toggle.onchange = () => write(() => (toggle.checked ? localStorage.removeItem(ACC_OCR_OFF) : localStorage.setItem(ACC_OCR_OFF, '1')));
  const forget = $('[data-act=forget]', box);
  if (forget) forget.onclick = () => write(() => localStorage.removeItem(ACC_OCR_KEY));
}
