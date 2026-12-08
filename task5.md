# Task 5 — Sổ thu chi / kế toán: chuyển từ Google Sheets sang dữ liệu JSON trên Google Drive

Tiếp nối [task3.md](task3.md) (engine kế toán) và [task4.md](task4.md) (platform, Thu chi đơn giản, app điện thoại).

## 0. Mục tiêu

Hiện nay **Google Sheets là database** của sổ thu chi / kế toán (`PSI_DOCS/So_thu_chi`): web và điện thoại đọc,
ghi thẳng vào các tab. Task này thay bằng **nhật ký thay đổi dạng file JSON trên Google Drive của user**, mỗi máy
giữ một bản dữ liệu trên máy và đồng bộ qua Drive.

**Phạm vi: toàn bộ phần Kế toán**, không chỉ Thu chi:
- Thu chi đơn giản: web `#/acc` và app điện thoại.
- **Kế toán đầy đủ trên web**, tất cả các trang: Hoá đơn vào / ra, Thu chi khác, Vốn góp, TSCĐ & trả trước, Kho,
  Nhật ký giao dịch, Bút toán, Báo cáo, Khoá sổ, Thiết lập (mục 6.6).

Mọi trang đọc và ghi cùng một sổ JSON. Bật hay tắt chế độ đầy đủ chỉ đổi phần hiển thị, như hiện nay.

**Nút "Xuất Excel (.xlsx)"** có ở mọi trang Kế toán trên web và trang Thu chi trên điện thoại. Nút tạo một file
`.xlsx` đầy đủ, dễ đọc để user xem, lưu trữ, gửi kế toán ngoài hay gửi giám đốc. File tạo ngay trên máy, chạy
được cả khi offline và không cần Google Sheets API (mục 6.7).

**Dữ liệu mẫu để demo:** sổ mới tự có sẵn bộ dữ liệu mẫu (thu chi, hoá đơn, vốn góp, TSCĐ, kho). Trang Cài đặt trên
cả web và điện thoại có các nút **Tạo dữ liệu mẫu**, **Xoá dữ liệu mẫu** và **Xoá toàn bộ dữ liệu**, áp dụng cho
cả Thu chi lẫn Kế toán (mục 6.8).

Yêu cầu giữ nguyên:
- **Không dùng DB / server ngoài.** Dữ liệu nằm trên Drive của tài khoản Google user đã đăng nhập.
- **Web và điện thoại dùng chung một sổ**, nhập ở đâu cũng đồng bộ.
- **Giám đốc vẫn xem được** (chia sẻ quyền xem cho Gmail khác).
- **Engine kế toán không đổi.** Bút toán, báo cáo, tờ khai vẫn chạy trên `Book` (`accounting/types.ts`).
- **Chứng từ (ảnh / PDF) không đổi.** Vẫn lưu ở `PSI_DOCS/...` như hiện nay.

Kết quả mong muốn:
- Mở sổ nhanh, vì đọc từ máy trước rồi mới đồng bộ ngầm.
- Chạy offline đầy đủ cả trên web lẫn điện thoại: xem, nhập, sửa.
- Không còn lỗi "sổ dựng dở" hay "user sửa tay hỏng cột". Mỗi lần ghi là một file trọn vẹn, có hoặc không.
- **Không cần bật Google Sheets API** cho việc dùng hằng ngày, chỉ cần khi bấm "Xuất ra Google Sheets".

---

## 1. Hiện trạng

| Phần | Chỗ | Ghi chú |
|---|---|---|
| Đọc / ghi sổ | `packages/docvault-core/src/accounting/sheets.ts` — `AccountingClient` | Mỗi bảng là một tab Sheets (`TABLES`: shareholders, contributions, purchases, sales, lines, payments, assets, prepaids, others, journal, opening, log, items, stock, txlog) + tab `_Cong_ty` |
| Hàm được gọi từ ngoài | web `hopdongonline/public/js/views-acc*.js`, mobile `mobile/src/lib/cashbook.ts`, core `cashbook.ts` / `flow.ts` | `append` (23 chỗ), `remove` (15), `log` (14), `update` (5), `createBook`, `setupBook`, `saveCompany`, `readCompany`, `readBook`, `readLog`, `writeJournal`, `updateInvoice`, `setLock`, `findBook`, `writeSnapshot`, `shareWith`, `saveManualEntry`, `role`, `replaceAll` |
| Vị trí sổ | `_docvault_config.json` khoá `accounting` → `spreadsheetId` | `ensureCashBook` / `resetCashBook` trong `cashbook.ts` |
| Hàng chờ điện thoại | `mobile/src/lib/cashbook.ts` — IndexedDB `doc-vault-cashbook` | Chỉ chờ để *gửi*; xem sổ vẫn cần mạng (có cache rút gọn 300 dòng) |
| Chế độ dùng thử / offline (web) | `packages/docvault-core/src/local/*` | Giả lập Drive + Sheets trong trình duyệt; sổ là file `.xlsx` trong thư mục trên máy |
| Quyền Google | `drive.file` (web + mobile cùng Google Cloud project) | App chỉ thấy file do chính nó tạo |
| Tab sinh tự động | `But_toan` (journal), `Nhat_ky_giao_dich` (txlog), các tab báo cáo (`writeSnapshot`) | Tính từ `Book`. Ghi ra Sheets chỉ để người xem file thấy |

Các vấn đề đã gặp: sổ dựng dở khi Sheets API tắt; lỗi `Unable to parse range`; giới hạn khoảng 60 lệnh Sheets mỗi
phút cho mỗi user; mỗi lần đọc phải kéo mọi tab; không có giao dịch, ghi 3 tab mà lỗi giữa chừng thì sổ lệch.

---

## 2. Quyết định (đề xuất — các mục ❓ cần xác nhận ở mục 11)

1. **Nơi lưu:** thư mục thường `PSI_DOCS/.data/`, quyền `drive.file` đang có, không xin quyền mới.
   Không dùng appDataFolder vì không chia sẻ được cho giám đốc.
2. **Mô hình dữ liệu:** *nhật ký thay đổi chỉ ghi thêm* (append-only). Mỗi lần lưu tạo một file JSON mới,
   gọi là **commit**. Không máy nào sửa file của máy khác, nên không bao giờ ghi đè nhau.
3. **Gộp xung đột:** *bản ghi sau thắng* (last-writer-wins) cho từng bản ghi theo đồng hồ HLC. Riêng thông tin
   công ty thì so từng trường. Xoá là một "bia mộ" (tombstone), không mất hẳn khỏi lịch sử.
4. **Dữ liệu trên máy:** IndexedDB, cả web lẫn điện thoại (Capacitor WebView), dùng thư viện `idb` sẵn có.
5. **Tab sinh tự động không lưu nữa.** Bút toán, nhật ký giao dịch và báo cáo tính lại từ `Book` mỗi khi cần.
6. **Excel / Google Sheets chỉ còn là bản xuất.**
   - **Chính:** nút "Xuất Excel (.xlsx)", tạo trên máy bằng `xlsx.ts`, không cần mạng hay Sheets API (mục 6.7).
   - **Phụ (❓ câu 11.2):** "Xuất ra Google Sheets", dùng code ghi Sheets hiện có.

   Bản xuất là bản sao: sửa tay không ảnh hưởng dữ liệu gốc.
7. **Giữ nguyên cách gọi.** Tạo interface `AccountingStore` gồm đúng các hàm web và mobile đang gọi. Có hai bản cài:
   `JsonStore` (mới, mặc định) và `SheetsStore` (là `AccountingClient` hiện nay, giữ lại để chuyển dữ liệu và
   xuất). Web và mobile gần như chỉ đổi chỗ khởi tạo.
8. **Chuyển dữ liệu cũ tự động**, một lần, khi mở sổ Sheets cũ. File Sheets cũ được đổi tên và giữ lại, không xoá.

---

## 3. Cấu trúc trên Drive

```
PSI_DOCS/
├── _docvault_config.json          ← khoá "accounting": { store: "json", dataFolderId, bookId, ... }
├── .data/
│   └── book-<bookId>/
│       ├── book.json              ← mô tả sổ: phiên bản định dạng, ngày tạo, app tối thiểu
│       ├── snapshots/
│       │   └── s-<hlc>-<device>.json     ← trạng thái đầy đủ tại một thời điểm + mốc đã gộp
│       └── commits/
│           ├── c-<hlc>-<device>-<seq>.json
│           └── ...                ← một thư mục phẳng, tên tự sắp theo thời gian
├── Hop_dong_va_hoa_don/...        ← chứng từ, không đổi
└── So_thu_chi (cũ - đã chuyển)    ← file Sheets cũ sau khi chuyển dữ liệu, chỉ để đối chiếu
```

- `bookId` là chuỗi ngẫu nhiên, cố định suốt đời sổ. "Xoá toàn bộ dữ liệu" (6.8) không đổi `bookId` (dùng op `truncate`).
- Đặt tên file theo HLC giúp liệt kê theo thứ tự và lọc "mới hơn mốc X" dễ dàng.
- Mỗi file mang `appProperties`: `dvKind=commit|snapshot`, `dvBook=<bookId>`, `dvCommit=<id>`, dùng để tìm lại
  khi gửi lại sau lỗi mạng mà không tạo trùng.

### 3.1 Commit

```jsonc
{
  "v": 1,
  "id": "c-0001934f2a1b-000-mobA1B2-42",   // = tên file
  "hlc": "0001934f2a1b-000-mobA1B2",       // ms (hex 12) - bộ đếm - thiết bị
  "device": "mobA1B2", "user": "ketoan@cty.vn", "source": "mobile",
  "action": "Thêm khoản chi", "detail": "Mua mực in — 1.080.000",   // = dòng Nhat_ky (log) hiện nay
  "ops": [
    { "t": "purchases", "op": "put", "id": "hdv_m1", "data": { /* Invoice */ } },
    { "t": "payments",  "op": "put", "id": "pt_m1",  "data": { /* Payment */ } }
  ]
}
```

Các loại op:

| op | Ý nghĩa | Dùng cho |
|---|---|---|
| `put` | Ghi đè cả bản ghi theo `id` | Bảng có ID (`keyed`): shareholders, contributions, purchases, sales, payments, assets, prepaids, others, items, stock |
| `del` | Xoá bản ghi theo `id` (bia mộ) | như trên |
| `patch` | Ghi một số trường | `company` (id `main`): so từng trường |
| `replace` | Thay cả bảng | Bảng không có ID: `lines` (theo hoá đơn → chuyển thành con của invoice, xem 3.3), `opening`, bút toán tay |

Một commit là **một giao dịch**: thêm hoá đơn + thanh toán + nhật ký nằm cùng một file, nên hoặc có đủ, hoặc
không có gì.

### 3.2 Snapshot

```jsonc
{
  "v": 1, "hlc": "...", "device": "...",
  "covers": { "webX9": 118, "mobA1B2": 42 },     // seq lớn nhất đã gộp, theo từng thiết bị
  "state": { "company": {...}, "purchases": { "hdv_m1": { "hlc": "...", "data": {...} } }, ... },
  "tombstones": { "purchases": { "hdv_x": "hlc" } },
  "log": [ /* 500 dòng nhật ký gần nhất */ ]
}
```

- Máy nào cũng được tạo snapshot, khi có hơn 200 commit chưa gộp hoặc mở sổ mà thấy snapshot cũ hơn 7 ngày.
  Nhiều máy tạo cùng lúc cũng không sao: tên file khác nhau, máy đọc lấy bản có `covers` mới nhất.
- **Không xoá commit cũ** ở giai đoạn đầu: an toàn hơn, và dung lượng nhỏ (khoảng 1 KB mỗi commit). Giai đoạn sau
  có thể chuyển các commit đã được snapshot hơn 90 ngày vào `commits-archive/`.

### 3.3 Bảng `lines` (dòng hàng hoá đơn)

Hiện `lines` là tab riêng, không có ID. Trong JSON thì lưu **bên trong bản ghi hoá đơn** (`Invoice.lines`), đúng như
`Book` đang dùng, nên thêm hay sửa hoá đơn chỉ còn một `put`.

### 3.4 Đồng hồ HLC

`hlc = max(giờ máy, hlc lớn nhất đã thấy) + bộ đếm`. Đồng hồ này tăng dần kể cả khi giờ trên điện thoại sai vài
phút, nên thứ tự "bản ghi sau thắng" luôn nhất quán trên mọi máy. Mã thiết bị (`device`) tạo ngẫu nhiên lần đầu
và lưu trong IndexedDB.

---

## 4. Dữ liệu trên máy (IndexedDB `docvault-book-<bookId>`)

| Store | Nội dung |
|---|---|
| `meta` | `device`, `seq` kế tiếp, HLC lớn nhất, mốc đồng bộ (`cursor` = thời điểm tạo file mới nhất đã đọc), snapshot đang dùng |
| `records` | `{t, id, hlc, data, deleted}`: trạng thái đã gộp, dùng để dựng `Book` ngay khi mở |
| `applied` | ID các commit đã áp dụng, để không áp hai lần |
| `outbox` | Commit đã lưu trên máy nhưng chưa gửi lên Drive |
| `log` | Nhật ký sổ, khoảng 2.000 dòng gần nhất |

- **Ghi:** tạo commit, áp vào `records` và đưa vào `outbox` trong cùng một transaction IndexedDB. Giao diện cập nhật
  ngay, rồi đồng bộ ngầm.
- **Đọc `Book`:** dựng từ `records` trong bộ nhớ (vài nghìn bản ghi chỉ mất vài ms), có cache theo phiên.
- Trên điện thoại, hàng chờ `doc-vault-cashbook` hiện nay được thay bằng `outbox`. Riêng bước tải PDF chứng từ
  vẫn chạy trước, xem 6.2.

---

## 5. Đồng bộ

```
sync():
  1. push: lần lượt gửi từng commit trong outbox lên commits/ (tên cố định, có appProperties dvCommit).
     Lỗi mạng thì dừng, lần sau thử lại. Trước khi tạo lại thì tìm theo dvCommit để không tạo trùng.
  2. pull: liệt kê commits/ có createdTime > cursor - 2 phút (bù lệch giờ), sắp theo tên,
     bỏ những commit đã có trong applied, tải nội dung (song song tối đa 6) và áp dụng (merge LWW).
  3. cập nhật cursor; nếu số commit chưa gộp vượt ngưỡng thì tạo snapshot.
```

- **Khi nào chạy:** khi mở app hoặc trang; khi quay lại tab hay app (`visibilitychange`, `resume` của Capacitor);
  khi có mạng trở lại; 2 giây sau mỗi lần lưu; mỗi 60 giây khi app đang mở. Chỉ một lượt chạy tại một thời điểm.
- **Máy mới hoặc lần đầu mở:** tải snapshot mới nhất, rồi các commit có HLC lớn hơn `covers`.
- **Lỗi quyền hoặc token hết hạn:** giữ outbox, báo "Cần đăng nhập lại để đồng bộ", không mất dữ liệu.
- **Hiển thị:** một chấm trạng thái ở đầu trang Thu chi / Kế toán, với các trạng thái "Đã đồng bộ", "Đang đồng bộ…",
  "n khoản chưa gửi" và "Lỗi: …" (lỗi ghi bằng tiếng Việt).

### 5.1 Quy tắc gộp

| Tình huống | Kết quả |
|---|---|
| Hai máy thêm hai bản ghi khác nhau | Có cả hai (ID ngẫu nhiên, không trùng) |
| Hai máy sửa cùng một bản ghi | Bản có HLC lớn hơn thắng; bản kia vẫn còn trong lịch sử commit |
| Một máy xoá, máy kia sửa | So HLC: sửa sau thời điểm xoá thì bản ghi sống lại, ngược lại thì xoá |
| Hai máy sửa hai trường khác nhau của công ty | Giữ cả hai (so từng trường) |
| Ghi chứng từ có ngày ≤ ngày khoá sổ, sau khi máy khác đã khoá | Vẫn áp dụng, nhưng gắn cờ ⚠ "ghi sau khoá sổ" ở trang Khoá sổ để kế toán xử lý, không âm thầm bỏ |
| Gửi lại cùng commit (rớt mạng) | Bỏ qua, nhờ ID commit đã có trong `applied` |

### 5.2 Giới hạn và hiệu năng

- Mỗi lần lưu: 1 lệnh tạo file. Mỗi lần đồng bộ không có gì mới: 1 lệnh liệt kê. Thấp hơn hẳn mức Sheets hiện nay
  (mỗi lần đọc sổ khoảng 15 lệnh, mỗi lần ghi 2–3 lệnh).
- Ước lượng 10.000 giao dịch → snapshot khoảng 5 MB JSON. Có thể nén gzip bằng `CompressionStream` (đuôi
  `.json.gz`), làm sau nếu cần.

---

## 6. Thay đổi code

### 6.1 Core (`packages/docvault-core/src/store/`, mới)

| File | Nội dung |
|---|---|
| `hlc.ts` | Tạo / so sánh HLC |
| `ops.ts` | Kiểu `Commit`, `Op`; `applyOps(state, commit)`: merge LWW, bia mộ, patch theo trường |
| `state.ts` | `State` (records theo bảng) ↔ `Book`: `bookOf(state)`, chuyển đổi từng bảng (dùng lại `invoiceRow` / parse sẵn có để giữ đúng kiểu) |
| `persist.ts` | Interface `LocalPersist` (meta, records, applied, outbox, log), có `MemoryPersist` cho test và `IdbPersist` cho trình duyệt (`idb`) |
| `drive-log.ts` | Đọc / ghi commit và snapshot trên Drive qua `DriveClient` (thêm `listFiles` theo `createdTime`, `uploadJson`, `findByAppProperty`) |
| `json-store.ts` | `JsonStore implements AccountingStore`: `open()`, `readBook()`, các hàm ghi → commit, `sync()`, `status$`, `createSnapshot()` |
| `migrate.ts` | `migrateFromSheets(sheets: AccountingClient, spreadsheetId, store)`: đọc `Book` + `log` cũ, ghi thành snapshot đầu tiên |
| `export-sheets.ts` | `exportToSheets(book, acc, folderId)`: tạo file Sheets mới và ghi đủ tab, kể cả But_toan, txlog, báo cáo; `exportXlsx(book)` dùng `xlsx.ts` |

`accounting/store.ts` (mới) khai báo `interface AccountingStore` gồm đúng các hàm đang được gọi: `readBook`,
`readCompany`, `saveCompany`, `append`, `update`, `remove`, `replaceAll`, `addInvoice`, `updateInvoice`,
`saveManualEntry`, `setLock`, `log`, `readLog`, `role`, `shareWith`. Ba hàm `writeJournal`, `writeTxLog`,
`writeSnapshot` trở thành tuỳ chọn: `JsonStore` không làm gì, chỉ `SheetsStore` làm khi xuất.

- Tham số `spreadsheetId` ở các hàm hiện nay được hiểu là `bookId`. Giữ nguyên chữ ký hàm, nên call site không phải
  đổi.
- `remove(name, match)` vẫn nhận hàm lọc; `JsonStore` tìm trong `records` rồi ghi op `del` cho từng ID khớp.
- `cashbook.ts`: `ensureCashBook` / `resetCashBook` chuyển sang tạo `book-<id>` trong `.data`, kiểm tra `store`
  trong config để chuyển dữ liệu cũ. `appendCashTx` không đổi logic, chỉ gọi qua `AccountingStore`.

### 6.2 Điện thoại (`mobile/src/lib/cashbook.ts`, `CashBook.tsx`, `Settings.tsx`)

- Mở `JsonStore` với `IdbPersist` khi đăng nhập. Trang Thu chi đọc `readBook()` từ máy: hiện ngay, đầy đủ lịch sử,
  không còn giới hạn 300 dòng.
- **Ghi một khoản:**
  1. Lưu ảnh / PDF chứng từ vào hàng chờ tải lên (giữ cơ chế hiện có).
  2. Tạo commit ngay, với `docUrl` trống và `docPending: <id>` (khoản hiện ngay trong danh sách, nhãn "chứng từ
     đang tải").
  3. Tải PDF xong thì tạo commit `patch` điền `docUrl`.

  Như vậy số tiền không phải chờ ảnh tải lên.
- Thay `useCashbookAutoDrain` bằng `useBookSync` (chạy `sync()` theo các thời điểm ở mục 5).
- Cài đặt: thêm dòng trạng thái đồng bộ, nút "Đồng bộ ngay" và khung "Dữ liệu" (Tạo / Xoá dữ liệu mẫu, Xoá toàn bộ dữ liệu — 6.8). Khung này thay nút "Xoá sổ, làm lại sổ mới" hiện nay.

### 6.3 Web (`hopdongonline/public/js/views-acc*.js`)

- `accCtx()` tạo `JsonStore` (Drive) thay `AccountingClient`. `accData()` lấy `readBook()` từ máy, nên bỏ hẳn
  cache 30 giây `ACC_CACHE_MS`.
- Thanh trạng thái đồng bộ trong `accOpen`. Khi có commit mới từ máy khác thì tự vẽ lại trang đang xem.
- Thiết lập:
  - nút "Xuất Excel (.xlsx)" (mục 6.7) và, nếu giữ, "Xuất ra Google Sheets" (tạo file mới mỗi lần, ghi đường
    link vào nhật ký);
  - bỏ nút "Dựng lại tab thiếu" (không còn tab);
  - "Nhật ký sổ" đọc từ log JSON.
- Liên kết "Mở Google Sheets" ở đầu trang đổi thành "Xuất / mở bản Sheets gần nhất".

### 6.4 Chế độ dùng thử / offline của web

- **Dùng thử:** `JsonStore` với `IdbPersist` và *không có Drive*. Chỉ lưu trên trình duyệt, không đồng bộ.
  Đơn giản hơn hẳn bộ giả lập Sheets hiện nay.
- **Offline theo thư mục trên máy:** `drive-log.ts` chạy trên `DriveClient` cùng backend `local/google.ts` sẵn có
  (giả lập Drive files), nên commit và snapshot nằm trong thư mục `.data/` của thư mục đã chọn.
  ❓ Cách này mất khả năng "mở sổ bằng Excel, sửa rồi app đọc lại". Thay bằng nút "Tải Excel" (chỉ xem). Xem
  câu hỏi 11.1.
- Bộ giả lập Sheets (`local/model.ts`) vẫn giữ để test `SheetsStore` và chức năng xuất.

### 6.5 Giám đốc xem sổ

- "Mời giám đốc xem" chia sẻ quyền **xem** thư mục `.data/book-<id>` và thư mục chứng từ (thay cho file Sheets).
- `role()`: kiểm tra `capabilities.canAddChildren` của thư mục `commits/`; không có thì là giám đốc (chỉ đọc).
- ⚠ **Cần kiểm tra sớm (bước 1):** với quyền `drive.file`, tài khoản giám đốc có liệt kê và đọc được file do app
  tạo trong Drive của tài khoản khác và được chia sẻ cho họ không. Hiện nay chia sẻ file Sheets cũng dựa vào điều
  này. Nếu không được thì phương án dự phòng là giám đốc mở thư mục chia sẻ bằng Google Picker một lần, sau đó
  `drive.file` có quyền với thư mục đó.

### 6.6 Kế toán đầy đủ trên web: từng trang

Mọi trang đều qua `accOpen` → `accData` → `readBook()` của `JsonStore`, nên phần **đọc** đổi một chỗ là xong.
Phần **ghi** đi qua `AccountingStore`, và mỗi thao tác của user là **một commit** (gom các lệnh `append` /
`remove` / `log` liên tiếp hiện nay vào `store.transaction(action, detail, fn)`).

| Trang | File | Dữ liệu ghi (bảng JSON) | Việc cần đổi |
|---|---|---|---|
| Tổng quan `#/acc` | `views-acc.js` `viewAccHome` | — (chỉ đọc) | Không |
| Nhật ký thu chi (đơn giản) | `views-acc.js` `viewAccSimpleLog`, `views-acc-invoices.js` `accSimpleTxModal` | purchases / sales (kèm lines) + payments, hoặc others | `appendCashTx` → 1 commit |
| Hoá đơn vào / ra | `views-acc-invoices.js` `viewAccInvoices` | purchases / sales (`Invoice.lines` lồng bên trong, 3.3), payments | Thêm, sửa, xoá, nhập XML hoặc dán bảng kê nhiều hoá đơn → 1 commit cho cả lô |
| Thu chi khác | `views-acc-invoices.js` `viewAccOther` | others | Gom thao tác thành commit |
| Vốn góp | `views-acc-books.js` `viewAccCapital` | shareholders, contributions | Gom thao tác thành commit |
| TSCĐ & trả trước | `views-acc-books.js` `viewAccAssets` | assets, prepaids | Gom thao tác thành commit |
| Kho | `views-acc-books.js` `viewAccStock` | items, stock ("Gộp tên mặt hàng" = 1 commit nhiều `put`) | Gom thao tác thành commit |
| Nhật ký giao dịch | `views-acc.js` `viewAccTxLog` | — (tính từ `Book` bằng `transactionLog`) | Bỏ `writeTxLog` |
| Bút toán | `views-acc-books.js` `viewAccJournal` | **manualEntries** (bảng mới, có ID). Bút toán tự sinh không lưu | `saveManualEntry` → `put` / `del`; bỏ `writeJournal` |
| Báo cáo | `views-acc-reports.js` `viewAccReports` | **reports** (bảng mới): bản chốt BCTC gồm kỳ, ngày chốt, số liệu chính, link file `.xlsx` trên Drive | "Lưu bản chốt": vẫn tải `.xlsx` lên `Ke_toan/<năm>/Bao_cao`, thay `writeSnapshot` (tab Sheets) bằng 1 bản ghi `reports` |
| Khoá sổ | `views-acc-reports.js` `viewAccClose` | company (`patch lockedThrough`, lý do) | `setLock` → commit `patch`; cảnh báo "ghi sau khoá sổ" (5.1) |
| Thiết lập | `views-acc.js` `viewAccSetup` | company, opening (`replace`), tồn kho đầu kỳ | Bỏ "Dựng lại tab thiếu"; "Nhật ký sổ" đọc log JSON; thêm Xuất Excel và trạng thái đồng bộ |

Lưu ý:
- **Bảng mới** `manualEntries` và `reports` là bảng của JSON store. Khi xuất ra Sheets / Excel thì vẫn ghi đúng
  vào tab `But_toan` (cột "Tự sinh" = FALSE) và tab báo cáo như hiện nay.
- **Kiểm tra trước khi ghi** (`invoiceProblem`, kỳ đã khoá, số dư đầu kỳ cân…) giữ nguyên. Chạy trên `Book` trên
  máy trước khi tạo commit.
- **Máy khác vừa ghi:** khi `sync()` kéo về commit mới thì phát sự kiện `book-changed`, trang đang mở vẽ lại.
  Nếu user đang mở form sửa thì không vẽ lại, chỉ hiện thanh "Có thay đổi mới từ máy khác — Tải lại".
- **Chế độ giám đốc** (`role() = 'director'`): ẩn mọi nút ghi như hiện nay. `JsonStore` cũng từ chối tạo commit
  khi không có quyền ghi thư mục.

### 6.7 Nút "Xuất Excel (.xlsx)"

**Chỗ đặt:**
- **Web:** nút `⬇ Xuất Excel` cố định ở thanh tiêu đề của mọi trang Kế toán (`accOpen` → `head-actions`), cạnh
  chấm trạng thái đồng bộ. Có trong cả chế độ đơn giản lẫn đầy đủ, cả bản dùng thử, offline và Drive. Các nút xuất
  riêng từng trang hiện có (sổ cổ đông, khấu hao, nhập – xuất – tồn, nhật ký chung, BCTC) vẫn giữ.
- **Điện thoại:** trang Thu chi, nút ở góc phải đầu trang (thay biểu tượng "mở Google Sheets"). Tạo file trên máy
  bằng `@capacitor/filesystem`, rồi mở bảng chia sẻ của hệ điều hành bằng `@capacitor/share` để user chọn lưu vào
  Tệp, gửi Zalo, email, Drive… Cả hai plugin đã có trong `mobile/package.json`.

**Hộp chọn khi bấm (web):**
- Phạm vi: *Mọi kỳ* / *Năm* / *Quý* / *Tháng* (giống bộ lọc kỳ ở Nhật ký thu chi).
- Nội dung: *Thu chi* (chỉ sheet tổng hợp thu chi) hoặc *Toàn bộ sổ* (mặc định khi đang ở chế độ đầy đủ).
- ☐ "Lưu một bản lên Google Drive" (`PSI_DOCS/Ke_toan/Xuat_Excel/`), để giám đốc mở xem ngay trong Drive.
  Drive xem trước được `.xlsx` mà không cần Sheets API.

Điện thoại không có hộp chọn: luôn xuất *Thu chi, mọi kỳ*.

**Tên file:** `So_ke_toan_<ten-cong-ty>_<tu-ngay>_<den-ngay>.xlsx`, ví dụ `So_ke_toan_Cty-ABC_20260101_20261231.xlsx`.

**Nội dung file:**

| Sheet | Có khi | Nội dung |
|---|---|---|
| `Thông tin` | luôn có | Tên công ty, MST, chế độ kế toán, kỳ xuất, thời điểm xuất, người xuất, ghi chú "Bản xuất để xem — sửa ở đây không thay đổi sổ" |
| `Thu chi` | luôn có | Như trang Nhật ký thu chi (`cashJournal`): Ngày · Loại · Nội dung · Đối tác · Thu · Chi · TK tiền · Số HĐ · Hồ sơ (link). Dòng tổng ở cuối |
| `Tổng hợp tháng` | luôn có | Mỗi tháng một dòng: Tổng thu · Tổng chi · Chênh lệch · Tiền cuối tháng (111 + 112) |
| `Hoá đơn vào`, `Hoá đơn ra` | toàn bộ sổ | Cột như tab Sheets hiện nay (`TABLES.purchases/sales`), kèm tiền trước thuế, VAT, tổng, đã trả, còn nợ |
| `Dòng hàng hoá đơn` | toàn bộ sổ, có dòng hàng | `TABLES.lines` |
| `Thanh toán`, `Thu chi khác` | toàn bộ sổ | `TABLES.payments`, `TABLES.others` |
| `Cổ đông / Thành viên`, `Góp vốn` | toàn bộ sổ, có dữ liệu | `TABLES.shareholders`, `TABLES.contributions` |
| `TSCĐ`, `Chi phí trả trước` | toàn bộ sổ, có dữ liệu | `TABLES.assets`, `TABLES.prepaids` + bảng khấu hao kỳ (`depreciationSheet`) |
| `Mặt hàng`, `Nhập – xuất – tồn` | toàn bộ sổ, có hàng hoá | `TABLES.items`, `inventorySheet` |
| `Số dư đầu kỳ` | toàn bộ sổ, công ty đang hoạt động | `TABLES.opening` |
| `Sổ nhật ký chung` | toàn bộ sổ | `journalSheet` (bút toán tự sinh và nhập tay) |
| `Cân đối số phát sinh` | toàn bộ sổ | `trialSheet` |
| `Nhật ký sổ` | toàn bộ sổ | Ai làm gì, lúc nào (log), trong kỳ xuất |

**Cách làm:**
- Hàm mới trong core: `bookWorkbook(book, { from, to, scope: 'cash' | 'full', meta }) → Uint8Array`
  (`accounting/export.ts`). Dùng lại `buildXlsx` và các hàm `*Sheet` đã có; các bảng dữ liệu sinh theo `TABLES`
  (cùng tên cột tiếng Việt như tab Sheets cũ).
- Định dạng dễ đọc:
  - dòng tiêu đề in đậm và cố định khi cuộn;
  - cột tiền định dạng `#,##0`, cột ngày `dd/mm/yyyy`;
  - độ rộng cột theo nội dung;
  - cột "Hồ sơ" là **link bấm được**. Việc này cần thêm hỗ trợ hyperlink vào `xlsx.ts`; hiện chưa có, ước khoảng
    40 dòng code.
- Chạy hoàn toàn trên máy: dùng được khi offline, không gọi API nào. Riêng tuỳ chọn "Lưu lên Drive" thì cần mạng.
- File lớn (10.000 giao dịch) chỉ mất khoảng 1–2 giây. Có chỉ báo "Đang tạo file…".

### 6.8 Dữ liệu mẫu (demo) và xoá dữ liệu

Mục đích: user mới mở app thấy ngay một sổ "có hồn" để xem thử Thu chi, báo cáo, Xuất Excel; xem xong thì xoá
sạch bằng một nút rồi nhập thật.

#### Tự tạo lúc đầu
- Khi **tạo sổ mới** (lần đầu đăng nhập, bản dùng thử, offline, hoặc sau "Xoá toàn bộ dữ liệu"), app tự ghi bộ
  dữ liệu mẫu bằng **một commit** "Tạo dữ liệu mẫu".
- Trên mọi trang Thu chi / Kế toán (web) và trang Thu chi (điện thoại) hiện **thanh vàng cố định**: "Đang xem dữ liệu
  mẫu để làm quen — [Xoá dữ liệu mẫu]". Thanh này mất khi sổ không còn bản ghi mẫu nào.
- Lần đầu user bấm ＋ Thu / ＋ Chi hoặc thêm hoá đơn thật mà sổ còn dữ liệu mẫu, app hỏi: "Xoá dữ liệu mẫu trước
  khi nhập thật?" với hai nút [Xoá rồi nhập] [Giữ lại]. Chọn "Giữ lại" thì lần sau không hỏi nữa.

#### Nội dung bộ mẫu (`accounting/demo.ts`, mới)
Hàm `demoOps(company, today, seed) → Op[]`. Ngày tháng **tính lùi từ hôm nay** (3 tháng gần nhất) để Tổng quan và
báo cáo luôn có số "tháng này". Có seed cố định nên lần nào tạo cũng giống nhau, dễ test.

| Nhóm | Bản ghi | Thấy ở |
|---|---|---|
| Thu chi đơn giản | ~30 khoản: bán hàng có hoá đơn (VAT 8% / 10%), thu tiền mặt / chuyển khoản, mua văn phòng phẩm, tiền điện, thuê văn phòng, lương 3 tháng, nộp thuế, lãi tiền gửi; 2 hoá đơn chưa thanh toán (nhãn "còn nợ") | Nhật ký thu chi (web + điện thoại) |
| Hoá đơn có dòng hàng | 4 hoá đơn vào / 4 hoá đơn ra, mỗi hoá đơn 1–3 dòng hàng | Hoá đơn vào / ra, Kho |
| Vốn góp | 2 thành viên, vốn cam kết 500 triệu, 2 lần góp | Vốn góp, sổ thành viên |
| TSCĐ & trả trước | 1 máy tính 30 triệu (khấu hao 3 năm), 1 khoản thuê văn phòng trả trước 12 tháng | TSCĐ, bảng khấu hao |
| Kho | 3 mặt hàng, nhập / xuất theo hoá đơn | Nhập – xuất – tồn |
| Bút toán tay | 1 bút toán điều chỉnh | Bút toán |

- **Không** tạo số dư đầu kỳ, khoá sổ hay bản chốt báo cáo, để không làm vướng khi user nhập thật.
- Không kèm chứng từ thật (cột "Hồ sơ" trống). Riêng 1 khoản có ghi chú "Ví dụ: bấm 📎 để gắn ảnh / PDF chứng từ".
- Thông tin công ty: chỉ đặt tên "Công ty mẫu (sửa ở Thiết lập)" nếu sổ chưa có tên thật. Không đổi tên, MST hay
  VAT mặc định user đã nhập.

#### Đánh dấu bản ghi mẫu
- ID bắt đầu bằng `demo_` và có trường `demo: true` trong `data`. Engine kế toán bỏ qua trường này, nên báo cáo vẫn
  tính đủ để demo.
- Bản xuất Excel: sheet `Thông tin` ghi "Có dữ liệu mẫu"; các dòng mẫu thêm cột "Mẫu" = ✓.

#### Các nút ở trang Cài đặt (web: Kế toán → Thiết lập; điện thoại: Cài đặt → Thu chi)

Một khung **"Dữ liệu"** gồm:

| Nút | Hiện khi | Làm gì | Xác nhận |
|---|---|---|---|
| **Tạo dữ liệu mẫu** | Sổ chưa có bản ghi mẫu | 1 commit thêm bộ mẫu (6.8), không đụng dữ liệu thật | Không cần |
| **Xoá dữ liệu mẫu** | Sổ có bản ghi mẫu | 1 commit `del` mọi bản ghi `demo_*` | Hộp thoại thường |
| **Xoá toàn bộ dữ liệu** | Luôn hiện (người có quyền ghi) | 1 commit `truncate` (dưới đây): xoá mọi bản ghi thu chi / kế toán, **giữ thông tin công ty** và chứng từ trên Drive | Gõ chữ `XOA` để xác nhận; ghi rõ "Các máy khác cũng bị xoá theo" |

- "Xoá toàn bộ dữ liệu" **thay cho** nút "Xoá sổ, làm lại sổ mới" hiện nay. Từ góc nhìn của user thì giống nhau,
  nhưng không tạo file mới, không đổi `bookId`, nên máy khác không phải dò lại sổ.
- Sau khi "Xoá toàn bộ dữ liệu", **không** tự tạo lại dữ liệu mẫu. User muốn xem lại thì bấm "Tạo dữ liệu mẫu".
- Giám đốc (chỉ xem) không thấy khung này.

#### Op mới `truncate` (bổ sung cho bảng op ở 3.1)
`{ "op": "truncate", "t": "*" }`: khi áp dụng thì xoá mọi bản ghi có HLC nhỏ hơn HLC của commit, và **ghi nhớ mốc
này**. Commit đến sau (ví dụ từ điện thoại offline đồng bộ muộn) mà có HLC nhỏ hơn mốc thì bị bỏ qua. Như vậy dữ
liệu cũ không "sống lại" trên máy khác. Bản ghi tạo sau mốc vẫn giữ.

- Snapshot lưu mốc `truncatedAt`.
- Nhật ký sổ vẫn giữ dòng "Xoá toàn bộ dữ liệu — <người>, <lúc>".

#### Liên kết giữa bản ghi mẫu và bản ghi thật
User có thể ghi thanh toán thật cho một hoá đơn mẫu. Khi "Xoá dữ liệu mẫu", app liệt kê các bản ghi thật đang
tham chiếu tới bản ghi mẫu (thanh toán, xuất kho…) và hỏi xoá kèm hay giữ. Mặc định là xoá kèm. Có test cho
trường hợp này.

---

## 7. Chuyển dữ liệu từ Sheets

1. Khi mở sổ: config có `accounting.spreadsheetId` nhưng chưa có `store: "json"` → hiện "Đang nâng cấp sổ…".
2. Gọi `readBook` + `readLog` bằng `SheetsStore` (cần Sheets API, lần cuối). Tạo `book-<id>`, ghi một snapshot với
   toàn bộ dữ liệu và một commit "Chuyển từ Google Sheets".
3. Lưu config `{ store: "json", bookId, dataFolderId, legacySpreadsheetId, migratedAt, minClient: "1.2.0" }`.
4. Đổi tên file Sheets thành `So_thu_chi (cũ - đã chuyển <ngày>)`, thêm tab đầu "ĐÃ CHUYỂN" có ghi chú, bỏ
   `appProperties` sổ kế toán để `findBook` không tìm thấy nữa. **Không xoá.**
5. Kiểm tra lại: đọc `Book` từ JSON, so số lượng bản ghi từng bảng và tổng tiền với bản Sheets. Lệch thì không
   chuyển config, báo lỗi kèm chi tiết.

Hai máy cùng chuyển một lúc: cả hai tạo `book-<id>` khác nhau, nhưng chỉ bản ghi config trước được dùng. Máy kia đọc
lại config, thấy đã có `store: "json"`, thì chuyển thư mục của mình vào Thùng rác. Có test cho trường hợp này.

**Điện thoại bản cũ (1.1.0)** vẫn ghi vào Sheets sau khi đã chuyển, nên khoản đó bị lạc. Giảm rủi ro bằng cách:
(a) phát hành bản mobile mới trước, hoặc cùng lúc với web; (b) bước 4 bỏ `appProperties` khiến bản cũ không
`findBook` được và báo lỗi thay vì ghi âm thầm; (c) sau khi chuyển, nếu file Sheets cũ có dòng mới thì web hỏi
"Nhập n dòng mới từ sổ cũ?".

---

## 8. Các bước

| # | Việc | Kết quả kiểm tra |
|---|---|---|
| 1 | **Thử nghiệm quyền:** tạo thư mục và file JSON bằng `drive.file` từ web, đọc trên điện thoại; chia sẻ cho Gmail thứ hai và đọc bằng app | Biết chắc phương án chia sẻ (6.5) trước khi làm tiếp |
| 2 | Core: `hlc`, `ops`, `state` (State ↔ Book), `MemoryPersist` | Test: áp commit, LWW, bia mộ, patch theo trường; `bookOf(state)` ra đúng `Book` như đọc từ Sheets |
| 3 | Core: `drive-log`, `JsonStore.sync`, snapshot | Test trên fake Drive: 2 "máy" ghi song song rồi đồng bộ thì dữ liệu như nhau; gửi lại không trùng; lệch giờ ±10 phút; snapshot + commit sau = phát lại toàn bộ |
| 4 | Core: `AccountingStore`, chạy bộ test kế toán hiện có (79 test) với **cả** `SheetsStore` và `JsonStore` | Cùng kết quả cho cả hai |
| 5 | Core: `migrate`, `export-sheets`; bảng mới `manualEntries`, `reports` | Test: Sheets → JSON → xuất Sheets ra lại đúng dữ liệu |
| 5b | Core: `bookWorkbook` + hyperlink trong `xlsx.ts` (6.7) | Test: sổ mẫu đủ mọi bảng → file mở được bằng Excel / LibreOffice / Google Drive xem trước; số dòng và tổng tiền khớp `Book`; lọc kỳ đúng |
| 6 | Web khung chung: `IdbPersist`, `accCtx`, trạng thái đồng bộ, sự kiện `book-changed`, nút Xuất Excel ở `accOpen` | Smoke puppeteer chế độ dùng thử: thêm / sửa / xoá, tải lại trang vẫn còn; tải file xlsx |
| 6b | Web Kế toán đầy đủ: chuyển từng trang ở 6.6 sang `store.transaction` (hoá đơn → thu chi khác → vốn góp → TSCĐ → kho → bút toán → báo cáo / khoá sổ → thiết lập) | Smoke từng trang: tạo / sửa / xoá; báo cáo và tờ khai ra cùng số liệu với bản Sheets (so trên sổ mẫu) |
| 7 | Mobile: thay hàng chờ bằng `JsonStore`, `useBookSync`, chứng từ tải sau, nút Xuất Excel → chia sẻ | Build Android / iOS; chạy thử máy thật |
| 7b | Dữ liệu mẫu (6.8): `demo.ts`, op `truncate`, tự tạo khi sổ mới, thanh "Đang xem dữ liệu mẫu", khung "Dữ liệu" ở Cài đặt web + điện thoại | Test core: bộ mẫu ra báo cáo cân (tổng tài sản = nguồn vốn), không lỗi `invoiceProblem`; xoá mẫu chỉ còn bản ghi thật; `truncate` + commit offline đến muộn không làm dữ liệu cũ sống lại. Smoke web: sổ mới có mẫu → xoá mẫu → trống → tạo mẫu lại |
| 8 | Chế độ offline theo thư mục trên máy (6.4) | Theo câu trả lời 11.1 |
| 9 | Thử thật: web + iPhone + Android cùng tài khoản; tắt mạng điện thoại, nhập, bật lại; giám đốc xem | Danh sách kiểm ở mục 9 |
| 10 | Phát hành mobile 1.2.0 (versionCode 3), rồi bật chuyển dữ liệu trên web | — |

---

## 9. Kiểm thử trên máy thật (bước 9)

- [ ] Web nhập 1 khoản chi → điện thoại thấy trong ≤ 60 giây (hoặc ngay khi mở lại app).
- [ ] Điện thoại tắt mạng, nhập 3 khoản (có ảnh) → bật mạng → web thấy đủ 3 khoản và link chứng từ.
- [ ] Web và điện thoại cùng sửa một khoản khi đang offline → bật mạng → cả hai cùng hiện bản sửa sau.
- [ ] Xoá trên web, điện thoại đang mở trang → dòng biến mất sau lần đồng bộ kế tiếp.
- [ ] Đổi VAT mặc định trên điện thoại → web dùng theo.
- [ ] Sổ cũ trên Sheets có dữ liệu → mở web bản mới → chuyển dữ liệu đúng số dòng và tổng tiền; file cũ còn và đã đổi tên.
- [ ] Web chế độ đầy đủ: nhập hoá đơn vào có dòng hàng, góp vốn, TSCĐ, khoá sổ quý → điện thoại / máy khác mở web thấy đủ; báo cáo hai máy ra cùng số.
- [ ] Web: bấm "Xuất Excel", chọn toàn bộ sổ, năm nay → file mở bằng Excel đủ các sheet ở 6.7, link "Hồ sơ" bấm được.
- [ ] Web: Xuất Excel khi đang tắt mạng vẫn tạo được file.
- [ ] Web: tick "Lưu một bản lên Google Drive" → file nằm ở `PSI_DOCS/Ke_toan/Xuat_Excel/`, giám đốc xem được trong Drive.
- [ ] Điện thoại: Thu chi → Xuất Excel → bảng chia sẻ hiện ra, lưu vào Tệp / gửi Zalo được, mở xem được.
- [ ] "Xuất ra Google Sheets" (nếu giữ) ra file đủ tab, mở được bằng tài khoản giám đốc.
- [ ] Giám đốc (Gmail khác) mở web → thấy Tổng quan / báo cáo, không có nút nhập.
- [ ] "Xoá sổ, làm lại sổ mới" → máy kia chuyển sang sổ mới.
- [ ] Tài khoản mới đăng nhập lần đầu → web và điện thoại đều thấy dữ liệu mẫu và thanh vàng "Đang xem dữ liệu mẫu".
- [ ] Điện thoại: Cài đặt → Xoá dữ liệu mẫu → web cũng hết dữ liệu mẫu sau lần đồng bộ kế tiếp; khoản thật đã nhập vẫn còn.
- [ ] Web: Thiết lập → Tạo dữ liệu mẫu → báo cáo, Xuất Excel có số liệu; Excel đánh dấu cột "Mẫu".
- [ ] Điện thoại offline nhập 1 khoản → web "Xoá toàn bộ dữ liệu" → điện thoại bật mạng: dữ liệu cũ không quay lại; khoản nhập offline thì theo quy tắc `truncate` (6.8).
- [ ] Tắt Google Sheets API trong project → mọi việc vẫn chạy (trừ bước chuyển dữ liệu cũ ở mục 7).

---

## 10. Rủi ro / lưu ý

- **Quyền `drive.file` khi chia sẻ cho giám đốc**: chưa chắc chắn, xem 6.5. Kiểm tra ở bước 1.
- **User xoá nhầm thư mục `.data`**: mọi máy vẫn còn đủ dữ liệu trong IndexedDB. Thêm bước khi đồng bộ: thấy thư mục
  mất mà máy còn dữ liệu thì hỏi "Khôi phục sổ lên Drive?" và ghi lại một snapshot từ máy.
- **Trình duyệt xoá IndexedDB** (Safari xoá dữ liệu web sau 7 ngày không mở): không mất gì, lần mở sau tải lại
  snapshot từ Drive. Web gọi `navigator.storage.persist()`.
- **Nhiều file trên Drive**: khoảng 1 file cho mỗi lần lưu. Vài nghìn file mỗi năm vẫn ổn với Drive; lưu trữ
  commit cũ sau (3.2).
- **Kế toán quen sửa thẳng trên Sheets**: không còn được nữa. Muốn sửa thì sửa trong app; bản xuất chỉ để xem.
  Cần ghi rõ trong trang Hướng dẫn sử dụng.
- **Định dạng file có `v`**: đổi cấu trúc sau này thì tăng `v`; app gặp `v` lớn hơn mức nó hiểu thì báo "Cập nhật
  app" và không ghi.

---

## 11. Câu hỏi cần xác nhận

1. ❓ **Chế độ offline theo thư mục trên máy (web):** chấp nhận bỏ "sửa sổ trực tiếp bằng Excel", chỉ còn "Tải
   Excel" để xem? Hay giữ chế độ này chạy trên Sheets giả lập như hiện nay (2 đường code)?
   *Đề xuất: bỏ, chỉ còn tải Excel.*
2. ❓ **Còn cần nút "Xuất ra Google Sheets" không**, khi đã có "Xuất Excel" và tuỳ chọn lưu bản `.xlsx` lên Drive
   cho giám đốc xem? Nếu bỏ thì sau khi chuyển dữ liệu (mục 7), app **không cần Google Sheets API nữa**, và có thể
   xoá bớt code ghi Sheets. *Đề xuất: bỏ, chỉ giữ Xuất Excel.*
   ✅ **Đã chốt (2026-12-08): bỏ**, chỉ giữ Xuất Excel.
5. ❓ **Dữ liệu mẫu cho sổ trên Google Drive thật:** tự tạo khi sổ mới như bản dùng thử (đề xuất ở 6.8), hay chỉ tự
   tạo ở bản dùng thử, còn sổ Drive thì để trống và user tự bấm "Tạo dữ liệu mẫu"? *Đề xuất: tự tạo cho mọi sổ mới,
   có thanh vàng và câu hỏi xoá trước lần nhập thật đầu tiên.*
3. ❓ **Bản mobile 1.1.0 đã phát hành cho người dùng thật chưa?** Nếu rồi thì làm thêm (c) ở mục 7 (nhập dòng mới
   từ sổ cũ).
4. ❓ **Lịch sử sửa:** có cần màn hình "Lịch sử thay đổi của khoản này" (ai sửa, lúc nào, giá trị cũ) không? Dữ liệu đã
   có sẵn trong commit, chỉ thiếu giao diện. *Đề xuất: làm sau.*
