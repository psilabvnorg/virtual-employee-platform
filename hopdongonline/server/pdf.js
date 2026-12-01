'use strict';
// Xuất HTML hợp đồng ra PDF bằng Chromium không giao diện (Puppeteer): chữ tiếng Việt, chữ ký và con
// dấu (ảnh data: URL) hiển thị đúng như khi in từ trình duyệt.
//
// - Trình duyệt được mở một lần và dùng lại; tự mở lại nếu bị tắt.
// - Trang hợp đồng chạy với JavaScript tắt và mọi yêu cầu mạng bị chặn (chỉ cho data: URL), nên nội
//   dung do người dùng nhập không thể gọi ra ngoài từ máy chủ.
// - Docker / máy chủ có sẵn Chromium: đặt PUPPETEER_EXECUTABLE_PATH (xem Dockerfile).

let browserPromise = null;

function launch() {
  const puppeteer = require('puppeteer');
  return puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
  });
}

async function browser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    if (b && b.connected) return b;
  }
  browserPromise = launch();
  browserPromise.catch(() => (browserPromise = null));
  const b = await browserPromise;
  b.on('disconnected', () => (browserPromise = null));
  return b;
}

/** HTML → PDF (Buffer), khổ A4. */
async function htmlToPdf(html) {
  let b;
  try {
    b = await browser();
  } catch (err) {
    const e = new Error(`Không mở được Chromium để xuất PDF (${err.message}). Cài lại puppeteer hoặc đặt PUPPETEER_EXECUTABLE_PATH.`);
    e.cause = err;
    throw e;
  }
  const page = await b.newPage();
  try {
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on('request', (req) => (req.url().startsWith('data:') ? req.continue() : req.abort()));
    await page.setContent(html, { waitUntil: 'load', timeout: 30_000 });
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '18mm', bottom: '18mm', left: '20mm', right: '15mm' },
    });
    return Buffer.from(pdf);
  } finally {
    await page.close().catch(() => {});
  }
}

async function close() {
  if (!browserPromise) return;
  const b = await browserPromise.catch(() => null);
  browserPromise = null;
  if (b) await b.close().catch(() => {});
}

for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => close().finally(() => process.exit(0)));

module.exports = { htmlToPdf, close };
