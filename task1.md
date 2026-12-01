# Task 1 — Doc Vault (mobile) + Hợp Đồng Online (web phụ trong platform)

## 0. Hiện trạng code

**Mobile app** (`mobile/`, React + Capacitor 8):

- App tải thẳng lên Drive từ điện thoại, không qua backend ([driveApi.ts](mobile/src/lib/driveApi.ts)). Đây là điểm tốt, nên giữ.
- Mỗi lần chỉ chụp được **1 ảnh**, tải lên dạng **JPG** vào thư mục `<root>/<category>/` với tên `invoice_20261124_<timestamp>_1.jpg` ([api.ts](mobile/src/lib/api.ts)).
- Có 6 category (invoice, contract, receipt…). Chưa có tag, chưa có năm/quý.
- Trang Search chưa làm, hàm `searchDocs` chỉ trả về mảng rỗng.
- **Vì sao nút back khó bấm:**
  1. Nút chỉ là ký tự `←` trần, không có padding. Vùng bấm khoảng 18px, trong khi Apple yêu cầu tối thiểu 44pt ([Capture.tsx](mobile/src/pages/Capture.tsx), [Upload.tsx](mobile/src/pages/Upload.tsx)).
  2. Trong `mobile/index.html` thiếu `viewport-fit=cover`, nên `env(safe-area-inset-top)` trả về 0. Header bị đẩy sát lên vùng Dynamic Island hoặc status bar.
  3. Android chưa bắt sự kiện nút back cứng hay cử chỉ vuốt back. App đang để `targetSdk = 36`, tức là bắt buộc edge-to-edge, nên Android cũng bị đè header y như iOS.
- App xin scope `https://www.googleapis.com/auth/drive` (toàn quyền Drive). Đây là scope **restricted**: muốn phát hành công khai thì Google bắt thẩm định bảo mật CASA, tốn tiền và phải làm lại hằng năm. Hợp Đồng Online thì đang dùng `drive.file`.

**hop-dong-online** (`../hop-dong-online`, Express 5 + SQLite + HTML/JS thuần):

- Đã có sẵn mẫu hợp đồng, điền bên A/B, ký, gửi link cho đối tác ký, hoá đơn và đồng bộ Drive phía server.
- Hàm `imagesToPdf` (`public/js/views-scan.js`) ghép ảnh thành PDF bằng JS thuần, không dùng thư viện nào. Có thể chuyển sang TypeScript để mobile và web dùng chung.
- Drive hiện xếp theo `Năm/Quý/Tháng`, và hợp đồng điện tử được lưu thành **Google Docs** chứ không phải PDF. Cả hai điểm này phải đổi theo yêu cầu mới.

---

## 1. Chuẩn hoá chung (mobile và web dùng chung)

### 1.1 Cấu trúc thư mục Drive

```
PSI_DOCS/   (thư mục gốc, mặc định)
├── Hop_dong_va_hoa_don/
│   └── 2026/
│       └── Q4/
│           ├── 20261124_buffet_sen-an_uong-hoa_don.pdf
│           └── 20261124_buffet_sen-an_uong-hop_dong.pdf
├── Chung_chi/            (flat)
├── Giay_to_tuy_than/     (flat)
└── Khac/                 (flat)
```

Quý được tính từ `yyyymmdd` của chính file đó.

### 1.2 Phân loại

| Thành phần                                              | Giá trị                                                                                                                                                                |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **category** (bắt buộc chọn)                            | `hop_dong_va_hoa_don`, `chung_chi`, `giay_to_tuy_than`, `khac`                                                                                                         |
| **loại giấy tờ** (chỉ với HĐ & HĐ, chọn trước khi chụp) | `hop_dong`, `phu_luc_hop_dong`, `hoa_don`, `bien_lai`, `co_cq`, `cccd`, `khac`                                                                                         |
| **type tag** mặc định                                   | HĐ & HĐ: `an_uong`, `xang`, `thue_tai_san`, `lao_dong`. Chứng chỉ: `bang_diem`, `bang_dai_hoc`, `bang_sang_che`, `kieu_dang_cong_nghiep`… Người dùng thêm tag mới được |

### 1.3 Quy tắc đặt tên

`yyyymmdd` + `_` + `name` + `-` + `type` + `-` + `segment cuối` + `.pdf`

- Các phần cách nhau bằng `-`. Trong mỗi phần, các từ nối bằng `_`, bỏ dấu tiếng Việt, viết thường.
- **Segment cuối:**
  - HĐ & HĐ dùng **loại giấy tờ** (`hoa_don`, `hop_dong`…).
  - Ba category còn lại dùng **tên category** (`chung_chi`…).
- Tag là **tuỳ chọn**. Không chọn `type` thì điền `khac` (other); không nhập `name` thì điền `xxx`. Ví dụ `20261124_xxx-khac-hoa_don.pdf`.
- `yyyymmdd`:
  - Ảnh chụp bằng camera: lấy ngày chụp.
  - Ảnh chọn từ thư viện: lấy ngày trong EXIF, không có thì lấy ngày tải lên.
  - Người dùng sửa được.
- Trùng tên thì tự thêm `_2`, `_3`.
- Toàn bộ metadata (category, loại giấy tờ, type, name, date) cũng được ghi vào `appProperties` của file trên Drive. Nhờ vậy tìm kiếm chỉ cần Drive API, không cần backend.

Ví dụ:

```
20261124_buffet_sen-an_uong-hoa_don.pdf
20261124_buffet_sen-an_uong-hop_dong.pdf
20261125_mec_trang_30b50112-xang-hoa_don.pdf
20261125_mec_trang_30b50112-xang-hop_dong.pdf
20260507_bang_dai_hoc_ftu-bang_diem-chung_chi.pdf
20260507_bang_sang_che_xe_tho-kieu_dang_cong_nghiep-chung_chi.pdf
```

### 1.4 Danh sách tag tự thêm dùng chung

Lưu trong file `_docvault_config.json` ở thư mục root trên Drive. Tag thêm trên điện thoại sẽ hiện trên web và ngược lại, không cần database.

### 1.5 Package dùng chung: `packages/docvault-core` (TypeScript, không phụ thuộc framework)

Mobile và web cùng import package này:

- `taxonomy.ts`: category, loại giấy tờ, tag mặc định
- `naming.ts`: slugify tiếng Việt, `buildFileName()`, `folderPath()` (năm/quý)
- `pdf.ts`: chuyển `imagesToPdf` sang TS, đọc ngày chụp EXIF
- `drive.ts`: gộp từ `driveApi.ts`; thêm `ensurePath`, hàm upload có `appProperties`, xử lý trùng tên
- `tags.ts`, `search.ts`: đọc/ghi config, tìm kiếm qua `appProperties` và tên file

Platform được chuyển sang **npm workspaces**: `packages/*`, `mobile`, `hopdongonline`, `backend`.

---

## 2. Mobile app (phát hành App Store và CH Play)

### Phase M1: Sửa UI/UX (làm trước, độc lập với các phần khác)

- Thêm `viewport-fit=cover` vào `mobile/index.html`.
- Tạo component `<AppHeader>` dùng chung cho mọi trang:
  - nút back 48×48 có icon chevron và chữ “Quay lại”
  - padding-top bằng `max(env(safe-area-inset-top), 12px)`
- Android: dùng `App.addListener('backButton')` để quay lại trang trước, ở trang chủ thì hỏi trước khi thoát.
- Thanh tab dưới cùng có `safe-bottom`, nút cao ≥ 48px.
- Đưa các chuỗi tiếng Anh đang viết cứng trong `Upload.tsx` sang i18n.
- Thiết bị cần test:
  - iPhone 14 Pro Max (Dynamic Island), iPhone SE
  - Android điều hướng bằng cử chỉ và Android 3 nút

### Phase M2: Luồng mới

```
Trang chủ: 4 category
  └─ (HĐ & HĐ) → chọn loại giấy tờ: Hợp đồng / Phụ lục / Hoá đơn / Biên lai / CO-CQ / CCCD / Khác
      → Chụp: [Chụp trang] → xem nhanh → [Chụp trang tiếp] … [✓ Đã chụp xong]
              hoặc [Chọn nhiều ảnh từ thư viện] / [Chọn file PDF có sẵn]
      → Xem lại trang: sắp xếp, xoay, xoá, chụp thêm
      → Ghép thành 1 PDF (trên máy)
      → Màn hình tag (luôn hiện, mọi trường đều tuỳ chọn, có nút [Bỏ qua]): chip type + “＋ Thêm tag”, name, ngày
              (xem trước tên file trực tiếp)
      → Tải lên Drive, hoặc xếp hàng offline
      → Xong: [Tài liệu mới] [Chụp tiếp cùng hợp đồng → Hoá đơn]
```

- Chụp nhiều trang: dùng `Camera.getPhoto` cho từng trang và `Camera.pickImages` để chọn nhiều ảnh. Phase sau có thể dùng plugin máy quét tài liệu native (VisionKit trên iOS, ML Kit trên Android) để tự cắt mép và làm phẳng.
- Nút “Chụp tiếp cùng hợp đồng → Hoá đơn” giữ lại name và type vừa nhập, để hoá đơn và hợp đồng của cùng một khoản chi có tên khớp nhau.
- Hàng đợi offline: chuyển IndexedDB lên v2, lưu **PDF blob + metadata** thay cho các ảnh dataURL. Viết migration cho dữ liệu cũ.
- Làm thật trang Search: lọc theo category, năm, quý, loại giấy tờ, type, và tìm theo tên.

### Phase M3: Drive scope và phát hành

- Chuyển sang scope `drive.file`. Hệ quả: bỏ màn hình chọn thư mục **có sẵn** bất kỳ (FolderPicker).
- Thay bằng **tạo thư mục mới** (được phép với `drive.file`, vì app tạo thì app có quyền):
  - Lần đầu đăng nhập: app hỏi tên thư mục gốc (mặc định `PSI_DOCS`), tạo ở My Drive, gắn `appProperties.docvaultRoot=1` để lần sau tìm lại.
  - Trong Cài đặt có nút “Tạo thư mục gốc mới” để đổi sang thư mục khác (file cũ giữ nguyên ở thư mục cũ).
  - Các thư mục con (category, năm, quý) app tự tạo khi cần.
  - Người dùng vẫn có thể đổi tên hoặc kéo thư mục gốc sang chỗ khác trên Drive; app vẫn tìm thấy nhờ `appProperties`.
  - Hạn chế: file/thư mục người dùng tự tạo ngoài app thì app không thấy.
- Mobile và web phải dùng **chung 1 Google Cloud project** thì hai bên mới thấy file của nhau khi dùng `drive.file`.
- Tăng version, cập nhật [APP_STORE_CHECKLIST](mobile/ios/APP_STORE_CHECKLIST.md) / [CH_PLAY_CHECKLIST](mobile/android/CH_PLAY_CHECKLIST.md), privacy manifest, ảnh chụp màn hình store.

---

## 3. Web Hợp Đồng Online (web phụ trong platform)

### Phase W1: Chuyển vào platform

- Copy `hop-dong-online` thành `hopdongonline/` trong repo này. Giữ nguyên server Express + SQLite, nó đã chạy ổn và có test.
- Platform chạy ở `https://virtual-employee-platform.vercel.app/`. Hai hạn chế của Vercel:
  - Không tạo được subdomain con của `*.vercel.app` (kiểu `hopdongonline.virtual-employee-platform.vercel.app`) nếu không có domain riêng.
  - Vercel là serverless, không chạy được Express + SQLite lâu dài (file SQLite bị mất sau mỗi lần deploy/cold start).
- Vì vậy `hopdongonline` được deploy **riêng** lên host có ổ đĩa lưu trữ (Render / Railway / Fly.io / VPS), có URL riêng. Platform chỉ đặt link sang đó.
- **Không** dùng rewrite `/hopdongonline/*` trên Vercel: app đang dùng đường dẫn tuyệt đối `/api`, `/js`, sẽ đụng với route của platform.
- Khi nào có domain riêng thì gắn `hopdongonline.<domain>` vào host đó, không phải sửa code.
- Redirect URI OAuth khai báo trong GCP project chung:
  - `https://virtual-employee-platform.vercel.app` (Authorized JavaScript origin, nếu platform gọi Drive)
  - `https://<host hopdongonline>/api/gdrive/callback` (đúng đường dẫn callback trong `server/gdrive.js`)
  - `http://localhost:<port>/...` cho dev
  - Client iOS / Android riêng cho mobile (cùng project).
- Thêm link vào menu của platform 3D ([menu.ts](src/data/menu.ts)).

### Phase W2: Luồng upload giống mobile

- Thêm view “Tải tài liệu” chạy đúng các bước của mobile, gọi `docvault-core`:
  - thả hoặc dán nhiều ảnh, hoặc chọn file PDF
  - đổi thứ tự trang
  - chọn tag
  - tải lên Drive
- Dùng chung toàn bộ logic: đặt tên, PDF, Drive, tag.
- View `Ảnh → PDF` hiện có sẽ được gộp vào luồng này.

### Phase W3: Luồng mẫu hợp đồng → ký → lưu Drive

- Viết lại `folderSegments()` và `fileName()` trong `server/gdrive.js` theo taxonomy mới. Bỏ 3 chế độ thư mục cũ.
- Form hợp đồng có thêm chọn **type tag**. Mỗi mẫu có tag mặc định, ví dụ mẫu lao động → `lao_dong`, mẫu thuê xe → `thue_tai_san`.
- Hợp đồng điện tử được xuất ra **PDF** thay cho Google Docs: server dựng PDF bằng Chromium không giao diện (Puppeteer) để chữ tiếng Việt, chữ ký và con dấu hiển thị đúng.
- Khi nào đưa lên Drive: chỉ khi **đã ký đủ 2 bên**, ngày trong tên file là ngày ký xong. Bản scan và hoá đơn thì lên ngay.
- Hợp đồng lao động: sau khi ký, nhắc tải kèm CCCD (lưu thành `…-lao_dong-cccd.pdf`).
- Phụ lục hợp đồng: tạo được từ trang chi tiết hợp đồng.
- Viết thêm test vào `test/gdrive.js` cho tên file, đường dẫn và trường hợp trùng tên.

---

## 4. Thứ tự làm và ước lượng

| #   | Việc                                                                     | Phụ thuộc         | Ước lượng                    |
| --- | ------------------------------------------------------------------------ | ----------------- | ---------------------------- |
| 1   | M1 sửa UI/back (có thể ra bản cập nhật sớm)                              | –                 | 2–3 ngày                     |
| 2   | Workspaces + `docvault-core` (taxonomy, naming, pdf, drive) và unit test | –                 | 3–4 ngày                     |
| 3   | M2 luồng chụp nhiều trang → PDF → tag → upload, offline v2, search       | 2                 | 6–8 ngày                     |
| 4   | M3 `drive.file`, chung GCP project, gửi duyệt store                      | 3                 | 3 ngày + thời gian chờ duyệt |
| 5   | W1 chuyển web vào platform + deploy host riêng                           | – (làm song song) | 1–2 ngày                     |
| 6   | W2 luồng upload web                                                      | 2, 5              | 3–4 ngày                     |
| 7   | W3 mẫu → ký → PDF → Drive                                                | 2, 5              | 5–6 ngày                     |

---

## 5. Đã quyết định

1. **Tag:** tuỳ chọn. Màn hình tag luôn hiện nhưng bỏ qua được. Thiếu `type` → `khac`, thiếu `name` → `xxx`.
2. **Drive scope:** chuyển sang `drive.file`. Không chọn thư mục có sẵn được nữa, nhưng **tạo thư mục mới được** (xem M3).
3. **Thư mục quý:** dùng `Q1`…`Q4`. Tên thư mục viết không dấu như tên file (`Hop_dong_va_hoa_don`, `Chung_chi`…).
4. **Giao diện web:** giữ HTML/JS thuần, chỉ dùng chung logic `docvault-core`.
5. **Domain:** `https://virtual-employee-platform.vercel.app/`. Web Hợp Đồng Online deploy host riêng (xem W1).

## 6. Còn cần chốt

1. Host cho `hopdongonline`: Supabase cho database
2. Có định mua domain riêng không? Nếu có thì dùng được `hopdongonline.<domain>`. tam thoi dung https://virtual-employee-platform.vercel.app/

refer C:\Users\P15V\Desktop\PSI\AI-PROJECT\hop-dong-online
