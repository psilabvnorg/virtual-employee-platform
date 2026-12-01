'use strict';
/* Trợ lý AI: trò chuyện với Claude để soạn hợp đồng; bản thảo hiện trực tiếp bên phải. */

const AI_SUGGESTIONS = [
  'Soạn hợp đồng mua bán 2 xe tải, thanh toán 3 đợt 30-40-30',
  'Soạn hợp đồng lao động thời hạn 12 tháng cho nhân viên kinh doanh',
  'Soạn hợp đồng thuê kho 500 m2 trong 2 năm, đặt cọc 3 tháng',
  'Soạn thoả thuận bảo mật (NDA) trước khi trao đổi với đối tác',
];
const THINKING_HTML = '<div class="thinking"><span class="orb"></span>AI đang suy nghĩ…</div>';

async function viewAssistant(root, params, query) {
  if (!state.me.aiEnabled) {
    root.innerHTML = `
      <div class="page-h"><div><h1>Trợ lý AI</h1><div class="sub">Trò chuyện để soạn, sửa và rà soát hợp đồng.</div></div></div>
      <div class="card" style="max-width:560px;text-align:center;margin:40px auto;padding:36px">
        <div class="welcome"><span class="orb idle" style="display:block"></span><h2>Cần API key của Claude</h2>
        <p class="muted">Trợ lý AI dùng mô hình Claude qua API key của chính bạn. Nhập key một lần trong trang Thiết lập là dùng được ngay.</p>
        <a class="btn ai" href="#/settings">Mở Thiết lập để nhập API key</a></div>
      </div>`;
    return;
  }

  let chatId = params[0] ? Number(params[0]) : null;
  const [chats, templates, chat] = await Promise.all([
    api('GET', '/ai/chats'),
    api('GET', '/templates'),
    chatId ? api('GET', `/ai/chats/${chatId}`) : null,
  ]);
  let draft = chat ? chat.draft : '';
  let sending = false;

  root.innerHTML = `
    <div class="page-h"><div><h1>Trợ lý AI</h1><div class="sub">Mô tả hợp đồng bạn cần bằng lời thường. AI soạn, bạn góp ý, bản thảo cập nhật ngay bên phải.</div></div>
      <div class="actions">
        <select data-el="history" style="width:auto;max-width:260px"><option value="">Lịch sử trò chuyện (${chats.length})</option>${chats
          .map((c) => `<option value="${c.id}" ${c.id === chatId ? 'selected' : ''}>${esc(c.title || 'Chưa đặt tên')}</option>`)
          .join('')}</select>
        <a class="btn" href="#/assistant">Cuộc trò chuyện mới</a>
        ${chatId ? '<button class="btn danger" data-act="delete">Xoá</button>' : ''}
      </div></div>
    <div class="assist">
      <div class="card chat">
        <div class="chat-log" data-el="log">${
          chat && chat.messages.length
            ? ''
            : `<div class="welcome" data-el="welcome"><span class="orb idle" style="display:block"></span>
                <h2>Bạn cần soạn hợp đồng gì?</h2>
                <p class="muted" style="margin:0 0 12px">Thông tin công ty bạn trong Thiết lập được AI tự điền vào hợp đồng.</p>
                <label class="f" style="text-align:left"><span>Bắt đầu từ mẫu (tuỳ chọn)</span><select data-el="template"><option value="">Không dùng mẫu, để AI tự soạn</option>${templates
                  .map((t) => `<option value="${t.id}" ${String(t.id) === query.template ? 'selected' : ''}>${esc(t.name)}</option>`)
                  .join('')}</select></label>
                <div class="chips">${AI_SUGGESTIONS.map((s) => `<button type="button" class="chip">${esc(s)}</button>`).join('')}</div>
              </div>`
        }</div>
        <form class="composer">
          <textarea name="text" rows="1" placeholder="Nhập yêu cầu… (Enter để gửi, Shift+Enter xuống dòng)" maxlength="30000"></textarea>
          <button class="btn ai" type="submit" title="Gửi">${icon('send')}</button>
        </form>
      </div>
      <div>
        <div class="draft-bar"><div><b>Bản thảo hợp đồng</b> <span class="muted small" data-el="status"></span></div>
          <div class="actions" data-el="draft-actions">
            <button class="btn sm" data-act="copy">Sao chép văn bản</button>
            <a class="btn primary sm" data-el="open" href="#">Mở trong trình soạn để lưu</a>
          </div></div>
        <div class="paper" data-el="paper"></div>
      </div>
    </div>`;

  const el = (name) => $(`[data-el=${name}]`, root);
  const log = el('log');
  const paper = el('paper');
  const form = $('.composer', root);
  const input = form.text;

  const renderPaper = (text, writing = false) => {
    const has = Boolean(text);
    paper.className = `paper ${has ? '' : 'empty-draft'} ${writing ? 'writing' : ''}`;
    paper.innerHTML = has
      ? writing ? renderDoc(text) : paperHtml(text, [])
      : '<div>Bản thảo hợp đồng sẽ hiện ở đây<br>ngay khi AI bắt đầu soạn.</div>';
    el('draft-actions').classList.toggle('hidden', !has || writing || sending || !chatId);
    el('open').href = `#/contracts/new?chat=${chatId}`;
    el('status').textContent = writing ? '— AI đang viết…' : has ? `— còn ${extractFields(text).length} chỗ cần điền` : '';
  };
  const scrollDown = () => (log.scrollTop = log.scrollHeight);
  const addMsg = (cls, html) => {
    const m = document.createElement('div');
    m.className = `msg ${cls}`;
    m.innerHTML = html;
    log.appendChild(m);
    scrollDown();
    return m;
  };
  const aiHtml = (text, streaming) => {
    const s = splitReply(text);
    const chip = s.draft === null ? '' : `<div><span class="doc-chip ${s.writing ? 'live' : ''}">${s.writing ? 'Đang viết bản thảo…' : '✓ Đã cập nhật bản thảo'}</span></div>`;
    return (s.chat ? chatHtml(s.chat) : streaming && s.draft === null ? THINKING_HTML : '') + chip;
  };

  if (chat) for (const m of chat.messages) addMsg(m.role === 'user' ? 'user' : 'ai', m.role === 'user' ? esc(m.text) : aiHtml(m.text, false));
  renderPaper(draft);

  async function send(text) {
    text = text.trim();
    if (sending || !text) return;
    sending = true;
    $('button', form).disabled = true;
    const welcome = el('welcome');
    const templateId = welcome ? el('template').value : '';
    if (welcome) welcome.remove();
    addMsg('user', esc(text));
    const bubble = addMsg('ai', THINKING_HTML);
    let full = '';
    let finished = null;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const s = splitReply(full);
      bubble.innerHTML = aiHtml(full, true);
      if (s.draft !== null) renderPaper(s.draft, s.writing);
      scrollDown();
    };
    try {
      if (!chatId) {
        chatId = (await api('POST', '/ai/chats', { template_id: templateId || undefined })).id;
        history.replaceState(null, '', `#/assistant/${chatId}`);
      }
      await streamChat(chatId, text, (ev) => {
        if (ev.type === 'delta') {
          full += ev.text;
          frame ||= requestAnimationFrame(paint);
        } else finished = ev;
      });
      cancelAnimationFrame(frame);
      if (!finished) throw new Error('Mất kết nối với máy chủ khi AI đang trả lời. Hãy gửi lại.');
      if (finished.type === 'error') throw new Error(finished.message);
      bubble.innerHTML = aiHtml(full, false) || '<p class="muted">(AI không trả lời nội dung nào.)</p>';
      draft = finished.draft;
      sending = false;
      renderPaper(draft);
      if (finished.truncated) addMsg('err', 'Câu trả lời quá dài nên bị cắt giữa chừng. Hãy nhắn "viết tiếp" hoặc yêu cầu rút gọn.');
    } catch (err) {
      cancelAnimationFrame(frame);
      if (full) bubble.innerHTML = aiHtml(full, false);
      else bubble.remove();
      addMsg('err', esc(err.message));
      sending = false;
      renderPaper(draft);
    } finally {
      sending = false;
      $('button', form).disabled = false;
      if (root.isConnected) input.focus();
    }
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    if (sending) return; // AI chưa trả lời xong: giữ nguyên nội dung đang gõ
    const text = input.value;
    input.value = '';
    input.style.height = '';
    send(text);
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  input.oninput = () => {
    input.style.height = '';
    input.style.height = `${Math.min(input.scrollHeight + 2, 160)}px`;
  };
  $$('.chip', root).forEach((b) => (b.onclick = () => send(b.textContent)));
  el('history').onchange = (e) => e.target.value && go(`#/assistant/${e.target.value}`);
  $('[data-act=copy]', root).onclick = () => copyText(draft);
  const del = $('[data-act=delete]', root);
  if (del)
    del.onclick = () =>
      confirm('Xoá cuộc trò chuyện này? Hợp đồng đã lưu từ bản thảo không bị ảnh hưởng.') &&
      busy(del, async () => {
        await api('DELETE', `/ai/chats/${chatId}`);
        go('#/assistant');
      });
  if (query.q) send(query.q);
}
