// Đóng gói docvault-core thành 2 bản:
//  - dist/index.cjs                : cho máy chủ Express (CommonJS) của hopdongonline
//  - dist/docvault-core.global.js  : cho giao diện web HTML/JS thuần, biến toàn cục window.DocVault
// Mobile (Vite) và kiểm thử dùng thẳng mã TypeScript trong src/.
import { build } from 'esbuild';

const common = { entryPoints: ['src/index.ts'], bundle: true, target: 'es2020', logLevel: 'warning', legalComments: 'none' };

await Promise.all([
  build({ ...common, outfile: 'dist/index.cjs', format: 'cjs', platform: 'node', target: 'node20' }),
  // Hàm Vercel api/extract.js ở gốc repo (tệp sinh ra, được commit)
  build({ ...common, entryPoints: ['src/extract.ts'], outfile: '../../api/_extract-core.js', format: 'esm', platform: 'node', target: 'node20', banner: { js: '// SINH TỰ ĐỘNG từ packages/docvault-core/src/extract.ts (npm run build:core) — đừng sửa tay.' } }),
  build({ ...common, outfile: 'dist/docvault-core.global.js', format: 'iife', globalName: 'DocVault', platform: 'browser', minify: true, sourcemap: true }),
]);
console.log('docvault-core: built dist/index.cjs, dist/docvault-core.global.js');
