# Hợp Đồng Online

Website soạn, ký, gửi và lưu trữ hợp đồng — hoá đơn cho doanh nghiệp. Là web phụ của **virtual-employee-platform**
(thư mục `hopdongonline/` trong monorepo), dùng chung logic lưu trữ với app **Doc Vault** trên điện thoại qua package
[`packages/docvault-core`](../packages/docvault-core): phân loại, đặt tên file, ghép PDF, Google Drive, tag.

Hiện deploy **bản lite** (web tĩnh, không máy chủ / database): soạn hợp đồng từ mẫu, xuất PDF, lưu PDF và tài liệu lên
Google Drive; các tính năng cần database hiện "Sắp có". Có máy chủ Express thì cùng giao diện tự chạy bản đầy đủ.
Xem [DEPLOY.md](DEPLOY.md).

## Chạy

Cần Node.js 22.13 trở lên. Cài từ **gốc repo** (npm workspaces):

```bash
npm install                      # ở gốc repo: cài mọi workspace, build docvault-core, tải Chromium cho Puppeteer
npm run dev:hopdongonline        # http://localhost:3000, có nút "Đăng nhập thử"
npm run test:hopdongonline       # kiểm thử API + đồng bộ Drive (Google giả lập, Chromium thật)
```

Lần đầu vào, bấm **Tạo tài khoản**, rồi điền **Thiết lập → Hồ sơ công ty** để thông tin bên bạn được tự điền vào hợp đồng.

## Tính năng

| Nhu cầu | Cách làm trong phần mềm |
|---|---|
| Khỏi đi tìm biểu mẫu | **Mẫu hợp đồng**: 9 mẫu có sẵn (lao động, mua bán, dịch vụ, thuê văn phòng, NDA, cho thuê xe ô tô, sửa chữa – bảo dưỡng xe, mua bán xe ô tô, vận chuyển hàng hoá). Chọn mẫu → điền các ô → có hợp đồng. Thông tin công ty bạn và đối tác đã lưu được tự điền. |
| Tái sử dụng hợp đồng đã soát kỹ | **Tạo mẫu mới**, **Nhân bản để sửa**, hoặc **Lưu thành mẫu** từ một hợp đồng bất kỳ. Chỗ cần thay viết dạng `{{Tên bên B}}`. |
| Soạn cùng AI | **Trợ lý AI**: trò chuyện với Claude để soạn, sửa, rà soát hợp đồng; bản thảo hiện trực tiếp bên cạnh, bấm **Mở trong trình soạn để lưu**. Trong trình soạn còn có **Soạn bằng AI** và **Sao chép prompt**. Cần API key Claude, nhập ở **Thiết lập → Trợ lý AI**. |
| Ký, đóng dấu | **Chữ ký & con dấu**: ký tay trên màn hình hoặc tải ảnh scan (tự tách nền trắng). Trong hợp đồng bấm **Ký & đóng dấu**. |
| Gửi đối tác | **Gửi cho đối tác ký** tạo liên kết riêng. Đối tác có tài khoản thì thấy trong **Hợp đồng đến** và ký bằng chữ ký, con dấu đã lưu; chưa có tài khoản vẫn ký được ngay trên liên kết. |
| Lưu trữ hợp đồng cũ | **Tải lên bản scan** (PDF). Mọi hợp đồng được xếp vào thư mục theo 3 cách: **Năm → Quý → Tháng ký**, **Loại hợp đồng → Năm**, **Năm → Phòng ban → Loại**; có tìm kiếm và lọc. Thanh bên trái có mục **Thư mục** để vào nhanh theo loại hợp đồng hoặc theo năm. Danh sách loại hợp đồng và phòng ban sửa được ở **Thiết lập**. |
| Giấy tờ chỉ có ảnh chụp / PDF rời | **Lưu tài liệu** (luồng giống app điện thoại, thay trang "Ảnh → PDF" cũ): chọn loại tài liệu (Hợp đồng & Hoá đơn → loại giấy tờ; Chứng chỉ; Giấy tờ tuỳ thân; Khác) → thả / dán (Ctrl+V) nhiều ảnh hoặc chọn một PDF → sắp xếp, xoay trang → gắn tag (type, tên gợi nhớ, ngày; xem trước tên file) → **Tải lên Google Drive**. PDF ghép ngay trên trình duyệt. Vẫn tải PDF về máy, lưu vào kho hợp đồng / thành hoá đơn và **OCR** được. |
| Sao lưu lên Google Drive | **Thiết lập → Google Drive**: kết nối tài khoản Google. Thư mục gốc `PSI_DOCS` dùng chung với app Doc Vault, xếp `Hop_dong_va_hoa_don/<năm>/<Qn>/`, tên file `yyyymmdd_tên-type-loại_giấy_tờ.pdf`. Hợp đồng điện tử lên Drive dạng **PDF** khi **hai bên đã ký đủ**; bản scan và hoá đơn lên ngay. Hợp đồng lao động đã ký → nhắc tải kèm CCCD. **Phụ lục** tạo từ trang chi tiết hợp đồng. |
| Hoá đơn | **Hoá đơn**: lưu PDF, gắn với hợp đồng, theo dõi đã/chưa thanh toán. Trang hợp đồng hiện các hoá đơn liên quan và tổng đã xuất so với giá trị hợp đồng. |

## Cấu hình (biến môi trường)

Chép `.env.example` thành `.env` rồi điền; `npm start` / `npm run dev` tự đọc tệp này.

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `PORT` | Cổng máy chủ | `3000` |
| `DATA_DIR` | Thư mục chứa CSDL SQLite (`app.db`) và tệp PDF (`uploads/`) | `./data` |
| `ANTHROPIC_API_KEY` | API key Claude dùng chung cho người dùng chưa nhập key riêng (tuỳ chọn) | không có |
| `SECRET_KEY` | Khoá mã hoá API key lưu trong CSDL. Nếu bỏ trống, máy chủ tự sinh và lưu ở `data/secret.key` | tự sinh |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | OAuth client Google dùng chung cho mọi tài khoản (tuỳ chọn; không có thì mỗi tài khoản nhập ở Thiết lập) | không có |
| `TRUST_PROXY` | Đặt `1` khi chạy sau reverse proxy (nginx…) để lấy đúng IP và cookie `Secure` | tắt |
| `PUPPETEER_EXECUTABLE_PATH` | Chromium dùng để xuất hợp đồng ra PDF (Docker: `/usr/bin/chromium`). Bỏ trống thì dùng Chrome Puppeteer tải về khi `npm install` | Chrome của Puppeteer |

**Sao lưu:** chép toàn bộ thư mục `data/`.

## Cấu trúc

```
server/index.js   máy chủ Express, header bảo mật
server/api.js     toàn bộ API (đăng nhập, mẫu, hợp đồng, ký, chia sẻ, hoá đơn)
server/db.js      lược đồ SQLite (node:sqlite)
server/seed.js    các mẫu hợp đồng hệ thống
server/ai.js      gọi Claude (soạn một lần, trò chuyện streaming), system prompt
server/gdrive.js  đồng bộ Google Drive (OAuth, thư mục gốc dùng chung, tải PDF, chống trùng tên)
server/taxonomy.js hợp đồng / hoá đơn → tên file, thư mục theo docvault-core (tag mặc định theo loại hợp đồng)
server/pdf.js     xuất hợp đồng điện tử ra PDF bằng Chromium không giao diện (Puppeteer)
server/secret.js  mã hoá API key của người dùng (AES-256-GCM)
public/           giao diện (HTML/CSS/JS thuần, không cần build); /js/docvault-core.js do máy chủ phục vụ từ packages/docvault-core
public/js/views-upload.js  trang "Lưu tài liệu" (luồng giống app Doc Vault)
test/smoke.js     kiểm thử toàn luồng (AI chạy qua máy chủ Claude giả lập test/mock-claude.js)
test/gdrive.js    kiểm thử quy tắc tên file / thư mục / trùng tên và đồng bộ Google Drive (máy chủ Google giả lập test/mock-google.js)
```

## Trợ lý AI

- Mỗi tài khoản nhập API key Claude của mình ở **Thiết lập** (tạo key tại platform.claude.com). Key được kiểm tra với Anthropic, lưu mã hoá và không gửi lại trình duyệt. Chi phí tính vào tài khoản Claude của key đó.
- Mô hình: `claude-opus-5-5` (đổi ở hằng `MODEL` trong `server/ai.js`).
- Lịch sử trò chuyện lưu trong CSDL; mất `data/secret.key` (hoặc đổi `SECRET_KEY`) thì phải nhập lại API key.

## Google Client ID (đăng nhập Google)

Web **không có trang nhập Client ID**: mã được ghi sẵn trong code, người dùng chỉ bấm **Đăng nhập với Google**.

| Nơi dùng | Ghi ở đâu | Loại OAuth client |
|---|---|---|
| Web (bản lite) | `public/js/config.js` → `googleClientId` | **Web application** |
| App Doc Vault (Android/iOS) | `mobile/src/hooks/useGoogleAuth.ts` (hoặc biến `VITE_GOOGLE_CLIENT_ID` khi build) + URL scheme trong `mobile/android/app/src/main/AndroidManifest.xml` và `mobile/ios/App/App/Info.plist` | Android / iOS |
| Web bản đầy đủ (có máy chủ) | `.env` → `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Web application |

Web **không dùng lại được** Client ID của app điện thoại: Google chặn client loại Android/iOS trên trình duyệt
(lỗi *"Storagerelay URI is not allowed for 'NATIVE_ANDROID' client type"*). Phải tạo thêm một client loại Web, nhưng
**trong cùng Google Cloud project** với app (project của client `6665982716-…`), nếu không web và app sẽ không thấy
file của nhau (quyền `drive.file`).

Tạo / thay Client ID cho web:

1. Mở [Google Cloud → Clients](https://console.cloud.google.com/auth/clients), chọn **đúng project** chứa client của app Doc Vault.
2. Bật [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) nếu chưa bật.
3. **Create client** → **Web application**. **Authorized JavaScript origins** thêm mọi địa chỉ chạy web, ví dụ
   `https://virtual-employee-platform.vercel.app`, `https://psihub.me`, `http://localhost:5173`. Không cần redirect URI
   hay Client Secret.
4. [OAuth consent screen](https://console.cloud.google.com/auth/audience) đang ở **Testing** thì thêm Gmail người dùng vào
   **Test users**, hoặc **Publish app**. Scope chỉ cần `.../auth/drive.file`.
5. Chép Client ID (dạng `xxxx.apps.googleusercontent.com`) vào `googleClientId` trong `public/js/config.js`, commit
   và deploy lại. Client mới tạo có thể cần vài phút mới đăng nhập được.

Thay Client ID của app điện thoại: sửa **cả 3 chỗ** ở dòng thứ hai của bảng trên cho khớp nhau (URL scheme là
`com.googleusercontent.apps.<phần trước .apps.googleusercontent.com>`), rồi build lại app.

## Google Drive

- **Cách đơn giản cho khách hàng:** quản trị viên tạo ứng dụng Google một lần, ghi `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` vào `.env`. Khi đó khách hàng chỉ thấy nút **Đăng nhập với Google**, chọn Gmail, bấm Cho phép là xong. Không có `.env` thì mỗi tài khoản phải tự nhập Client ID / Secret.
- Cần một OAuth client loại **Web application** trong Google Cloud (xem mục **Google Client ID** ở trên), bật **Google Drive API**, và khai báo redirect URI `<địa chỉ website>/api/gdrive/callback`. Nên chuyển ứng dụng sang **In production**: ở chế độ Testing, Google tự ngắt kết nối sau 7 ngày.
- Quyền xin là `drive.file`: phần mềm chỉ thấy, sửa được tệp và thư mục do chính nó (và các OAuth client **cùng Google Cloud project**, như app Doc Vault) tạo. Mobile và web phải chung một project (xem [DEPLOY.md](DEPLOY.md)).
- Cấu trúc chung với app Doc Vault:
  ```
  PSI_DOCS/                      (appProperties.docvaultRoot=1 — đổi tên, di chuyển vẫn tìm thấy)
  ├── Hop_dong_va_hoa_don/2026/Q4/20261124_buffet_sen-an_uong-hop_dong.pdf
  ├── Chung_chi/  Giay_to_tuy_than/  Khac/        (phẳng)
  └── _docvault_config.json      (tag tự thêm, dùng chung mobile ↔ web)
  ```
  Quý tính theo ngày trong tên file. Thiếu type → `khac`, thiếu tên → `xxx`. Trùng tên thì `_2`, `_3`. Mọi metadata ghi cả vào `appProperties` để app điện thoại tìm kiếm chỉ bằng Drive API.
- Hợp đồng điện tử chỉ lên Drive khi **ký đủ 2 bên** (ngày trong tên file = ngày ký xong); bản scan và hoá đơn lên ngay. Type tag mặc định theo loại hợp đồng (Lao động → `lao_dong`, Cho thuê xe / Thuê tài sản → `thue_tai_san`); hoá đơn gắn hợp đồng lấy tên + tag của hợp đồng.
- Đồng bộ **một chiều** (phần mềm → Drive). Phần mềm không xoá thư mục trên Drive; tài liệu bị xoá trong phần mềm thì tệp vào Thùng rác. Đổi tên gợi nhớ / tag / ngày thì tệp được đổi tên, chuyển thư mục (giữ nguyên ID).
- Nâng cấp từ bản cũ: bản Google Docs của hợp đồng điện tử được thay bằng PDF (bản cũ vào Thùng rác); hợp đồng chưa ký đủ không còn nằm trên Drive. Thư mục gốc cũ được gắn `docvaultRoot=1` và dùng tiếp.
- Nút **Đồng bộ ngay** kiểm tra lại từng tệp và tải lại tệp đã bị xoá trên Drive; đồng bộ tự động chỉ xử lý tài liệu có thay đổi.

## Lưu ý trước khi dùng thật

- **Giá trị pháp lý của chữ ký:** chữ ký/con dấu ở đây là hình ảnh kèm nhật ký ký (thời điểm, IP, mã băm SHA-256 của nội dung; nội dung bị khoá sau khi ký). Đây không phải chữ ký số có chứng thư theo Luật Giao dịch điện tử 2023. Với hợp đồng giá trị lớn hoặc giao dịch bắt buộc chữ ký số, cần ký thêm bằng chữ ký số hoặc tích hợp nhà cung cấp ký số.
- **Mẫu hợp đồng** là mẫu tham khảo, cần pháp chế/luật sư soát lại trước khi dùng.
- **Triển khai ra internet:** đặt sau HTTPS (reverse proxy) và bật `TRUST_PROXY=1`. Mỗi tài khoản hiện là một công ty; chưa có phân quyền nhiều người dùng trong cùng công ty và chưa gửi email tự động (phần mềm tạo liên kết và soạn sẵn email để bạn gửi).
