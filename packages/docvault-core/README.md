# docvault-core

Logic lưu trữ tài liệu dùng chung cho **Doc Vault** (mobile, React + Capacitor) và **Hợp Đồng Online** (web, HTML/JS thuần
+ Express). TypeScript, không phụ thuộc framework, chạy được trên điện thoại (WebView), trình duyệt và Node ≥ 22.

| File | Nội dung |
|---|---|
| `src/taxonomy.ts` | 4 category, 7 loại giấy tờ (cho Hợp đồng & Hoá đơn), type tag mặc định, ánh xạ category cũ của app v1 |
| `src/naming.ts` | `slugify()` tiếng Việt, `buildFileName()`, `folderPath()` (năm/quý), `uniqueName()` (_2, _3), `parseFileName()`, `toAppProperties()` |
| `src/pdf.ts` | `buildPdf()` (ghi PDF thuần), `imagesToPdf()` (canvas), `readExifDate()` (ngày chụp trong EXIF) |
| `src/drive.ts` | `DriveClient`: gọi Drive API v3 bằng fetch, thư mục gốc `docvaultRoot=1`, `ensurePath()`, `uploadDoc()` (đặt tên + chống trùng + appProperties) |
| `src/tags.ts` | tag tự thêm trong `<gốc>/_docvault_config.json`, đọc lại trước khi ghi để không mất tag của máy khác |
| `src/search.ts` | tìm theo appProperties (category, năm, quý, loại giấy tờ, type) + lọc theo tên |

## Quy tắc

```
PSI_DOCS/
├── Hop_dong_va_hoa_don/<năm>/<Qn>/yyyymmdd_<name>-<type>-<loại giấy tờ>.pdf
├── Chung_chi/yyyymmdd_<name>-<type>-chung_chi.pdf
├── Giay_to_tuy_than/…
├── Khac/…
└── _docvault_config.json
```

Mỗi phần không dấu, viết thường, các từ nối bằng `_`; các phần nối bằng `-`. Thiếu type → `khac`, thiếu name → `xxx`.

## Dùng

- **Mobile (Vite)**: `import { buildFileName, createDrive } from 'docvault-core'` — Vite dùng thẳng mã TypeScript trong `src/`.
- **Máy chủ hopdongonline (CommonJS)**: `require('docvault-core')` → `dist/index.cjs`.
- **Giao diện web hopdongonline**: `<script src="/js/docvault-core.js">` → biến toàn cục `window.DocVault` (`dist/docvault-core.global.js`).

```bash
npm run build -w docvault-core   # tự chạy khi npm install (prepare)
npm test -w docvault-core        # node --test, có Drive giả lập trong bộ nhớ (test/fake-drive.ts)
npx tsc -p packages/docvault-core --noEmit
```
