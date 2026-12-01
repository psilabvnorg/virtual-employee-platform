'use strict';
// Kiểm thử khói toàn luồng: chạy máy chủ trên CSDL tạm rồi gọi API như hai công ty A và B.
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const mockClaude = require('./mock-claude');

const PORT = 3999;
const MOCK_PORT = 3997;
const GOOD_KEY = 'sk-ant-api03-kiemthu-0123456789abcdefghij';
const BASE = `http://localhost:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hdo-test-'));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function client() {
  let cookie = '';
  return async (method, url, body, headers = {}) => {
    const opt = { method, headers: { ...headers, cookie } };
    if (body instanceof FormData) opt.body = body;
    else if (body !== undefined) {
      opt.headers['content-type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    const res = await fetch(BASE + '/api' + url, opt);
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, type, data: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
}
const pdfForm = (fields, content = '%PDF-1.4\n%test\n', name = 'hợp đồng cũ.pdf') => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set('file', new Blob([content], { type: 'application/pdf' }), name);
  return fd;
};

async function main() {
  const a = client();
  const b = client();
  const anon = client();
  let r;

  r = await a('GET', '/contracts');
  assert.equal(r.status, 401, 'chưa đăng nhập phải bị chặn');

  r = await a('POST', '/auth/register', { email: 'a@test.vn', password: 'matkhau123', company_name: 'Công ty A' });
  assert.equal(r.status, 200);
  assert.equal(r.data.password_hash, undefined);
  r = await b('POST', '/auth/register', { email: 'b@test.vn', password: 'matkhau123', company_name: 'Công ty B' });
  assert.equal(r.status, 200);
  r = await anon('POST', '/auth/login', { email: 'a@test.vn', password: 'sai' });
  assert.equal(r.status, 401);
  r = await a('POST', '/auth/register', { email: 'a@test.vn', password: 'matkhau123' });
  assert.equal(r.status, 400, 'email trùng');

  r = await a('GET', '/templates');
  assert.equal(r.data.length, 9);
  const tpl = (await a('GET', `/templates/${r.data[0].id}`)).data;
  assert.ok(tpl.content.includes('{{Tên bên A}}'));
  r = await a('PUT', `/templates/${tpl.id}`, { name: 'x', content: 'y' });
  assert.equal(r.status, 403, 'không sửa được mẫu hệ thống');
  r = await a('POST', '/templates', { name: 'Mẫu riêng', content: 'Nội dung {{Tên bên B}}' });
  assert.equal(r.status, 200);
  r = await b('GET', `/templates/${r.data.id}`);
  assert.equal(r.status, 404, 'mẫu riêng không lộ sang công ty khác');

  r = await a('PUT', '/me', { company_name: 'Công ty A', rep_name: 'Nguyễn Văn A', rep_title: 'Giám đốc', departments: ['Kinh doanh', 'Kinh doanh', 'Kế toán'] });
  assert.deepEqual(r.data.departments, ['Kinh doanh', 'Kế toán']);

  r = await a('POST', '/signatures', { kind: 'signature', name: 'Chữ ký GĐ', image: PNG });
  const sigId = r.data.id;
  r = await a('POST', '/signatures', { kind: 'seal', name: 'Dấu tròn', image: PNG });
  const sealId = r.data.id;
  r = await a('POST', '/signatures', { kind: 'seal', image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' });
  assert.equal(r.status, 400, 'từ chối ảnh SVG');

  r = await a('POST', '/contracts', {
    title: 'HĐ mua bán - Công ty B', number: '01/2026/HĐMB', content: '# HỢP ĐỒNG\nBên B: Công ty B', partner_name: 'Công ty B',
    partner_email: 'B@test.vn', sign_date: '2026-03-15', department: 'Kinh doanh', category: 'Mua bán', value: 150000000,
    partner: { name: 'Công ty B', tax_code: '0101234567' },
  });
  assert.equal(r.status, 200);
  const id = r.data.id;
  r = await a('GET', '/partners');
  assert.equal(r.data[0].tax_code, '0101234567');
  r = await b('GET', `/contracts/${id}`);
  assert.equal(r.status, 404, 'công ty khác không xem được hợp đồng');

  r = await a('POST', `/contracts/${id}/sign`, { signature_id: sigId, seal_id: sealId, signer_name: 'Nguyễn Văn A', signer_title: 'Giám đốc' });
  assert.equal(r.data.status, 'signed');
  r = await a('PUT', `/contracts/${id}`, { title: 'Đổi tên', content: 'Nội dung khác', department: 'Kế toán', category: 'Mua bán', sign_date: '2026-03-15' });
  r = await a('GET', `/contracts/${id}`);
  assert.equal(r.data.content, '# HỢP ĐỒNG\nBên B: Công ty B', 'nội dung bị khoá sau khi ký');
  assert.equal(r.data.title, 'HĐ mua bán - Công ty B');
  assert.equal(r.data.department, 'Kế toán', 'vẫn đổi được thư mục lưu trữ');
  assert.equal(r.data.editable, false);

  r = await a('POST', `/contracts/${id}/send`, { partner_email: 'b@test.vn' });
  assert.equal(r.data.status, 'sent');
  const token = r.data.token;
  r = await anon('GET', `/share/${token}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.partner_side, 'B');
  assert.equal(r.data.signatures.length, 1);
  r = await b('GET', '/inbox');
  assert.equal(r.data.length, 1, 'hợp đồng xuất hiện trong hộp thư đến của đối tác');
  assert.equal(r.data[0].signed_by_me, 0);
  r = await a('POST', `/share/${token}/sign`, { signer_name: 'A', signature_img: PNG, agree: true });
  assert.equal(r.status, 400, 'bên soạn không ký thay đối tác');
  r = await anon('POST', `/share/${token}/sign`, { signer_name: 'Trần B', signature_img: PNG });
  assert.equal(r.status, 400, 'phải xác nhận đồng ý');
  r = await b('POST', `/share/${token}/sign`, { signer_name: 'Trần Thị B', signer_title: 'Giám đốc', signature_img: PNG, seal_img: PNG, agree: true });
  assert.equal(r.data.status, 'completed');
  r = await anon('POST', `/share/${token}/sign`, { signer_name: 'Kẻ lạ', signature_img: PNG, agree: true });
  assert.equal(r.status, 400, 'không ký được lần hai');
  r = await a('POST', `/contracts/${id}/unsign`);
  assert.equal(r.status, 400, 'không huỷ ký khi đối tác đã ký');
  r = await a('POST', `/contracts/${id}/revoke`);
  assert.equal(r.status, 400);
  r = await a('GET', `/contracts/${id}`);
  assert.equal(r.data.signatures.length, 2);
  assert.equal(r.data.signatures[0].content_hash, r.data.signatures[1].content_hash);
  assert.ok(r.data.events.length >= 4);

  r = await a('POST', '/contracts/upload', pdfForm({ sign_date: '2019-06-01', department: 'Nhân sự', category: 'Lao động' }));
  assert.equal(r.status, 200);
  const scanId = r.data.id;
  r = await a('GET', `/contracts/${scanId}`);
  assert.equal(r.data.title, 'hợp đồng cũ', 'tên tệp tiếng Việt giữ nguyên dấu');
  assert.equal(r.data.year, 2019);
  assert.equal(r.data.status, 'archived');
  r = await a('GET', `/contracts/${scanId}/file`);
  assert.equal(r.type, 'application/pdf');
  assert.ok(r.data.toString().startsWith('%PDF-'));
  r = await b('GET', `/contracts/${scanId}/file`);
  assert.equal(r.status, 404);
  r = await a('POST', '/contracts/upload', pdfForm({}, '<html>khong phai pdf</html>'));
  assert.equal(r.status, 400, 'từ chối tệp không phải PDF');
  assert.equal(fs.readdirSync(path.join(dataDir, 'uploads')).length, 1, 'tệp bị từ chối đã được dọn');

  r = await a('GET', '/contracts/tree');
  assert.deepEqual(r.data.map((x) => [x.year, x.department, x.category, x.n]), [[2026, 'Kế toán', 'Mua bán', 1], [2019, 'Nhân sự', 'Lao động', 1]]);
  r = await a('GET', '/contracts?year=2019&department=' + encodeURIComponent('Nhân sự'));
  assert.equal(r.data.length, 1);
  // Thư mục theo quý / tháng ký
  r = await a('GET', '/contracts/tree');
  assert.deepEqual(r.data.map((x) => x.month).sort(), [3, 6]);
  r = await a('GET', '/contracts?year=2026&quarter=1');
  assert.equal(r.data.length, 1, 'tháng 3 thuộc quý I');
  r = await a('GET', '/contracts?year=2026&quarter=2');
  assert.equal(r.data.length, 0);
  r = await a('GET', '/contracts?year=2019&quarter=2&month=6');
  assert.equal(r.data.length, 1);
  r = await a('GET', '/contracts?month=none');
  assert.equal(r.data.length, 0, 'hợp đồng chưa có ngày ký');
  r = await a('GET', '/me');
  assert.ok(r.data.categories.includes('Cho thuê xe') && r.data.categories.includes('Sửa chữa - bảo dưỡng xe'));
  r = await a('GET', '/templates');
  assert.ok(['Hợp đồng cho thuê xe ô tô', 'Hợp đồng sửa chữa, bảo dưỡng xe', 'Hợp đồng mua bán xe ô tô', 'Hợp đồng vận chuyển hàng hoá'].every((n) => r.data.some((t) => t.name === n)));
  r = await a('GET', '/contracts?q=' + encodeURIComponent('mua bán'));
  assert.equal(r.data.length, 1);

  r = await a('POST', '/invoices', pdfForm({ number: '0000123', issue_date: '2026-03-20', amount: '50000000', direction: 'out', contract_id: String(id) }, '%PDF-1.4\n', 'hd.pdf'));
  assert.equal(r.status, 200);
  const invId = r.data.id;
  r = await a('POST', '/invoices', pdfForm({ number: 'X', contract_id: String(id) }, '%PDF-1.4\n'));
  r = await b('POST', '/invoices', pdfForm({ number: 'Y', contract_id: String(id) }, '%PDF-1.4\n'));
  assert.equal(r.status, 400, 'không gắn hoá đơn vào hợp đồng của công ty khác');
  r = await a('GET', `/contracts/${id}`);
  assert.equal(r.data.invoices.length, 2);
  r = await a('POST', `/invoices/${invId}/paid`, { paid: true });
  r = await a('GET', '/invoices?paid=1');
  assert.equal(r.data.length, 1);
  assert.equal(r.data[0].contract_number, '01/2026/HĐMB');
  r = await a('GET', `/invoices/${invId}/file`);
  assert.equal(r.type, 'application/pdf');
  r = await a('GET', '/dashboard');
  assert.equal(r.data.invoices.total, 2);
  r = await b('GET', '/dashboard');
  assert.equal(r.data.inboxPending, 0);

  r = await a('POST', '/auth/logout', undefined, { origin: 'https://evil.example' });
  assert.equal(r.status, 403, 'chặn yêu cầu ghi từ trang khác');
  r = await a('DELETE', `/contracts/${id}`);
  assert.equal(r.status, 400, 'xoá hợp đồng hoàn tất cần xác nhận');
  r = await a('DELETE', `/contracts/${id}?force=1`);
  assert.equal(r.status, 200);
  r = await a('GET', '/invoices');
  assert.equal(r.data.length, 2, 'hoá đơn còn nguyên khi xoá hợp đồng');
  assert.equal(r.data[0].contract_id, null);

  // ----- Trợ lý AI (qua máy chủ Claude giả lập) -----
  const sse = async (c, chatId, text) => {
    const res = await c('POST', `/ai/chats/${chatId}/messages`, { text });
    if (!res.type.includes('event-stream')) return res;
    const events = res.data.toString('utf8').split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')));
    return { status: res.status, events, text: events.filter((e) => e.type === 'delta').map((e) => e.text).join(''), last: events.at(-1) };
  };
  r = await a('GET', '/me');
  assert.equal(r.data.aiEnabled, false);
  r = await a('PUT', '/me/ai-key', { key: 'khong-phai-key' });
  assert.equal(r.status, 400, 'sai định dạng key');
  r = await a('PUT', '/me/ai-key', { key: 'sk-ant-api03-bad-0123456789abcdefghijkl' });
  assert.equal(r.status, 400, 'key bị Anthropic từ chối');
  r = await a('PUT', '/me/ai-key', { key: GOOD_KEY });
  assert.equal(r.status, 200);
  assert.equal(r.data.verified, true);
  assert.equal(r.data.aiKeySource, 'user');
  assert.ok(r.data.aiKeyHint.endsWith('ghij') && !JSON.stringify(r.data).includes(GOOD_KEY), 'không trả key về trình duyệt');
  const onDisk = ['app.db', 'app.db-wal'].map((n) => { try { return fs.readFileSync(path.join(dataDir, n), 'latin1'); } catch { return ''; } }).join('');
  assert.ok(!onDisk.includes(GOOD_KEY), 'key được mã hoá trong CSDL');

  r = await a('POST', '/ai/chats', { template_id: tpl.id });
  const chatId = r.data.id;
  r = await sse(a, chatId, 'Soạn hợp đồng thuê kho 500 m2');
  assert.equal(r.last.type, 'done');
  assert.ok(r.events.length > 10, 'trả lời được truyền theo từng đoạn');
  assert.ok(r.text.includes('<hop_dong>') && r.text.includes('Còn thiếu'));
  assert.ok(r.last.draft.startsWith('^ **CỘNG HÒA') && r.last.draft.includes('# HỢP ĐỒNG THUÊ KHO') && !r.last.draft.includes('hop_dong'));
  r = await sse(a, chatId, 'Thêm điều khoản đặt cọc 3 tháng');
  assert.ok(r.last.draft.includes('Điều 2. Đặt cọc'), 'bản thảo được thay bằng bản mới');
  r = await sse(a, chatId, 'Phạt vi phạm tối đa bao nhiêu?');
  assert.ok(r.last.draft.includes('Điều 2. Đặt cọc'), 'câu trả lời không có thẻ thì giữ nguyên bản thảo');
  r = await a('GET', `/ai/chats/${chatId}`);
  assert.equal(r.data.messages.length, 6);
  assert.equal(r.data.title, 'Soạn hợp đồng thuê kho 500 m2');
  const sent = await (await fetch(`http://localhost:${MOCK_PORT}/_requests`)).json();
  const lastReq = sent.at(-1);
  assert.equal(lastReq.key, GOOD_KEY, 'gọi Claude bằng key của người dùng');
  assert.equal(lastReq.body.model, 'claude-opus-5-5');
  assert.equal(lastReq.body.stream, true);
  assert.equal(lastReq.body.messages.length, 5, 'gửi lại đủ lịch sử');
  assert.ok(Array.isArray(lastReq.body.messages[1].content), 'giữ nguyên khối nội dung của mô hình');
  assert.ok(lastReq.body.system.includes('Công ty A') && lastReq.body.system.includes('Nguyễn Văn A'), 'system prompt có hồ sơ công ty');
  assert.ok(lastReq.body.system.includes('<mau_hop_dong>'), 'system prompt có mẫu đã chọn');
  r = await a('GET', '/ai/chats');
  assert.equal(r.data.length, 1);
  r = await b('GET', `/ai/chats/${chatId}`);
  assert.equal(r.status, 404, 'công ty khác không đọc được cuộc trò chuyện');
  r = await b('POST', '/ai/chats', {});
  r = await sse(b, r.data.id, 'xin chào');
  assert.equal(r.status, 400, 'chưa có key thì không chat được');
  r = await a('POST', '/ai/draft', { prompt: 'soạn thử' });
  assert.ok(r.data.content.includes('<hop_dong>'), 'soạn một lần trong trình soạn vẫn chạy');
  // OCR
  const fakeJpeg = '/9j/' + Buffer.from('anh-gia-lap'.repeat(20)).toString('base64').replace(/=+$/, '');
  r = await b('POST', '/ai/ocr', { image: fakeJpeg });
  assert.equal(r.status, 400, 'OCR cần API key');
  r = await a('POST', '/ai/ocr', { image: 'khong-phai-anh' });
  assert.equal(r.status, 400, 'OCR từ chối dữ liệu không phải JPEG');
  r = await a('POST', '/ai/ocr', { image: fakeJpeg });
  assert.equal(r.status, 200);
  assert.ok(r.data.text.includes('# HỢP ĐỒNG SCAN') && r.data.truncated === false);
  const ocrReq = (await (await fetch(`http://localhost:${MOCK_PORT}/_requests`)).json()).at(-1);
  assert.equal(ocrReq.body.messages[0].content[0].type, 'image', 'ảnh đứng trước câu lệnh');
  assert.equal(ocrReq.body.messages[0].content[0].source.data, fakeJpeg);
  assert.equal(ocrReq.body.output_config.effort, 'low');
  r = await a('POST', '/ai/ocr', { image: '/9j/' + 'A'.repeat(4_000_000) });
  assert.equal(r.status, 200, 'nhận được ảnh lớn hơn giới hạn JSON mặc định');

  r = await a('DELETE', `/ai/chats/${chatId}`);
  r = await a('DELETE', '/me/ai-key');
  assert.equal(r.data.aiEnabled, false);

  r = await a('POST', '/ai/draft', { prompt: 'thử' });
  assert.equal(r.status, 400, 'AI tắt khi không có khoá API');
  console.log('✔ Tất cả kiểm thử đều đạt.');
}

const env = { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, NODE_NO_WARNINGS: '1', ANTHROPIC_BASE_URL: `http://localhost:${MOCK_PORT}` };
delete env.ANTHROPIC_API_KEY;
delete env.ANTHROPIC_AUTH_TOKEN;
const server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
server.stdout.once('data', async () => {
  const mock = await mockClaude.start(MOCK_PORT);
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => {
      server.kill();
      mock.close();
      mock.closeAllConnections();
      setTimeout(() => fs.rmSync(dataDir, { recursive: true, force: true }), 300);
    });
});
