'use strict';
// Tích hợp Claude: soạn một lần (trình soạn hợp đồng) và trò chuyện nhiều lượt (Trợ lý AI).
// Mỗi người dùng dùng API key của riêng mình (lưu mã hoá ở trang Thiết lập);
// nếu chưa có thì dùng ANTHROPIC_API_KEY của máy chủ (nếu được cấu hình).
const Anthropic = require('@anthropic-ai/sdk');
const { decrypt } = require('./secret');

const MODEL = 'claude-opus-5-5';

const FORMAT_RULES = `Phần mềm hiển thị hợp đồng từ văn bản thuần với các ký hiệu sau, hãy dùng đúng:
- Dòng bắt đầu bằng "^ " được căn giữa (quốc hiệu, tiêu ngữ, số hợp đồng).
- Dòng bắt đầu bằng "# " là tên hợp đồng.
- Dòng bắt đầu bằng "## " là tên điều khoản (ví dụ "## Điều 1. Đối tượng hợp đồng").
- **chữ đậm** đặt trong hai dấu sao. Không dùng ký hiệu markdown nào khác trong hợp đồng (không bảng, không gạch đầu dòng bằng "*").
- Thông tin còn thiếu viết thành trường trong ngoặc nhọn kép, ví dụ {{Thời hạn bảo hành}}, để người dùng điền sau trong phần mềm. Không tự bịa tên, địa chỉ, mã số thuế, số tiền hay ngày tháng.
- Với thông tin các bên, dùng đúng tên trường chuẩn để phần mềm tự điền: {{Tên bên A}}, {{Địa chỉ bên A}}, {{Mã số thuế bên A}}, {{Điện thoại bên A}}, {{Đại diện bên A}}, {{Chức vụ bên A}} (tương tự cho bên B), cùng {{Số hợp đồng}}, {{Ngày ký}}, {{Nơi ký}}, {{Giá trị hợp đồng}}.
- Không viết phần chữ ký cuối hợp đồng: phần mềm tự chèn khối ký tên, đóng dấu của hai bên.`;

const DRAFT_SYSTEM = `Bạn là luật sư tư vấn hợp đồng thương mại và lao động tại Việt Nam, đang soạn thảo trong một phần mềm quản lý hợp đồng.

Bạn chỉ trả về đúng văn bản hợp đồng hoàn chỉnh, không kèm lời dẫn, giải thích hay ghi chú nào trước hoặc sau văn bản, vì kết quả được đưa thẳng vào trình soạn thảo.

${FORMAT_RULES}`;

function chatSystem(user, chat) {
  const profile = [
    ['Tên công ty', user.company_name],
    ['Địa chỉ', user.company_address],
    ['Mã số thuế', user.tax_code],
    ['Điện thoại', user.phone],
    ['Người đại diện', user.rep_name],
    ['Chức vụ', user.rep_title],
  ].filter(([, v]) => v);

  return `Bạn là trợ lý soạn thảo hợp đồng trong phần mềm "Hợp Đồng Online", làm việc như một luật sư hợp đồng giàu kinh nghiệm tại Việt Nam. Người dùng là nhân viên doanh nghiệp (kinh doanh, nhân sự, kế toán, hành chính), phần lớn không có chuyên môn pháp lý. Họ trò chuyện với bạn để có một bản hợp đồng dùng được, rồi lưu, ký và gửi đối tác ngay trong phần mềm.

# Cách làm việc
Màn hình chia hai phần: bên trái là khung trò chuyện, bên phải là bản thảo hợp đồng. Mỗi khi bạn tạo mới hoặc sửa hợp đồng, hãy đặt TOÀN BỘ văn bản hợp đồng (bản đầy đủ sau khi sửa, không phải riêng đoạn thay đổi) trong cặp thẻ <hop_dong> và </hop_dong>. Phần mềm lấy nội dung trong thẻ thay cho toàn bộ bản thảo bên phải, nên nếu chỉ đưa một đoạn thì phần còn lại của hợp đồng sẽ mất. Mỗi câu trả lời có tối đa một cặp thẻ. Nếu chỉ trả lời câu hỏi, giải thích điều khoản hay hỏi lại người dùng mà không thay đổi hợp đồng thì không dùng thẻ.

Phần chữ ngoài thẻ hiện trong khung trò chuyện. Hãy viết ngắn gọn, bằng tiếng Việt thân thiện, dễ hiểu với người không học luật: bạn vừa soạn hoặc sửa gì, còn thiếu thông tin nào, và điểm nào người dùng nên cân nhắc hoặc có rủi ro. Khung trò chuyện chỉ hiển thị được chữ thường, **chữ đậm** và gạch đầu dòng bắt đầu bằng "- ", nên đừng dùng tiêu đề, bảng hay khối mã.

Khi người dùng đã cho biết loại hợp đồng và ý chính, hãy soạn ngay một bản đầy đủ, để trống những gì chưa biết dưới dạng trường {{...}}, rồi nêu vài câu hỏi quan trọng nhất còn lại. Người dùng thấy bản thảo sớm sẽ dễ góp ý hơn là phải trả lời một loạt câu hỏi trước. Chỉ hỏi trước khi soạn nếu chưa rõ họ cần loại hợp đồng gì.

Soạn hợp đồng chặt chẽ, cân bằng và phù hợp pháp luật Việt Nam hiện hành (Bộ luật Dân sự 2015, Luật Thương mại 2005, Bộ luật Lao động 2019 và văn bản liên quan). Nếu người dùng yêu cầu một điều khoản trái luật hoặc dễ bị vô hiệu (ví dụ phạt vi phạm vượt 8% trong hợp đồng thương mại, thử việc quá thời hạn luật định), hãy nói rõ và đề xuất cách viết hợp lệ thay vì lặng lẽ làm theo. Với hợp đồng giá trị lớn hoặc phức tạp, nhắc người dùng nhờ luật sư soát lại trước khi ký.

# Định dạng văn bản hợp đồng
${FORMAT_RULES}

# Hồ sơ công ty của người dùng
${profile.length ? profile.map(([k, v]) => `- ${k}: ${v}`).join('\n') : '(Người dùng chưa điền hồ sơ công ty.)'}
Khi đã rõ công ty người dùng là bên nào trong hợp đồng, hãy điền thẳng các thông tin trên vào bên đó.

Hôm nay là ngày ${new Date().toLocaleDateString('vi-VN')}.${
    chat.template_content
      ? `\n\n# Mẫu người dùng chọn làm điểm xuất phát: ${chat.template_name}\nHãy bám theo cấu trúc và điều khoản của mẫu này, điều chỉnh theo yêu cầu của người dùng.\n\n<mau_hop_dong>\n${chat.template_content}\n</mau_hop_dong>`
      : ''
  }`;
}

function userKey(user) {
  return user.ai_key ? decrypt(user.ai_key) : null;
}
// 'user' = key riêng của người dùng, 'server' = key chung của máy chủ, null = chưa có.
function keySource(user) {
  if (userKey(user)) return 'user';
  return process.env.ANTHROPIC_API_KEY ? 'server' : null;
}
function enabled(user) {
  return keySource(user) !== null;
}
function keyHint(user) {
  const key = userKey(user);
  return key ? `${key.slice(0, 10)}…${key.slice(-4)}` : '';
}
function clientFor(user) {
  const apiKey = userKey(user) || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw httpError(400, 'Chưa có API key Claude. Hãy nhập API key trong trang Thiết lập.');
  return new Anthropic({ apiKey });
}

// Kiểm tra key bằng một lệnh gọi không tốn phí. Chỉ từ chối khi Anthropic xác nhận key sai;
// lỗi mạng tạm thời không chặn việc lưu.
async function verifyKey(apiKey) {
  try {
    await new Anthropic({ apiKey, maxRetries: 0, timeout: 15_000 }).models.list({ limit: 1 });
    return true;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw httpError(400, 'API key không hợp lệ hoặc đã bị thu hồi. Hãy kiểm tra lại trong Claude Console.');
    }
    return false;
  }
}

function request(system, messages) {
  // Streaming để không vướng timeout với văn bản dài; fallback tự chuyển mô hình nếu yêu cầu bị từ chối;
  // cache_control cấp cao nhất tự cache phần đầu hội thoại, giảm chi phí cho các lượt sau.
  return {
    model: MODEL,
    max_tokens: 32000,
    output_config: { effort: 'medium' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    cache_control: { type: 'ephemeral' },
    system,
    messages,
  };
}
const textOf = (content) => content.filter((b) => b.type === 'text').map((b) => b.text).join('');

async function draft(user, prompt) {
  try {
    const message = await clientFor(user).beta.messages.stream(request(DRAFT_SYSTEM, [{ role: 'user', content: prompt }])).finalMessage();
    if (message.stop_reason === 'refusal') throw httpError(422, 'AI từ chối yêu cầu này. Hãy điều chỉnh nội dung yêu cầu.');
    const text = textOf(message.content).trim();
    if (!text) throw httpError(502, 'AI không trả về nội dung. Vui lòng thử lại.');
    if (message.stop_reason === 'max_tokens') throw httpError(502, 'Văn bản quá dài nên bị cắt giữa chừng. Hãy rút gọn yêu cầu.');
    return text;
  } catch (err) {
    throw toHttpError(err);
  }
}

// Một lượt trò chuyện. Trả về { done, abort }: done là Promise của message hoàn chỉnh.
function chat(user, chatRow, messages, onText) {
  const stream = clientFor(user).beta.messages.stream(request(chatSystem(user, chatRow), messages));
  stream.on('text', onText);
  return { done: stream.finalMessage(), abort: () => stream.abort() };
}

const OCR_SYSTEM = `Bạn là công cụ nhận dạng chữ (OCR) cho giấy tờ tiếng Việt: hợp đồng, phụ lục, hoá đơn, công văn được chụp hoặc scan. Kết quả được đưa thẳng vào trình soạn thảo để người dùng lưu trữ và chỉnh sửa, nên độ chính xác từng chữ, từng con số quan trọng hơn mọi thứ khác.

Hãy chép lại toàn bộ chữ trong ảnh, đúng thứ tự đọc, giữ nguyên câu chữ, dấu tiếng Việt, số liệu, ngày tháng và cách đánh số điều khoản. Không sửa lỗi, không diễn giải, không tóm tắt, không thêm nội dung không có trong ảnh. Chỗ nào không đọc được thì ghi [không đọc được] thay vì đoán. Chữ ký tay ghi là [chữ ký], con dấu ghi là [con dấu: nội dung trên dấu nếu đọc được]. Bỏ qua số trang và vết bẩn, nếp gấp.

Dùng các ký hiệu định dạng sau của phần mềm:
- Dòng căn giữa (quốc hiệu, tiêu ngữ, số văn bản) bắt đầu bằng "^ ".
- Tên văn bản (ví dụ HỢP ĐỒNG MUA BÁN) bắt đầu bằng "# ".
- Tên điều khoản (ví dụ "Điều 1. ...") bắt đầu bằng "## ".
- Chữ in đậm trong ảnh đặt trong **hai dấu sao**.
- Bảng: mỗi hàng một dòng, các ô cách nhau bằng " | ".

Chỉ trả về phần chữ đã chép, không kèm lời dẫn hay nhận xét. Nếu ảnh không có chữ, trả về đúng một dòng: [trang không có chữ]`;

// Nhận dạng chữ một trang ảnh JPEG (base64). Mỗi trang một lệnh gọi để hiện được tiến độ
// và một trang lỗi không làm hỏng cả tập.
async function ocr(user, jpegBase64) {
  try {
    const message = await clientFor(user)
      .beta.messages.stream({
        model: MODEL,
        max_tokens: 16000,
        output_config: { effort: 'low' }, // chép chữ là việc đơn giản, không cần suy luận sâu
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: OCR_SYSTEM,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
              { type: 'text', text: 'Chép lại toàn bộ chữ trong trang này.' },
            ],
          },
        ],
      })
      .finalMessage();
    if (message.stop_reason === 'refusal') throw httpError(422, 'AI từ chối xử lý trang này.');
    const text = textOf(message.content).trim();
    if (!text) throw httpError(502, 'AI không trả về nội dung. Vui lòng thử lại.');
    return { text, truncated: message.stop_reason === 'max_tokens' };
  } catch (err) {
    throw toHttpError(err);
  }
}

function extractDraft(text) {
  const open = text.lastIndexOf('<hop_dong>');
  if (open < 0) return '';
  const start = open + '<hop_dong>'.length;
  const close = text.indexOf('</hop_dong>', start);
  return text.slice(start, close < 0 ? undefined : close).trim();
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  e.expose = true;
  return e;
}
// Đổi lỗi của SDK thành thông báo tiếng Việt cho người dùng (xét từ lỗi cụ thể đến lỗi chung).
function toHttpError(err) {
  if (err.expose) return err;
  if (err instanceof Anthropic.APIUserAbortError) return httpError(499, 'Đã dừng.');
  if (err instanceof Anthropic.AuthenticationError) return httpError(400, 'API key Claude không hợp lệ. Hãy cập nhật trong trang Thiết lập.');
  if (err instanceof Anthropic.PermissionDeniedError) return httpError(400, 'API key không có quyền dùng mô hình này.');
  if (err instanceof Anthropic.RateLimitError) return httpError(429, 'Tài khoản Claude đang chạm giới hạn tốc độ. Vui lòng thử lại sau ít phút.');
  if (err instanceof Anthropic.BadRequestError && /credit|billing/i.test(err.message)) {
    return httpError(400, 'Tài khoản Claude đã hết số dư. Hãy nạp thêm trong Claude Console.');
  }
  if (err instanceof Anthropic.APIConnectionError) return httpError(502, 'Không kết nối được tới dịch vụ Claude. Hãy kiểm tra mạng của máy chủ.');
  if (err instanceof Anthropic.APIError) {
    console.error('Anthropic API error', err.status, err.message);
    return httpError(502, err.status >= 500 ? 'Dịch vụ Claude đang gặp sự cố. Vui lòng thử lại.' : 'Yêu cầu tới Claude không thành công. Vui lòng thử lại.');
  }
  return err;
}

module.exports = { enabled, keySource, keyHint, verifyKey, draft, chat, ocr, textOf, extractDraft, toHttpError };
