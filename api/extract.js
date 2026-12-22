// Hàm Vercel: đọc ảnh hoá đơn bằng Claude cho web và app. API key chỉ nằm ở đây.
// Biến môi trường (Vercel → Settings → Environment Variables):
//   ANTHROPIC_API_KEY   bắt buộc
//   OCR_ALLOWED_EMAILS  bắt buộc — Gmail được dùng, cách nhau bằng dấu phẩy; "@congty.vn" = cả tên miền
//   OCR_CLIENT_IDS      tuỳ chọn — thay danh sách OAuth client ID mặc định
// Không lưu ảnh, không ghi token hay nội dung hoá đơn vào log.
import { EXTRACT_MAX_PAGES, buildExtractRequest, normalizeExtraction } from './_extract-core.js';

const CLIENT_IDS = [
  '6665982716-1t6a7l2sd4b4uec9o0bp9qsl8tsdp9b5.apps.googleusercontent.com', // iOS
  '6665982716-qu3h9qa50liccdnkfl2ipgni9ds8spug.apps.googleusercontent.com', // Android
  '6665982716-rf2fkpiklpfnnr14sdu357it55b4rcob.apps.googleusercontent.com', // web
];
const MAX_IMAGE_CHARS = 2_000_000;

const list = (s) => String(s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const str = (v, max) => String(v ?? '').slice(0, max);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Access token Google của đúng app này + email nằm trong danh sách cho phép. */
async function authorize(req, env, fetchImpl) {
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1];
  if (!token) throw new HttpError(401, 'Chưa đăng nhập Google.');
  const info = await fetchImpl(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
  const t = info.ok ? await info.json() : null;
  const clients = env.OCR_CLIENT_IDS ? list(env.OCR_CLIENT_IDS) : CLIENT_IDS;
  if (!t || !clients.includes(String(t.aud || '').toLowerCase())) throw new HttpError(401, 'Phiên đăng nhập Google không hợp lệ — đăng nhập lại.');
  // Token của web chỉ có quyền drive.file (không kèm email) → hỏi Drive xem là tài khoản nào
  const about = await fetchImpl('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: `Bearer ${token}` } });
  const email = String((about.ok ? (await about.json()).user?.emailAddress : '') || '').toLowerCase();
  const allowed = list(env.OCR_ALLOWED_EMAILS);
  if (!email || !allowed.some((a) => (a.startsWith('@') ? email.endsWith(a) : email === a))) throw new HttpError(403, 'Tài khoản này chưa được cấp quyền đọc hoá đơn tự động.');
}

export async function handle(req, res, { env = process.env, fetchImpl = fetch } = {}) {
  res.setHeader('Access-Control-Allow-Origin', '*'); // xác thực bằng Bearer token, không dùng cookie
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    if (!env.ANTHROPIC_API_KEY || !env.OCR_ALLOWED_EMAILS) throw new HttpError(503, 'Máy chủ chưa cấu hình đọc hoá đơn tự động.');
    await authorize(req, env, fetchImpl);

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const images = Array.isArray(body.images) ? body.images : [];
    if (!images.length || images.length > EXTRACT_MAX_PAGES || !images.every((x) => typeof x === 'string' && x.length <= MAX_IMAGE_CHARS && /^[A-Za-z0-9+/=]+$/.test(x)))
      throw new HttpError(400, `Gửi 1–${EXTRACT_MAX_PAGES} ảnh JPEG.`);
    const ctx = {
      flow: body.flow === 'Thu' ? 'Thu' : 'Chi',
      tags: (Array.isArray(body.tags) ? body.tags : []).slice(0, 50).map((t) => ({ id: str(t?.id, 60), label: str(t?.label, 60) })),
      company: { name: str(body.company?.name, 200), taxCode: str(body.company?.taxCode, 20) },
      today: new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, ''),
    };

    const ai = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(buildExtractRequest(images, ctx)),
    });
    if (!ai.ok) {
      console.error('[extract] Claude API', ai.status);
      throw new HttpError(ai.status === 429 ? 429 : 502, ai.status === 429 ? 'Đang quá tải hoặc hết hạn mức — thử lại sau.' : 'Dịch vụ đọc hoá đơn đang lỗi.');
    }
    const out = await ai.json();
    const text = out.content?.find((c) => c.type === 'text')?.text;
    if (out.stop_reason !== 'end_turn' || !text) throw new HttpError(502, 'Không đọc được chứng từ này.');
    return res.status(200).json({ fields: normalizeExtraction(JSON.parse(text), ctx) });
  } catch (err) {
    if (!(err instanceof HttpError)) console.error('[extract]', err?.name);
    return res.status(err instanceof HttpError ? err.status : 500).json({ error: err instanceof HttpError ? err.message : 'Lỗi máy chủ khi đọc hoá đơn.' });
  }
}

export default function handler(req, res) {
  return handle(req, res);
}
