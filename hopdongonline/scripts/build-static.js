'use strict';
// Chuẩn bị public/ để chạy ở chế độ "lite" (web tĩnh, không máy chủ, không database):
//  - public/data/templates.json        : mẫu hợp đồng hệ thống (từ server/seed.js), kèm type tag mặc định
//  - public/js/docvault-core.js        : bản trình duyệt của packages/docvault-core
//  - public/js/vendor/html2canvas.min.js : dựng PDF hợp đồng ngay trên trình duyệt
// Các tệp sinh ra được commit, nên deploy tĩnh không cần bước build.
// Chạy lại sau khi sửa seed.js hoặc docvault-core:  npm run build:static -w hopdongonline
const fs = require('node:fs');
const path = require('node:path');

const APP = path.join(__dirname, '..');
const PUB = path.join(APP, 'public');
const seed = require('../server/seed');
const { defaultTagFor } = require('../server/taxonomy');

const templates = seed.map((t, i) => ({
  id: i + 1,
  system: 1,
  name: t.name,
  category: t.category,
  department: t.department,
  description: t.description,
  type_tag: t.type_tag ?? defaultTagFor(t.category),
  content: t.content,
}));
fs.mkdirSync(path.join(PUB, 'data'), { recursive: true });
fs.writeFileSync(path.join(PUB, 'data', 'templates.json'), JSON.stringify(templates, null, 1) + '\n');

const core = require.resolve('docvault-core/browser');
fs.copyFileSync(core, path.join(PUB, 'js', 'docvault-core.js'));
if (fs.existsSync(`${core}.map`)) fs.copyFileSync(`${core}.map`, path.join(PUB, 'js', 'docvault-core.global.js.map'));

fs.mkdirSync(path.join(PUB, 'js', 'vendor'), { recursive: true });
fs.copyFileSync(require.resolve('html2canvas/dist/html2canvas.min.js'), path.join(PUB, 'js', 'vendor', 'html2canvas.min.js'));

// pdf.js (bản legacy, chạy được trên trình duyệt cũ) cho trang "Nén PDF / ảnh". Đổi đuôi .mjs → .js để máy chủ tĩnh
// nào cũng trả đúng kiểu JavaScript (import() động và Worker module cần đúng MIME).
const pdfjsDir = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'legacy', 'build');
fs.mkdirSync(path.join(PUB, 'js', 'vendor', 'pdfjs'), { recursive: true });
for (const f of ['pdf.min', 'pdf.worker.min']) fs.copyFileSync(path.join(pdfjsDir, `${f}.mjs`), path.join(PUB, 'js', 'vendor', 'pdfjs', `${f}.js`));

console.log(`build-static: ${templates.length} mẫu → public/data/templates.json, docvault-core.js, vendor/html2canvas.min.js, vendor/pdfjs/`);
