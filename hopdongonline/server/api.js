'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { get, all, run, transaction, UPLOAD_DIR, DEFAULT_DEPARTMENTS, DEFAULT_CATEGORIES } = require('./db');
const ai = require('./ai');
const { encrypt } = require('./secret');
const gdrive = require('./gdrive');
const tax = require('./taxonomy');

const router = express.Router();
const upload = multer({ dest: UPLOAD_DIR, limits: { fileSize: 25 * 1024 * 1024, files: 1 } });

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (msg) => new HttpError(400, msg);
const now = () => new Date().toISOString();
const UNCLASSIFIED = 'Chưa phân loại';

// ---------- helpers ----------
function str(v, max = 500) {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function dateOrNull(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}
function numOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
// Type tag: slug không dấu (vd. "Thuê tài sản" → "thue_tai_san"), dùng trong tên file trên Drive.
function tagOf(v) {
  return tax.core.slugify(typeof v === 'string' ? v : '');
}
function emailOf(v) {
  const e = str(v, 200).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : '';
}
function validImage(v) {
  return (
    typeof v === 'string' &&
    v.length <= 1_000_000 &&
    /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(v)
  );
}
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(password, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function contentHash(c) {
  return crypto.createHash('sha256').update(`${c.title}\n${c.number}\n${c.content}`).digest('hex');
}
function publicUser(u) {
  const { password_hash, ai_key, ...rest } = u; // không bao giờ trả API key về trình duyệt
  return {
    ...rest,
    departments: JSON.parse(u.departments),
    categories: JSON.parse(u.categories),
    aiEnabled: ai.enabled(u),
    aiKeySource: ai.keySource(u),
    aiKeyHint: ai.keyHint(u),
  };
}
function logEvent(contractId, action, actor, req) {
  run('INSERT INTO events (contract_id, action, actor, ip, at) VALUES (?, ?, ?, ?, ?)', contractId, action, actor, req.ip || '', now());
}
function actorOf(user) {
  return user.company_name || user.name || user.email;
}
function removeFile(name) {
  if (name) fs.rmSync(path.join(UPLOAD_DIR, path.basename(name)), { force: true });
}
// Chỉ nhận PDF thật (kiểm tra chữ ký tệp), tên tệp tiếng Việt được giải mã lại từ latin1.
function acceptPdf(file) {
  if (!file) return null;
  const fd = fs.openSync(file.path, 'r');
  const head = Buffer.alloc(5);
  fs.readSync(fd, head, 0, 5, 0);
  fs.closeSync(fd);
  if (head.toString('latin1') !== '%PDF-') {
    removeFile(file.filename);
    throw bad('Tệp tải lên phải là PDF.');
  }
  return { path: file.filename, name: Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200) };
}
function sendPdf(res, filePath, fileName) {
  const full = path.join(UPLOAD_DIR, path.basename(filePath));
  if (!fs.existsSync(full)) throw new HttpError(404, 'Không tìm thấy tệp.');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(fileName || 'tai-lieu.pdf')}`);
  res.setHeader('Cache-Control', 'private, no-store');
  fs.createReadStream(full).pipe(res);
}

// ---------- middleware ----------
// Ảnh gửi lên để OCR lớn hơn các yêu cầu JSON khác nên có giới hạn riêng.
const jsonBody = express.json({ limit: '3mb' });
const ocrBody = express.json({ limit: '9mb' });
router.use((req, res, next) => (req.path === '/ai/ocr' ? ocrBody : jsonBody)(req, res, next));
router.use((req, res, next) => {
  req.body ??= {};
  next();
});

// Chặn yêu cầu ghi đến từ trang khác (bổ sung cho cookie SameSite=Lax).
router.use((req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin) {
      let host = '';
      try {
        host = new URL(origin).host;
      } catch {}
      if (host !== req.get('host')) return next(new HttpError(403, 'Yêu cầu không hợp lệ.'));
    }
  }
  next();
});

router.use((req, res, next) => {
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  if (m) {
    const user = get(
      'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?',
      m[1], now()
    );
    if (user) {
      req.user = user;
      req.sid = m[1];
    }
  }
  next();
});

// Sau mỗi thay đổi hợp đồng thành công: hẹn đồng bộ Google Drive (nếu người dùng đã bật tự động).
router.use((req, res, next) => {
  if (req.method !== 'GET') {
    const p = req.path; // ghi lại ngay: lúc phản hồi xong, Express có thể đã đổi req.url
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      if (req.user && (p.startsWith('/contracts') || p.startsWith('/invoices'))) gdrive.schedule(req.user.id);
      const share = /^\/share\/([a-f0-9]{64})\/sign$/.exec(p);
      if (share) {
        const c = get('SELECT user_id FROM contracts WHERE share_token = ?', share[1]);
        if (c) gdrive.schedule(c.user_id);
      }
    });
  }
  next();
});

function auth(req, res, next) {
  if (!req.user) return next(new HttpError(401, 'Vui lòng đăng nhập.'));
  next();
}

function startSession(req, res, userId) {
  const sid = crypto.randomBytes(32).toString('hex');
  const maxAge = 30 * 24 * 3600 * 1000;
  run('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)', sid, userId, new Date(Date.now() + maxAge).toISOString());
  run('DELETE FROM sessions WHERE expires_at < ?', now());
  res.cookie('sid', sid, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge, path: '/' });
}

// Giới hạn số lần thử đăng nhập / đăng ký theo IP.
const attempts = new Map();
function rateLimit(req, max = 15, windowMs = 10 * 60 * 1000, key = req.ip || 'unknown') {
  const t = Date.now();
  const list = (attempts.get(key) || []).filter((x) => t - x < windowMs);
  if (list.length >= max) throw new HttpError(429, 'Bạn thử quá nhiều lần. Vui lòng đợi ít phút.');
  list.push(t);
  attempts.set(key, list);
}

// ---------- auth ----------
router.post('/auth/register', (req, res) => {
  rateLimit(req);
  const email = emailOf(req.body.email);
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!email) throw bad('Email không hợp lệ.');
  if (password.length < 8) throw bad('Mật khẩu cần ít nhất 8 ký tự.');
  if (get('SELECT id FROM users WHERE email = ?', email)) throw bad('Email này đã được đăng ký.');
  const r = run(
    `INSERT INTO users (email, password_hash, name, company_name, departments, categories, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    email, hashPassword(password), str(req.body.name, 100), str(req.body.company_name, 200),
    JSON.stringify(DEFAULT_DEPARTMENTS), JSON.stringify(DEFAULT_CATEGORIES), now()
  );
  startSession(req, res, Number(r.lastInsertRowid));
  res.json(publicUser(get('SELECT * FROM users WHERE id = ?', Number(r.lastInsertRowid))));
});

// Đăng nhập thử không cần mật khẩu: CHỈ bật khi chạy máy chủ với cờ --test-login (npm run dev)
// hoặc TEST_LOGIN=1. Vào một tài khoản thử riêng, không vào được tài khoản thật nào.
const TEST_LOGIN = process.argv.includes('--test-login') || process.env.TEST_LOGIN === '1';
const TEST_EMAIL = 'test@hopdong.local';

router.get('/config', (req, res) => {
  res.json({ testLogin: TEST_LOGIN });
});

// Hợp đồng mẫu cho tài khoản thử: rải đều các loại, năm, quý, tháng để thấy ngay cây thư mục.
const DEMO_CONTRACTS = [
  ['Hợp đồng cho thuê xe ô tô', 'Công ty CP Logistics Sao Việt', '2026-01-12', 'Kinh doanh', 45000000, 'completed'],
  ['Hợp đồng sửa chữa, bảo dưỡng xe', 'Garage Ô tô Thành Công', '2026-02-20', 'Kỹ thuật - Xưởng', 18500000, 'draft'],
  ['Hợp đồng mua bán xe ô tô', 'Công ty TNHH Ô tô Miền Nam', '2026-04-05', 'Kinh doanh', 820000000, 'draft'],
  ['Hợp đồng vận chuyển hàng hoá', 'Công ty CP Thực phẩm An Khang', '2026-05-18', 'Kinh doanh', 120000000, 'draft'],
  ['Hợp đồng lao động', 'Trần Văn Bình', '2026-07-01', 'Nhân sự', null, 'draft'],
  ['Hợp đồng sửa chữa, bảo dưỡng xe', 'Xưởng Dịch vụ Ô tô Phú Mỹ', '2026-08-14', 'Kỹ thuật - Xưởng', 9200000, 'draft'],
  ['Hợp đồng dịch vụ', 'Công ty TNHH Phần mềm Minh Long', '2026-10-10', 'Hành chính', 36000000, 'draft'],
  ['Hợp đồng vận chuyển hàng hoá', 'Công ty TNHH Gỗ Nội thất Đông Á', '2026-11-03', 'Kinh doanh', 64000000, 'draft'],
  ['Hợp đồng thuê văn phòng', 'Công ty CP Bất động sản Hưng Phát', '2025-11-03', 'Hành chính', 240000000, 'draft'],
  ['Hợp đồng mua bán hàng hoá', 'Công ty TNHH Lốp xe Đại Phát', '2025-08-22', 'Kinh doanh', 95000000, 'draft'],
  ['Hợp đồng cho thuê xe ô tô', 'Công ty TNHH Xây dựng Hoà Bình', '2025-03-15', 'Kinh doanh', 60000000, 'draft'],
  ['Hợp đồng mua bán xe ô tô', 'Công ty CP Vận tải Bắc Nam', '2024-09-27', 'Kinh doanh', 1150000000, 'draft'],
];
function seedDemoContracts(user) {
  const fill = (text, values) => text.replace(/\{\{\s*([^{}\n]+?)\s*\}\}/g, (whole, key) => values[key] || whole);
  const t = now();
  transaction(() => {
    DEMO_CONTRACTS.forEach(([tplName, partner, signDate, department, value, status], i) => {
      const tpl = get('SELECT content, category FROM templates WHERE user_id IS NULL AND name = ?', tplName);
      if (!tpl) return;
      const [y, mo, d] = signDate.split('-');
      const number = `${String(i + 1).padStart(2, '0')}/${y}/HĐ`;
      const content = fill(tpl.content, {
        'Số hợp đồng': number, 'Ngày ký': `${d}/${mo}/${y}`, 'Nơi ký': 'TP. Hồ Chí Minh',
        'Tên bên A': user.company_name, 'Địa chỉ bên A': user.company_address, 'Mã số thuế bên A': user.tax_code,
        'Điện thoại bên A': user.phone, 'Đại diện bên A': user.rep_name, 'Chức vụ bên A': user.rep_title,
        'Tên bên B': partner, 'Giá trị hợp đồng': value ? new Intl.NumberFormat('vi-VN').format(value) : '',
      });
      const r = run(
        `INSERT INTO contracts (user_id, kind, number, title, content, partner_name, owner_side, year, department, category,
           value, sign_date, status, notes, created_at, updated_at)
         VALUES (?, 'electronic', ?, ?, ?, ?, 'A', ?, ?, ?, ?, ?, 'draft', 'Hợp đồng mẫu để dùng thử.', ?, ?)`,
        user.id, number, `${tplName} - ${partner}`, content, partner, Number(y), department, tpl.category, value, signDate, t, t
      );
      const id = Number(r.lastInsertRowid);
      run('INSERT INTO events (contract_id, action, actor, ip, at) VALUES (?, ?, ?, ?, ?)', id, 'Tạo hợp đồng mẫu', user.company_name, '', t);
      // Một hợp đồng đã ký đủ hai bên (chữ ký dạng chữ) để xem trạng thái "Hoàn tất".
      if (status === 'completed') {
        const c = get('SELECT * FROM contracts WHERE id = ?', id);
        for (const [side, signer, title] of [['A', user.rep_name, user.rep_title], ['B', 'Lê Thị Sao', 'Giám đốc']]) {
          run(
            `INSERT INTO contract_signatures (contract_id, side, signer_name, signer_title, signature_img, seal_img, signed_at, ip, user_id, content_hash)
             VALUES (?, ?, ?, ?, NULL, NULL, ?, '', ?, ?)`,
            id, side, signer, title, `${signDate}T09:00:00.000Z`, side === 'A' ? user.id : null, contentHash(c)
          );
        }
        run("UPDATE contracts SET status = 'completed' WHERE id = ?", id);
      }
    });
  });
}

router.post('/auth/test-login', (req, res) => {
  if (!TEST_LOGIN) throw new HttpError(404, 'Không tìm thấy.');
  let user = get('SELECT * FROM users WHERE email = ?', TEST_EMAIL);
  if (!user) {
    run(
      `INSERT INTO users (email, password_hash, name, company_name, company_address, tax_code, phone, rep_name, rep_title, departments, categories, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      TEST_EMAIL, hashPassword(crypto.randomBytes(24).toString('hex')), 'Người dùng thử', 'Công ty TNHH Thử Nghiệm',
      '1 Đường Thử Nghiệm, Quận 1, TP. Hồ Chí Minh', '0300000000', '028 0000 0000', 'Nguyễn Văn Thử', 'Giám đốc',
      JSON.stringify(DEFAULT_DEPARTMENTS), JSON.stringify(DEFAULT_CATEGORIES), now()
    );
    user = get('SELECT * FROM users WHERE email = ?', TEST_EMAIL);
  }
  // Tài khoản thử chưa có hợp đồng nào (mới tạo, hoặc đã xoá hết) thì nạp lại bộ hợp đồng mẫu.
  if (!get('SELECT id FROM contracts WHERE user_id = ? LIMIT 1', user.id)) seedDemoContracts(user);
  startSession(req, res, user.id);
  res.json(publicUser(user));
});

router.post('/auth/login', (req, res) => {
  rateLimit(req);
  const user = get('SELECT * FROM users WHERE email = ?', emailOf(req.body.email));
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!user || !checkPassword(password, user.password_hash)) throw new HttpError(401, 'Email hoặc mật khẩu không đúng.');
  startSession(req, res, user.id);
  res.json(publicUser(user));
});

router.post('/auth/logout', (req, res) => {
  if (req.sid) run('DELETE FROM sessions WHERE id = ?', req.sid);
  res.clearCookie('sid', { path: '/' });
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  res.json(req.user ? publicUser(req.user) : null);
});

router.put('/me', auth, (req, res) => {
  const b = req.body;
  const list = (v, fallback) => {
    if (!Array.isArray(v)) return fallback;
    const out = [...new Set(v.map((x) => str(x, 60)).filter(Boolean))].slice(0, 50);
    return JSON.stringify(out);
  };
  run(
    `UPDATE users SET name = ?, company_name = ?, company_address = ?, tax_code = ?, phone = ?, rep_name = ?, rep_title = ?,
       departments = ?, categories = ? WHERE id = ?`,
    str(b.name, 100), str(b.company_name, 200), str(b.company_address, 300), str(b.tax_code, 30), str(b.phone, 30),
    str(b.rep_name, 100), str(b.rep_title, 100),
    list(b.departments, req.user.departments), list(b.categories, req.user.categories), req.user.id
  );
  res.json(publicUser(get('SELECT * FROM users WHERE id = ?', req.user.id)));
});

// API key Claude của người dùng: kiểm tra với Anthropic rồi lưu dạng mã hoá.
router.put('/me/ai-key', auth, async (req, res) => {
  rateLimit(req, 10, 10 * 60 * 1000, `aikey:${req.user.id}`);
  const key = typeof req.body.key === 'string' ? req.body.key.trim() : '';
  if (!/^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(key)) throw bad('API key không đúng định dạng (bắt đầu bằng "sk-ant-").');
  const verified = await ai.verifyKey(key);
  run('UPDATE users SET ai_key = ? WHERE id = ?', encrypt(key), req.user.id);
  res.json({ ...publicUser(get('SELECT * FROM users WHERE id = ?', req.user.id)), verified });
});

router.delete('/me/ai-key', auth, (req, res) => {
  run('UPDATE users SET ai_key = NULL WHERE id = ?', req.user.id);
  res.json(publicUser(get('SELECT * FROM users WHERE id = ?', req.user.id)));
});

// ---------- Google Drive ----------
const driveErr = (err) => (err instanceof gdrive.DriveError && err.status ? new HttpError(err.status, err.message) : err);
// Địa chỉ Google chuyển về sau khi người dùng cấp quyền; phải khai báo y hệt trong Google Cloud.
const driveRedirect = (req) => `${req.protocol}://${req.get('host')}/api/gdrive/callback`;

router.get('/gdrive', auth, (req, res) => {
  res.json({ ...gdrive.status(req.user.id), redirectUri: driveRedirect(req) });
});

router.put('/gdrive/credentials', auth, (req, res) => {
  try {
    gdrive.saveCredentials(req.user.id, req.body.client_id, req.body.client_secret);
  } catch (err) {
    throw driveErr(err);
  }
  res.json(gdrive.status(req.user.id));
});

router.put('/gdrive/options', auth, async (req, res) => {
  try {
    await gdrive.saveOptions(req.user.id, { rootName: req.body.root_name, autoSync: req.body.auto_sync });
  } catch (err) {
    throw driveErr(err);
  }
  res.json(gdrive.status(req.user.id));
});

router.post('/gdrive/connect', auth, (req, res) => {
  try {
    res.json({ url: gdrive.startAuth(req.user.id, driveRedirect(req)) });
  } catch (err) {
    throw driveErr(err);
  }
});

// Google chuyển trình duyệt về đây (không qua fetch), nên trả về trang chuyển hướng chứ không phải JSON.
router.get('/gdrive/callback', async (req, res) => {
  try {
    const userId = await gdrive.handleCallback(req.query);
    gdrive.schedule(userId, 500);
    res.redirect('/#/settings?gdrive=connected');
  } catch (err) {
    if (!(err instanceof gdrive.DriveError)) console.error(err);
    res.redirect(`/#/settings?gdrive=error&msg=${encodeURIComponent(err instanceof gdrive.DriveError ? err.message : 'Lỗi máy chủ khi kết nối Google Drive.')}`);
  }
});

router.post('/gdrive/sync', auth, async (req, res) => {
  rateLimit(req, 30, 10 * 60 * 1000, `gdrive:${req.user.id}`);
  try {
    await gdrive.sync(req.user.id, { verify: true });
  } catch (err) {
    if (err instanceof gdrive.DriveError) return res.status(err.status || 502).json({ ...gdrive.status(req.user.id), error: err.message });
    throw err;
  }
  res.json(gdrive.status(req.user.id));
});

// Token ngắn hạn cho trang "Tải tài liệu": trình duyệt tải PDF thẳng lên Drive bằng docvault-core.
router.get('/gdrive/token', auth, async (req, res) => {
  rateLimit(req, 120, 10 * 60 * 1000, `gtoken:${req.user.id}`);
  try {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await gdrive.browserSession(req.user.id, { force: req.query.force === '1' }));
  } catch (err) {
    throw driveErr(err);
  }
});

router.post('/gdrive/disconnect', auth, async (req, res) => {
  await gdrive.disconnect(req.user.id);
  res.json(gdrive.status(req.user.id));
});

// ---------- chữ ký & con dấu ----------
router.get('/signatures', auth, (req, res) => {
  res.json(all('SELECT id, kind, name, image, is_default FROM signatures WHERE user_id = ? ORDER BY kind, is_default DESC, id', req.user.id));
});

router.post('/signatures', auth, (req, res) => {
  const kind = req.body.kind === 'seal' ? 'seal' : 'signature';
  const name = str(req.body.name, 80) || (kind === 'seal' ? 'Con dấu' : 'Chữ ký');
  if (!validImage(req.body.image)) throw bad('Ảnh không hợp lệ (chỉ nhận PNG/JPG, tối đa khoảng 700KB).');
  const first = !get('SELECT id FROM signatures WHERE user_id = ? AND kind = ?', req.user.id, kind);
  const r = run(
    'INSERT INTO signatures (user_id, kind, name, image, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    req.user.id, kind, name, req.body.image, first ? 1 : 0, now()
  );
  res.json({ id: Number(r.lastInsertRowid) });
});

router.post('/signatures/:id/default', auth, (req, res) => {
  const s = get('SELECT * FROM signatures WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!s) throw new HttpError(404, 'Không tìm thấy.');
  transaction(() => {
    run('UPDATE signatures SET is_default = 0 WHERE user_id = ? AND kind = ?', req.user.id, s.kind);
    run('UPDATE signatures SET is_default = 1 WHERE id = ?', s.id);
  });
  res.json({ ok: true });
});

router.delete('/signatures/:id', auth, (req, res) => {
  run('DELETE FROM signatures WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  res.json({ ok: true });
});

// ---------- mẫu hợp đồng ----------
router.get('/templates', auth, (req, res) => {
  res.json(
    all(
      `SELECT id, user_id IS NULL AS system, name, category, department, description, type_tag, created_at
       FROM templates WHERE user_id IS NULL OR user_id = ? ORDER BY user_id IS NULL, name`,
      req.user.id
    )
  );
});

function findTemplate(req) {
  const t = get('SELECT * FROM templates WHERE id = ? AND (user_id IS NULL OR user_id = ?)', req.params.id, req.user.id);
  if (!t) throw new HttpError(404, 'Không tìm thấy mẫu.');
  return t;
}

router.get('/templates/:id', auth, (req, res) => {
  const t = findTemplate(req);
  res.json({ ...t, system: t.user_id === null ? 1 : 0 });
});

function templateBody(b) {
  const name = str(b.name, 200);
  const content = str(b.content, 200_000);
  if (!name) throw bad('Vui lòng nhập tên mẫu.');
  if (!content) throw bad('Nội dung mẫu đang trống.');
  const category = str(b.category, 60);
  // Không chọn tag thì lấy tag mặc định theo loại hợp đồng (mẫu lao động → lao_dong…).
  const typeTag = b.type_tag !== undefined && b.type_tag !== null && b.type_tag !== '' ? tagOf(b.type_tag) : tax.defaultTagFor(category);
  return [name, category, str(b.department, 60), str(b.description, 500), content, typeTag];
}

router.post('/templates', auth, (req, res) => {
  const r = run(
    'INSERT INTO templates (user_id, name, category, department, description, content, type_tag, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    req.user.id, ...templateBody(req.body), now()
  );
  res.json({ id: Number(r.lastInsertRowid) });
});

router.put('/templates/:id', auth, (req, res) => {
  const t = findTemplate(req);
  if (t.user_id === null) throw new HttpError(403, 'Không sửa được mẫu hệ thống. Hãy nhân bản rồi chỉnh sửa.');
  run('UPDATE templates SET name = ?, category = ?, department = ?, description = ?, content = ?, type_tag = ? WHERE id = ?', ...templateBody(req.body), t.id);
  res.json({ ok: true });
});

router.delete('/templates/:id', auth, (req, res) => {
  run('DELETE FROM templates WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  res.json({ ok: true });
});

// ---------- đối tác ----------
router.get('/partners', auth, (req, res) => {
  res.json(all('SELECT * FROM partners WHERE user_id = ? ORDER BY name', req.user.id));
});

function savePartner(userId, p) {
  const name = str(p && p.name, 200);
  if (!name) return;
  const vals = [str(p.address, 300), str(p.tax_code, 30), str(p.phone, 30), emailOf(p.email), str(p.rep_name, 100), str(p.rep_title, 100)];
  run(
    `INSERT INTO partners (user_id, name, address, tax_code, phone, email, rep_name, rep_title) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, name) DO UPDATE SET
       address = CASE WHEN excluded.address <> '' THEN excluded.address ELSE address END,
       tax_code = CASE WHEN excluded.tax_code <> '' THEN excluded.tax_code ELSE tax_code END,
       phone = CASE WHEN excluded.phone <> '' THEN excluded.phone ELSE phone END,
       email = CASE WHEN excluded.email <> '' THEN excluded.email ELSE email END,
       rep_name = CASE WHEN excluded.rep_name <> '' THEN excluded.rep_name ELSE rep_name END,
       rep_title = CASE WHEN excluded.rep_title <> '' THEN excluded.rep_title ELSE rep_title END`,
    userId, name, ...vals
  );
}

// ---------- hợp đồng ----------
const LIST_COLS = `id, kind, number, title, partner_name, partner_email, owner_side, year, department, category,
  value, sign_date, expiry_date, status, file_name, doc_type, type_tag, doc_name, parent_id, created_at, updated_at`;

function contractMeta(b) {
  const signDate = dateOrNull(b.sign_date);
  const year = signDate ? Number(signDate.slice(0, 4)) : Math.trunc(Number(b.year)) || new Date().getFullYear();
  if (year < 1900 || year > 2200) throw bad('Năm không hợp lệ.');
  return {
    number: str(b.number, 100),
    title: str(b.title, 300),
    partner_name: str(b.partner_name, 200),
    partner_email: emailOf(b.partner_email),
    year,
    department: str(b.department, 60) || UNCLASSIFIED,
    category: str(b.category, 60) || UNCLASSIFIED,
    value: numOrNull(b.value),
    sign_date: signDate,
    expiry_date: dateOrNull(b.expiry_date),
    notes: str(b.notes, 2000),
    // Lưu trữ trên Drive (quy tắc chung với app Doc Vault)
    doc_type: tax.CONTRACT_DOC_TYPES.includes(b.doc_type) ? b.doc_type : 'hop_dong',
    type_tag: tagOf(b.type_tag),
    doc_name: str(b.doc_name, 100),
  };
}

// Phụ lục: hợp đồng gốc phải thuộc cùng tài khoản.
function parentOf(req, value) {
  if (!value) return null;
  const p = get('SELECT id FROM contracts WHERE id = ? AND user_id = ?', Number(value) || 0, req.user.id);
  if (!p) throw bad('Hợp đồng gốc của phụ lục không tồn tại.');
  return p.id;
}

function findContract(req) {
  const c = get('SELECT * FROM contracts WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!c) throw new HttpError(404, 'Không tìm thấy hợp đồng.');
  return c;
}
function sigsOf(contractId) {
  return all(
    'SELECT side, signer_name, signer_title, signature_img, seal_img, signed_at, content_hash FROM contract_signatures WHERE contract_id = ? ORDER BY side',
    contractId
  );
}
function refreshStatus(contractId) {
  const c = get('SELECT kind, share_token, sent_at FROM contracts WHERE id = ?', contractId);
  let status = 'archived';
  if (c.kind === 'electronic') {
    const n = get('SELECT COUNT(*) AS n FROM contract_signatures WHERE contract_id = ?', contractId).n;
    status = n >= 2 ? 'completed' : c.share_token && c.sent_at ? 'sent' : n === 1 ? 'signed' : 'draft';
  }
  run('UPDATE contracts SET status = ?, updated_at = ? WHERE id = ?', status, now(), contractId);
  return status;
}

const MONTH_SQL = 'CAST(substr(sign_date, 6, 2) AS INTEGER)';

router.get('/contracts', auth, (req, res) => {
  const where = ['user_id = ?'];
  const params = [req.user.id];
  const q = req.query;
  if (q.year) { where.push('year = ?'); params.push(Number(q.year) || 0); }
  if (q.department) { where.push('department = ?'); params.push(String(q.department)); }
  if (q.category) { where.push('category = ?'); params.push(String(q.category)); }
  // Quý / tháng tính theo ngày ký; "none" = hợp đồng chưa có ngày ký.
  if (q.quarter === 'none' || q.month === 'none') where.push('sign_date IS NULL');
  else {
    if (q.quarter) { where.push(`${MONTH_SQL} BETWEEN ? AND ?`); const qn = Math.min(4, Math.max(1, Number(q.quarter) || 1)); params.push(qn * 3 - 2, qn * 3); }
    if (q.month) { where.push(`${MONTH_SQL} = ?`); params.push(Number(q.month) || 0); }
  }
  if (q.status) { where.push('status = ?'); params.push(String(q.status)); }
  if (q.kind) { where.push('kind = ?'); params.push(String(q.kind)); }
  if (q.q) {
    where.push(`(title LIKE ? ESCAPE '\\' OR number LIKE ? ESCAPE '\\' OR partner_name LIKE ? ESCAPE '\\')`);
    const like = `%${String(q.q).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`;
    params.push(like, like, like);
  }
  res.json(all(`SELECT ${LIST_COLS} FROM contracts WHERE ${where.join(' AND ')} ORDER BY COALESCE(sign_date, substr(created_at, 1, 10)) DESC, id DESC LIMIT 500`, ...params));
});

router.get('/contracts/tree', auth, (req, res) => {
  res.json(
    all(
      `SELECT year, department, category, CASE WHEN sign_date IS NULL THEN NULL ELSE ${MONTH_SQL} END AS month, COUNT(*) AS n
       FROM contracts WHERE user_id = ? GROUP BY year, department, category, month ORDER BY year DESC, department, category, month`,
      req.user.id
    )
  );
});

router.post('/contracts', auth, (req, res) => {
  const m = contractMeta(req.body);
  const content = str(req.body.content, 200_000);
  if (!m.title) throw bad('Vui lòng nhập tên hợp đồng.');
  if (!content) throw bad('Nội dung hợp đồng đang trống.');
  const side = req.body.owner_side === 'B' ? 'B' : 'A';
  const parentId = parentOf(req, req.body.parent_id);
  if (parentId) m.doc_type = 'phu_luc_hop_dong';
  const t = now();
  const id = transaction(() => {
    const r = run(
      `INSERT INTO contracts (user_id, kind, number, title, content, partner_name, partner_email, owner_side, year, department, category,
         value, sign_date, expiry_date, status, notes, doc_type, type_tag, doc_name, parent_id, created_at, updated_at)
       VALUES (?, 'electronic', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`,
      req.user.id, m.number, m.title, content, m.partner_name, m.partner_email, side, m.year, m.department, m.category,
      m.value, m.sign_date, m.expiry_date, m.notes, m.doc_type, m.type_tag || tax.defaultTagFor(m.category), m.doc_name, parentId, t, t
    );
    savePartner(req.user.id, req.body.partner);
    return Number(r.lastInsertRowid);
  });
  logEvent(id, parentId ? 'Tạo phụ lục hợp đồng' : 'Tạo hợp đồng', actorOf(req.user), req);
  res.json({ id });
});

router.post('/contracts/upload', auth, upload.single('file'), (req, res) => {
  const file = acceptPdf(req.file);
  if (!file) throw bad('Vui lòng chọn tệp PDF.');
  let m;
  try {
    m = contractMeta(req.body);
  } catch (err) {
    removeFile(file.path);
    throw err;
  }
  const title = m.title || file.name.replace(/\.pdf$/i, '');
  let parentId;
  try {
    parentId = parentOf(req, req.body.parent_id);
  } catch (err) {
    removeFile(file.path);
    throw err;
  }
  if (parentId) m.doc_type = 'phu_luc_hop_dong';
  const t = now();
  const r = run(
    `INSERT INTO contracts (user_id, kind, number, title, file_path, file_name, partner_name, partner_email, year, department, category,
       value, sign_date, expiry_date, status, notes, doc_type, type_tag, doc_name, parent_id, created_at, updated_at)
     VALUES (?, 'scan', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'archived', ?, ?, ?, ?, ?, ?, ?)`,
    req.user.id, m.number, title, file.path, file.name, m.partner_name, m.partner_email, m.year, m.department, m.category,
    m.value, m.sign_date, m.expiry_date, m.notes, m.doc_type, m.type_tag || tax.defaultTagFor(m.category), m.doc_name, parentId, t, t
  );
  const id = Number(r.lastInsertRowid);
  logEvent(id, 'Tải lên bản scan', actorOf(req.user), req);
  res.json({ id });
});

function driveNameOf(c, sigs) {
  const meta = tax.contractDocMeta(c, sigs);
  return meta ? tax.placement(meta).name : '';
}

router.get('/contracts/:id', auth, (req, res) => {
  const c = findContract(req);
  const signatures = sigsOf(c.id);
  res.json({
    ...c,
    signatures,
    editable: c.kind === 'electronic' && signatures.length === 0,
    invoices: all('SELECT id, number, issue_date, amount, direction, paid, file_name FROM invoices WHERE contract_id = ? ORDER BY issue_date DESC, id DESC', c.id),
    events: all('SELECT action, actor, at FROM events WHERE contract_id = ? ORDER BY id DESC LIMIT 100', c.id),
    drive_url: gdrive.linkFor(`contract:${c.id}`),
    // Lưu trữ Drive: tag hiệu lực (tag riêng hoặc theo loại hợp đồng), thời điểm ký đủ, tên file dự kiến.
    effective_tag: tax.contractTag(c),
    effective_name: tax.contractName(c),
    completed_at: tax.completedAt(signatures),
    drive_name: driveNameOf(c, signatures),
    parent: c.parent_id ? get('SELECT id, title, number FROM contracts WHERE id = ? AND user_id = ?', c.parent_id, req.user.id) || null : null,
    appendices: all(`SELECT ${LIST_COLS} FROM contracts WHERE parent_id = ? AND user_id = ? ORDER BY id`, c.id, req.user.id),
  });
});

router.put('/contracts/:id', auth, (req, res) => {
  const c = findContract(req);
  const m = contractMeta(req.body);
  if (!m.title) throw bad('Vui lòng nhập tên hợp đồng.');
  const locked = c.kind !== 'electronic' || sigsOf(c.id).length > 0;
  let content = c.content;
  let side = c.owner_side;
  let { title, number } = m;
  if (c.kind === 'electronic') {
    if (locked) {
      // Đã có chữ ký: nội dung, tên, số hợp đồng bị khoá vì thuộc phần được băm khi ký.
      title = c.title;
      number = c.number;
    } else {
      if (typeof req.body.content === 'string') {
        content = str(req.body.content, 200_000);
        if (!content) throw bad('Nội dung hợp đồng đang trống.');
      }
      if (req.body.owner_side === 'A' || req.body.owner_side === 'B') side = req.body.owner_side;
    }
  }
  transaction(() => {
    run(
      `UPDATE contracts SET number = ?, title = ?, content = ?, partner_name = ?, partner_email = ?, owner_side = ?, year = ?, department = ?,
         category = ?, value = ?, sign_date = ?, expiry_date = ?, notes = ?, doc_type = ?, type_tag = ?, doc_name = ?, updated_at = ? WHERE id = ?`,
      number, title, content, m.partner_name, m.partner_email, side, m.year, m.department, m.category,
      m.value, m.sign_date, m.expiry_date, m.notes,
      req.body.doc_type === undefined || c.parent_id ? c.doc_type : m.doc_type,
      req.body.type_tag === undefined ? c.type_tag : m.type_tag,
      req.body.doc_name === undefined ? c.doc_name : m.doc_name,
      now(), c.id
    );
    savePartner(req.user.id, req.body.partner);
  });
  logEvent(c.id, 'Cập nhật hợp đồng', actorOf(req.user), req);
  res.json({ ok: true });
});

router.delete('/contracts/:id', auth, (req, res) => {
  const c = findContract(req);
  if (c.status === 'completed' && req.query.force !== '1') throw bad('Hợp đồng đã hoàn tất. Xác nhận lại để xoá.');
  run('DELETE FROM contracts WHERE id = ?', c.id);
  removeFile(c.file_path);
  res.json({ ok: true });
});

router.get('/contracts/:id/file', auth, (req, res) => {
  const c = findContract(req);
  if (!c.file_path) throw new HttpError(404, 'Hợp đồng này không có tệp đính kèm.');
  sendPdf(res, c.file_path, c.file_name);
});

// Bản PDF của hợp đồng điện tử (cùng bản được đưa lên Google Drive khi ký đủ 2 bên).
router.get('/contracts/:id/pdf', auth, async (req, res) => {
  const c = findContract(req);
  if (c.kind !== 'electronic') return sendPdf(res, c.file_path, c.file_name);
  rateLimit(req, 30, 10 * 60 * 1000, `pdf:${req.user.id}`);
  const sigs = all('SELECT side, signer_name, signer_title, signature_img, seal_img, signed_at FROM contract_signatures WHERE contract_id = ? ORDER BY side', c.id);
  const pdf = await require('./pdf').htmlToPdf(gdrive.contractHtml(c, sigs));
  const name = driveNameOf(c, sigs) || `${tax.core.slugify(c.title) || 'hop_dong'}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(pdf);
});

router.post('/contracts/:id/sign', auth, (req, res) => {
  const c = findContract(req);
  if (c.kind !== 'electronic') throw bad('Chỉ ký được hợp đồng điện tử.');
  const pick = (id, kind) => {
    if (!id) return null;
    const s = get('SELECT image FROM signatures WHERE id = ? AND user_id = ? AND kind = ?', id, req.user.id, kind);
    if (!s) throw bad('Không tìm thấy chữ ký/con dấu đã chọn.');
    return s.image;
  };
  const signatureImg = pick(req.body.signature_id, 'signature');
  const sealImg = pick(req.body.seal_id, 'seal');
  if (!signatureImg && !sealImg) throw bad('Hãy chọn chữ ký hoặc con dấu.');
  const signer = str(req.body.signer_name, 100);
  if (!signer) throw bad('Vui lòng nhập họ tên người ký.');
  if (get('SELECT id FROM contract_signatures WHERE contract_id = ? AND side = ?', c.id, c.owner_side)) throw bad('Bạn đã ký hợp đồng này.');
  run(
    `INSERT INTO contract_signatures (contract_id, side, signer_name, signer_title, signature_img, seal_img, signed_at, ip, user_id, content_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    c.id, c.owner_side, signer, str(req.body.signer_title, 100), signatureImg, sealImg, now(), req.ip || '', req.user.id, contentHash(c)
  );
  logEvent(c.id, `Bên ${c.owner_side} ký${sealImg ? ' và đóng dấu' : ''} (${signer})`, actorOf(req.user), req);
  res.json({ status: refreshStatus(c.id) });
});

router.post('/contracts/:id/unsign', auth, (req, res) => {
  const c = findContract(req);
  if (sigsOf(c.id).some((s) => s.side !== c.owner_side)) throw bad('Đối tác đã ký, không thể huỷ chữ ký.');
  const r = run('DELETE FROM contract_signatures WHERE contract_id = ? AND side = ?', c.id, c.owner_side);
  if (r.changes) logEvent(c.id, 'Huỷ chữ ký', actorOf(req.user), req);
  res.json({ status: refreshStatus(c.id) });
});

router.post('/contracts/:id/send', auth, (req, res) => {
  const c = findContract(req);
  if (c.kind !== 'electronic') throw bad('Chỉ gửi được hợp đồng điện tử.');
  const email = emailOf(req.body.partner_email) || c.partner_email;
  const token = c.share_token || crypto.randomBytes(32).toString('hex');
  run('UPDATE contracts SET share_token = ?, sent_at = ?, partner_email = ? WHERE id = ?', token, now(), email, c.id);
  logEvent(c.id, `Gửi cho đối tác${email ? ` (${email})` : ''}`, actorOf(req.user), req);
  res.json({ status: refreshStatus(c.id), token });
});

router.post('/contracts/:id/revoke', auth, (req, res) => {
  const c = findContract(req);
  if (sigsOf(c.id).some((s) => s.side !== c.owner_side)) throw bad('Đối tác đã ký, không thể thu hồi.');
  run('UPDATE contracts SET share_token = NULL, sent_at = NULL WHERE id = ?', c.id);
  logEvent(c.id, 'Thu hồi liên kết gửi đối tác', actorOf(req.user), req);
  res.json({ status: refreshStatus(c.id) });
});

// ---------- hợp đồng đối tác gửi đến ----------
router.get('/inbox', auth, (req, res) => {
  res.json(
    all(
      `SELECT c.id, c.title, c.number, c.status, c.sent_at, c.share_token AS token, c.owner_side,
              u.company_name AS sender_company, u.name AS sender_name, u.email AS sender_email,
              EXISTS (SELECT 1 FROM contract_signatures s WHERE s.contract_id = c.id AND s.side <> c.owner_side) AS signed_by_me
       FROM contracts c JOIN users u ON u.id = c.user_id
       WHERE c.partner_email = ? AND c.user_id <> ? AND c.share_token IS NOT NULL
       ORDER BY c.sent_at DESC LIMIT 200`,
      req.user.email, req.user.id
    )
  );
});

function findShared(req) {
  const token = String(req.params.token);
  if (!/^[a-f0-9]{64}$/.test(token)) throw new HttpError(404, 'Liên kết không hợp lệ.');
  const c = get("SELECT * FROM contracts WHERE share_token = ? AND kind = 'electronic'", token);
  if (!c) throw new HttpError(404, 'Liên kết không tồn tại hoặc đã bị thu hồi.');
  return c;
}

router.get('/share/:token', (req, res) => {
  const c = findShared(req);
  const owner = get('SELECT company_name, name, email FROM users WHERE id = ?', c.user_id);
  res.json({
    title: c.title,
    number: c.number,
    content: c.content,
    owner_side: c.owner_side,
    partner_side: c.owner_side === 'A' ? 'B' : 'A',
    partner_name: c.partner_name,
    status: c.status,
    sender: owner.company_name || owner.name || owner.email,
    signatures: sigsOf(c.id),
    content_hash: contentHash(c),
    is_owner: !!req.user && req.user.id === c.user_id,
  });
});

router.post('/share/:token/sign', (req, res) => {
  rateLimit(req, 30);
  const c = findShared(req);
  if (req.user && req.user.id === c.user_id) throw bad('Bạn là bên soạn hợp đồng. Hãy ký trong trang chi tiết hợp đồng.');
  const side = c.owner_side === 'A' ? 'B' : 'A';
  if (get('SELECT id FROM contract_signatures WHERE contract_id = ? AND side = ?', c.id, side)) throw bad('Hợp đồng đã được ký.');
  const signatureImg = req.body.signature_img || null;
  const sealImg = req.body.seal_img || null;
  if (!signatureImg && !sealImg) throw bad('Hãy ký hoặc tải lên chữ ký/con dấu.');
  if ((signatureImg && !validImage(signatureImg)) || (sealImg && !validImage(sealImg))) throw bad('Ảnh chữ ký/con dấu không hợp lệ.');
  const signer = str(req.body.signer_name, 100);
  if (!signer) throw bad('Vui lòng nhập họ tên người ký.');
  if (req.body.agree !== true) throw bad('Bạn cần xác nhận đã đọc và đồng ý nội dung hợp đồng.');
  run(
    `INSERT INTO contract_signatures (contract_id, side, signer_name, signer_title, signature_img, seal_img, signed_at, ip, user_id, content_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    c.id, side, signer, str(req.body.signer_title, 100), signatureImg, sealImg, now(), req.ip || '', req.user ? req.user.id : null, contentHash(c)
  );
  logEvent(c.id, `Bên ${side} ký${sealImg ? ' và đóng dấu' : ''} (${signer})`, req.user ? actorOf(req.user) : signer, req);
  res.json({ status: refreshStatus(c.id) });
});

// ---------- hoá đơn ----------
function invoiceBody(req) {
  const b = req.body;
  const number = str(b.number, 100);
  if (!number) throw bad('Vui lòng nhập số hoá đơn.');
  let contractId = null;
  if (b.contract_id) {
    const c = get('SELECT id FROM contracts WHERE id = ? AND user_id = ?', Number(b.contract_id) || 0, req.user.id);
    if (!c) throw bad('Hợp đồng liên kết không tồn tại.');
    contractId = c.id;
  }
  return {
    contractId, number,
    issue_date: dateOrNull(b.issue_date),
    amount: numOrNull(b.amount) || 0,
    direction: b.direction === 'in' ? 'in' : 'out',
    partner_name: str(b.partner_name, 200),
    paid: b.paid === '1' || b.paid === 'true' || b.paid === true ? 1 : 0,
    notes: str(b.notes, 2000),
    type_tag: tagOf(b.type_tag),
    doc_name: str(b.doc_name, 100),
  };
}
function withInvoiceFile(req, fn) {
  const file = acceptPdf(req.file);
  try {
    return fn(file);
  } catch (err) {
    if (file) removeFile(file.path);
    throw err;
  }
}

router.get('/invoices', auth, (req, res) => {
  const where = ['i.user_id = ?'];
  const params = [req.user.id];
  const q = req.query;
  if (q.contract_id) { where.push('i.contract_id = ?'); params.push(Number(q.contract_id) || 0); }
  if (q.direction) { where.push('i.direction = ?'); params.push(String(q.direction)); }
  if (q.paid === '0' || q.paid === '1') { where.push('i.paid = ?'); params.push(Number(q.paid)); }
  if (q.year) { where.push('substr(i.issue_date, 1, 4) = ?'); params.push(String(q.year)); }
  if (q.q) {
    where.push(`(i.number LIKE ? ESCAPE '\\' OR i.partner_name LIKE ? ESCAPE '\\')`);
    const like = `%${String(q.q).slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`;
    params.push(like, like);
  }
  res.json(
    all(
      `SELECT i.id, i.contract_id, i.number, i.issue_date, i.amount, i.direction, i.partner_name, i.paid, i.file_name, i.notes,
              i.type_tag, i.doc_name, c.title AS contract_title, c.number AS contract_number
       FROM invoices i LEFT JOIN contracts c ON c.id = i.contract_id
       WHERE ${where.join(' AND ')} ORDER BY COALESCE(i.issue_date, substr(i.created_at, 1, 10)) DESC, i.id DESC LIMIT 1000`,
      ...params
    )
  );
});

router.post('/invoices', auth, upload.single('file'), (req, res) => {
  const id = withInvoiceFile(req, (file) => {
    const v = invoiceBody(req);
    const r = run(
      `INSERT INTO invoices (user_id, contract_id, number, issue_date, amount, direction, partner_name, paid, file_path, file_name, notes, type_tag, doc_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      req.user.id, v.contractId, v.number, v.issue_date, v.amount, v.direction, v.partner_name, v.paid,
      file ? file.path : null, file ? file.name : null, v.notes, v.type_tag, v.doc_name, now()
    );
    return Number(r.lastInsertRowid);
  });
  res.json({ id });
});

router.put('/invoices/:id', auth, upload.single('file'), (req, res) => {
  withInvoiceFile(req, (file) => {
    const inv = get('SELECT * FROM invoices WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
    if (!inv) throw new HttpError(404, 'Không tìm thấy hoá đơn.');
    const v = invoiceBody(req);
    run(
      `UPDATE invoices SET contract_id = ?, number = ?, issue_date = ?, amount = ?, direction = ?, partner_name = ?, paid = ?,
         file_path = ?, file_name = ?, notes = ?, type_tag = ?, doc_name = ? WHERE id = ?`,
      v.contractId, v.number, v.issue_date, v.amount, v.direction, v.partner_name, v.paid,
      file ? file.path : inv.file_path, file ? file.name : inv.file_name, v.notes, v.type_tag, v.doc_name, inv.id
    );
    if (file) removeFile(inv.file_path);
  });
  res.json({ ok: true });
});

router.post('/invoices/:id/paid', auth, (req, res) => {
  run('UPDATE invoices SET paid = ? WHERE id = ? AND user_id = ?', req.body.paid ? 1 : 0, req.params.id, req.user.id);
  res.json({ ok: true });
});

router.delete('/invoices/:id', auth, (req, res) => {
  const inv = get('SELECT * FROM invoices WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (inv) {
    run('DELETE FROM invoices WHERE id = ?', inv.id);
    removeFile(inv.file_path);
  }
  res.json({ ok: true });
});

router.get('/invoices/:id/file', auth, (req, res) => {
  const inv = get('SELECT file_path, file_name FROM invoices WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!inv || !inv.file_path) throw new HttpError(404, 'Hoá đơn này không có tệp đính kèm.');
  sendPdf(res, inv.file_path, inv.file_name);
});

// ---------- tổng quan ----------
router.get('/dashboard', auth, (req, res) => {
  const uid = req.user.id;
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  res.json({
    byStatus: all('SELECT status, COUNT(*) AS n FROM contracts WHERE user_id = ? GROUP BY status', uid),
    recent: all(`SELECT ${LIST_COLS} FROM contracts WHERE user_id = ? ORDER BY updated_at DESC LIMIT 6`, uid),
    expiring: all(
      `SELECT id, title, number, partner_name, expiry_date FROM contracts
       WHERE user_id = ? AND expiry_date IS NOT NULL AND expiry_date BETWEEN ? AND ? ORDER BY expiry_date LIMIT 10`,
      uid, today, soon
    ),
    invoices: get(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN paid = 0 AND direction = 'out' THEN amount END), 0) AS receivable,
              COALESCE(SUM(CASE WHEN paid = 0 AND direction = 'in' THEN amount END), 0) AS payable
       FROM invoices WHERE user_id = ?`,
      uid
    ),
    inboxPending: get(
      `SELECT COUNT(*) AS n FROM contracts c WHERE c.partner_email = ? AND c.user_id <> ? AND c.share_token IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM contract_signatures s WHERE s.contract_id = c.id AND s.side <> c.owner_side)`,
      req.user.email, uid
    ).n,
  });
});

// ---------- AI ----------
const NO_KEY = 'Chưa có API key Claude. Hãy nhập API key trong trang Thiết lập.';
const aiLimit = (req) => rateLimit(req, 40, 10 * 60 * 1000, `ai:${req.user.id}`);

// Soạn một lần từ trình soạn hợp đồng.
router.post('/ai/draft', auth, async (req, res) => {
  if (!ai.enabled(req.user)) throw bad(NO_KEY);
  aiLimit(req);
  const prompt = str(req.body.prompt, 250_000);
  if (!prompt) throw bad('Thiếu nội dung yêu cầu.');
  res.json({ content: await ai.draft(req.user, prompt) });
});

// OCR: nhận một trang ảnh JPEG (trình duyệt đã thu nhỏ và nén), trả về chữ đã nhận dạng.
router.post('/ai/ocr', auth, async (req, res) => {
  if (!ai.enabled(req.user)) throw bad(NO_KEY);
  rateLimit(req, 300, 10 * 60 * 1000, `ocr:${req.user.id}`);
  const image = typeof req.body.image === 'string' ? req.body.image : '';
  // "/9j/" là phần đầu base64 của mọi tệp JPEG.
  if (!image.startsWith('/9j/') || image.length > 8_000_000 || !/^[A-Za-z0-9+/]+=*$/.test(image)) throw bad('Ảnh gửi lên không hợp lệ.');
  res.json(await ai.ocr(req.user, image));
});

// Trợ lý AI: mỗi cuộc trò chuyện lưu nguyên lịch sử theo đúng định dạng của Messages API
// (kể cả các khối thinking của mô hình) để gửi lại y nguyên ở lượt sau.
const MAX_CHAT_MESSAGES = 80;
const busyChats = new Set();

function findChat(req) {
  const chat = get('SELECT * FROM ai_chats WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!chat) throw new HttpError(404, 'Không tìm thấy cuộc trò chuyện.');
  return chat;
}
function displayMessages(messages) {
  return messages.map((m) => ({ role: m.role, text: typeof m.content === 'string' ? m.content : ai.textOf(m.content) }));
}

router.get('/ai/chats', auth, (req, res) => {
  res.json(all("SELECT id, title, template_name, updated_at, draft <> '' AS has_draft FROM ai_chats WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100", req.user.id));
});

router.post('/ai/chats', auth, (req, res) => {
  let template = { name: '', content: '' };
  if (req.body.template_id) {
    template = get('SELECT name, content FROM templates WHERE id = ? AND (user_id IS NULL OR user_id = ?)', Number(req.body.template_id) || 0, req.user.id);
    if (!template) throw bad('Không tìm thấy mẫu hợp đồng.');
  }
  const t = now();
  const r = run(
    'INSERT INTO ai_chats (user_id, template_name, template_content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    req.user.id, template.name, template.content, t, t
  );
  res.json({ id: Number(r.lastInsertRowid) });
});

router.get('/ai/chats/:id', auth, (req, res) => {
  const chat = findChat(req);
  res.json({ id: chat.id, title: chat.title, template_name: chat.template_name, draft: chat.draft, messages: displayMessages(JSON.parse(chat.messages)) });
});

router.delete('/ai/chats/:id', auth, (req, res) => {
  run('DELETE FROM ai_chats WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  res.json({ ok: true });
});

// Gửi một tin nhắn và nhận câu trả lời dạng dòng sự kiện (SSE): delta → done | error.
router.post('/ai/chats/:id/messages', auth, async (req, res) => {
  const chat = findChat(req);
  if (!ai.enabled(req.user)) throw bad(NO_KEY);
  const text = str(req.body.text, 30_000);
  if (!text) throw bad('Hãy nhập nội dung tin nhắn.');
  const messages = JSON.parse(chat.messages);
  if (messages.length >= MAX_CHAT_MESSAGES) throw bad('Cuộc trò chuyện đã quá dài. Hãy mở bản thảo trong trình soạn, hoặc bắt đầu cuộc trò chuyện mới.');
  if (busyChats.has(chat.id)) throw new HttpError(409, 'AI đang trả lời tin nhắn trước. Vui lòng đợi.');
  aiLimit(req);

  messages.push({ role: 'user', content: text });
  let turn;
  try {
    turn = ai.chat(req.user, chat, messages, (delta) => send({ type: 'delta', text: delta }));
  } catch (err) {
    throw ai.toHttpError(err);
  }
  busyChats.add(chat.id);
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
  function send(event) {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}

`);
  }
  // Người dùng đóng trang giữa chừng: dừng gọi mô hình để không tốn token vô ích.
  res.on('close', () => {
    if (!res.writableEnded) turn.abort();
  });
  try {
    const message = await turn.done;
    if (message.stop_reason === 'refusal') {
      send({ type: 'error', message: 'AI từ chối yêu cầu này. Hãy diễn đạt lại nội dung cần soạn.' });
    } else {
      messages.push({ role: 'assistant', content: message.content });
      const draft = ai.extractDraft(ai.textOf(message.content)) || chat.draft;
      const title = chat.title || text.replace(/s+/g, ' ').slice(0, 70);
      run('UPDATE ai_chats SET messages = ?, draft = ?, title = ?, updated_at = ? WHERE id = ?', JSON.stringify(messages), draft, title, now(), chat.id);
      send({ type: 'done', draft, truncated: message.stop_reason === 'max_tokens' });
    }
  } catch (err) {
    const e = ai.toHttpError(err);
    if (!e.expose) console.error(e);
    send({ type: 'error', message: e.expose ? e.message : 'Lỗi máy chủ. Vui lòng thử lại.' });
  } finally {
    busyChats.delete(chat.id);
    res.end();
  }
});

// ---------- lỗi ----------
router.use((req, res) => res.status(404).json({ error: 'Không tìm thấy.' }));

// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (req.file) removeFile(req.file.filename);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Tệp quá lớn (tối đa 25MB).' : 'Tải tệp lên thất bại.' });
  }
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn.' });
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Lỗi máy chủ. Vui lòng thử lại.' : err.message });
});

module.exports = router;
module.exports.TEST_LOGIN = TEST_LOGIN;
