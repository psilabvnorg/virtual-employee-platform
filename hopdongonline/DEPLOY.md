# Triển khai Hợp Đồng Online

## Hiện tại: bản "lite" — web tĩnh, không máy chủ, không database, không Docker

`public/` chạy được một mình trên host tĩnh bất kỳ. Khi không có máy chủ (`/api` không trả lời), giao diện tự chuyển
sang bản lite (`public/js/lite.js`):

| Dùng được | Hiện "Sắp có" (cần database) |
|---|---|
| Mẫu hợp đồng hệ thống → soạn, điền bên A/B → xem trước | Đăng nhập tài khoản, mẫu của tôi |
| In, **Tải PDF**, **Lưu PDF lên Google Drive** (PDF dựng trên trình duyệt) | Kho hợp đồng, phụ lục, tự đồng bộ |
| **Lưu tài liệu**: ảnh / PDF → Drive, tag dùng chung với app Doc Vault | Gửi đối tác ký, Hợp đồng đến, chữ ký & con dấu |
| Hồ sơ công ty (tự điền bên A) — lưu trên trình duyệt | Hoá đơn, Trợ lý AI, OCR |

Deploy lên Vercel (project riêng, không đụng platform 3D):

1. Vercel → **Add New → Project** → chọn repo này → **Root Directory**: `hopdongonline`. `hopdongonline/vercel.json` đã
   đặt sẵn: không cài, không build, xuất `public/`, header CSP cho phép Google Sign-In và Drive API.
2. URL dạng `https://hopdongonline.vercel.app` (hoặc tên Vercel gán). Đặt URL đó vào `VITE_HOPDONGONLINE_URL` của project
   platform rồi redeploy platform (menu **Apps → Hợp Đồng Online**).
3. Google Cloud (project dùng chung với app Doc Vault): client **Web application**, **Authorized JavaScript origins** thêm
   `https://hopdongonline.vercel.app` (và `http://localhost:<port>` khi thử). Bản lite dùng Google Identity Services
   (token ngắn hạn trên trình duyệt) nên **không cần** redirect URI hay Client Secret.
4. Ghi Client ID vào `hopdongonline/public/js/config.js` (`googleClientId`), commit, Vercel tự deploy lại.

Sau khi sửa mẫu (`server/seed.js`) hoặc `packages/docvault-core`: `npm run build:static -w hopdongonline` để cập nhật
`public/data/templates.json`, `public/js/docvault-core.js`, `public/js/vendor/html2canvas.min.js` (các tệp này được commit).

Chạy thử trên máy: `npx serve hopdongonline/public` (hoặc bất kỳ máy chủ tĩnh nào), mở trang và xem nhãn **Bản dùng thử**.

---

## Sau này: bản đầy đủ (Express + SQLite) — các phần dưới đây là placeholder, CHƯA dùng

`Dockerfile`, `render.yaml` và hướng dẫn bên dưới giữ sẵn cho lúc bật lại máy chủ có database. Cùng mã giao diện:
có máy chủ thì tự chạy bản đầy đủ.

Hợp Đồng Online là web phụ của platform. Platform 3D chạy trên Vercel tại
`https://virtual-employee-platform.vercel.app/`; Hợp Đồng Online chạy **trên một host riêng** và platform chỉ đặt link sang
(menu **Apps → Hợp Đồng Online**, biến `VITE_HOPDONGONLINE_URL` của platform).

## Vì sao không deploy chung trên Vercel

- Vercel là serverless: tệp SQLite (`data/app.db`) và tệp PDF tải lên (`data/uploads/`) mất sau mỗi lần deploy hoặc cold start.
- Không tạo được subdomain kiểu `hopdongonline.virtual-employee-platform.vercel.app` nếu không có domain riêng.
- **Không** dùng rewrite `/hopdongonline/*` trên Vercel: app dùng đường dẫn tuyệt đối `/api`, `/js`, `/css`, sẽ đụng route của platform.

## Cách 1 — Render (khuyến nghị, có sẵn `render.yaml` ở gốc repo)

1. Render → **New → Blueprint** → chọn repo này. Render đọc `render.yaml`: build `hopdongonline/Dockerfile`
   (context là gốc repo), gắn ổ đĩa 1 GB vào `/data`, kiểm tra sống ở `/healthz`.
2. Điền biến môi trường còn trống: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (xem mục Google Cloud), `ANTHROPIC_API_KEY` (tuỳ chọn).
   `SECRET_KEY` được Render tự sinh — **đừng đổi** sau khi đã có dữ liệu (mất khoá thì phải nhập lại API key / kết nối lại Drive).
3. URL sẽ là `https://hopdongonline.onrender.com` (hoặc tên khác nếu đã có người dùng). Đặt đúng URL đó vào
   `VITE_HOPDONGONLINE_URL` của project Vercel rồi redeploy platform.

Ổ đĩa bền vững chỉ có ở gói trả phí (Starter trở lên). Gói Free xoá dữ liệu mỗi lần deploy — chỉ dùng để thử.

## Cách 2 — Railway / Fly.io / VPS

Dùng cùng Dockerfile, build từ **gốc repo**:

```bash
docker build -f hopdongonline/Dockerfile -t hopdongonline .
docker run -d --name hopdongonline -p 3000:3000 \
  -v hopdongonline-data:/data \
  -e TRUST_PROXY=1 -e SECRET_KEY=... -e GOOGLE_CLIENT_ID=... -e GOOGLE_CLIENT_SECRET=... \
  hopdongonline
```

- **Railway**: New Service → GitHub repo, *Root Directory* để trống, *Dockerfile Path* `hopdongonline/Dockerfile`, thêm Volume gắn vào `/data`.
- **Fly.io**: `fly launch --dockerfile hopdongonline/Dockerfile --no-deploy`, `fly volumes create data --size 1`, thêm `[mounts] source="data" destination="/data"` vào `fly.toml`, `fly deploy`.
- **VPS**: chạy container như trên sau reverse proxy HTTPS (Caddy / nginx), giữ `TRUST_PROXY=1`.

Sao lưu: chép toàn bộ thư mục `/data` (gồm `app.db`, `app.db-wal`, `uploads/`, `secret.key` nếu không đặt `SECRET_KEY`).

## Google Cloud — MỘT project dùng chung cho mobile và web

Với scope `drive.file`, Google chỉ cho mỗi app thấy file do **các OAuth client của cùng một Google Cloud project** tạo ra.
App Doc Vault (iOS/Android) và Hợp Đồng Online phải nằm chung project thì mới thấy file, thư mục gốc `PSI_DOCS`
và tag (`_docvault_config.json`) của nhau.

Trong project chung:

1. Bật **Google Drive API**.
2. **OAuth consent screen**: scope chỉ gồm `openid`, `email`, `profile`, `.../auth/drive.file` (không xin `.../auth/drive` —
   đó là scope restricted, phải thẩm định CASA hằng năm). Chuyển sang **In production** (ở chế độ Testing Google tự ngắt sau 7 ngày).
3. **Client "Web application"** cho Hợp Đồng Online:
   - Authorized redirect URIs:
     - `https://<host hopdongonline>/api/gdrive/callback` (đúng đường dẫn trong `server/api.js`, ví dụ `https://hopdongonline.onrender.com/api/gdrive/callback`)
     - `http://localhost:3000/api/gdrive/callback` cho máy dev
   - Authorized JavaScript origins:
     - `https://<host hopdongonline>` — trang **Lưu tài liệu** gọi Drive API thẳng từ trình duyệt bằng token máy chủ cấp
     - `https://virtual-employee-platform.vercel.app` (nếu sau này platform gọi Drive)
     - `http://localhost:3000`
   - Ghi Client ID / Secret vào `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
4. **Client iOS** (bundle `com.psilab.docvault`) và **Client Android** (package `com.psilab.docvault` + SHA-256 keystore release
   và Play App Signing) cho app Doc Vault — xem `mobile/ios/APP_STORE_CHECKLIST.md`, `mobile/android/CH_PLAY_CHECKLIST.md`.

## Khi có domain riêng

Trỏ `hopdongonline.<domain>` (CNAME) vào host đang chạy, thêm custom domain trên Render/Railway/Fly, rồi:
- thêm `https://hopdongonline.<domain>/api/gdrive/callback` vào redirect URIs và `https://hopdongonline.<domain>` vào JavaScript origins;
- đổi `VITE_HOPDONGONLINE_URL` trên Vercel.

Không phải sửa code.

## Về Supabase (mục "còn cần chốt" trong task1)

Bản này **vẫn dùng SQLite trên ổ đĩa** đúng như phần W1 đã quyết định (server, kiểm thử giữ nguyên). Chuyển sang Supabase
(Postgres + Storage cho tệp PDF) là một việc riêng: lớp CSDL hiện là `node:sqlite` đồng bộ (`get/all/run/transaction` trong
`server/db.js`, dùng ở mọi route), cần viết lại sang truy vấn bất đồng bộ và chuyển `data/uploads/` sang Supabase Storage.
Khi đã chuyển, Hợp Đồng Online không còn cần ổ đĩa và có thể chạy trên host không trạng thái.

## Đọc hoá đơn bằng AI (`api/extract`)

Hàm nằm ở project Vercel của **platform** (thư mục `api/` ở gốc repo), dùng chung cho web và app.
Vercel → project → Settings → Environment Variables, rồi redeploy:

| Biến | Giá trị |
|---|---|
| `ANTHROPIC_API_KEY` | API key Claude (không commit, không gửi qua chat) |
| `OCR_ALLOWED_EMAILS` | Gmail được dùng, cách nhau bằng dấu phẩy; `@tenmien.vn` = cả tên miền |
| `OCR_CLIENT_IDS` | tuỳ chọn — chỉ khi dùng OAuth client ID khác mặc định |

Thiếu một trong hai biến đầu thì hàm trả 503 và form nhập tay như cũ.
Sửa `packages/docvault-core/src/extract.ts` xong chạy `npm run build:core` để sinh lại `api/_extract-core.js` và commit.
