'use strict';
// Đồng bộ hợp đồng, hoá đơn lên Google Drive (một chiều: phần mềm → Drive), theo cùng quy tắc với
// app Doc Vault trên điện thoại (package docvault-core):
//
//   PSI_DOCS/                                  thư mục gốc (appProperties.docvaultRoot=1)
//   └── Hop_dong_va_hoa_don/<năm>/<Qn>/
//       ├── 20261124_buffet_sen-an_uong-hop_dong.pdf
//       └── 20261124_buffet_sen-an_uong-hoa_don.pdf
//
// - Đăng nhập Google bằng OAuth 2.0 với quyền "drive.file": phần mềm chỉ thấy và sửa được các tệp,
//   thư mục do chính nó (và app Doc Vault cùng Google Cloud project) tạo.
// - Thư mục gốc dùng chung với app điện thoại: nếu app đã tạo thư mục gốc thì web dùng lại đúng thư mục đó.
// - Hợp đồng điện tử chỉ lên Drive khi ĐÃ KÝ ĐỦ 2 BÊN, dưới dạng PDF (Chromium dựng, có chữ ký, con dấu);
//   ngày trong tên file là ngày ký xong. Bản scan và hoá đơn (có tệp PDF) lên ngay.
// - Trùng tên trong cùng thư mục thì thêm _2, _3…; toàn bộ metadata ghi vào appProperties để app điện thoại
//   tìm kiếm được.
// - Phần mềm không bao giờ xoá thư mục trên Drive; hợp đồng / hoá đơn bị xoá thì tệp vào Thùng rác.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { db, get, all, run, UPLOAD_DIR } = require('./db');
const { encrypt, decrypt } = require('./secret');
const tax = require('./taxonomy');
const { core } = tax;

// Các địa chỉ đổi được qua biến môi trường để chạy kiểm thử với máy chủ Google giả lập.
const AUTH_URL = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const REVOKE_URL = process.env.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke';
const API = process.env.GOOGLE_API_URL || 'https://www.googleapis.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_MIME = core.FOLDER_MIME;
const DEFAULT_ROOT = core.DEFAULT_ROOT_NAME; // "PSI_DOCS"
const OLD_DEFAULT_ROOT = 'Hợp Đồng Online';
const { qstr } = core;

db.exec(`
CREATE TABLE IF NOT EXISTS gdrive (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL DEFAULT '',
  client_secret TEXT,             -- đã mã hoá
  refresh_token TEXT,             -- đã mã hoá
  email TEXT NOT NULL DEFAULT '',
  root_id TEXT,
  root_name TEXT NOT NULL DEFAULT '${DEFAULT_ROOT}',
  mode TEXT NOT NULL DEFAULT 'time', -- không còn dùng (bản cũ có 3 cách xếp thư mục)
  auto_sync INTEGER NOT NULL DEFAULT 1,
  last_sync_at TEXT,
  last_result TEXT,
  last_error TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS gdrive_folders (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  PRIMARY KEY (user_id, path)
);
-- Mỗi tài liệu đã đưa lên Drive. item_key: "contract:<id>" hoặc "invoice:<id>".
-- Không có khoá ngoại tới contracts/invoices: khi bị xoá vẫn còn bản ghi để đưa tệp trên Drive vào thùng rác.
CREATE TABLE IF NOT EXISTS gdrive_items (
  item_key TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  folder_path TEXT NOT NULL,
  name TEXT NOT NULL,
  sig TEXT NOT NULL,
  synced_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gdrive_items_user ON gdrive_items (user_id);
`);
// Nâng cấp từ bản cũ: bảng gdrive_files (chỉ hợp đồng) → gdrive_items. Hợp đồng điện tử cũ là Google Docs
// (sig "doc:…") nên sẽ được tải lại dạng PDF và bản Google Docs cũ vào thùng rác ở lượt đồng bộ sau.
if (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'gdrive_files'").get()) {
  db.exec(`INSERT OR IGNORE INTO gdrive_items (item_key, user_id, file_id, kind, folder_path, name, sig, synced_at)
           SELECT 'contract:' || contract_id, user_id, file_id, kind, folder_path, name, sig, synced_at FROM gdrive_files;
           DROP TABLE gdrive_files;`);
}
run('UPDATE gdrive SET root_name = ? WHERE root_name = ?', DEFAULT_ROOT, OLD_DEFAULT_ROOT);
// root_marked: thư mục gốc đã được gắn appProperties.docvaultRoot=1 (thư mục của bản cũ thì chưa).
if (!db.prepare('PRAGMA table_info(gdrive)').all().some((c) => c.name === 'root_marked')) db.exec('ALTER TABLE gdrive ADD COLUMN root_marked INTEGER NOT NULL DEFAULT 0');

class DriveError extends Error {
  constructor(message, { status = 0, fatal = false } = {}) {
    super(message);
    this.status = status;
    this.fatal = fatal; // lỗi làm dừng cả lượt đồng bộ (mất quyền, mất mạng…)
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

// ---------- cấu hình ----------
function row(userId) {
  return get('SELECT * FROM gdrive WHERE user_id = ?', userId);
}
function ensureRow(userId) {
  run('INSERT OR IGNORE INTO gdrive (user_id) VALUES (?)', userId);
  return row(userId);
}
// OAuth client: của riêng người dùng (nhập ở Thiết lập), nếu không có thì dùng của máy chủ (biến môi trường).
function credentials(r) {
  if (r && r.client_id && r.client_secret) {
    const secret = decrypt(r.client_secret);
    if (secret) return { id: r.client_id, secret, source: 'user' };
  }
  if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
    return { id: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET, source: 'server' };
  }
  return null;
}
function isConnected(r) {
  return Boolean(r && r.refresh_token && decrypt(r.refresh_token));
}
const folderUrl = (id) => `https://drive.google.com/drive/folders/${id}`;
const fileUrl = (f) => (f.kind === 'doc' ? `https://docs.google.com/document/d/${f.file_id}/edit` : `https://drive.google.com/file/d/${f.file_id}/view`);

function status(userId) {
  const r = row(userId) || {};
  const cred = credentials(r);
  let lastResult = null;
  try { lastResult = r.last_result ? JSON.parse(r.last_result) : null; } catch {}
  return {
    configured: Boolean(cred),
    credSource: cred ? cred.source : null,
    clientId: r.client_id || '',
    hasUserSecret: Boolean(r.client_secret),
    connected: isConnected(r),
    email: r.email || '',
    rootName: r.root_name || DEFAULT_ROOT,
    rootUrl: r.root_id ? folderUrl(r.root_id) : '',
    autoSync: r.auto_sync === undefined ? true : Boolean(r.auto_sync),
    lastSyncAt: r.last_sync_at || null,
    lastResult,
    lastError: r.last_error || '',
    syncing: running.has(userId),
    syncedCount: get('SELECT COUNT(*) AS n FROM gdrive_items WHERE user_id = ?', userId).n,
  };
}

function forgetDriveState(userId) {
  run('UPDATE gdrive SET root_id = NULL WHERE user_id = ?', userId);
  run('DELETE FROM gdrive_folders WHERE user_id = ?', userId);
  run('DELETE FROM gdrive_items WHERE user_id = ?', userId);
}

function forget(userId) {
  tokens.delete(userId);
  run('UPDATE gdrive SET refresh_token = NULL, email = \'\' WHERE user_id = ?', userId);
  forgetDriveState(userId);
}

function saveCredentials(userId, clientId, clientSecret) {
  const r = ensureRow(userId);
  clientId = String(clientId || '').trim();
  clientSecret = String(clientSecret || '').trim();
  if (!clientId && !clientSecret) {
    // Xoá thông tin OAuth riêng → quay về dùng của máy chủ (nếu có).
    if (r.client_id) forget(userId);
    run("UPDATE gdrive SET client_id = '', client_secret = NULL WHERE user_id = ?", userId);
    return;
  }
  if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    throw new DriveError('Client ID không đúng định dạng (kết thúc bằng ".apps.googleusercontent.com").', { status: 400 });
  }
  if (!clientSecret && !(r.client_id === clientId && r.client_secret)) {
    throw new DriveError('Hãy nhập Client Secret.', { status: 400 });
  }
  // Đổi OAuth client thì quyền đã cấp (gắn với client cũ) không còn dùng được: phải kết nối lại.
  if (r.client_id !== clientId) forget(userId);
  if (clientSecret) run('UPDATE gdrive SET client_id = ?, client_secret = ? WHERE user_id = ?', clientId, encrypt(clientSecret), userId);
}

async function saveOptions(userId, { rootName, autoSync }) {
  const r = ensureRow(userId);
  const name = String(rootName || '').trim().slice(0, 120) || DEFAULT_ROOT;
  run('UPDATE gdrive SET root_name = ?, auto_sync = ? WHERE user_id = ?', name, autoSync ? 1 : 0, userId);
  // Đổi tên thư mục gốc ngay trên Drive (nếu đã có). App điện thoại vẫn tìm thấy nhờ appProperties.
  if (isConnected(r) && r.root_id && name !== r.root_name) {
    try {
      await gapi(userId, 'PATCH', `/drive/v3/files/${r.root_id}?fields=id`, { json: { name } });
    } catch (err) {
      if (err.status !== 404) throw err;
    }
  }
}

// ---------- OAuth ----------
const pendingAuth = new Map(); // state → { userId, redirectUri, exp }
function startAuth(userId, redirectUri) {
  const cred = credentials(row(userId));
  if (!cred) throw new DriveError('Chưa có Client ID / Client Secret của Google. Hãy nhập ở bước 1.', { status: 400 });
  for (const [k, v] of pendingAuth) if (v.exp < Date.now()) pendingAuth.delete(k);
  const state = crypto.randomBytes(24).toString('hex');
  pendingAuth.set(state, { userId, redirectUri, exp: Date.now() + 10 * 60 * 1000 });
  const params = new URLSearchParams({
    client_id: cred.id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline', // để nhận refresh token, đồng bộ được cả khi người dùng không mở trang
    prompt: 'consent', // luôn cấp lại refresh token, kể cả khi đã từng kết nối
    include_granted_scopes: 'true',
    state,
  });
  return `${AUTH_URL}?${params}`;
}

async function tokenRequest(fields) {
  let res;
  try {
    res = await fetch(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
  } catch {
    throw new DriveError('Không kết nối được tới Google. Hãy kiểm tra mạng của máy chủ.', { fatal: true });
  }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

async function handleCallback(query) {
  const pending = pendingAuth.get(String(query.state || ''));
  pendingAuth.delete(String(query.state || ''));
  if (!pending || pending.exp < Date.now()) throw new DriveError('Phiên kết nối đã hết hạn. Hãy bấm "Kết nối Google Drive" lại.');
  const { userId, redirectUri } = pending;
  if (query.error) throw new DriveError(query.error === 'access_denied' ? 'Bạn đã không cấp quyền truy cập Google Drive.' : `Google báo lỗi: ${query.error}`, { userId });
  const cred = credentials(row(userId));
  if (!cred) throw new DriveError('Thiếu Client ID / Client Secret.');
  const { ok, data } = await tokenRequest({ code: String(query.code || ''), client_id: cred.id, client_secret: cred.secret, redirect_uri: redirectUri, grant_type: 'authorization_code' });
  if (!ok) {
    const hint = data.error === 'invalid_client' ? ' Client ID hoặc Client Secret không đúng.' : data.error === 'redirect_uri_mismatch' ? ' Địa chỉ chuyển hướng chưa được khai báo trong Google Cloud.' : '';
    throw new DriveError(`Google từ chối kết nối (${data.error || 'lỗi không rõ'}).${hint}`);
  }
  if (!data.refresh_token) throw new DriveError('Google không cấp quyền truy cập lâu dài. Hãy gỡ quyền của ứng dụng tại myaccount.google.com/permissions rồi kết nối lại.');
  ensureRow(userId);
  run('UPDATE gdrive SET refresh_token = ?, last_error = \'\' WHERE user_id = ?', encrypt(data.refresh_token), userId);
  tokens.set(userId, { token: data.access_token, exp: Date.now() + (Number(data.expires_in) || 3600) * 1000 });
  try {
    const about = await gapi(userId, 'GET', '/drive/v3/about?fields=user(emailAddress,displayName)');
    const email = (about.user && about.user.emailAddress) || '';
    // Kết nối sang tài khoản Google khác: thư mục, tệp đã đồng bộ trước đó không còn truy cập được.
    const prev = row(userId);
    if (prev.email && email && prev.email !== email) forgetDriveState(userId);
    run('UPDATE gdrive SET email = ? WHERE user_id = ?', email, userId);
    await ensureRoot(userId);
  } catch (err) {
    run('UPDATE gdrive SET last_error = ? WHERE user_id = ?', err.message, userId);
  }
  return userId;
}

async function disconnect(userId) {
  const r = row(userId);
  const refresh = r && r.refresh_token && decrypt(r.refresh_token);
  if (refresh) {
    try {
      await fetch(`${REVOKE_URL}?token=${encodeURIComponent(refresh)}`, { method: 'POST' });
    } catch {}
  }
  tokens.delete(userId);
  // Giữ thư mục gốc và danh sách tệp đã đồng bộ: kết nối lại cùng tài khoản Google thì không tạo tệp trùng.
  run("UPDATE gdrive SET refresh_token = NULL, last_error = '' WHERE user_id = ?", userId);
}

// ---------- gọi Drive API ----------
const tokens = new Map(); // userId → { token, exp }
async function accessToken(userId, force = false) {
  const cached = tokens.get(userId);
  if (!force && cached && cached.exp > Date.now() + 60_000) return cached.token;
  const r = row(userId);
  const cred = credentials(r);
  const refresh = r && r.refresh_token && decrypt(r.refresh_token);
  if (!cred || !refresh) throw new DriveError('Chưa kết nối Google Drive.', { fatal: true, status: 400 });
  const { ok, data } = await tokenRequest({ client_id: cred.id, client_secret: cred.secret, refresh_token: refresh, grant_type: 'refresh_token' });
  if (!ok) {
    if (data.error === 'invalid_grant') {
      run('UPDATE gdrive SET refresh_token = NULL WHERE user_id = ?', userId);
      throw new DriveError('Quyền truy cập Google Drive đã hết hạn hoặc bị thu hồi. Hãy kết nối lại.', { fatal: true });
    }
    throw new DriveError(`Google từ chối cấp quyền (${data.error || 'lỗi không rõ'}).`, { fatal: true });
  }
  tokens.set(userId, { token: data.access_token, exp: Date.now() + (Number(data.expires_in) || 3600) * 1000 });
  return data.access_token;
}

async function gapi(userId, method, url, { json, body, contentType } = {}) {
  let token = await accessToken(userId);
  let res;
  for (let attempt = 0; ; attempt++) {
    const headers = { authorization: `Bearer ${token}` };
    if (json !== undefined) headers['content-type'] = 'application/json; charset=UTF-8';
    else if (contentType) headers['content-type'] = contentType;
    try {
      res = await fetch(API + url, { method, headers, body: json !== undefined ? JSON.stringify(json) : body });
    } catch {
      if (attempt < 2) { await sleep(1000 * 2 ** attempt); continue; }
      throw new DriveError('Không kết nối được tới Google Drive.', { fatal: true });
    }
    if (res.status === 401 && attempt === 0) { token = await accessToken(userId, true); continue; }
    // 429 / 5xx và 403 do vượt hạn mức: thử lại có giãn cách.
    if ((res.status === 429 || res.status >= 500 || res.status === 403) && attempt < 3) {
      const data = res.status === 403 ? await res.clone().json().catch(() => ({})) : {};
      const reason = data.error && data.error.errors && data.error.errors[0] && data.error.errors[0].reason;
      if (res.status !== 403 || /rateLimit/i.test(reason || '')) { await sleep(1000 * 2 ** attempt); continue; }
    }
    break;
  }
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data.error && data.error.message) || `Google Drive báo lỗi ${res.status}`;
    if (res.status === 403 && /storage quota|storageQuotaExceeded/i.test(msg)) throw new DriveError('Google Drive đã hết dung lượng.', { status: 403, fatal: true });
    throw new DriveError(msg, { status: res.status, fatal: res.status === 401 });
  }
  return data;
}

async function listFiles(userId, q, fields = 'id,name') {
  const out = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({ q, fields: `nextPageToken,files(${fields})`, pageSize: '1000', spaces: 'drive' });
    if (pageToken) params.set('pageToken', pageToken);
    const page = await gapi(userId, 'GET', `/drive/v3/files?${params}`);
    out.push(...(page.files || []));
    pageToken = page.nextPageToken || '';
  } while (pageToken && out.length < 5000);
  return out;
}

async function createFolder(userId, name, parentId, appProperties) {
  const meta = { name, mimeType: FOLDER_MIME, parents: [parentId || 'root'] };
  if (appProperties) meta.appProperties = appProperties;
  return (await gapi(userId, 'POST', '/drive/v3/files?fields=id', { json: meta })).id;
}
async function alive(userId, id) {
  try {
    const f = await gapi(userId, 'GET', `/drive/v3/files/${encodeURIComponent(id)}?fields=id,trashed`);
    return !f.trashed;
  } catch (err) {
    if (err.status === 404) return false;
    throw err;
  }
}
async function trash(userId, id) {
  try {
    await gapi(userId, 'PATCH', `/drive/v3/files/${encodeURIComponent(id)}?fields=id`, { json: { trashed: true } });
  } catch (err) {
    if (err.status !== 404) throw err;
  }
}
function multipart(meta, mime, data) {
  const b = `hdo_${crypto.randomBytes(12).toString('hex')}`;
  return {
    contentType: `multipart/related; boundary=${b}`,
    body: Buffer.concat([
      Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${b}--\r\n`),
    ]),
  };
}

/**
 * Thư mục gốc dùng chung với app Doc Vault:
 * 1. thư mục đã lưu còn trên Drive → dùng tiếp (gắn appProperties.docvaultRoot=1 nếu là thư mục của bản cũ);
 * 2. không thì tìm thư mục gốc do app điện thoại / lần kết nối trước tạo (mới dùng nhất);
 * 3. không có nữa thì tạo mới ở My Drive.
 * Đổi sang thư mục khác thì quên danh sách đã đồng bộ để tải lại toàn bộ vào thư mục mới.
 */
async function ensureRoot(userId) {
  const r = row(userId);
  if (r.root_id && (await alive(userId, r.root_id))) {
    if (!r.root_marked) {
      await gapi(userId, 'PATCH', `/drive/v3/files/${encodeURIComponent(r.root_id)}?fields=id`, { json: { appProperties: { [core.ROOT_PROP]: '1' } } });
      run('UPDATE gdrive SET root_marked = 1 WHERE user_id = ?', userId);
    }
    return r.root_id;
  }
  const [found] = await listFiles(
    userId,
    `mimeType=${qstr(FOLDER_MIME)} and appProperties has { key=${qstr(core.ROOT_PROP)} and value='1' } and trashed=false`,
    'id,name,modifiedTime'
  ).then((list) => list.sort((a, b) => String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || ''))));
  const id = found ? found.id : await createFolder(userId, r.root_name || DEFAULT_ROOT, null, { [core.ROOT_PROP]: '1' });
  forgetDriveState(userId);
  run('UPDATE gdrive SET root_id = ?, root_marked = 1, root_name = ? WHERE user_id = ?', id, found ? found.name : r.root_name || DEFAULT_ROOT, userId);
  return id;
}

// Tạo (nếu cần) chuỗi thư mục con. Thư mục cùng tên do app điện thoại tạo sẵn thì dùng lại, không tạo trùng.
// Mỗi thư mục chỉ kiểm tra trên Drive một lần mỗi lượt đồng bộ.
async function ensureFolder(userId, rootId, segments, verified) {
  let parent = rootId;
  let p = '';
  for (const seg of segments) {
    p = p ? `${p}/${seg}` : seg;
    let id = verified.get(p);
    if (!id) {
      const saved = get('SELECT folder_id FROM gdrive_folders WHERE user_id = ? AND path = ?', userId, p);
      id = saved && (await alive(userId, saved.folder_id)) ? saved.folder_id : null;
      if (!id) {
        const [existing] = await listFiles(userId, `mimeType=${qstr(FOLDER_MIME)} and name=${qstr(seg)} and ${qstr(parent)} in parents and trashed=false`);
        id = existing ? existing.id : await createFolder(userId, seg, parent);
        run('INSERT INTO gdrive_folders (user_id, path, folder_id) VALUES (?, ?, ?) ON CONFLICT (user_id, path) DO UPDATE SET folder_id = excluded.folder_id', userId, p, id);
      }
      verified.set(p, id);
    }
    parent = id;
  }
  return parent;
}

// Tên các tệp đang có trong một thư mục (để chống trùng tên), đọc một lần mỗi lượt đồng bộ.
async function namesIn(userId, folderId, cache) {
  if (!cache.has(folderId)) {
    const files = await listFiles(userId, `${qstr(folderId)} in parents and trashed=false and mimeType != ${qstr(FOLDER_MIME)}`);
    cache.set(folderId, new Set(files.map((f) => f.name)));
  }
  return cache.get(folderId);
}

// ---------- hợp đồng / hoá đơn → tệp ----------
function signaturesOf(contractId) {
  return all('SELECT side, signer_name, signer_title, signature_img, seal_img, signed_at FROM contract_signatures WHERE contract_id = ? ORDER BY side', contractId);
}
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');

const escHtml = (v) => String(v ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
// Văn bản hợp đồng (cú pháp "^ ", "# ", "## ", **đậm**) → HTML để in ra PDF (Chromium).
function contractHtml(c, sigs) {
  const body = String(c.content || '')
    .split('\n')
    .map((line) => {
      let t = line.trimEnd();
      let cls = '';
      if (t.startsWith('## ')) { t = t.slice(3); cls = 'h2'; }
      else if (t.startsWith('# ')) { t = t.slice(2); cls = 'h1'; }
      else if (t.startsWith('^ ')) { t = t.slice(2); cls = 'c'; }
      if (!t.trim()) return '<p class="blank">&nbsp;</p>';
      const html = escHtml(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\{\{\s*([^{}]+?)\s*\}\}/g, '<span class="blankfield">[$1]</span>');
      return `<p${cls ? ` class="${cls}"` : ''}>${html}</p>`;
    })
    .join('\n');
  const col = (side) => {
    const s = sigs.find((x) => x.side === side);
    const imgs = s
      ? [s.seal_img && `<img class="seal" src="${s.seal_img}" alt="Con dấu">`, s.signature_img && `<img class="sig" src="${s.signature_img}" alt="Chữ ký">`].filter(Boolean).join('')
      : '';
    return `<td>
      <p class="c"><b>ĐẠI DIỆN BÊN ${side}</b></p>
      <p class="c"><i>(Ký, ghi rõ họ tên và đóng dấu)</i></p>
      <div class="stamp">${imgs || '&nbsp;'}</div>
      ${
        s
          ? `<p class="c"><b>${escHtml(s.signer_name)}</b></p><p class="c">${escHtml(s.signer_title)}</p>
             <p class="c meta">Đã ký điện tử lúc ${escHtml(new Date(s.signed_at).toLocaleString('vi-VN', { hour12: false, timeZone: tax.TIME_ZONE }))}</p>`
          : '<p class="c muted">Chưa ký</p>'
      }</td>`;
  };
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escHtml(c.title)}</title>
<style>
  @page { size: A4; }
  body { font-family: 'Times New Roman', 'Liberation Serif', 'Noto Serif', 'DejaVu Serif', serif; font-size: 13pt; line-height: 1.45; color: #111; margin: 0; }
  p { margin: 0 0 4pt; text-align: justify; }
  p.blank { margin: 0; }
  p.c { text-align: center; margin: 0 0 2pt; }
  p.h1 { text-align: center; font-weight: bold; font-size: 16pt; margin: 10pt 0 2pt; }
  p.h2 { font-weight: bold; margin: 10pt 0 4pt; page-break-after: avoid; }
  .blankfield { background: #fff1a8; }
  table.sign { width: 100%; border-collapse: collapse; margin-top: 18pt; page-break-inside: avoid; }
  table.sign td { width: 50%; vertical-align: top; padding: 4pt; text-align: center; }
  .stamp { position: relative; height: 110pt; margin: 6pt 0; }
  .stamp .seal { position: absolute; left: 50%; top: 0; height: 110pt; transform: translateX(-70%); opacity: .9; }
  .stamp .sig { position: absolute; left: 50%; top: 20pt; height: 80pt; transform: translateX(-30%); }
  .meta { font-size: 8pt; color: #55607a; }
  .muted { color: #98a2b3; }
</style></head>
<body>
${body}
<table class="sign"><tr>${col('A')}${col('B')}</tr></table>
</body></html>`;
}

/** Tài liệu cần có trên Drive của một người dùng: hợp đồng đã ký đủ / bản scan, hoá đơn có tệp PDF. */
function itemsOf(userId) {
  const contracts = all('SELECT * FROM contracts WHERE user_id = ? ORDER BY id', userId);
  const byId = new Map(contracts.map((c) => [c.id, c]));
  const items = [];
  for (const c of contracts) {
    const sigs = c.kind === 'electronic' ? signaturesOf(c.id) : [];
    const meta = tax.contractDocMeta(c, sigs);
    if (!meta) continue; // hợp đồng điện tử chưa ký đủ 2 bên
    const sig =
      c.kind === 'scan'
        ? `scan:${c.file_path}`
        : `pdf1:${sha(JSON.stringify([c.title, c.number, c.content, sigs.map((s) => [s.side, s.signer_name, s.signer_title, s.signed_at, sha(`${s.signature_img}|${s.seal_img}`)])]))}`;
    items.push({
      key: `contract:${c.id}`,
      label: c.title,
      meta,
      sig,
      description: `Hợp Đồng Online. ${c.number ? `Số ${c.number}. ` : ''}${c.title}. Đối tác: ${c.partner_name || '—'}.`,
      data: async () => (c.kind === 'scan' ? readUpload(c.file_path) : require('./pdf').htmlToPdf(contractHtml(c, sigs))),
    });
  }
  for (const inv of all('SELECT * FROM invoices WHERE user_id = ? AND file_path IS NOT NULL ORDER BY id', userId)) {
    const meta = tax.invoiceDocMeta(inv, inv.contract_id ? byId.get(inv.contract_id) : null);
    if (!meta) continue;
    items.push({
      key: `invoice:${inv.id}`,
      label: `Hoá đơn ${inv.number}`,
      meta,
      sig: `invoice:${inv.file_path}`,
      description: `Hợp Đồng Online. Hoá đơn ${inv.number}. Đối tác: ${inv.partner_name || '—'}.`,
      data: async () => readUpload(inv.file_path),
    });
  }
  return items;
}

function readUpload(filePath) {
  const full = path.join(UPLOAD_DIR, path.basename(filePath || ''));
  if (!filePath || !fs.existsSync(full)) throw new DriveError('Không tìm thấy tệp PDF trên máy chủ.');
  return fs.readFileSync(full);
}

async function syncItem(userId, item, ctx) {
  const { segments, name: baseName } = tax.placement(item.meta);
  const folderPath = segments.join('/');
  const folderId = await ensureFolder(userId, ctx.rootId, segments, ctx.verified);
  const prev = ctx.mapped.get(item.key);
  const appProperties = { ...core.toAppProperties(item.meta), hopdong: item.key };

  if (prev && prev.sig === item.sig && prev.kind === 'pdf') {
    // Nội dung không đổi. Lượt đồng bộ thủ công (verify) kiểm tra thêm tệp còn trên Drive không, để tải lại
    // tệp người dùng lỡ xoá; lượt tự động bỏ qua bước này cho nhanh.
    const samePlace = prev.folder_path === folderPath && tax.stripDupSuffix(prev.name) === baseName;
    if (samePlace && (!ctx.verify || (await alive(userId, prev.file_id)))) return void ctx.stats.unchanged++;
    // Chỉ đổi thư mục hoặc tên (ngày, tên gợi nhớ, type): di chuyển / đổi tên tệp sẵn có, giữ nguyên ID.
    try {
      const f = await gapi(userId, 'GET', `/drive/v3/files/${encodeURIComponent(prev.file_id)}?fields=id,parents,trashed`);
      if (!f.trashed) {
        const taken = new Set(await namesIn(userId, folderId, ctx.names));
        if ((f.parents || []).includes(folderId)) taken.delete(prev.name);
        const name = core.uniqueName(baseName, taken);
        const parents = (f.parents || []).filter((p) => p !== folderId);
        const q = parents.length || !(f.parents || []).includes(folderId) ? `&addParents=${folderId}${parents.length ? `&removeParents=${parents.join(',')}` : ''}` : '';
        await gapi(userId, 'PATCH', `/drive/v3/files/${encodeURIComponent(prev.file_id)}?fields=id${q}`, { json: { name, appProperties } });
        ctx.names.get(folderId).delete(prev.name);
        ctx.names.get(folderId).add(name);
        run('UPDATE gdrive_items SET folder_path = ?, name = ?, synced_at = ? WHERE item_key = ?', folderPath, name, now(), item.key);
        return void ctx.stats.moved++;
      }
    } catch (err) {
      if (err.status !== 404) throw err;
    }
  }
  // Tệp mới, nội dung đã đổi, hoặc tệp đã bị xoá trên Drive: tải lên bản mới rồi đưa bản cũ vào thùng rác.
  const data = await item.data();
  const taken = await namesIn(userId, folderId, ctx.names);
  const name = core.uniqueName(baseName, taken);
  const meta = { name, parents: [folderId], mimeType: 'application/pdf', description: item.description, appProperties };
  const { body, contentType } = multipart(meta, 'application/pdf', data);
  const up = await gapi(userId, 'POST', '/upload/drive/v3/files?uploadType=multipart&fields=id', { body, contentType });
  taken.add(name);
  if (prev && prev.file_id !== up.id) await trash(userId, prev.file_id);
  run(
    `INSERT INTO gdrive_items (item_key, user_id, file_id, kind, folder_path, name, sig, synced_at) VALUES (?, ?, ?, 'pdf', ?, ?, ?, ?)
     ON CONFLICT (item_key) DO UPDATE SET file_id = excluded.file_id, kind = excluded.kind, folder_path = excluded.folder_path,
       name = excluded.name, sig = excluded.sig, synced_at = excluded.synced_at`,
    item.key, userId, up.id, folderPath, name, item.sig, now()
  );
  ctx.stats[prev ? 'updated' : 'created']++;
}

async function runSync(userId, verify) {
  const r = row(userId);
  if (!isConnected(r)) throw new DriveError('Chưa kết nối Google Drive.', { status: 400 });
  const stats = { created: 0, updated: 0, moved: 0, removed: 0, unchanged: 0, failed: 0 };
  let firstError = '';
  try {
    const rootId = await ensureRoot(userId);
    const mapped = new Map(all('SELECT * FROM gdrive_items WHERE user_id = ?', userId).map((f) => [f.item_key, f]));
    const ctx = { rootId, verified: new Map(), names: new Map(), mapped, stats, verify };
    for (const item of itemsOf(userId)) {
      try {
        await syncItem(userId, item, ctx);
      } catch (err) {
        if (err.fatal) throw err;
        stats.failed++;
        firstError ||= `"${item.label}": ${err.message}`;
      }
      mapped.delete(item.key);
    }
    // Còn lại trong danh sách: tài liệu đã bị xoá trong phần mềm (hoặc không còn cần trên Drive).
    for (const f of mapped.values()) {
      try {
        await trash(userId, f.file_id);
        run('DELETE FROM gdrive_items WHERE item_key = ?', f.item_key);
        stats.removed++;
      } catch (err) {
        if (err.fatal) throw err;
        stats.failed++;
        firstError ||= err.message;
      }
    }
    run('UPDATE gdrive SET last_sync_at = ?, last_result = ?, last_error = ? WHERE user_id = ?', now(), JSON.stringify(stats), firstError, userId);
    return stats;
  } catch (err) {
    run('UPDATE gdrive SET last_sync_at = ?, last_result = ?, last_error = ? WHERE user_id = ?', now(), JSON.stringify(stats), err.message, userId);
    throw err;
  }
}

// Mỗi người dùng chỉ một lượt đồng bộ tại một thời điểm; yêu cầu đến trong lúc đang chạy
// được gộp thành đúng một lượt chạy tiếp theo.
const running = new Map();
const rerun = new Map(); // userId → verify
function sync(userId, { verify = false } = {}) {
  if (running.has(userId)) {
    // Đang chạy: gộp vào một lượt chạy tiếp theo; người gọi chờ lượt đó xong.
    rerun.set(userId, verify || rerun.get(userId) || false);
    return running.get(userId).catch(() => {}).then(() => running.get(userId) || Promise.resolve());
  }
  const p = runSync(userId, verify).finally(() => {
    running.delete(userId);
    if (rerun.has(userId)) {
      const v = rerun.get(userId);
      rerun.delete(userId);
      sync(userId, { verify: v }).catch(() => {});
    }
  });
  running.set(userId, p);
  return p;
}
const timers = new Map();
// Gọi sau mỗi thay đổi hợp đồng / hoá đơn: đồng bộ sau vài giây để gộp nhiều thay đổi liên tiếp.
function schedule(userId, delay = 4000) {
  const r = row(userId);
  if (!r || !r.auto_sync || !isConnected(r)) return;
  clearTimeout(timers.get(userId));
  const t = setTimeout(() => {
    timers.delete(userId);
    sync(userId).catch((err) => console.error(`Đồng bộ Google Drive (user ${userId}) lỗi:`, err.message));
  }, delay);
  t.unref();
  timers.set(userId, t);
}

function linkFor(itemKey) {
  const f = get('SELECT file_id, kind FROM gdrive_items WHERE item_key = ?', itemKey);
  return f ? fileUrl(f) : '';
}

/**
 * Access token ngắn hạn + thư mục gốc cho giao diện web: trang "Lưu tài liệu" tải thẳng PDF từ trình duyệt
 * lên Drive bằng docvault-core (cùng mã với app điện thoại). Token chỉ có quyền drive.file.
 */
async function browserSession(userId, { force = false } = {}) {
  const r = row(userId);
  if (!isConnected(r)) throw new DriveError('Chưa kết nối Google Drive. Hãy kết nối ở trang Thiết lập.', { status: 400 });
  const token = await accessToken(userId, force);
  const rootId = await ensureRoot(userId);
  const cached = tokens.get(userId);
  const fresh = row(userId);
  return { accessToken: token, expiresAt: cached ? cached.exp : Date.now() + 3000_000, rootId, rootName: fresh.root_name, rootUrl: folderUrl(rootId), apiBase: API };
}

module.exports = { DriveError, status, saveCredentials, saveOptions, startAuth, handleCallback, disconnect, sync, schedule, linkFor, contractHtml, browserSession, API };
