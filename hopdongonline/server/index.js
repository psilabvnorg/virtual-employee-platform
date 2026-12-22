'use strict';
const path = require('node:path');
const express = require('express');
const api = require('./api');
const { API: GOOGLE_API } = require('./gdrive');

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);

// Trang "Lưu tài liệu" gọi thẳng Google Drive API từ trình duyệt (docvault-core, quyền drive.file).
const googleOrigins = [...new Set(['https://www.googleapis.com', new URL(GOOGLE_API).origin])].join(' ');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
      `script-src 'self'; connect-src 'self' https://virtual-employee-platform.vercel.app ${googleOrigins}; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'`
  );
  next();
});

app.use('/api', api);

// Bản trình duyệt của docvault-core (logic dùng chung với app Doc Vault): window.DocVault
const coreBundle = require.resolve('docvault-core/browser');
app.get('/js/docvault-core.js', (req, res) => res.sendFile(coreBundle, { headers: { 'Cache-Control': 'no-cache' } }));
app.get('/js/docvault-core.global.js.map', (req, res) => res.sendFile(`${coreBundle}.map`));

app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

// Kiểm tra sống cho máy chủ triển khai (Render / Railway / Fly.io).
app.get('/healthz', (req, res) => res.json({ ok: true }));

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, () => {
  console.log(`Hợp Đồng Online đang chạy tại http://localhost:${PORT}`);
  if (api.TEST_LOGIN) console.warn('⚠ ĐĂNG NHẬP THỬ ĐANG BẬT: ai mở được trang cũng vào được tài khoản thử. Không dùng chế độ này trên máy chủ thật.');
});
