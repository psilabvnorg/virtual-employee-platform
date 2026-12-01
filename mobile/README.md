# Doc Vault — mobile (React + Capacitor 8)

App chụp / chọn tài liệu, ghép thành **một PDF trên máy** và tải thẳng lên Google Drive của người dùng (không qua backend).
Logic đặt tên, thư mục, PDF, Drive, tag dùng chung với web Hợp Đồng Online qua [`docvault-core`](../packages/docvault-core).

## Chạy

```bash
npm install                 # ở gốc repo (npm workspaces)
npm run dev:mobile          # http://localhost:5174 (đăng nhập Google chỉ chạy trên máy thật / giả lập)
npm run build:mobile && (cd mobile && npx cap sync)
npx cap open ios | android  # trong thư mục mobile/
```

`VITE_GOOGLE_CLIENT_ID` (tuỳ chọn) đổi OAuth client iOS/Android — client phải thuộc **Google Cloud project dùng chung** với web.

## Luồng

```
Trang chủ: 4 category (Hợp đồng & Hoá đơn · Chứng chỉ · Giấy tờ tuỳ thân · Khác)
  └─ (HĐ & HĐ) → loại giấy tờ: Hợp đồng / Phụ lục / Hoá đơn / Biên lai / CO-CQ / CCCD / Khác
      → Chụp: [Chụp trang] → xem nhanh → [Chụp trang tiếp] … [✓ Đã chụp xong]
              hoặc [Chọn nhiều ảnh từ thư viện] / [Chọn file PDF có sẵn]
      → Xem lại trang: sắp xếp, xoay, xoá, chụp thêm, OCR một trang
      → Ghép PDF trên máy
      → Tag (luôn hiện, có [Bỏ qua]): type + "＋ Thêm tag", tên gợi nhớ, ngày; xem trước tên file
      → Tải lên Drive, hoặc xếp hàng offline
      → Xong: [Chụp tiếp cùng hợp đồng → Hoá đơn] [Giấy tờ khác cùng bộ] [Tài liệu mới]
```

| Route | Trang |
|---|---|
| `/` | `pages/Home.tsx` |
| `/doctype` | `pages/DocType.tsx` |
| `/capture` | `pages/Capture.tsx` (`lib/capture.ts`: `Camera.takePhoto`, `Camera.chooseFromGallery`, chọn PDF) |
| `/review` | `pages/Review.tsx` |
| `/tags` | `pages/Tags.tsx` |
| `/done` | `pages/Done.tsx` |
| `/search` | `pages/Search.tsx` (lọc category, năm, quý, loại giấy tờ, type, tên — chỉ dùng Drive API) |
| `/folder` | `pages/Folders.tsx` (duyệt thư mục trên Drive từ thư mục gốc, mở file / thư mục trên Drive) |
| `/settings` | `pages/Settings.tsx` (thư mục gốc, "Tạo thư mục gốc mới", hàng đợi offline) |

Tài liệu đang làm dở nằm trong `lib/draft.ts` (ngoài React) nên quay lại trang trước không mất ảnh.

## Google Drive (scope `drive.file`)

- App chỉ thấy file/thư mục do chính nó (và các client cùng Google Cloud project, như web Hợp Đồng Online) tạo.
- Lần đầu đăng nhập: tìm thư mục gốc có `appProperties.docvaultRoot=1` (kể cả do web tạo); chưa có thì hỏi tên (mặc định `PSI_DOCS`) và tạo ở My Drive.
- Thư mục con (category, năm, quý) tự tạo khi cần. Người dùng đổi tên / kéo thư mục gốc đi chỗ khác vẫn được.
- Hạn chế: file / thư mục người dùng tự tạo ngoài app thì app không thấy.

## Giao diện, nút back

- `index.html` có `viewport-fit=cover`; `src/index.css` dùng `--safe-area-inset-*` (Capacitor SystemBars, Android) hoặc `env(safe-area-inset-*)` (iOS).
- `components/AppHeader.tsx`: nút back 48×48, chevron + "Quay lại", `padding-top: max(safe-area-inset-top, 12px)`.
- `components/TabBar.tsx`: tab dưới cao ≥ 48px, chừa thanh home / thanh điều hướng.
- Android: `App.addListener('backButton')` trong `App.tsx` → đóng hộp thoại / hỏi bỏ ảnh / quay lại; ở trang chủ hỏi trước khi thoát (`lib/back.ts`).

## Hàng đợi offline (IndexedDB `doc-vault-queue` v2)

Mỗi mục là PDF (ArrayBuffer) + metadata. Dữ liệu v1 (ảnh dataURL) được tự ghép thành PDF và chuyển sang v2 khi mở app.
Tự tải khi có mạng trở lại. Tag thêm lúc offline được lưu tạm và đẩy lên `_docvault_config.json` sau.

## Phát hành

Xem [ios/APP_STORE_CHECKLIST.md](ios/APP_STORE_CHECKLIST.md) và [android/CH_PLAY_CHECKLIST.md](android/CH_PLAY_CHECKLIST.md) (mục 1.1.0).
