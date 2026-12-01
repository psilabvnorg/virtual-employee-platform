'use strict';
// Máy chủ giả lập Claude API cho kiểm thử: đặt ANTHROPIC_BASE_URL trỏ về đây.
// - GET  /v1/models    : key chứa "bad" → 401, còn lại → 200
// - POST /v1/messages  : trả lời dạng SSE, có bản thảo trong thẻ <hop_dong>
// - GET  /_requests    : các yêu cầu /v1/messages đã nhận (để kiểm tra lịch sử gửi lại)
const http = require('node:http');

const REPLIES = [
  'Tôi đã soạn bản thảo đầu tiên.\n\n<hop_dong>\n^ **CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM**\n\n# HỢP ĐỒNG THUÊ KHO\n^ Số: {{Số hợp đồng}}\n\n**BÊN A: {{Tên bên A}}**\n**BÊN B: {{Tên bên B}}**\n\n## Điều 1. Đối tượng\nBên A cho Bên B thuê kho diện tích 500 m2.\n</hop_dong>\n\nCòn thiếu:\n- **Giá thuê** mỗi tháng\n- Thời hạn thuê',
  'Đã thêm điều khoản đặt cọc.\n\n<hop_dong>\n# HỢP ĐỒNG THUÊ KHO\n\n**BÊN A: {{Tên bên A}}**\n**BÊN B: {{Tên bên B}}**\n\n## Điều 1. Đối tượng\nBên A cho Bên B thuê kho diện tích 500 m2.\n\n## Điều 2. Đặt cọc\nBên B đặt cọc 03 tháng tiền thuê.\n</hop_dong>',
  'Phạt vi phạm trong hợp đồng thương mại không quá **8%** giá trị phần nghĩa vụ bị vi phạm.',
];

function start(port, { delay = 5 } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    // SDK 1.x gửi API key qua Authorization: Bearer; bản cũ dùng x-api-key.
    const key = req.headers['x-api-key'] || (req.headers.authorization || '').replace(/^Bearer /, '');
    if (req.url === '/_requests') return json(200, requests);
    if (key.includes('bad')) return json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    if (req.method === 'GET' && req.url.startsWith('/v1/models')) return json(200, { data: [], has_more: false, first_id: null, last_id: null });
    if (req.method === 'POST' && req.url.startsWith('/v1/messages')) {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', async () => {
        const body = JSON.parse(raw);
        requests.push({ key, beta: req.headers['anthropic-beta'] || '', body });
        const turn = body.messages.filter((m) => m.role === 'user').length;
        const last = body.messages.at(-1).content;
        const image = Array.isArray(last) && last.find((b) => b.type === 'image');
        const text = image
          ? `^ **CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM**\n# HỢP ĐỒNG SCAN\n## Điều 1. Nội dung\nTrang OCR số ${requests.filter((r) => r.ocr).length + 1}, ảnh ${image.source.data.length} ký tự base64.`
          : REPLIES[Math.min(turn, REPLIES.length) - 1];
        requests.at(-1).ocr = Boolean(image);
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
        send('message_start', {
          message: { id: `msg_${requests.length}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } },
        });
        send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
        for (let i = 0; i < text.length; i += 7) {
          send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(i, i + 7) } });
          if (delay) await new Promise((r) => setTimeout(r, delay));
        }
        send('content_block_stop', { index: 0 });
        send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 50 } });
        send('message_stop', {});
        res.end();
      });
      return;
    }
    json(404, { type: 'error', error: { type: 'not_found_error', message: 'not found' } });
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

module.exports = { start };
