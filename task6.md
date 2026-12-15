# Task 6 — Sửa số tiền thu/chi · Tài khoản nhận/chi tiền (công ty / cá nhân) · Xem theo tài khoản · Rà soát sổ JSON

Ngày lập: 2026-12-14. Phạm vi: chế độ đơn giản "Nhật ký thu chi" trên web (`#/ke-toan`, `viewAccSimpleLog`) và app điện thoại (tab Thu chi, `CashBook.tsx` / `CashTxNew.tsx`). Cả hai đọc/ghi cùng một sổ JSON trên Drive (task5), nên mọi thay đổi đều làm ở `docvault-core` trước, rồi web và mobile chỉ gọi hàm trong core.

Thứ tự làm: **§1 rà soát sổ JSON (sửa trước những gì ảnh hưởng §2–§3)** → **§2 sửa khoản thu/chi** → **§3 tài khoản tiền** → **§4 xem theo tài khoản** → §5 kiểm thử.

---

## 1. Rà soát sổ JSON (task5) — đơn giản và mở rộng được?

### 1.1 Hiện trạng (đã đọc code)
- Sổ = tập bản ghi `{t, id, hlc, data | deleted}` (`store/ops.ts`). Bản ghi có HLC lớn hơn thắng (LWW) theo **cả bản ghi**; riêng `company` thì LWW theo từng trường.
- Trên Drive: `PSI_DOCS/.data/book-<id>/{book.json, commits/c-<hlc>-<seq>.json, snapshots/s-<hlc>.json}`. Mỗi lần ghi tạo một file mới, không ghi đè file nào.
- Máy kéo về theo `createdTime > cursor`. Snapshot được tạo sau 200 commit chưa gộp, hoặc khi snapshot cũ quá 7 ngày và đã có ≥ 20 commit mới.
- Trên máy: IndexedDB (`persist.ts`). Mỗi lần có thay đổi, `bookOf()` dựng lại Book từ đầu.

**Kết luận: mô hình đơn giản và đúng hướng, giữ nguyên.** Không đổi format (`STORE_FORMAT = 1`). Chỉ có mấy điểm sau cần sửa thì mới mở rộng được.

### 1.2 Các điểm cần sửa

| # | Vấn đề | Ảnh hưởng khi sổ lớn | Cách sửa |
|---|---|---|---|
| A | Máy mới tải snapshot xong vẫn gọi `listCommits('')`, nên liệt kê **mọi** commit từ ngày lập sổ (tối đa 100k file) rồi mới lọc theo `covers`. | Mở sổ trên máy mới ngày càng chậm, tăng tuyến tính theo số lần ghi. | Ghi thêm `cursor` (mốc `createdTime` mà máy tạo snapshot đã kéo đến) vào snapshot. Máy mới bắt đầu từ `snapshot.cursor − CURSOR_SKEW_MS`. Snapshot cũ chưa có `cursor` thì giữ cách cũ. |
| B | Snapshot cũ không bao giờ bị dọn. `latestSnapshot()` chỉ đọc 5 file mới nhất. | Thư mục `snapshots/` cứ phình ra, tốn dung lượng Drive. | Sau khi `putSnapshot` thành công, chuyển các snapshot cũ hơn 5 file gần nhất vào Thùng rác (chỉ file do chính máy này tạo, để không đụng quyền của người khác). |
| C | Ghi đè **cả bản ghi**: khi sửa, nơi gọi phải đưa đủ mọi trường. `bookFromTables` (sheets.ts) **bỏ các trường lạ**. Nếu sửa từ đối tượng `Book`, trường mới (do bản app mới thêm) sẽ bị **mất**. | App điện thoại bản cũ sửa một khoản → xoá mất thông tin tài khoản mà bản mới đã ghi. | (1) Hàm sửa trong core luôn đọc **bản ghi gốc** (`store.rows(t)`), gộp thay đổi rồi mới `put`, không đi qua Book. (2) Trường tài khoản ở §3 dùng lại `ledgerAccountId`, là trường mà bản cũ **đã đọc và giữ** (sheets.ts, payments và others), nên bản cũ không làm mất nó. |
| D | Hai bản ghi của một khoản (hoá đơn + thanh toán) có thể lệch nhau khi hai máy cùng sửa. | Số tiền hoá đơn ≠ số tiền thanh toán. | Hàm sửa ghi **cả hai bản ghi trong cùng một commit**, tức cùng một HLC. Theo LWW, commit có HLC lớn hơn thắng cả hai bản ghi, nên luôn nhất quán. Thêm test cho trường hợp này. |
| E | Bảng mới phải khai báo ở `STORE_TABLES` + `KEYED_TABLES`. | Nếu không khai báo, `append/update` từ chối ghi. | Thêm `cashAccounts` (§3). Bản app cũ nhận bản ghi bảng lạ vẫn lưu và vẫn đưa vào snapshot (applyCommit không kiểm tra tên bảng), chỉ là không hiển thị, nên **không mất dữ liệu**. |
| F | Bia mộ (bản ghi đã xoá) được giữ mãi trong snapshot. | Nhỏ: mỗi bia mộ khoảng 80 byte. | Giữ nguyên. Không dọn bia mộ, vì nếu có máy offline lâu rồi gửi lên bản ghi cũ thì dữ liệu đã xoá sẽ "sống lại". |
| G | Snapshot là một file JSON chứa toàn bộ sổ; `bookOf()` dựng lại toàn bộ mỗi lần có thay đổi. | Khoảng 50k bản ghi thì snapshot ~15 MB, dựng lại mất ~100 ms. Doanh nghiệp nhỏ phải nhiều năm mới chạm mức này. | **Chưa làm.** Ghi nhận ngưỡng: khi có sổ vượt 30k bản ghi thì chia snapshot theo năm và dựng Book theo kỳ. |

Không đề xuất thêm cơ sở dữ liệu hay máy chủ. Drive + commit-log là đủ cho quy mô doanh nghiệp nhỏ và vừa, và vẫn giữ được ý "dữ liệu nằm trong Drive của khách".

### 1.3 Quy ước cho bản ghi mới (áp dụng từ task này)
- ID ổn định, có tiền tố theo loại (`tk_…` cho tài khoản tiền).
- Không lưu giá trị tính ra được (số dư, tổng): chỉ lưu dữ liệu gốc.
- Trường mới luôn là trường **tuỳ chọn**: bản cũ đọc không thấy thì vẫn chạy được.

---

## 2. Sửa khoản thu/chi (số tiền và các trường khác) — web + mobile, đồng bộ

### 2.1 Phạm vi sửa
Được sửa: **số tiền**, ngày, nội dung, đối tác, tài khoản tiền (§3), thuế suất (khoản có hoá đơn). Cho phép sửa luôn các trường này vì cùng một màn hình; người dùng hỏi số tiền là chính.

Chỉ sửa được khoản do chế độ đơn giản tạo ra, nhận biết theo ID gốc:
- `hdv_<id>` / `hdr_<id>` + `pt_<id>`: khoản có hoá đơn.
- `tck_<id>`: khoản thu/chi khác.

Các dòng khác (hoá đơn nhập ở chế độ đầy đủ có dòng hàng, góp vốn…) hiện chữ "Sửa ở chế độ kế toán đầy đủ".

Không cho sửa khi:
- ngày cũ **hoặc** ngày mới nằm trong kỳ đã khoá (`company.lockedThrough`);
- người dùng chỉ có quyền xem (`canWrite = false`).

### 2.2 Core (`accounting/cashbook.ts`)
- `cashTxInputOf(store, row: CashJournalRow): CashTxInput | null`: đọc ngược từ **bản ghi gốc** ra input của form (để điền sẵn). Trả `null` nếu khoản không sửa được (§2.1).
- `editCashTx(store, company, baseId, patch: Partial<CashTxInput>)`:
  1. Đọc bản ghi gốc rồi gộp với `patch`.
  2. Gọi `cashTxRecords(company, merged)` với **cùng baseId**, tức cùng ID bản ghi, nên kiểm tra hợp lệ dùng chung với lúc tạo mới.
  3. Gộp trường lạ của bản ghi cũ vào bản mới (vấn đề 1.2-C).
  4. Ghi trong `store.transaction('Sửa khoản thu/chi', '<nội dung>: 500.000 → 450.000', …)`: một commit, `put` cả hoá đơn và thanh toán (vấn đề 1.2-D).
  5. Nếu đổi loại thu ↔ chi hoặc đổi có hoá đơn ↔ không hoá đơn thì xoá bản ghi cũ và tạo bản ghi theo loại mới, **vẫn trong cùng commit đó**.
- `deleteCashTx(store, baseId)`: xoá kèm theo luôn (hiện chưa có chức năng xoá; thêm vì người dùng sửa sai thì thường cần xoá). Cùng điều kiện khoá kỳ.
- Nhật ký sổ ghi rõ ai sửa, sửa từ giá trị nào sang giá trị nào (`commit.action/detail`). Lịch sử này hiện ở web, phần Nhật ký sổ.

### 2.3 Web (`views-acc.js`, `viewAccSimpleLog`)
- Bấm vào một dòng (hoặc biểu tượng ✎ cuối dòng) để mở lại đúng `accSimpleTxModal` ở **chế độ sửa**: điền sẵn dữ liệu, nút "Lưu thay đổi" và "Xoá khoản này" (có hỏi xác nhận).
- Ô số tiền: định dạng hàng nghìn khi gõ, giống lúc nhập mới.
- Sổ thay đổi (`store.onChange`, kể cả khi máy khác gửi về) thì vẽ lại danh sách. Nếu khoản đang mở sửa vừa bị máy khác sửa, hiện dòng cảnh báo "Khoản này vừa được sửa trên máy khác — tải lại?".

### 2.4 Mobile (`CashBook.tsx` → `CashTxNew.tsx`)
- Bấm vào dòng sẽ mở `/ledger/edit/:baseId`, dùng lại `CashTxNew` ở chế độ sửa: tiêu đề "Sửa khoản chi", điền sẵn, có nút Xoá.
- Hiện tại bấm vào dòng đang mở chứng từ (📎). Đổi thành: bấm dòng → mở màn sửa; trong màn sửa có nút "Xem chứng từ".
- Mất mạng vẫn sửa được: ghi vào sổ trên máy, đồng bộ sau (đã có sẵn nhờ JsonStore + outbox).

### 2.5 Xung đột
Hai máy cùng sửa một khoản thì **lần sửa sau cùng thắng** (theo HLC), áp cho cả khoản. Không gộp từng trường: đơn giản, dễ hiểu, đủ cho sổ có 1–3 người nhập. Bản bị thua vẫn còn trong nhật ký sổ nên xem lại được.

---

## 3. Tài khoản nhận/chi tiền: công ty / cá nhân, ngân hàng, số tài khoản, ghi nhớ

### 3.1 Dữ liệu — bảng mới `cashAccounts`
```jsonc
{
  "id": "tk_8f3a…",            // ổn định
  "owner": "company",          // "company" | "personal"
  "kind": "bank",              // "bank" | "cash"  (tiền mặt cũng là một "tài khoản" để xem chung một kiểu)
  "bank": "VCB",               // mã ngắn của ngân hàng (danh sách tĩnh trong core, xem 3.2)
  "number": "0071000123456",
  "holder": "CONG TY TNHH ABC", // chủ tài khoản (tuỳ chọn)
  "label": "VCB công ty",      // tên gợi nhớ, tự gợi ý "VCB •3456"
  "openingBalance": 0,         // số dư lúc bắt đầu ghi sổ (tuỳ chọn) → để tính số dư theo tài khoản
  "openingDate": "20260101",
  "archived": false            // ẩn khỏi danh sách chọn, vẫn giữ lịch sử
}
```
- Mỗi khoản thu/chi (bản ghi `payments` / `others`) trỏ đến tài khoản qua trường **`ledgerAccountId`** có sẵn (lý do ở 1.2-C). Trong code bọc lại bằng tên dễ hiểu `accountIdOf(rec)`.
- `cashAccount` (1111/1121/…) vẫn giữ, **suy ra từ tài khoản đã chọn** (bảng 3.3) để định khoản kế toán chạy như cũ.
- Tiền mặt công ty là tài khoản cố định `tk_cash` (không lưu thành bản ghi, luôn có sẵn).
- `CashTxInput` thêm `accountId?: string`. `cashTxRecords` đặt cả `ledgerAccountId` và `cashAccount`.

### 3.2 Danh sách ngân hàng
Thêm file tĩnh `accounting/banks.ts`: khoảng 30 ngân hàng phổ biến ở VN, gồm mã ngắn, tên đầy đủ và mã BIN NAPAS (BIN để sau này làm mã QR VietQR). Có ô "Khác" để tự gõ tên ngân hàng.

### 3.3 Định khoản kế toán (để chế độ đầy đủ vẫn đúng)
| Tài khoản | Thu vào | Chi ra |
|---|---|---|
| Tiền mặt công ty | Nợ 1111 | Có 1111 |
| Ngân hàng công ty | Nợ 1121 | Có 1121 |
| **Ngân hàng cá nhân** (giám đốc / chủ) | Nợ **3388** (giảm nợ phải trả chủ; số dư có thể đảo sang Nợ = chủ đang giữ tiền của công ty) | Có **3388** (công ty nợ chủ khoản đã chi hộ) |

- `posting.ts`: hiện `cashOr()` đổi mọi tài khoản không phải 111/112 về 1121. Phải cho phép `3388` khi khoản đó gắn tài khoản cá nhân.
- "Tiền hiện có" chỉ cộng tài khoản **công ty**. Có thêm một ô riêng "Công ty đang nợ chủ / chủ đang giữ" (số dư 3388).
- **Cảnh báo thuế** (`checks.ts`): hoá đơn mua vào từ 5 triệu đồng trở lên (theo `rulesFor(year).cashVatLimit`) mà trả bằng tài khoản **cá nhân** có thể không được khấu trừ thuế GTGT và không được tính vào chi phí được trừ. Hiện cảnh báo ngay khi nhập, giống cảnh báo trả tiền mặt hiện nay (`tax.ts:154`).

### 3.4 Giao diện nhập (web modal + mobile `CashTxNew`)
Thêm hàng "Ghi vào tài khoản" ngay dưới ô số tiền, gồm các nút chọn bấm một lần:
```
Ghi vào:  [💵 Tiền mặt]  [🏦 VCB •3456 · Công ty]  [👤 TCB •7788 · Cá nhân]  [＋ Thêm]
```
- **＋ Thêm** mở form nhỏ:
  1. Công ty / Cá nhân (công tắc 2 nấc)
  2. Ngân hàng (chọn từ danh sách, gõ để lọc)
  3. Số tài khoản
  4. Chủ tài khoản (tuỳ chọn)
  5. Tên gợi nhớ (tự điền "VCB •3456")

  Lưu xong thì tài khoản mới được chọn luôn và ghi vào sổ (đồng bộ cho máy khác).
- **Nhớ lần dùng trước**: chọn sẵn tài khoản đã dùng gần nhất **theo loại thu / chi**, lưu trên máy (localStorage, không cần đồng bộ). Nếu chưa có thì chọn tài khoản công ty đầu tiên, không có nữa thì chọn Tiền mặt.
- Bỏ lựa chọn cũ "Chuyển khoản / Tiền mặt" (`CASH_ACCOUNTS`) vì đã có hàng chọn tài khoản thay thế.
- Quản lý tài khoản (sửa tên, ẩn, số dư đầu kỳ): trang Thiết lập (web `#/thiet-lap` và mobile Cài đặt), mục "Tài khoản tiền". Không cho xoá hẳn tài khoản đã có giao dịch, chỉ ẩn.

### 3.5 Dữ liệu cũ
- Khoản cũ có `cashAccount = 1111` thì tính vào Tiền mặt.
- Khoản cũ có `1121` mà chưa có `ledgerAccountId` thì xếp vào mục **"Ngân hàng (chưa gán)"**:
  - Nếu sổ chỉ có đúng **một** tài khoản ngân hàng công ty, hiện nút "Gán tất cả cho VCB •3456" (một commit).
  - Nếu không, gán từng khoản qua màn sửa (§2).
- Không tự gán ngầm.

---

## 4. Xem thu/chi theo tài khoản và xem tổng

### 4.1 Core
- `cashJournal(book)` trả thêm `accountId` cho mỗi dòng.
- Thêm `cashByAccount(book, accounts, period)`: với mỗi tài khoản trả số dư đầu kỳ, tổng thu, tổng chi, số dư cuối kỳ (tính từ `openingBalance` + các khoản). Thêm một nhóm "Tổng" cho tài khoản công ty và một nhóm riêng cho tài khoản cá nhân.

### 4.2 Web
- Trên bảng có hàng nút lọc: `[Tổng] [Tiền mặt] [VCB •3456] [TCB •7788 (cá nhân)] [Chưa gán]`.
- Ô "Tiền hiện có" đổi thành bảng nhỏ "Số dư theo tài khoản" (bấm vào dòng nào thì lọc theo tài khoản đó).
- Thêm cột "Tài khoản" trong bảng (thay cho chữ "chuyển khoản" / "tiền mặt" ở dòng phụ).
- Lọc theo kỳ (`Mọi kỳ` / Năm / Quý / Tháng) và ô tìm kiếm vẫn kết hợp được với lọc tài khoản.
- Xuất Excel theo đúng bộ lọc đang chọn (thêm cột Tài khoản).

### 4.3 Mobile (`CashBook.tsx`)
- Dưới công tắc `Tháng này | Tất cả` (task trước) thêm một hàng nút lọc tài khoản cuộn ngang, giống web.
- Thẻ tổng hiển thị theo tài khoản đang chọn, có thêm dòng "Số dư" khi chọn một tài khoản cụ thể.
- Mỗi dòng giao dịch hiện tên tài khoản ngắn ("VCB •3456") ở dòng phụ.

---

## 5. Kiểm thử
- **Core (node test):**
  - sửa số tiền khoản có hoá đơn: thuế GTGT tính lại, thanh toán khớp hoá đơn;
  - sửa đổi loại thu ↔ chi;
  - không sửa được khi kỳ đã khoá;
  - hai máy sửa cùng khoản: sau đồng bộ cả hai máy ra cùng một kết quả, hoá đơn khớp thanh toán (1.2-D);
  - bản ghi có trường lạ, sửa xong trường đó vẫn còn (1.2-C);
  - định khoản tài khoản cá nhân ra 3388;
  - `cashByAccount` tính đúng số dư;
  - máy mới mở sổ có snapshot thì không liệt kê commit cũ (1.2-A, đếm số lần gọi `listCommits` trên Drive giả).
- **hopdongonline `npm test`:** chạy lại toàn bộ (accounting.mjs, accounting-offline.mjs) và thêm kịch bản sửa/xoá trên web.
- **Mobile:** `tsc` + `vite build`. Thử trên máy thật: sửa trên điện thoại → web thấy sau khi đồng bộ, và ngược lại; sửa lúc mất mạng.

## 6. Câu hỏi cần chốt trước khi làm
1. **Định khoản tài khoản cá nhân**: dùng một tài khoản **3388** cho cả hai chiều (đề xuất, đơn giản), hay tách **1388** (chủ đang giữ tiền công ty) / **3388** (công ty nợ chủ)?
2. **Tài khoản cá nhân có cộng vào "Tiền hiện có" không?** Đề xuất: không, hiện ở ô riêng.
3. **Thêm chức năng xoá khoản thu/chi** cùng lúc với sửa? Đề xuất: có.
4. **Bỏ lựa chọn "Chuyển khoản / Tiền mặt"** cũ, thay bằng hàng chọn tài khoản? Đề xuất: có.
5. **Phân quyền sửa**: ai được quyền ghi sổ thì sửa được mọi khoản, hay chỉ sửa khoản do mình nhập? Đề xuất: ai có quyền ghi đều sửa được, và nhật ký sổ ghi lại người sửa.

## 7. Ước lượng
| Phần | Việc |
|---|---|
| §1 A–E | core store: cursor trong snapshot, dọn snapshot, test |
| §2 | core edit/delete + web modal sửa + mobile route sửa |
| §3 | bảng `cashAccounts`, banks.ts, posting 3388, cảnh báo thuế, form chọn/thêm tài khoản (web + mobile), mục Thiết lập |
| §4 | `cashByAccount`, lọc tài khoản web + mobile, Excel |
| §5 | test core + hopdongonline + build mobile |

---

## 8. Trạng thái (2026-12-14) — đã làm theo các đề xuất ở §6
Chốt §6 theo đề xuất: một TK **3388** cho cả hai chiều · TK cá nhân **không** cộng vào "Tiền của công ty" · **có** xoá · **bỏ** lựa chọn "Chuyển khoản / Tiền mặt" · ai có quyền ghi đều sửa được.

| Phần | Trạng thái | File chính |
|---|---|---|
| §1 A cursor trong snapshot (+ `seen`) | xong | `store/ops.ts`, `store/json-store.ts` |
| §1 B dọn snapshot cũ của chính máy (giữ 5) | xong | `store/drive-log.ts` `pruneSnapshots` |
| §1 C/D sửa giữ trường lạ, một commit | xong | `accounting/cashbook.ts` `editCashTx` |
| §1 E bảng `cashAccounts` | xong | `store/ops.ts`, `store/state.ts`, `Book.cashAccounts` |
| §2 sửa / xoá (core + web + mobile) | xong | `cashTxCurrent` / `editCashTx` / `deleteCashTx`; web `accSimpleTxModal(a, flow, edit)`; mobile `/ledger/edit/:base` |
| §3 tài khoản tiền, 3388, cảnh báo, nhớ lần trước | xong | `accounting/banks.ts`, `posting.ts` `PERSONAL_CASH_CODE`, `checks.ts` `PERSONAL_PAY_WARNING`; web `accAccountPicker` / `accAccountModal` / `accAccountsManage`; mobile `components/AccountPicker.tsx` |
| §3.5 gán hàng loạt khoản chưa gán | xong (web) | `assignUnassigned` |
| §4 xem theo tài khoản | xong | `cashAccountSummary`; web hàng lọc + bảng số dư + cột Tài khoản; mobile hàng lọc + số dư |
| §4.2 Xuất Excel theo tài khoản | xong (2026-12-15) | `accounting/book-export.ts`, `accExportModal` |
| §5 test | core `test/task6.test.ts` (8), web `hopdongonline/test/acc-task6.mjs` (trong `npm test`); mobile: `tsc` + `vite build` |

Khác plan:
- Web: quản lý tài khoản ở nút "⚙ Tài khoản" ngay trên trang Nhật ký thu chi (dễ thấy hơn trang Thiết lập). Mobile: mục "Tài khoản tiền" trong Cài đặt như plan.
- Chưa thử trên điện thoại thật và Drive thật (đồng bộ sửa web ↔ điện thoại chỉ thử bằng Drive giả trong test core).
