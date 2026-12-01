# Task 2 — Tính năng Track thu chi (mobile app + web)

Phụ thuộc vào [task1.md](task1.md): package `docvault-core`, scope `drive.file`, luồng chụp nhiều trang → PDF, file cấu hình `_docvault_config.json` trên Drive.

## 0. Mục tiêu

Người dùng tạo một hoặc nhiều **tài khoản (TK)** cần theo dõi, ví dụ “Tiền mặt”, “VCB công ty”, “Quỹ xăng xe”. Mỗi TK có số dư đầu kỳ. Mỗi khoản thu/chi được ghi vào một file **Google Sheets** trong Drive của người dùng, kèm ảnh hoá đơn dạng PDF lưu trên Drive. App và web hiện số dư cuối kỳ của từng TK.

Không cần backend hay database riêng. Google Sheets là nơi lưu dữ liệu chính, giống cách Drive là nơi lưu tài liệu ở task 1.

---

## 1. User flow

### 1.1 Lần đầu vào “Thu chi”
```
Tab "Thu chi"
  → B1. Chọn folder chứa file spreadsheet
        (mặc định: <Root Doc Vault>/So_thu_chi/, hoặc chọn folder khác, xem mục 5.1)
        → hệ thống tạo file "So_thu_chi" (Google Sheets) trong folder đó,
          hoặc nhận lại file đã có nếu folder đã chứa sổ do app tạo
  → B2. Nhập tên TK cần theo dõi
  → B3. Nhập số dư đầu kỳ (+ ngày bắt đầu, mặc định hôm nay)
  → Vào trang TK vừa tạo
```

### 1.2 Các lần sau
```
Tab "Thu chi" → danh sách TK (mỗi thẻ hiện tên + số dư cuối kỳ)  [＋ Thêm TK]
  → Chọn TK → Trang TK:
       Số dư đầu kỳ | Tổng thu | Tổng chi | **Số dư cuối kỳ**
       Danh sách giao dịch gần nhất
       [ ＋ Khoản thu ]   [ − Khoản chi ]
```
- Nút **＋ Thêm TK** đi lại B2 → B3. Không phải chọn folder lại.
- App nhớ TK dùng gần nhất và mở thẳng TK đó, có nút đổi TK ở header.

### 1.3 Thêm khoản thu/chi
```
[＋ Khoản thu] hoặc [− Khoản chi]
  → Số tiền   (bàn phím số, tự thêm dấu phân cách hàng nghìn, đơn vị VND)
  → Lý do     (text, gợi ý từ các lý do đã nhập)
  → Ngày      (mặc định hôm nay, sửa được)
  → Loại      (tuỳ chọn, dùng chung type tag của task 1: ăn uống, xăng, thuê tài sản, lao động…)
  → Ảnh hoá đơn: [Chụp] / [Chọn ảnh] / [Chọn PDF]
        → dùng lại luồng chụp nhiều trang của task 1 → ghép PDF
  → [Lưu]
        → tải PDF lên Drive (mục 3)
        → thêm 1 dòng vào Sheets (mục 2)
        → cập nhật số dư cuối kỳ trên màn hình
```

---

## 2. Cấu trúc file Google Sheets

Một file `So_thu_chi` cho mỗi người dùng. `spreadsheetId` được lưu trong `_docvault_config.json` để app và web cùng mở đúng một file.

### Tab `_Tai_khoan` (danh sách TK)
| A: ID TK | B: Tên TK | C: Số dư đầu kỳ | D: Ngày bắt đầu | E: Tổng thu | F: Tổng chi | G: Số dư cuối kỳ | H: sheetId |
|---|---|---|---|---|---|---|---|
| tk_01 | Tiền mặt | 5.000.000 | 2026-12-01 | `=SUMIFS(...)` | `=SUMIFS(...)` | `=C+E-F` | 123456 |

- E, F, G là **công thức** tính trên tab giao dịch của TK đó. Người dùng có sửa tay trong Sheets thì số dư vẫn đúng.
- Cột H lưu `sheetId` để đổi tên tab không làm mất liên kết.

### Mỗi TK một tab (tên tab = tên TK)
| Ngày | Loại | Số tiền | Lý do | Phân loại | Hoá đơn | Số dư sau GD | ID | Thời điểm ghi | Nguồn |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-01 | Chi | 350.000 | Ăn trưa khách | an_uong | `=HYPERLINK(url;"20261201_an_trua_khach-an_uong-hoa_don")` | `=...` | uuid | 2026-12-01 12:03 | mobile |

- Ghi bằng `spreadsheets.values.append` với `USER_ENTERED`, nên không đè lên dòng của thiết bị khác ghi cùng lúc.
- Cột **ID** (uuid sinh trên máy) chống ghi trùng khi hàng đợi offline gửi lại.
- Cột “Số dư sau GD” là công thức, chỉ để người xem file Sheets tiện theo dõi.

### Số dư cuối kỳ trên app/web
Đọc trực tiếp ô `_Tai_khoan!G` của TK. Google Sheets là nguồn đúng duy nhất. Khi offline thì hiện số cũ đã lưu cộng thêm các giao dịch đang chờ gửi, kèm nhãn “chưa đồng bộ”.

---

## 3. Ảnh hoá đơn trên Drive

- Dùng lại pipeline của task 1: chụp nhiều trang → PDF → đặt tên → tải lên.
- Thư mục: `Hop_dong_va_hoa_don/<năm>/<quý>/`, giống hoá đơn ở task 1, để mọi hoá đơn nằm một chỗ.
- Tên file theo quy tắc task 1: `yyyymmdd_<lý do>-<phân loại>-hoa_don.pdf`, ví dụ `20261201_an_trua_khach-an_uong-hoa_don.pdf`.
- Ghi thêm `appProperties` `{ thuchi_tk, thuchi_id }` vào file, để từ file hoá đơn tìm ngược lại được giao dịch.
- Nếu không có ảnh hoá đơn thì cột Hoá đơn để trống (xem câu hỏi 5.3).

---

## 4. Code

### 4.1 `packages/docvault-core` (thêm mới)
- `ledger/schema.ts`: tên tab, cột, công thức, kiểu `Account` và `Transaction`
- `ledger/sheets.ts`: tạo sổ, thêm TK (tạo tab + dòng ở `_Tai_khoan`), thêm giao dịch, đọc danh sách TK và số dư, đọc N giao dịch gần nhất
- `ledger/money.ts`: định dạng và parse VND (`1.250.000`), chỉ cho số nguyên dương
- Sheets API chấp nhận scope `drive.file` với file do app tạo, nên **không phải xin thêm scope**.

### 4.2 Mobile (`mobile/`)
- Thêm tab **Thu chi** vào thanh tab dưới (Chụp · Tìm · Thu chi · Cài đặt).
- Các trang mới:
  - `LedgerSetup` (chọn folder)
  - `AccountList`
  - `AccountNew`
  - `AccountDetail`
  - `TransactionNew`
- Mọi trang dùng `<AppHeader>` của task 1 (nút back 48×48, có safe-area).
- Hàng đợi offline: thêm store `pending-transactions` trong IndexedDB (giao dịch + PDF blob). Khi có mạng thì tải PDF lên trước, rồi mới append dòng vào Sheets.

### 4.3 Web (`hopdongonline/`)
- Web giữ token Google ở server, nên thêm `server/ledger.js` gọi Sheets API bằng token đó. `docvault-core` được build thêm bản CommonJS để server JS thuần dùng được.
- API:
  - `GET /api/ledger/accounts`
  - `POST /api/ledger/accounts`
  - `GET /api/ledger/accounts/:id/transactions`
  - `POST /api/ledger/accounts/:id/transactions` (multipart, kèm PDF)
- View “Thu chi” trên sidebar: bảng TK, bảng giao dịch, form thêm thu/chi. Upload hoá đơn dùng luồng W2 của task 1.
- Thêm test vào `test/` với máy chủ Google giả lập (mở rộng `mock-google.js` cho Sheets API).

---

## 5. Cần quyết định

1. **Chọn folder khi đã chuyển sang `drive.file`:** với scope này app không duyệt được folder bất kỳ trong Drive. Đề xuất:
   - Mobile: mặc định `<Root Doc Vault>/So_thu_chi/`, hoặc chọn trong các folder app đã tạo.
   - Web: thêm Google Picker để chọn bất kỳ folder nào. Chọn trên web xong thì mobile cũng dùng folder đó, qua `_docvault_config.json`.
2. **“Kỳ” là gì?**
   - (a) Đơn giản: kỳ = từ ngày tạo TK đến nay, số dư cuối kỳ = số dư hiện tại.
   - (b) Theo tháng: số dư cuối tháng này thành số dư đầu kỳ tháng sau, có bộ lọc tháng.
   
   Đề xuất làm (a) trước, (b) để sau.
3. **Ảnh hoá đơn có bắt buộc không?** Đề xuất: bắt buộc với khoản chi (cho bỏ qua nhưng phải xác nhận), tuỳ chọn với khoản thu.
4. **Sửa/xoá giao dịch:** có cần trong app không? Đề xuất bản đầu chưa làm, người dùng sửa thẳng trong Sheets (số dư vẫn đúng nhờ công thức). Sau này thêm nút “Huỷ giao dịch”: ghi một dòng đảo ngược thay vì xoá, để giữ lịch sử.
5. **Nhiều người dùng chung một sổ** (ví dụ kế toán và giám đốc): có cần không? Nếu cần thì phải chia sẻ file Sheets và folder hoá đơn giữa các tài khoản Google, và cột “Nguồn” ghi thêm email người nhập.

---

## 5b. Trạng thái (2026-12-01)

Đã làm bước 1–3 và 5 (phần kiểm thử tự động). Khác với thiết kế ban đầu:
- **Web không có `server/ledger.js` / API riêng**: trình duyệt gọi thẳng Sheets bằng token ngắn hạn mà `dvDrive()` đã cấp (giống trang Tải tài liệu), nên chạy được cả bản lite lẫn bản có máy chủ.
- **Ghi dòng bằng `batchUpdate` → `appendCells` theo `sheetId`** thay cho `values.append`: vẫn không đè dòng của máy khác, lại không phụ thuộc tên tab. Thêm TK (tạo tab + dòng `_Tai_khoan`) nằm trong một lệnh nên không có trạng thái nửa vời.
- App đọc/ghi **theo tên cột** ở dòng 1; cột Loại có dropdown Thu/Chi, cột Số tiền chỉ nhận số > 0; dòng tiêu đề và `_Tai_khoan` được khoá ở chế độ cảnh báo. Ô số dư lỗi hoặc tab bị xoá thì app báo lỗi thay vì hiện số sai.
- “Số dư sau GD” tính **theo thứ tự dòng** (như sao kê).
- Chọn mặc định cho mục 5: (1) chỉ chọn trong các thư mục app đã tạo, **chưa làm Google Picker**; (2) kỳ kiểu (a); (3) khoản chi không có hoá đơn thì hỏi xác nhận; (4) chưa sửa/xoá trong app; (5) một người dùng.

Còn phải làm tay: bật **Google Sheets API** trong Google Cloud project dùng chung; thử trên Google thật (công thức gửi qua API dùng cú pháp dấu phẩy, file để locale vi_VN), 2 thiết bị ghi cùng lúc.

## 6. Thứ tự làm và ước lượng

| # | Việc | Phụ thuộc | Ước lượng |
|---|---|---|---|
| 1 | `docvault-core/ledger` (schema, sheets, money) + unit test | task 1 bước 2 | 2–3 ngày |
| 2 | Mobile: 5 trang Thu chi + hàng đợi offline | 1, task 1 M2 | 4–5 ngày |
| 3 | Web: `server/ledger.js`, API, view Thu chi, test mock Sheets | 1, task 1 W1–W2 | 3–4 ngày |
| 4 | Google Picker trên web (nếu chốt 5.1) | 3 | 1 ngày |
| 5 | Test thực tế: 2 thiết bị ghi cùng lúc, offline rồi online, sửa tay trong Sheets | 2, 3 | 1–2 ngày |
