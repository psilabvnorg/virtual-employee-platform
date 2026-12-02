'use strict';
// Máy chủ giả lập Google (OAuth + Drive API v3) cho kiểm thử: đặt GOOGLE_TOKEN_URL, GOOGLE_API_URL,
// GOOGLE_REVOKE_URL, GOOGLE_AUTH_URL trỏ về đây.
// - GET  /auth                     : giả lập màn hình đồng ý của Google → chuyển ngay về redirect_uri kèm code
// - POST /token                    : đổi code / refresh token lấy access token
// - Drive: about, files (liệt kê theo q, tạo, đọc, sửa, đưa vào thùng rác), upload multipart, appProperties
// - GET  /_state                   : toàn bộ tệp, thư mục đang có (để kiểm tra)
// - POST /_seed                    : tạo sẵn thư mục / tệp (giả lập tệp do app điện thoại tạo)
const http = require('node:http');

const STR = "'((?:\\\\.|[^'\\\\])*)'";
const unq = (s) => s.replace(/\\(.)/g, '$1');
// Bộ phân tích câu truy vấn q (chỉ các mệnh đề phần mềm dùng, nối bằng "and").
function parseQ(q) {
  const preds = [];
  let rest = String(q || '').trim();
  const clauses = [
    [new RegExp(`^appProperties has \\{ key=${STR} and value=${STR} \\}`), (m) => (f) => (f.appProperties || {})[unq(m[1])] === unq(m[2])],
    [new RegExp(`^mimeType\\s*(!=|=)\\s*${STR}`), (m) => (f) => (m[1] === '=') === (f.mimeType === unq(m[2]))],
    [new RegExp(`^name\\s*=\\s*${STR}`), (m) => (f) => f.name === unq(m[1])],
    [new RegExp(`^${STR} in parents`), (m) => (f) => f.parents.includes(unq(m[1]))],
    [/^trashed\s*=\s*(true|false)/, (m) => (f) => f.trashed === (m[1] === 'true')],
  ];
  while (rest) {
    let hit = null;
    for (const [re, mk] of clauses) {
      const m = re.exec(rest);
      if (m) { hit = [m, mk]; break; }
    }
    if (!hit) throw new Error(`mock-google: không hiểu truy vấn: ${rest}`);
    preds.push(hit[1](hit[0]));
    rest = rest.slice(hit[0][0].length).replace(/^\s+and\s+/, '').trim();
  }
  return (f) => preds.every((p) => p(f));
}

function start(port) {
  const files = new Map(); // id → { id, name, mimeType, parents, trashed, size, content, appProperties }
  let seq = 0;
  let clock = Date.UTC(2026, 0, 1);
  const codes = new Set();
  const state = { revoked: [], tokenCalls: 0, failRefresh: false };
  const newId = () => `f${++seq}${Math.random().toString(36).slice(2, 8)}`;
  const tick = () => new Date((clock += 1000)).toISOString();
  const add = (f) => {
    const t = tick();
    const file = { id: newId(), parents: ['root'], trashed: false, size: 0, createdTime: t, modifiedTime: t, ...f };
    files.set(file.id, file);
    return file;
  };
  const view = ({ content, ...f }) => ({ ...f, webViewLink: `https://drive.google.com/file/d/${f.id}/view` });

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify(body));
    };
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      const p = url.pathname;
      // Trình duyệt (trang "Lưu tài liệu") gọi thẳng Drive API: Google trả lời preflight CORS như thế này.
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE',
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-max-age': '600',
        });
        return res.end();
      }

      if (p === '/_state') return json(200, { files: [...files.values()].map(({ content, ...f }) => f), ...state });
      if (p === '/_set') { Object.assign(state, JSON.parse(raw.toString() || '{}')); return json(200, {}); }
      if (p === '/_seed') {
        const f = JSON.parse(raw.toString());
        const created = add({ ...f, content: f.content ? Buffer.from(f.content) : undefined, size: f.content ? f.content.length : 0 });
        return json(200, { id: created.id });
      }
      if (p === '/_delete') { const f = files.get(url.searchParams.get('id')); if (f) files.delete(f.id); return json(200, {}); }
      if (p === '/_content') { const f = files.get(url.searchParams.get('id')); res.writeHead(f ? 200 : 404); return res.end(f ? f.content : ''); }

      if (p === '/auth') {
        const code = `code_${Math.random().toString(36).slice(2)}`;
        codes.add(code);
        const back = new URL(url.searchParams.get('redirect_uri'));
        back.searchParams.set('code', code);
        back.searchParams.set('state', url.searchParams.get('state'));
        res.writeHead(302, { location: back.toString() });
        return res.end();
      }
      if (p === '/token') {
        state.tokenCalls++;
        const form = new URLSearchParams(raw.toString());
        if (!form.get('client_id').endsWith('.apps.googleusercontent.com') || form.get('client_secret') !== 'secret-dung') return json(401, { error: 'invalid_client' });
        if (form.get('grant_type') === 'authorization_code') {
          if (!codes.delete(form.get('code'))) return json(400, { error: 'invalid_grant' });
          return json(200, { access_token: `at_${seq}`, expires_in: 3600, refresh_token: 'rt_good', scope: 'https://www.googleapis.com/auth/drive.file', token_type: 'Bearer' });
        }
        if (state.failRefresh || form.get('refresh_token') !== 'rt_good') return json(400, { error: 'invalid_grant' });
        return json(200, { access_token: `at_${seq}`, expires_in: 3600 });
      }
      if (p === '/revoke') { state.revoked.push(url.searchParams.get('token')); return json(200, {}); }

      if (!(req.headers.authorization || '').startsWith('Bearer at_')) return json(401, { error: { code: 401, message: 'Invalid Credentials' } });
      if (p === '/drive/v3/about') return json(200, { user: { emailAddress: 'chu.xe@gmail.com', displayName: 'Chủ xe' } });

      const applyParents = (f) => {
        const addP = url.searchParams.get('addParents');
        const remove = url.searchParams.get('removeParents');
        if (remove) f.parents = f.parents.filter((x) => !remove.split(',').includes(x));
        if (addP) f.parents.push(...addP.split(',').filter((x) => !f.parents.includes(x)));
      };
      if (p === '/drive/v3/files' && req.method === 'GET') {
        let list;
        try {
          list = [...files.values()].filter(parseQ(url.searchParams.get('q')));
        } catch (err) {
          return json(400, { error: { code: 400, message: err.message } });
        }
        if (/desc/.test(url.searchParams.get('orderBy') || '')) list.reverse();
        return json(200, { files: list.map(view) });
      }
      if (p === '/drive/v3/files' && req.method === 'POST') {
        const meta = JSON.parse(raw.toString());
        const f = add({ name: meta.name, mimeType: meta.mimeType, parents: meta.parents || ['root'], appProperties: meta.appProperties });
        return json(200, { id: f.id, name: f.name, webViewLink: `https://drive.google.com/drive/folders/${f.id}` });
      }
      if (p === '/upload/drive/v3/files' && req.method === 'POST') {
        const boundary = /boundary=([^;]+)/.exec(req.headers['content-type'])[1];
        const text = raw.toString('latin1');
        const parts = text.split(`--${boundary}`).slice(1, -1);
        const metaPart = parts[0].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
        const meta = JSON.parse(Buffer.from(metaPart, 'latin1').toString('utf8'));
        const media = Buffer.from(parts[1].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, ''), 'latin1');
        const mediaType = /Content-Type: ([^\r\n]+)/.exec(parts[1])[1];
        const f = add({ name: meta.name, mimeType: meta.mimeType || mediaType, parents: meta.parents || ['root'], size: media.length, content: media, mediaType, appProperties: meta.appProperties, description: meta.description });
        return json(200, { id: f.id });
      }
      const up = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(p);
      if (up && req.method === 'PATCH') {
        const f = files.get(decodeURIComponent(up[1]));
        if (!f) return json(404, { error: { code: 404, message: 'File not found' } });
        f.content = raw;
        f.size = raw.length;
        f.modifiedTime = tick();
        return json(200, { id: f.id, name: f.name });
      }
      const m = /^\/drive\/v3\/files\/([^/]+)$/.exec(p);
      if (m) {
        const f = files.get(decodeURIComponent(m[1]));
        if (!f) return json(404, { error: { code: 404, message: 'File not found' } });
        if (req.method === 'GET' && url.searchParams.get('alt') === 'media') {
          res.writeHead(200, { 'content-type': f.mediaType || 'application/octet-stream', 'access-control-allow-origin': '*' });
          return res.end(f.content || '');
        }
        if (req.method === 'GET') return json(200, view(f));
        if (req.method === 'PATCH') {
          const meta = raw.length ? JSON.parse(raw.toString()) : {};
          if (meta.name) f.name = meta.name;
          if (meta.trashed !== undefined) f.trashed = meta.trashed;
          if (meta.appProperties) f.appProperties = { ...(f.appProperties || {}), ...meta.appProperties };
          f.modifiedTime = tick();
          applyParents(f);
          return json(200, { id: f.id });
        }
      }
      json(404, { error: { code: 404, message: 'not found' } });
    });
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

module.exports = { start, parseQ };
