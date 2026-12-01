// Cấu hình Puppeteer cho cả monorepo (Puppeteer tìm file này từ thư mục đang chạy trở lên).
// Chỉ hopdongonline cần Chromium (xuất hợp đồng điện tử ra PDF). Khi build trên Vercel (platform 3D)
// hoặc trong Docker đã cài sẵn Chromium hệ thống thì bỏ qua bước tải Chrome (~170 MB).
module.exports = {
  skipDownload: Boolean(process.env.VERCEL) || process.env.PUPPETEER_SKIP_DOWNLOAD === '1',
};
