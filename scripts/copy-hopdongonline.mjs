// Đưa bản lite của Hợp Đồng Online (web tĩnh, hopdongonline/public) vào platform tại /online-contract/.
// Chạy trước `vite` / `vite build`: Vite chép nguyên public/ vào dist/, Vercel phục vụ như tệp tĩnh.
// public/online-contract/ là tệp sinh ra (đã .gitignore) — sửa ở hopdongonline/public.
import { cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'hopdongonline', 'public');
const dest = join(root, 'public', 'online-contract');

rmSync(dest, { recursive: true, force: true });
cpSync(src, dest, { recursive: true });
console.log('copy-hopdongonline: hopdongonline/public → public/online-contract/');
