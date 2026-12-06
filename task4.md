# Task 4 — Platform gọn lại: 3 mục (Hợp đồng online · Kế toán · Sales & Marketing), tiếng Việt mặc định

Phụ thuộc vào [task3.md](task3.md) (trang Kế toán `#/acc` trong Hợp Đồng Online, có chế độ offline / dùng thử).

## 0. Mục tiêu

Trang platform (`localhost:5173`, `src/`) hiện là bản demo tiếng Anh: 9 phòng ban, 7 nhóm menu, phần lớn
chưa có chức năng. Người dùng thật mới chỉ cần 3 việc. Task này:

1. **Đưa Kế toán vào "Finance & Accounting"**: phòng ban Tài chính – Kế toán của platform chính là trang Kế toán
   (task 3), mở ngay trong platform, không phải tìm trong menu của Hợp Đồng Online.
2. **Tiếng Việt mặc định** cho toàn bộ chữ trên platform.
3. **Chỉ còn 3 mục**, cả ở menu trái lẫn sơ đồ 3D bên phải:
   - **Hợp đồng online**
   - **Kế toán**
   - **Sales & Marketing**
4. **Kế toán chỉ mở từ platform (Nhân viên ảo)**, không còn là một mục trong menu Hợp Đồng Online.
5. **Thêm hoá đơn đầu vào / đầu ra bằng ảnh hoặc PDF** (giống "Lưu tài liệu"), sau đó chỉ nhập số tiền để hạch
   toán — không bắt buộc file XML (mục 3.7).

Nguyên tắc:
- **Ẩn tạm, không xoá.** Các phòng ban / menu khác giữ trong code, tắt bằng một danh sách cấu hình, bật lại không
  phải viết lại.
- **Một nguồn dữ liệu** cho menu trái, sơ đồ 3D, thanh tiêu đề và panel chi tiết, để 3 chỗ không lệch nhau.
- **Không đổi Kế toán / Hợp Đồng Online.** Chỉ thêm "chế độ nhúng" để hiển thị gọn trong platform.

---

## 1. Hiện trạng

| Phần | File | Ghi chú |
|---|---|---|
| Menu trái | `src/data/menu.ts`, `src/components/Sidebar.tsx` | 7 nhóm (Department, Employee Profile, Integration, Virtual Employees, Apps, Platform Settings, Monitoring); "Hợp Đồng Online" mở tab mới (`/online-contract/`) |
| Sơ đồ 3D | `src/components/scene/*`, `src/data/departments.ts` | Lớp trên (Analytics / Workflows / Integrations), lớp giữa PSI với 9 phòng ban + quan hệ, lớp dưới (Data / Models) |
| Panel phải | `src/components/DetailPanel.tsx` | Thông tin phòng ban (headcount, roles…); "Accounting Assistant" (AI, cần backend) |
| Trạng thái | `src/store/useAppStore.ts` | Chọn theo **nhãn tiếng Anh** (`["Department", "Sales"]`) — đổi nhãn là hỏng logic |
| Ngôn ngữ | `index.html` `lang="en"`, chữ viết cứng trong component | Không có thư viện i18n |
| Hợp Đồng Online | `hopdongonline/public` → chép vào `public/online-contract/` | Đã tiếng Việt. Menu riêng có cả Thu chi, Kế toán. CSP `frame-ancestors 'self'` → nhúng iframe được khi cùng domain |

---

## 2. Quyết định (đề xuất — cần xác nhận các mục ❓ ở mục 8)

| # | Vấn đề | Đề xuất |
|---|---|---|
| D1 | Bấm "Kế toán" / "Hợp đồng online" mở ở đâu? | **Mở trong platform** (iframe thay chỗ sơ đồ 3D), có nút "Mở tab mới". Nếu `VITE_HOPDONGONLINE_URL` trỏ sang domain khác (iframe bị CSP chặn) thì mở tab mới như hiện nay |
| D2 | Trang chủ platform | Sơ đồ 3D (như hiện nay). Bấm logo / tiêu đề "Virtual Employees" → về sơ đồ |
| D3 | Sales & Marketing chưa có app | Gộp 2 phòng ban Sales + Marketing thành 1 mục. Bấm vào: chọn node trên sơ đồ + panel phải mô tả và nhãn **"Sắp có"** |
| D4 | Sơ đồ 3D | Lớp giữa (PSI) chỉ còn **3 node** = 3 mục menu, xếp tam giác, có 3 quan hệ. Lớp trên / dưới giữ nguyên làm nền (❓ Q2) |
| D5 | Kế toán mở từ đâu | **Chỉ từ platform.** Bỏ mục "Kế toán" khỏi menu Hợp Đồng Online ở mọi chế độ (không chỉ khi nhúng). Platform nhúng `/online-contract/?embed=acc#/acc` (ẩn sidebar Hợp Đồng Online, chỉ còn Kế toán + menu con). Ai mở thẳng `/online-contract/#/acc` (không `embed`) → chuyển về platform `/#/ke-toan`. `?embed=contracts` dùng khi nhúng Hợp đồng online (Thu chi theo ❓ Q3) |
| D6 | Tiếng Việt | Không thêm thư viện i18n (chỉ 1 ngôn ngữ). Dịch chữ trong component sang tiếng Việt, `lang="vi"`. Logic chọn mục dùng **id**, không dùng nhãn, để sau này thêm tiếng Anh chỉ cần thêm bảng nhãn |
| D7 | Accounting Assistant (AI, cần backend) | Ẩn cùng các menu khác. Sau này đặt vào trang Kế toán |
| D9 | Nhập hoá đơn | **Ảnh / PDF trước, số tiền sau** (3.7). Nút chính "＋ Thêm hoá đơn (ảnh / PDF)". XML và "Dán bảng kê" vẫn giữ nhưng chuyển vào nút phụ "Cách khác ▾" (❓ Q6) |
| D8 | Địa chỉ trang | Hash trên platform: `#/` (sơ đồ), `#/hop-dong`, `#/ke-toan`, `#/sales-marketing` → tải lại trang vẫn đúng chỗ, gửi link được |

---

## 3. Thiết kế

### 3.1 Danh mục module — một nguồn cho mọi nơi

File mới `src/data/modules.ts`:

```ts
export type ModuleId = "contracts" | "accounting" | "sales-marketing";
export type AppModule = {
  id: ModuleId;
  label: string;            // "Hợp đồng online" | "Kế toán" | "Sales & Marketing"
  icon: string;             // lucide: FileSignature | Calculator | Megaphone
  route: string;            // "#/hop-dong" | "#/ke-toan" | "#/sales-marketing"
  app?: string;             // URL nhúng: `${HOPDONGONLINE_URL}?embed=contracts#/templates`, `…?embed=acc#/acc`
  status: "live" | "soon";
  description: string;      // tiếng Việt, hiện ở panel phải
  department?: DepartmentId;// node 3D tương ứng (accounting → "finance")
  position: [number, number, number]; // vị trí node trên lớp PSI
  relations: { to: ModuleId; verb: string }[];
};
export const MODULES: AppModule[] = [...];
```

- Quan hệ trên sơ đồ (đề xuất): Sales & Marketing —**"Chốt hợp đồng"**→ Hợp đồng online;
  Hợp đồng online —**"Xuất hoá đơn"**→ Kế toán; Sales & Marketing —**"Doanh thu"**→ Kế toán.
- `menu.ts`, `departments.ts` giữ nguyên dữ liệu cũ, thêm `export const VISIBLE: ModuleId[]` (hoặc cờ `hidden`).
  Sidebar và Scene chỉ đọc `MODULES`.

### 3.2 Menu trái (`Sidebar.tsx`)

- Đầu menu: "NỀN TẢNG / Nhân viên ảo" (bấm → `#/`).
- 3 mục phẳng (không nhóm con), icon + nhãn; mục đang mở có vạch xanh như hiện nay; mục "soon" có nhãn "Sắp có".
- Chân: "NGƯỜI VẬN HÀNH" thay cho "OPERATOR".
- BrandStrip dọc: "Nền tảng Nhân viên ảo → Vận hành bởi PSI".

### 3.3 Vùng chính (`App.tsx`)

- Store đổi sang `view: "map" | ModuleId` + `selectedModule: ModuleId | null` (bỏ `selectedMenuPath` theo nhãn).
  Đồng bộ với `location.hash` (D8).
- `view === "map"`: sơ đồ 3D + panel phải như nay.
- `view` là module có `app`: component mới `AppFrame` = iframe chiếm toàn vùng chính (ẩn panel phải),
  thanh trên có breadcrumb "Kế toán" + nút "↗ Mở tab mới". iframe giữ trạng thái khi chuyển qua lại (render sẵn,
  ẩn bằng CSS) để không tải lại sổ kế toán mỗi lần.
- Module "soon": giữ sơ đồ, chọn node, mở panel.

### 3.4 Sơ đồ 3D

- `PSILayer` vẽ `MODULES` (3 node) thay cho 9 phòng ban; vị trí tam giác cân giữa tấm PSI; node "Kế toán" dùng
  hình node Finance hiện có.
- Bấm node: module "live" → mở app (như bấm menu); "soon" → chọn + panel.
- `ConnectionStreams` / đường quan hệ lấy từ `relations` của 3 module.
- Chữ HUD: "GÓC NHÌN · ĐẲNG CỰ · 30°", "LUỒNG · 1.0×", "kéo để xoay · bấm một mục để xem",
  "ĐỒ THỊ · 3 NÚT · 3 CẠNH" (đếm từ dữ liệu, không viết cứng).
- Lớp trên / dưới: nhãn Việt hoá ("PHÂN TÍCH", "QUY TRÌNH", "TÍCH HỢP", "DỮ LIỆU", "MÔ HÌNH"), tắt bấm
  (trước đây "Integrations" mở menu Integration — menu này bị ẩn). Badge "SIMULATION / Option 01–03" bỏ.

### 3.5 Panel phải (`DetailPanel.tsx`)

Theo module đang chọn: nhãn, trạng thái (Đang chạy / Sắp có), mô tả, quan hệ (bấm sang module kia), nút
"Mở Kế toán" / "Mở Hợp đồng online". Bỏ headcount / roles / health score giả (dữ liệu demo tiếng Anh).

### 3.6 Chế độ nhúng của Hợp Đồng Online (`hopdongonline/public/js/app.js`, `lite.js`, `css`)

- Đọc `?embed=` một lần lúc khởi động, lưu `HDO.embed`.
- `embed=acc`: ẩn sidebar + brand của Hợp Đồng Online; route ngoài `#/acc…` (và `#/settings` để kết nối Drive)
  quay về `#/acc`. Menu con Kế toán (Tổng quan, Hoá đơn vào…) vẫn như cũ.
- Bỏ `['acc', '#/acc', 'Kế toán', …]` khỏi `NAV` / `LITE_NAV` (mọi chế độ). Route `#/acc…` khi không có
  `embed=acc` → `location.href = '/#/ke-toan'` (cùng domain) hoặc hiện link "Mở Kế toán trên platform" (khác domain).
- `embed=contracts`: như bản thường; bỏ thêm Thu chi nếu Q3 = chuyển sang Kế toán.
- Link chứng từ offline `#/local-file/…`, popup đăng nhập Google, chọn thư mục / OPFS: chạy được trong iframe
  cùng domain (cần kiểm thử thật, mục 7).
- Mở trực tiếp `/online-contract/` (không `embed`) vẫn như hiện nay.

### 3.7 Thêm hoá đơn bằng ảnh / PDF rồi nhập số tiền (`views-acc-invoices.js`)

Cách làm hiện nay: "Kéo thả XML" là nút chính; "Nhập tay" là form dài (ký hiệu, số, MST, dòng hàng…) có ô file
phụ. Người dùng thật chỉ có **ảnh chụp / bản scan / PDF** hoá đơn.

Luồng mới (một hoá đơn mỗi lần), modal 2 bước:

1. **Trang hoá đơn** — dùng lại đúng khối "Trang tài liệu" của Lưu tài liệu: kéo thả / bấm chọn nhiều ảnh
   (JPG, PNG, WebP), **dán ảnh bằng Ctrl+V**, hoặc 1 file PDF; xem trước, đổi thứ tự, xoá trang; ảnh tự ghép
   thành 1 PDF (`imagesToPdf`, nén như trang Nén PDF). Bên phải hiện ảnh trang 1 để vừa nhìn vừa nhập bước 2.
2. **Số tiền** — chỉ những ô cần để hạch toán, có sẵn giá trị mặc định:

| Ô | Bắt buộc | Mặc định |
|---|---|---|
| Ngày hoá đơn | ✔ | hôm nay |
| Tiền hàng (trước thuế) | ✔ | — |
| Thuế suất | ✔ | 10% (chọn 8%, 5%, 0%, KCT) → **tiền thuế, tổng tự tính**, sửa được (lệch làm tròn) |
| Phân loại | ✔ | Vào: Chi phí · Ra: Dịch vụ / Hàng hoá theo hoạt động công ty |
| Thanh toán | ✔ | Chưa trả (ghi công nợ) · Chuyển khoản · Tiền mặt (+ ngày) |
| Tên người bán / mua, MST | | trống — gợi ý từ các hoá đơn trước |
| Ký hiệu, số hoá đơn | | trống |
| Loại chi phí (vào) | | "Khác" |

- Nút **"Ghi sổ"**: lưu PDF vào `Ke_toan/<năm>/Q<quý>/Hoa_don_vao|ra/` (Drive hoặc thư mục máy / dùng thử, theo
  nơi lưu đang dùng), ghi dòng hoá đơn + thanh toán, link PDF bấm xem được (cột "Chứng từ").
- Nút **"Lưu ảnh, nhập số tiền sau"**: ghi hoá đơn trạng thái `pending` ("chờ xử lý", đã có sẵn) — không vào
  bút toán cho tới khi nhập số tiền; lọc "Chờ kế toán xử lý" có sẵn.
- **Chống trùng** khi thiếu ký hiệu / số: hiện tại khoá trùng là ký hiệu + số + MST. Thêm cảnh báo (không chặn)
  khi đã có hoá đơn cùng ngày + cùng tổng + cùng bên bán/mua.
- Engine (`docvault-core/accounting`): cho phép hoá đơn không có ký hiệu / số / MST và không có dòng hàng (1 dòng
  tổng); kiểm tra lại `invoiceKey`, `invoiceWarnings`, tờ khai GTGT với hoá đơn thiếu MST (ghi chú cảnh báo, không lỗi).
- **Tái sử dụng**: tách khối "Trang tài liệu" khỏi `viewUpload` (`views-upload.js`, đang là 1 hàm ~300 dòng)
  thành `docPagesPicker(container, { onChange })` trả về `{ toPdf(): Promise<Blob>, count }`; Lưu tài liệu và
  Kế toán cùng dùng.
- Sau này (ngoài task): Nhân viên ảo "Accounting Assistant" đọc ảnh để **tự điền** số tiền — bước 2 chỉ còn kiểm tra.

### 3.8 Tiếng Việt

- `index.html`: `lang="vi"`, `<title>` tiếng Việt.
- Dịch mọi chữ hiển thị trong `src/components/**` (TopBar: ô tìm kiếm "Tìm trong PSI…", "PSI · TRỰC TIẾP"…).
- Thanh trên (breadcrumb) lấy nhãn từ `MODULES`.

---

## 4. File thay đổi

| File | Việc |
|---|---|
| `src/data/modules.ts` (mới) | Danh mục 3 module (3.1) |
| `src/store/useAppStore.ts` | `view`, `selectedModule`, đồng bộ hash |
| `src/App.tsx`, `src/components/AppFrame.tsx` (mới) | Chuyển sơ đồ ↔ iframe |
| `src/components/Sidebar.tsx`, `BrandStrip.tsx`, `TopBar.tsx`, `DetailPanel.tsx` | 3 mục, tiếng Việt |
| `src/components/scene/PSILayer.tsx`, `TopLayer.tsx`, `BottomLayer.tsx`, `DepartmentNode.tsx`, `Scene.tsx` | 3 node, nhãn Việt, tắt bấm lớp trên |
| `src/data/menu.ts`, `departments.ts` | Giữ, đánh dấu ẩn |
| `index.html` | `lang="vi"`, title |
| `hopdongonline/public/js/app.js`, `lite.js`, `css/*.css` | `?embed=acc|contracts`, bỏ Kế toán khỏi menu, chuyển hướng `#/acc` |
| `hopdongonline/public/js/views-upload.js` | Tách `docPagesPicker` (dùng chung) |
| `hopdongonline/public/js/views-acc-invoices.js` | Modal "Thêm hoá đơn (ảnh / PDF)" 2 bước, "Cách khác ▾" cho XML / bảng kê |
| `packages/docvault-core/src/accounting/*` | Hoá đơn không ký hiệu / số / MST, cảnh báo trùng theo ngày + tổng |

---

## 5. Các bước

| # | Việc | Kết quả kiểm tra được |
|---|---|---|
| P1 | `modules.ts` + store theo id + hash | Đổi hash bằng tay → đúng mục được chọn |
| P2 | Sidebar 3 mục + BrandStrip + TopBar tiếng Việt | Menu trái đúng 3 mục, không còn chữ tiếng Anh |
| P3 | `AppFrame` + nút mở tab mới + giữ iframe khi chuyển | Bấm Kế toán → sổ kế toán hiện trong platform; quay lại sơ đồ rồi vào lại không tải lại |
| P4 | Chế độ nhúng Hợp Đồng Online (3.6) | `?embed=acc` chỉ còn Kế toán; `?embed=contracts` không còn mục Kế toán |
| P5 | Sơ đồ 3D 3 node + quan hệ + HUD | Đúng 3 node, bấm node mở đúng app / panel |
| P6 | Panel phải theo module | "Sales & Marketing" hiện "Sắp có" |
| P7 | Bỏ Kế toán khỏi menu Hợp Đồng Online, chuyển hướng `#/acc` không `embed` | `/online-contract/` không còn mục Kế toán; `/online-contract/#/acc` → platform `#/ke-toan` |
| P8 | Tách `docPagesPicker` khỏi Lưu tài liệu | Lưu tài liệu chạy như cũ (E2E `gdrive.js` / smoke đạt) |
| P9 | Engine: hoá đơn thiếu ký hiệu / số / MST, cảnh báo trùng | Test `docvault-core` mới đạt, test cũ không đổi |
| P10 | Modal "Thêm hoá đơn (ảnh / PDF)" + "Lưu ảnh, nhập sau" + "Cách khác ▾" | Thêm 1 hoá đơn từ 2 ảnh → 1 PDF trong `Hoa_don_vao`, đúng bút toán; hoá đơn chờ → xử lý → vào sổ |
| P11 | Kiểm thử (mục 6), chạy thật trên Chrome | Mọi kiểm thử đạt |

Ước lượng: platform ~400 dòng sửa / thêm (phần lớn là thay chữ), Hợp Đồng Online ~60 dòng cho nhúng / chuyển
hướng, ~350 dòng cho nhập hoá đơn bằng ảnh (phần lớn là tách & dùng lại khối Lưu tài liệu), engine ~50 dòng.

---

## 6. Kiểm thử

- `npm run build` (tsc + vite) không lỗi.
- E2E mới `scripts/` hoặc `test/platform.mjs` (puppeteer, chạy `vite preview`):
  menu đúng 3 mục và nhãn tiếng Việt; bấm Kế toán → iframe `…?embed=acc#/acc` hiện "Dùng thử" + "Công ty mẫu";
  hash `#/ke-toan` tải lại vẫn mở Kế toán; bấm node "Sales & Marketing" → panel "Sắp có"; không lỗi JS.
- E2E Hợp Đồng Online hiện có (`npm test -w hopdongonline`) vẫn đạt; thêm 1 ca cho `?embed=acc` và
  `?embed=contracts`; menu Hợp Đồng Online không còn "Kế toán".
- E2E Kế toán (`accounting.mjs`, `accounting-offline.mjs`): đổi luồng nhập hoá đơn chính sang ảnh / PDF —
  2 ảnh PNG → 1 PDF trong `Ke_toan/2026/Q1/Hoa_don_vao`, nhập tiền hàng 1.000.000 thuế 10% → tổng 1.100.000,
  bút toán Nợ 642 / 1331 – Có 331; "Lưu ảnh, nhập sau" → dòng "chờ xử lý" → Xử lý → vào sổ. Giữ 1 ca XML qua
  "Cách khác".
- Thử tay trên Chrome thật: trong iframe — chọn thư mục Desktop, đăng nhập Google, mở link chứng từ.

---

## 7. Rủi ro / lưu ý

- **API trình duyệt trong iframe**: File System Access (chọn thư mục), OPFS và popup Google Identity chạy được
  trong iframe **cùng origin**; khác origin thì bị chặn → D1 có đường lui mở tab mới. Cần xác nhận trên Chrome
  thật ở P7.
- **Dữ liệu dùng thử dùng chung**: OPFS / localStorage theo origin, nên mở Kế toán trong platform hay ở
  `/online-contract/` trực tiếp đều thấy cùng một sổ. Đây là điều mong muốn.
- **Trùng thanh tiêu đề**: trang Kế toán có tiêu đề + menu con riêng; platform chỉ thêm 1 thanh mỏng
  (breadcrumb + "Mở tab mới") để không chiếm chỗ.
- Bản mobile (`mobile/`) và backend (Accounting Assistant) không đụng tới.

---

## 8. Câu hỏi cần xác nhận

| # | Câu hỏi | Mặc định nếu không trả lời |
|---|---|---|
| Q1 | Kế toán / Hợp đồng online mở **trong platform (iframe)** hay **tab mới** như hiện nay? | Trong platform (D1) |
| Q2 | Sơ đồ 3D: chỉ giảm lớp giữa còn 3 node, hay bỏ luôn lớp trên (Phân tích / Quy trình / Tích hợp) và lớp dưới (Dữ liệu / Mô hình)? | Giữ 2 lớp làm nền, chỉ Việt hoá |
| Q3 | "Thu chi" (sổ thu chi, task 2) thuộc **Kế toán** hay **Hợp đồng online**? | Chuyển vào Kế toán (Kế toán đã đọc sổ thu chi) — hiện như một tab trong `?embed=acc` |
| Q4 | Sales & Marketing: chỉ hiện "Sắp có", hay cần trang placeholder (mô tả tính năng dự kiến)? | Panel "Sắp có" + mô tả ngắn |
| Q5 | Có cần giữ công tắc tiếng Anh không? | Không (chỉ tiếng Việt), nhưng logic theo id để thêm sau dễ |
| Q6 | Nhập XML hoá đơn điện tử và "Dán bảng kê": **giữ làm cách phụ** hay **bỏ hẳn**? (XML chính xác hơn: tự có ký hiệu, số, MST, dòng hàng) | Giữ, chuyển vào "Cách khác ▾" |
| Q7 | Một lần thêm **một hoá đơn** (nhiều ảnh = nhiều trang của 1 hoá đơn), hay cần thêm **nhiều hoá đơn một lúc** (mỗi ảnh / PDF là 1 hoá đơn)? | Một hoá đơn mỗi lần; làm hàng loạt sau nếu cần |
| Q8 | Hoá đơn có nhiều thuế suất (vd. 8% và 10% trên cùng hoá đơn): nhập 1 dòng tổng hay cho thêm dòng? | 1 dòng mặc định + nút "＋ Thêm thuế suất" |
