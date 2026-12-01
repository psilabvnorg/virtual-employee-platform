'use strict';
/* Thư viện mẫu, trình soạn mẫu và trình soạn hợp đồng (điền thông tin vào mẫu, prompt AI). */

const BLANK_CONTRACT = `^ **CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM**
^ **Độc lập - Tự do - Hạnh phúc**
^ ---------------

# TÊN HỢP ĐỒNG
^ Số: {{Số hợp đồng}}

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

**BÊN A: {{Tên bên A}}**
Địa chỉ: {{Địa chỉ bên A}}
Mã số thuế: {{Mã số thuế bên A}}
Đại diện: Ông/Bà {{Đại diện bên A}} - Chức vụ: {{Chức vụ bên A}}

**BÊN B: {{Tên bên B}}**
Địa chỉ: {{Địa chỉ bên B}}
Mã số thuế: {{Mã số thuế bên B}}
Đại diện: Ông/Bà {{Đại diện bên B}} - Chức vụ: {{Chức vụ bên B}}

## Điều 1. Nội dung thoả thuận
...

## Điều 2. Điều khoản chung
Hợp đồng có hiệu lực kể từ ngày ký và được lập thành 02 (hai) bản có giá trị pháp lý như nhau, mỗi bên giữ 01 (một) bản.`;

// Khung phụ lục: các chỗ {{…}} được điền sẵn từ hợp đồng gốc.
const APPENDIX_TEMPLATE = `^ **CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM**
^ **Độc lập - Tự do - Hạnh phúc**

# PHỤ LỤC HỢP ĐỒNG
^ Số: {{Số phụ lục}}
^ (Kèm theo hợp đồng {{Hợp đồng gốc}})

Hôm nay, ngày {{Ngày ký}}, chúng tôi gồm:

## BÊN A: {{Tên bên A}}
Đại diện: {{Đại diện bên A}} — Chức vụ: {{Chức vụ bên A}}

## BÊN B: {{Tên bên B}}
Đại diện: {{Đại diện bên B}} — Chức vụ: {{Chức vụ bên B}}

Hai bên thống nhất ký phụ lục này để sửa đổi, bổ sung hợp đồng {{Hợp đồng gốc}} như sau:

## Điều 1. Nội dung sửa đổi, bổ sung
{{Nội dung sửa đổi}}

## Điều 2. Hiệu lực
Phụ lục có hiệu lực kể từ ngày ký, là một phần không tách rời của hợp đồng {{Hợp đồng gốc}}. Các điều khoản khác của hợp đồng giữ nguyên.
Phụ lục được lập thành 02 bản có giá trị pháp lý như nhau, mỗi bên giữ 01 bản.`;

const SYNTAX_HELP = `<p class="muted small" style="margin:0 0 8px">Cú pháp: <code>{{Tên trường}}</code> là chỗ cần điền · <code># </code>tiêu đề · <code>## </code>tên điều khoản · <code>^ </code>dòng căn giữa · <code>**đậm**</code>.
  Các trường <code>Tên/Địa chỉ/Mã số thuế/Điện thoại/Đại diện/Chức vụ bên A|B</code> được tự điền từ hồ sơ công ty và danh bạ đối tác. Khối chữ ký hai bên được tự chèn ở cuối.</p>`;

// Tên trường chuẩn của một bên, dùng để tự điền từ hồ sơ công ty hoặc đối tác đã lưu.
function partyFields(side, p) {
  return {
    [`Tên bên ${side}`]: p.name,
    [`Địa chỉ bên ${side}`]: p.address,
    [`Mã số thuế bên ${side}`]: p.tax_code,
    [`Điện thoại bên ${side}`]: p.phone,
    [`Email bên ${side}`]: p.email,
    [`Đại diện bên ${side}`]: p.rep_name,
    [`Chức vụ bên ${side}`]: p.rep_title,
  };
}
function myParty() {
  const me = state.me;
  return { name: me.company_name, address: me.company_address, tax_code: me.tax_code, phone: me.phone, email: me.email, rep_name: me.rep_name, rep_title: me.rep_title };
}

function buildAiPrompt(source, values, extra) {
  const filled = Object.entries(values).filter(([, v]) => v && v.trim());
  return `Hãy soạn một hợp đồng hoàn chỉnh theo pháp luật Việt Nam hiện hành, dựa trên mẫu và thông tin dưới đây.

Yêu cầu:
- Giữ cấu trúc và các ký hiệu định dạng của mẫu ("^ " căn giữa, "# " tên hợp đồng, "## " tên điều khoản, **đậm**).
- Điền các thông tin đã cho vào đúng vị trí. Thông tin nào chưa có thì giữ nguyên dạng {{Tên trường}}, không tự bịa.
- Rà soát, bổ sung điều khoản còn thiếu hoặc chưa chặt chẽ để bảo vệ quyền lợi hợp pháp của các bên.
- Không viết phần chữ ký cuối hợp đồng. Chỉ trả về văn bản hợp đồng, không kèm giải thích.
${extra && extra.trim() ? `\nYêu cầu riêng của tôi:\n${extra.trim()}\n` : ''}
Thông tin đã có:
${filled.length ? filled.map(([k, v]) => `- ${k}: ${v.trim()}`).join('\n') : '(chưa có)'}

Mẫu hợp đồng:
"""
${source}
"""`;
}

// ---------- thư viện mẫu ----------
async function viewTemplates(root) {
  const list = await api('GET', '/templates');
  const TONES = { 'Lao động': ['#dff3ea', '#e6efff'], 'Mua bán': ['#dfe7ff', '#f1e6ff'], 'Dịch vụ': ['#fff0d9', '#ffe4e0'], 'Thuê tài sản': ['#e0f4f7', '#e3ebff'], 'Bảo mật': ['#ece6fb', '#e0e8ff'] };
  const MINI = '<div class="mini-paper"><i class="t"></i><i></i><i class="s"></i><i></i><i></i><i class="s"></i><i></i><b></b></div>';
  const thumb = (t) => {
    const [c1, c2] = TONES[t.category] || ['#e6ebf7', '#f3eefc'];
    return `<div class="tpl-thumb" style="--c1:${c1};--c2:${c2}">${MINI}</div>`;
  };
  const card = (t) => `<div class="card tpl">
    ${thumb(t)}
    <h3>${esc(t.name)}</h3>
    <div class="tags">${t.system ? '<span class="badge">Mẫu hệ thống</span>' : '<span class="badge sent">Mẫu của tôi</span>'}${t.category ? `<span class="badge">${esc(t.category)}</span>` : ''}</div>
    <div class="desc">${esc(t.description)}</div>
    <div class="actions">
      <a class="btn primary sm" href="#/contracts/new?template=${t.id}">Dùng mẫu này</a>
      ${HDO.lite ? '' : `<a class="btn sm" href="#/assistant?template=${t.id}" title="Trò chuyện với AI dựa trên mẫu này">${icon('sparkles')}AI</a>`}
      ${
        HDO.lite
          ? ''
          : t.system
          ? `<button class="btn sm" data-clone="${t.id}">Nhân bản để sửa</button>`
          : `<a class="btn sm" href="#/templates/${t.id}/edit">Sửa</a><button class="btn sm danger" data-del="${t.id}">Xoá</button>`
      }
    </div></div>`;
  root.innerHTML = `
    <div class="page-h"><div><h1>Mẫu hợp đồng</h1><div class="sub">Chọn mẫu, điền thông tin hai bên là có hợp đồng. Mẫu đã soát kỹ thì dùng lại mãi.</div></div>
      <div class="actions"><a class="btn" href="#/contracts/new">Soạn từ văn bản trống</a>${HDO.lite ? '' : '<a class="btn primary" href="#/templates/new">Tạo mẫu mới</a>'}</div></div>
    ${HDO.lite ? '<div class="banner small">Bản dùng thử không cần tài khoản: chọn mẫu → điền thông tin hai bên → <b>Tải PDF</b> hoặc <b>Lưu PDF lên Google Drive</b>. Kho hợp đồng, gửi đối tác ký, hoá đơn… sắp có.</div>' : ''}
    <div class="grid cards">
      <div class="card tpl ai-card ${HDO.lite ? 'hidden' : ''}">
        <div class="tpl-thumb">${MINI}</div>
        <h3>Soạn cùng Trợ lý AI</h3>
        <div class="tags"><span class="badge sent">Claude</span></div>
        <div class="desc">Chưa có mẫu phù hợp? Mô tả hợp đồng bạn cần, AI soạn bản đầy đủ và sửa theo góp ý của bạn.</div>
        <div class="actions"><a class="btn ai sm" href="#/assistant">${icon('sparkles')}Bắt đầu trò chuyện</a></div>
      </div>
      ${list.map(card).join('')}</div>`;

  $$('[data-clone]', root).forEach((b) => (b.onclick = () =>
    busy(b, async () => {
      const t = await api('GET', `/templates/${b.dataset.clone}`);
      const r = await api('POST', '/templates', { name: `${t.name} (bản của tôi)`, category: t.category, department: t.department, description: t.description, content: t.content });
      go(`#/templates/${r.id}/edit`);
    })));
  $$('[data-del]', root).forEach((b) => (b.onclick = () =>
    confirm('Xoá mẫu này? Các hợp đồng đã soạn từ mẫu không bị ảnh hưởng.') &&
    busy(b, async () => {
      await api('DELETE', `/templates/${b.dataset.del}`);
      viewTemplates(root);
    })));
}

async function viewTemplateEdit(root, params) {
  const id = params[0];
  const t = id ? await api('GET', `/templates/${id}`) : { name: '', category: '', department: '', description: '', content: BLANK_CONTRACT };
  if (t.system) return go('#/templates');
  root.innerHTML = `
    <div class="page-h"><div><h1>${id ? 'Sửa mẫu hợp đồng' : 'Tạo mẫu hợp đồng'}</h1></div>
      <div class="actions"><a class="btn" href="#/templates">Huỷ</a><button class="btn primary" data-act="save">Lưu mẫu</button></div></div>
    <div class="doc-layout editor">
      <form class="card" style="align-self:start">
        <label class="f"><span>Tên mẫu</span><input type="text" name="name" required maxlength="200" value="${esc(t.name)}"></label>
        <div class="row">
          <label class="f"><span>Phòng ban mặc định</span><select name="department">${optionList(state.me.departments, t.department, 'Không chọn')}</select></label>
          <label class="f"><span>Loại hợp đồng</span><select name="category">${optionList(state.me.categories, t.category, 'Không chọn')}</select></label>
        </div>
        <label class="f"><span>Mô tả ngắn</span><input type="text" name="description" maxlength="500" value="${esc(t.description)}"></label>
        <label class="f"><span>Type tag mặc định (lưu trữ Drive)</span>${tagInput('type_tag', t.type_tag)}
          <span class="muted small">Hợp đồng soạn từ mẫu này nhận tag này, vd. mẫu lao động → <code>lao_dong</code>, mẫu thuê xe → <code>thue_tai_san</code>. Để trống: theo loại hợp đồng.</span></label>
        <label class="f"><span>Nội dung mẫu</span><textarea class="code" name="content" spellcheck="false">${esc(t.content)}</textarea></label>
        ${SYNTAX_HELP}
        <div class="small"><b>Các trường cần điền:</b> <span data-el="fields"></span></div>
      </form>
      <div class="paper" data-el="preview"></div>
    </div>`;
  const ta = $('[name=content]', root);
  const refresh = () => {
    $('[data-el=preview]', root).innerHTML = paperHtml(ta.value, []);
    const fields = extractFields(ta.value);
    $('[data-el=fields]', root).textContent = fields.length ? fields.join(' · ') : 'chưa có trường nào';
  };
  ta.oninput = refresh;
  refresh();
  $('[data-act=save]', root).onclick = (e) =>
    busy(e.currentTarget, async () => {
      const body = formValues($('form', root));
      if (id) await api('PUT', `/templates/${id}`, body);
      else await api('POST', '/templates', body);
      toast('Đã lưu mẫu.', 'ok');
      go('#/templates');
    });
}

// ---------- trình soạn hợp đồng ----------
async function viewEditor(root, params, query) {
  const id = params[0];
  const partners = await api('GET', '/partners');
  let source = BLANK_CONTRACT;
  let meta = { owner_side: 'A', title: '' };
  let templateName = '';
  let parent = null; // phụ lục: hợp đồng gốc
  if (id) {
    const c = await api('GET', `/contracts/${id}`);
    if (!c.editable) {
      toast('Hợp đồng đã có chữ ký nên không sửa được nội dung.', 'error');
      return go(`#/contracts/${id}`);
    }
    source = c.content;
    meta = c;
  } else if (query.ocr && state.ocrText) {
    source = state.ocrText;
    const heading = /^# (.+)$/m.exec(source);
    templateName = 'OCR';
    meta = { owner_side: 'A', title: heading ? heading[1].replace(/\*\*/g, '').trim() : 'Văn bản OCR' };
  } else if (query.chat) {
    const chat = await api('GET', `/ai/chats/${query.chat}`);
    if (chat.draft) source = chat.draft;
    const heading = /^# (.+)$/m.exec(source);
    templateName = 'Trợ lý AI';
    meta = { owner_side: 'A', title: heading ? heading[1].replace(/\*\*/g, '').trim() : chat.title };
  } else if (query.template) {
    const t = await api('GET', `/templates/${query.template}`);
    source = t.content;
    templateName = t.name;
    // Tag mặc định của mẫu (vd. mẫu lao động → lao_dong), dùng trong tên file trên Drive.
    meta = { owner_side: 'A', title: t.name, department: t.department, category: t.category, type_tag: t.type_tag };
  } else if (query.parent) {
    parent = await api('GET', `/contracts/${query.parent}`);
    source = APPENDIX_TEMPLATE;
    templateName = 'Phụ lục hợp đồng';
    const ref = parent.number ? `số ${parent.number}` : `"${parent.title}"`;
    meta = {
      owner_side: parent.owner_side, title: `Phụ lục ${parent.appendices.length + 1} - ${parent.title}`, parent_id: parent.id, doc_type: 'phu_luc_hop_dong',
      department: parent.department, category: parent.category, partner_name: parent.partner_name, partner_email: parent.partner_email,
      type_tag: parent.effective_tag, doc_name: parent.doc_name, value: '',
    };
    source = source.replace(/\{\{Hợp đồng gốc\}\}/g, ref).replace('{{Số phụ lục}}', `${String(parent.appendices.length + 1).padStart(2, '0')}${parent.number ? `/${parent.number}` : ''}`);
  }

  const values = {};
  let side = meta.owner_side;
  let partner = null;
  const other = () => (side === 'A' ? 'B' : 'A');
  const fill = (map) => Object.entries(map).forEach(([k, v]) => v && (values[k] = v));
  // Điền lại thông tin hai bên khi đổi vai trò (bên A/B) hoặc chọn đối tác khác.
  const fillParties = () => {
    for (const s of ['A', 'B']) Object.keys(partyFields(s, {})).forEach((k) => delete values[k]);
    fill(partyFields(side, myParty()));
    if (partner) fill(partyFields(other(), partner));
  };
  if (parent) partner = partners.find((p) => p.name === parent.partner_name) || { name: parent.partner_name, email: parent.partner_email };
  if (!id && !query.ocr) fillParties();

  root.innerHTML = `
    <div class="page-h"><div><h1>${id ? 'Chỉnh sửa hợp đồng' : 'Soạn hợp đồng'}</h1>${templateName ? `<div class="sub">${query.ocr ? 'Văn bản nhận dạng từ ảnh (OCR). Hãy đối chiếu với bản gốc trước khi lưu.' : query.chat ? 'Bản thảo từ Trợ lý AI. Điền nốt chỗ trống rồi lưu.' : parent ? `Phụ lục của <a href="#/contracts/${parent.id}">${esc(parent.title)}</a>` : `Từ mẫu: ${esc(templateName)}`}</div>` : ''}</div>
      <div class="actions"><a class="btn" href="${id ? `#/contracts/${id}` : parent ? `#/contracts/${parent.id}` : '#/templates'}">Huỷ</a>${
        HDO.lite
          ? '<button class="btn" data-act="print">In</button><button class="btn" data-act="pdf">Tải PDF</button><button class="btn primary" data-act="drive">Lưu PDF lên Drive</button>'
          : '<button class="btn primary" data-act="save">Lưu hợp đồng</button>'
      }</div></div>
    <div class="doc-layout editor">
      <div>
        <details class="sec" open><summary>1. Điền thông tin <span class="muted small" data-el="progress"></span></summary><div class="sec-b">
          <div class="row">
            <label class="f"><span>Công ty tôi là</span><select data-el="side"><option value="A" ${side === 'A' ? 'selected' : ''}>Bên A</option><option value="B" ${side === 'B' ? 'selected' : ''}>Bên B</option></select></label>
            <label class="f"><span>Đối tác đã lưu</span><select data-el="partner"><option value="">— Nhập mới —</option>${partners.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
          </div>
          <div data-el="fields"></div>
        </div></details>
        <details class="sec"><summary>2. Nhờ AI soạn / rà soát (tuỳ chọn)</summary><div class="sec-b">
          <label class="f"><span>Yêu cầu riêng cho AI</span><textarea data-el="ai-extra" rows="3" placeholder="Ví dụ: thêm điều khoản phạt chậm thanh toán 0,05%/ngày; thanh toán 3 đợt 30-40-30…"></textarea></label>
          <div class="actions">
            <button class="btn" data-act="copy-prompt" type="button">Sao chép prompt</button>
            ${state.me.aiEnabled ? '<button class="btn ai" data-act="ai" type="button">Soạn bằng AI</button>' : ''}
            <a class="btn" href="${query.template ? `#/assistant?template=${esc(query.template)}` : '#/assistant'}">Mở Trợ lý AI</a>
          </div>
          <p class="muted small" style="margin:8px 0 0">${
            state.me.aiEnabled
              ? 'AI viết lại văn bản dựa trên mẫu và thông tin đã điền. Hãy đọc soát kỹ trước khi ký.'
              : 'Prompt gồm mẫu và thông tin đã điền; dán vào công cụ AI bạn dùng, rồi dán kết quả vào mục 4. Để AI soạn ngay trong trang, hãy nhập API key Claude ở <a href="#/settings">Thiết lập</a>.'
          }</p>
        </div></details>
        <details class="sec" ${id ? 'open' : ''}><summary>3. Thông tin lưu trữ</summary><div class="sec-b"><form data-el="meta">
          <label class="f"><span>Tên hợp đồng</span><input type="text" name="title" maxlength="300" value="${esc(meta.title)}"></label>
          ${metaFieldsHtml(meta)}
          <p class="muted small" style="margin:0">Để trống số hợp đồng, đối tác, ngày ký, giá trị thì hệ thống lấy từ thông tin đã điền ở mục 1.</p>
        </form></div></details>
        <details class="sec" ${id || !query.template ? 'open' : ''}><summary>4. Sửa văn bản gốc</summary><div class="sec-b">
          ${SYNTAX_HELP}
          <textarea class="code" data-el="source" spellcheck="false">${esc(source)}</textarea>
        </div></details>
      </div>
      <div class="paper" data-el="preview"></div>
    </div>`;

  const el = (name) => $(`[data-el=${name}]`, root);
  const preview = () => {
    el('preview').innerHTML = paperHtml(substitute(source, values), []);
    const fields = extractFields(source);
    const done = fields.filter((k) => values[k] && values[k].trim()).length;
    el('progress').textContent = fields.length ? `— đã điền ${done}/${fields.length}` : '';
  };
  const renderFields = () => {
    const fields = extractFields(source);
    el('fields').innerHTML = fields.length
      ? fields.map((k) => `<label class="f"><span>${esc(k)}</span><input type="text" data-field="${esc(k)}" value="${esc(values[k])}"></label>`).join('')
      : '<p class="muted small">Văn bản không còn chỗ trống nào cần điền.</p>';
    preview();
  };
  el('fields').addEventListener('input', (e) => {
    if (e.target.dataset.field === undefined) return;
    values[e.target.dataset.field] = e.target.value;
    preview();
  });
  el('side').onchange = (e) => { side = e.target.value; fillParties(); renderFields(); };
  el('partner').onchange = (e) => {
    partner = partners.find((p) => String(p.id) === e.target.value) || null;
    fillParties();
    renderFields();
  };
  let timer;
  el('source').oninput = (e) => {
    source = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(renderFields, 250);
  };
  renderFields();

  $('[data-act=copy-prompt]', root).onclick = () => copyText(buildAiPrompt(source, values, el('ai-extra').value));
  const aiBtn = $('[data-act=ai]', root);
  if (aiBtn)
    aiBtn.onclick = () =>
      busy(aiBtn, async () => {
        const label = aiBtn.textContent;
        aiBtn.textContent = 'AI đang soạn, có thể mất 1–2 phút…';
        try {
          const r = await api('POST', '/ai/draft', { prompt: buildAiPrompt(source, values, el('ai-extra').value) });
          source = r.content;
          el('source').value = source;
          renderFields();
          toast('AI đã soạn xong. Hãy đọc soát lại nội dung.', 'ok');
        } finally {
          aiBtn.textContent = label;
        }
      });

  if (HDO.lite) return liteEditorActions(root, () => collect().body, () => el('preview'));
  $('[data-act=save]', root).onclick = (e) =>
    busy(e.currentTarget, async () => {
      const { body } = collect();
      const r = id ? await api('PUT', `/contracts/${id}`, body) : await api('POST', '/contracts', body);
      toast('Đã lưu hợp đồng.', 'ok');
      go(`#/contracts/${id || r.id}`);
    });

  // Thông tin lưu trữ + nội dung đã điền, dùng chung cho "Lưu hợp đồng" và (bản lite) xuất PDF.
  function collect() {
    const m = formValues(el('meta'));
    const o = other();
    const partnerName = m.partner_name || values[`Tên bên ${o}`] || '';
    m.partner_name = partnerName;
    m.partner_email ||= values[`Email bên ${o}`] || '';
    m.number ||= values['Số hợp đồng'] || '';
    m.sign_date ||= parseVnDate(values['Ngày ký']);
    if (m.value === '') m.value = parseMoney(values['Giá trị hợp đồng']);
    if (!id && templateName && !query.chat && !query.ocr && !parent && m.title === templateName && partnerName) m.title = `${templateName} - ${partnerName}`;
    const body = {
      ...m,
      parent_id: parent ? parent.id : undefined,
      owner_side: side,
      content: substitute(source, values),
      partner: {
        name: partnerName, email: m.partner_email,
        address: values[`Địa chỉ bên ${o}`], tax_code: values[`Mã số thuế bên ${o}`], phone: values[`Điện thoại bên ${o}`],
        rep_name: values[`Đại diện bên ${o}`], rep_title: values[`Chức vụ bên ${o}`],
      },
    };
    return { body };
  }
}

// Bản lite (không database): xuất hợp đồng ra PDF trên trình duyệt, tải về hoặc lưu thẳng lên Google Drive
// theo quy tắc chung với app Doc Vault (Hop_dong_va_hoa_don/năm/quý/yyyymmdd_tên-type-hop_dong.pdf).
function liteEditorActions(root, getBody, getPaper) {
  const docMeta = () => {
    const b = getBody();
    return {
      category: 'hop_dong_va_hoa_don',
      docType: b.doc_type === 'phu_luc_hop_dong' ? 'phu_luc_hop_dong' : 'hop_dong',
      type: b.type_tag,
      name: b.doc_name || b.partner_name || b.title,
      date: b.sign_date ? b.sign_date.replace(/-/g, '') : DocVault.toYmd(new Date()),
    };
  };
  const unfilled = () => extractFields(getBody().content).length;
  const warn = () => !unfilled() || confirm(`Hợp đồng còn ${unfilled()} chỗ chưa điền (tô vàng). Vẫn xuất PDF?`);
  $('[data-act=print]', root).onclick = () => litePrintPaper();
  $('[data-act=pdf]', root).onclick = (e) =>
    warn() &&
    busy(e.currentTarget, async () => {
      const blob = await liteContractPdf(getPaper());
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = DocVault.buildFileName(docMeta());
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      toast('Đã tạo PDF.', 'ok');
    });
  $('[data-act=drive]', root).onclick = (e) =>
    warn() &&
    busy(e.currentTarget, async () => {
      const btn = e.currentTarget;
      const label = btn.textContent;
      try {
        // Lấy quyền Google trước (cửa sổ đăng nhập phải mở ngay khi bấm, nếu không trình duyệt chặn).
        const { drive, rootId } = await dvDrive();
        btn.textContent = 'Đang tạo PDF…';
        const pdf = await liteContractPdf(getPaper());
        btn.textContent = 'Đang tải lên Drive…';
        const up = await drive.uploadDoc({ rootId, meta: docMeta(), pdf, description: `Hợp Đồng Online. ${getBody().title}` });
        const m = modal(
          'Đã lưu lên Google Drive',
          `<div class="pdf-done"><div class="pdf-ico">PDF</div><div><b style="word-break:break-all">${esc(up.name)}</b><div class="muted small">${esc(up.path)}</div></div></div>
           <div class="form-foot"><a class="btn primary" href="${esc(up.webViewLink)}" target="_blank" rel="noopener">Mở trên Drive</a></div>`
        );
        $('a', m.el).addEventListener('click', () => m.close());
      } finally {
        btn.textContent = label;
      }
    });
}
