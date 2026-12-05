# Task 3 — Kế toán đơn giản: hoá đơn, góp vốn, TSCĐ → báo cáo tài chính & hồ sơ thuế (web + mobile)

Phụ thuộc vào [task1.md](task1.md) (`docvault-core`, Drive `drive.file`, PDF, thư mục gốc) và [task2.md](task2.md)
(sổ thu chi trên Google Sheets, tài khoản tiền mặt / ngân hàng).

## 0. Mục tiêu

Công ty nhỏ tự theo dõi sổ sách từ những gì đang có sẵn: **hoá đơn đầu vào, hoá đơn đầu ra, thu chi tiền,
góp vốn của cổ đông, mua tài sản cố định**. Phần mềm tự sinh bút toán và lập:

| Báo cáo | Cho biết | Mẫu (TT 133) |
|---|---|---|
| **Báo cáo tình hình tài chính** (bảng cân đối) | Có gì (tài sản), nợ ai (nợ phải trả), vốn của chủ | B01a-DNN |
| **Báo cáo kết quả kinh doanh** (thu chi / lãi lỗ) | Doanh thu − chi phí = lãi/lỗ trong kỳ | B02-DNN |
| **Báo cáo lưu chuyển tiền tệ** (dòng tiền) | Tiền vào / ra từ kinh doanh, đầu tư, tài chính | B03-DNN (phương pháp trực tiếp) |
| Bảng cân đối tài khoản | Số dư từng tài khoản kế toán, nộp kèm BCTC năm | F01-DNN |
| Thuyết minh BCTC (bản rút gọn) | Chính sách kế toán, TSCĐ, vốn chủ sở hữu… | B09-DNN |

Kèm theo: **sổ cổ đông / thành viên** (vốn cam kết, đã góp, còn thiếu, tỉ lệ sở hữu), **bảng khấu hao**, và
**số liệu kê khai thuế** theo quý / năm. Người dùng (chủ DN, kế toán dịch vụ) kiểm tra, ký số, nộp qua cổng
thuế điện tử. **Phần mềm không tự nộp.**

Nguyên tắc:
- **Người dùng không phải biết Nợ / Có.** Họ nhập sự kiện kinh doanh (hoá đơn, thu tiền, góp vốn…); hệ thống tự
  định khoản theo hệ thống tài khoản TT 133. Ai biết kế toán thì vẫn xem / sửa được bút toán.
- **Không backend, không database riêng**, giống task 2: dữ liệu nằm trong một file Google Sheets của người dùng,
  chứng từ (PDF / XML hoá đơn) nằm trên Drive. Mọi tính toán chạy trong `docvault-core`, nên web và mobile dùng chung logic.
- **Mọi con số trên báo cáo bấm vào được**, đi tới đúng bút toán và chứng từ gốc.

> ⚠️ Mẫu biểu và quy định thuế thay đổi theo thời gian. Plan này dựa trên TT 133/2016/TT-BTC (chế độ kế toán DN
> nhỏ và vừa), TT 45/2013 (khấu hao TSCĐ), NĐ 123/2020 + TT 78/2021 (hoá đơn điện tử), Luật Thuế GTGT,
> Luật Thuế TNDN và NĐ 126/2020 (quản lý thuế). **Trước khi code mục 6–7, cần một kế toán xác nhận mẫu biểu và
> thời hạn hiện hành.** Tách toàn bộ mẫu biểu ra cấu hình (mục 4.5) để đổi mẫu không phải viết lại engine.

---

## 1. Phạm vi

### Làm trong task này
Các lựa chọn dưới đây người dùng **chọn khi thiết lập** (mục 2.1) và lưu trong `_Cong_ty`. Engine và mẫu biểu chạy
theo lựa chọn đó.

| Lựa chọn | Các chế độ (đều hỗ trợ) |
|---|---|
| Chế độ kế toán | **TT 133** (DN nhỏ và vừa) · **TT 132** (DN siêu nhỏ, bộ mẫu riêng `-DNSN`) |
| Loại hình | **Công ty TNHH** (thành viên, phần vốn góp) · **Công ty cổ phần** (cổ đông, số cổ phần × mệnh giá) |
| Hoạt động | **Dịch vụ** (không có giá vốn hàng hoá) · **Thương mại** (có kho, giá vốn) · cả hai |
| Tình trạng | **Mới thành lập** (bắt đầu từ 0) · **Đang hoạt động** (nhập số dư đầu kỳ) |

- Một công ty / một file sổ; năm tài chính theo năm dương lịch (cấu hình được tháng bắt đầu).
- Đồng tiền VND. Ngoại tệ: chỉ ghi số tiền quy đổi theo tỉ giá trên hoá đơn (không đánh giá lại chênh lệch tỉ giá).
- Thuế GTGT **phương pháp khấu trừ**, kê khai **theo quý** (đã chốt, không cần chế độ khác). Thuế suất 0 / 5 / 8 / 10 %,
  không chịu thuế.
- Hàng hoá (chế độ thương mại): **kho đơn giản theo mặt hàng**, lấy từ dòng hàng của hoá đơn XML; giá xuất kho
  **bình quân gia quyền cuối kỳ** (tháng). Xem mục 4.7.
- TSCĐ hữu hình / vô hình, khấu hao **đường thẳng** theo tháng.
- Hai vai trò: **kế toán** (nhập liệu, khoá sổ, lập báo cáo) và **giám đốc** (chỉ xem). Xem mục 6.3.
- Xuất báo cáo và số liệu thuế ra **Excel** (đủ cho giai đoạn này) và PDF để xem / in.

### Để sau (ghi lại, không làm)
- Thuế GTGT trực tiếp, hộ kinh doanh.
- Giá xuất kho FIFO / bình quân tức thời, nhiều kho, sản xuất, giá thành.
- Lương chi tiết (bảng lương, BHXH, thuế TNCN từng người): task này chỉ ghi tổng chi phí lương / các khoản trích.
- **Xuất XML nộp thẳng HTKK**: đã chốt là chưa cần, Excel là đủ.
- Hợp nhất nhiều công ty, nhiều chi nhánh.

---

## 2. User flow

### 2.1 Thiết lập lần đầu (web, mục "Kế toán")
```
B1. Thông tin công ty: tên, MST, địa chỉ, vốn điều lệ đăng ký, ngày thành lập, năm tài chính
    Chọn chế độ (mỗi lựa chọn có một dòng giải thích ngắn, chọn sai thì đổi được trước khi khoá kỳ đầu tiên):
      Chế độ kế toán : ( ) TT 133 – DN nhỏ và vừa      ( ) TT 132 – DN siêu nhỏ
      Loại hình      : ( ) Công ty TNHH                 ( ) Công ty cổ phần
      Hoạt động      : [ ] Dịch vụ                      [ ] Thương mại (mua bán hàng hoá, có kho)
      Tình trạng     : ( ) Mới thành lập                ( ) Đang hoạt động
    Thuế GTGT: khấu trừ, kê khai theo quý (cố định)
B2. Chọn thư mục Drive (mặc định <Root>/Ke_toan/) → tạo file Google Sheets "So_ke_toan"
B3. Cổ đông (cổ phần) hoặc thành viên (TNHH): tên, CCCD/MST, số cổ phần × mệnh giá (hoặc phần vốn) cam kết, hạn góp
B4. Chỉ khi "Đang hoạt động": số dư đầu kỳ
      nhập theo bảng cân đối năm trước, hoặc dán từ Excel; app kiểm tra Tổng tài sản = Tổng nguồn vốn
      chế độ thương mại: thêm tồn kho đầu kỳ theo mặt hàng (số lượng, giá trị)
      đã góp vốn trước đó: nhập số đã góp của từng cổ đông, phải khớp số dư TK 4111
B4'. Chỉ khi "Mới thành lập": bỏ qua B4, mọi số dư bắt đầu từ 0
B6. Mời giám đốc xem: nhập Gmail → chia sẻ quyền xem (mục 6.3)
B5. Liên kết tài khoản tiền: chọn các TK ở sổ Thu chi (task 2) ứng với tiền mặt (111) / ngân hàng (112)
```

### 2.2 Dùng hằng ngày
```
Kế toán ▸ Tổng quan
   Doanh thu, chi phí, lãi/lỗ quý này | Tiền hiện có | Phải thu / phải trả | Thuế GTGT tạm tính quý này
   Việc cần làm: hoá đơn chưa thanh toán, cổ đông chưa góp đủ, hạn nộp tờ khai sắp tới, kỳ chưa khoá

   [＋ Hoá đơn đầu vào]  [＋ Hoá đơn đầu ra]  [＋ Thu / chi khác]  [＋ Góp vốn]  [＋ Tài sản cố định]
```

### 2.3 Nhập hoá đơn (luồng quan trọng nhất)
```
[＋ Hoá đơn đầu vào] hoặc [＋ Hoá đơn đầu ra]
  → Kéo thả file XML hoá đơn điện tử (một hoặc nhiều)  ← nhanh và chính xác nhất
      app đọc: số / ký hiệu / ngày, MST & tên người bán / người mua, từng dòng hàng, thuế suất, tiền thuế, tổng
    hoặc: ảnh / PDF hoá đơn → nhập tay (dùng lại luồng chụp của task 1; OCR để sau)
    hoặc: dán bảng kê Excel tải từ hoadondientu.gdt.gov.vn → nhập hàng loạt (dùng lại bảng của "Lưu hàng loạt")
  → Phân loại khoản (gợi ý theo người bán / lần trước):
      đầu vào: hàng hoá để bán | chi phí (văn phòng, xăng xe, ăn uống, thuê, dịch vụ…) | tài sản cố định | trả trước
      đầu ra : bán hàng | cung cấp dịch vụ | thanh lý tài sản
  → Thanh toán: [Đã trả / đã thu] bằng TK tiền nào, ngày nào   hoặc   [Chưa — ghi công nợ]
  → [Lưu] → PDF + XML lên Drive (Ke_toan/<năm>/Q<n>/Hoa_don_vao|Hoa_don_ra/), 1 dòng vào Sheets, bút toán tự sinh
```
- Chống trùng: khoá = MST người bán + ký hiệu + số hoá đơn. Nhập lại cùng XML thì báo "đã có".
- Cảnh báo theo quy định thuế (để kế toán quyết định, không chặn):
  hoá đơn đầu vào **từ 5 triệu trở lên (đã gồm thuế) trả bằng tiền mặt** thì không được khấu trừ GTGT,
  hoá đơn sai MST công ty, hoá đơn ngày ngoài kỳ đang mở.

### 2.4 Góp vốn
```
[＋ Góp vốn] → chọn cổ đông → số tiền / số cổ phần → ngày → hình thức (tiền mặt / chuyển khoản / tài sản)
  → đính kèm chứng từ (uỷ nhiệm chi, biên bản góp vốn) → [Lưu]
  → Nợ 111/112 (hoặc 211 nếu góp bằng tài sản) / Có 4111
```
Theo loại hình đã chọn:
- **Cổ phần**: cổ đông, số cổ phần × mệnh giá (mặc định 10.000 đ), loại cổ phần (phổ thông; ưu đãi để sau), chuyển
  nhượng cổ phần giữa cổ đông (ghi giảm người bán, ghi tăng người mua, không sinh bút toán tiền của công ty).
- **TNHH**: thành viên, phần vốn góp tính bằng tiền và tỉ lệ %; công ty TNHH một thành viên thì chỉ có một chủ sở hữu.

Trang **Cổ đông / Thành viên**: bảng vốn cam kết, đã góp, còn thiếu, % sở hữu (theo vốn thực góp và theo cam kết), lịch sử góp,
cảnh báo quá hạn góp (Luật Doanh nghiệp 2020: 90 ngày từ ngày cấp GCN ĐKDN). Xuất **sổ đăng ký cổ đông / thành
viên** (Excel / PDF) và **giấy chứng nhận góp vốn** cho từng người.

### 2.5 Tài sản cố định
```
[＋ Tài sản cố định] (hoặc tạo từ một hoá đơn đầu vào đã phân loại "TSCĐ")
  → tên, nhóm (nhà cửa, máy móc, phương tiện vận tải, thiết bị văn phòng, phần mềm…), nguyên giá,
    ngày đưa vào sử dụng, số năm khấu hao (gợi ý khung TT 45 theo nhóm, có kiểm tra min–max), bộ phận sử dụng
  → bảng khấu hao từng tháng hiện ngay
```
- Ngưỡng TSCĐ: nguyên giá **từ 30 triệu đồng** và dùng trên 1 năm. Dưới ngưỡng thì gợi ý ghi **chi phí trả trước
  (242)**, phân bổ dần (tối đa 3 năm).
- Khấu hao tháng = nguyên giá / số tháng sử dụng, làm tròn đồng; **tháng cuối nhận phần lẻ** để tổng khấu hao bằng
  đúng nguyên giá. Tài sản đưa vào sử dụng giữa tháng: tính khấu hao theo số ngày (theo TT 45).
- Ghi giảm: thanh lý / nhượng bán (sinh bút toán 811, 711, 214, 211), hoặc hỏng / mất.
- Xe ô tô chở người dưới 9 chỗ có nguyên giá trên 1,6 tỷ: phần khấu hao trên mức này không được tính vào chi phí được
  trừ khi tính thuế TNDN. App đánh dấu khoản này để điền vào chênh lệch thuế (mục 7.2).

### 2.6 Khoá sổ cuối kỳ (tháng / quý / năm)
```
Kế toán ▸ Khoá sổ Q4/2026
  ☑ Đã nhập đủ hoá đơn đầu vào / đầu ra (đối chiếu số lượng với bảng kê tải từ cổng hoá đơn)
  ☑ Trích khấu hao các tháng trong quý            [Chạy] → sinh bút toán 6422 / 214
  ☑ Phân bổ chi phí trả trước                       [Chạy]
  ☑ Kết chuyển thuế GTGT: khấu trừ 133 với 3331     [Chạy]
  ☑ (Cuối năm) Thuế TNDN phải nộp, kết chuyển lãi/lỗ về 421   [Chạy]
  ☑ Kiểm tra: bảng cân đối khớp, tiền không âm, công nợ hợp lý
  → [Khoá kỳ] → không sửa được chứng từ trong kỳ (mở khoá có ghi lý do vào nhật ký)
  → [Lập báo cáo] → BCTC + số liệu thuế của kỳ, xuất Excel / PDF, lưu bản chốt lên Drive
```

---

## 3. Cấu trúc file Google Sheets `So_ke_toan`

`spreadsheetId` lưu trong `_docvault_config.json`, giống `So_thu_chi`. Mỗi tab có cột **ID** (uuid sinh trên máy)
để chống trùng khi ghi lại từ hàng đợi offline, và cột **Thời điểm ghi / Nguồn**.

| Tab | Mỗi dòng là | Cột chính |
|---|---|---|
| `_Cong_ty` | cấu hình (key / value) | tên, MST, loại hình, vốn điều lệ, năm TC, PP thuế GTGT, mẫu biểu đang dùng, kỳ đã khoá |
| `Co_dong` | một cổ đông / thành viên | ID, tên, loại (cá nhân / tổ chức), CCCD / MST, địa chỉ, cổ phần cam kết, mệnh giá, hạn góp |
| `Gop_von` | một lần góp | ID, ngày, cổ đông, số tiền, số cổ phần, hình thức, TK tiền, chứng từ (link Drive) |
| `Hoa_don_vao` | một hoá đơn mua | ID, ký hiệu, số, ngày, MST bán, tên bán, tiền hàng, thuế suất, tiền thuế, tổng, phân loại, được khấu trừ?, trạng thái thanh toán, link PDF / XML |
| `Hoa_don_ra` | một hoá đơn bán | như trên, phía người mua |
| `Hoa_don_dong` | một dòng hàng của hoá đơn (khi đọc từ XML) | ID hoá đơn, tên hàng, số lượng, đơn giá, thuế suất, thành tiền |
| `Thanh_toan` | một lần trả / thu tiền cho hoá đơn | ID, ngày, hoá đơn, số tiền, TK tiền (liên kết TK ở sổ Thu chi) |
| `TSCD` | một tài sản | ID, tên, nhóm, nguyên giá, ngày sử dụng, số tháng KH, KH luỹ kế đầu kỳ, trạng thái, hoá đơn gốc |
| `Tra_truoc` | một khoản chi phí trả trước | ID, tên, số tiền, ngày bắt đầu, số tháng phân bổ |
| `Thu_chi_khac` | thu / chi không có hoá đơn (lương, BHXH, nộp thuế, lãi ngân hàng, phí NH…) | ID, ngày, loại, số tiền, TK tiền, phân loại |
| `But_toan` | một dòng Nợ hoặc Có | ID bút toán, ngày, số CT, diễn giải, TK, Nợ, Có, đối tượng, nguồn (ID dòng gốc), tự sinh? |
| `So_du_dau_ky` | số dư đầu kỳ của một tài khoản | TK, Nợ, Có, đối tượng |
| `Nhat_ky` | một thao tác quan trọng | thời điểm, người dùng, thao tác (khoá / mở khoá kỳ, sửa bút toán tự sinh, xoá) |

- **Các tab nghiệp vụ là nguồn dữ liệu gốc.** `But_toan` được **sinh lại** từ các tab đó, chỉ trừ các dòng tự sửa tay
  (`tu_sinh = FALSE`). Nhờ vậy sửa một hoá đơn thì bút toán, báo cáo, số dư đều đúng theo.
- Báo cáo **không lưu thành công thức trong Sheets**: app tính rồi ghi bản chốt ra tab `BC_<kỳ>` (chỉ giá trị) và file
  Excel / PDF trên Drive. Người mở Sheets vẫn đọc được, và engine chỉ có một chỗ tính.
- Liên kết với task 2: mỗi TK ở `So_thu_chi` gắn với 1111 (tiền mặt) hoặc 1121 (ngân hàng, kèm số tài khoản). Giao dịch
  thu chi ở task 2 có phân loại sẽ được đưa vào `Thu_chi_khac`, không phải nhập hai lần. Thanh toán hoá đơn ghi ngược
  lại một dòng vào sổ thu chi của TK tương ứng.

---

## 4. Engine kế toán (`packages/docvault-core/src/accounting/`)

TypeScript thuần, không phụ thuộc trình duyệt, có unit test như `ledger/`.

### 4.1 Hệ thống tài khoản (TT 133, phần dùng tới)
`111, 112, 131, 133, 138, 141, 152, 153, 154, 156, 211, 214, 242, 331, 333 (3331, 3334, 3335, 3338…), 334, 338, 341,
411 (4111, 4112), 421 (4211, 4212), 511, 515, 632, 635, 642 (6421, 6422), 711, 811, 821, 911`.
Danh mục nằm trong `chart.ts` (mã, tên, loại: tài sản / nợ / vốn / doanh thu / chi phí, số dư bên Nợ hay Có).

### 4.2 Bút toán: kiểu dữ liệu và bất biến
```ts
interface JournalLine { account: string; debit: number; credit: number; party?: string }   // VND nguyên, không số lẻ
interface JournalEntry { id: string; date: string; docNo: string; memo: string; lines: JournalLine[]; source: { tab: string; id: string }; auto: boolean }
```
- Mỗi bút toán phải **cân** (tổng Nợ = tổng Có). Không cân thì báo lỗi, không ghi.
- Tiền là số nguyên VND, cộng trừ bằng `number` an toàn tới 9 triệu tỷ. Làm tròn **chỉ một lần**, tại chỗ tính thuế và
  khấu hao, theo quy tắc ghi rõ trong code.

### 4.3 Quy tắc định khoản tự động (`posting.ts`)
| Sự kiện | Bút toán |
|---|---|
| HĐ đầu vào: chi phí | Nợ 642x (theo phân loại) + Nợ 1331 (nếu được khấu trừ) / Có 331 |
| HĐ đầu vào: hàng hoá | Nợ 156 + Nợ 1331 / Có 331 |
| HĐ đầu vào: TSCĐ | Nợ 211 + Nợ 1332 / Có 331 → và tạo dòng ở `TSCD` |
| HĐ đầu vào: trả trước (CCDC, dưới 30 triệu) | Nợ 242 + Nợ 1331 / Có 331 |
| Trả tiền cho người bán | Nợ 331 / Có 111·112 |
| HĐ đầu ra | Nợ 131 / Có 511 + Có 33311 |
| Giá vốn hàng bán | Nợ 632 / Có 156, tính khi khoá tháng theo bình quân gia quyền (mục 4.7) |
| Thu tiền khách | Nợ 111·112 / Có 131 |
| Góp vốn | Nợ 111·112 (hoặc 211 góp bằng tài sản) / Có 4111 |
| Khấu hao tháng | Nợ 6422 (hoặc 6421 / 154 theo bộ phận) / Có 214 |
| Phân bổ trả trước | Nợ 642x / Có 242 |
| Lương, BHXH (tổng) | Nợ 642x / Có 334, 338 → trả: Nợ 334, 338 / Có 111·112 |
| Nộp thuế | Nợ 333x / Có 112 |
| Lãi tiền gửi, phí ngân hàng | Nợ 112 / Có 515 · Nợ 642x / Có 112 |
| Thanh lý TSCĐ | Nợ 214 + Nợ 811 / Có 211 · Nợ 131·111 / Có 711 + Có 33311 |
| Khấu trừ GTGT cuối kỳ | Nợ 33311 / Có 133 (bằng số nhỏ hơn giữa hai bên) |
| Thuế TNDN | Nợ 821 / Có 3334 |
| Kết chuyển cuối năm | 511, 515, 711 → 911; 632, 642, 635, 811, 821 → 911; 911 → 4212 |

Bảng **phân loại chi phí → tài khoản** dùng chung type tag của task 1 / task 2 (`an_uong` → 6422, `xang` → 6421 hoặc
6422…). Người dùng sửa được ánh xạ này trong cấu hình.

### 4.4 Sổ và báo cáo (`reports/`)
- `trialBalance(entries, opening, from, to)`: số dư đầu kỳ, phát sinh Nợ / Có, số dư cuối kỳ của từng TK (F01-DNN).
  Kiểm tra tổng Nợ = tổng Có ở cả 3 cột.
- `balanceSheet(tb)` → B01a-DNN · `incomeStatement(tb)` → B02-DNN · `cashFlowDirect(entries)` → B03-DNN.
- Dòng tiền theo **phương pháp trực tiếp**: mỗi bút toán có 111 / 112 được gắn mã dòng (thu bán hàng, trả người bán,
  trả lương, nộp thuế, mua TSCĐ, góp vốn, vay / trả nợ vay…) theo TK đối ứng. Kiểm tra: tiền đầu kỳ + lưu chuyển thuần
  = tiền cuối kỳ (khớp số dư 111 + 112).
- Sổ chi tiết: sổ cái từng TK, sổ chi tiết công nợ theo đối tượng (131, 331), sổ quỹ, sổ TSCĐ, bảng khấu hao, sổ cổ đông.
- Bảng kê hoá đơn mua vào / bán ra theo thuế suất (đầu vào cho tờ khai GTGT).

### 4.5 Mẫu biểu là dữ liệu, không phải code
Mỗi báo cáo là một file JSON trong `accounting/templates/<chế độ>/`: danh sách chỉ tiêu (mã số, tên, cách tính =
"số dư Nợ cuối kỳ TK 111+112", "tổng các mã 110..150"…). Engine chỉ đọc mẫu và tính. Khi Bộ Tài chính đổi mẫu thì
thêm một thư mục mẫu mới (`tt133-v2/`), không sửa engine. Kỳ báo cáo nào dùng mẫu nào được lưu trong `_Cong_ty`.

Hai bộ mẫu làm trong task này:

| | `tt133/` (DN nhỏ và vừa) | `tt132/` (DN siêu nhỏ) |
|---|---|---|
| Hệ thống tài khoản | như mục 4.1 | rút gọn theo TT 132 (cùng engine, danh mục khác) |
| Báo cáo | B01a-DNN, B02-DNN, B03-DNN, B09-DNN, F01-DNN | bộ mẫu `-DNSN` (ít báo cáo, chỉ tiêu gọn hơn) |
| Sổ sách | sổ cái, sổ chi tiết | sổ gọn theo TT 132 |

Danh sách mẫu và chỉ tiêu chính xác của TT 132 do kế toán xác nhận ở K1. Engine giữ nguyên, chỉ khác danh mục tài
khoản và file mẫu. Nếu TT 132 không bắt buộc báo cáo lưu chuyển tiền tệ, app **vẫn lập B03 để quản trị**, nhưng ghi
"không nộp" trên trang Báo cáo.

Chữ trên báo cáo đổi theo loại hình: "Vốn góp của chủ sở hữu" / "Vốn đầu tư của chủ sở hữu", "thành viên" / "cổ đông",
"phần vốn góp" / "cổ phần". Thuyết minh vốn chủ sở hữu lấy số liệu từ sổ cổ đông (mục 2.4).

### 4.7 Kho hàng (chế độ thương mại)
- Mặt hàng sinh tự động từ dòng hàng của hoá đơn đầu vào (tên + đơn vị tính). Người dùng gộp được các tên khác nhau
  của cùng một mặt hàng ("Giấy A4 Double A" = "Giay A4 DA").
- Nhập kho từ hoá đơn đầu vào (Nợ 156). Xuất kho từ dòng hàng của hoá đơn đầu ra.
- Giá xuất: **bình quân gia quyền cuối tháng** = (giá trị tồn đầu + nhập trong tháng) / (số lượng tồn đầu + nhập).
  Lúc khoá tháng, app tính giá vốn cho mọi lần xuất trong tháng và sinh bút toán Nợ 632 / Có 156.
- Hoá đơn đầu ra không nhận ra mặt hàng (hoặc bán vượt tồn) thì đưa vào danh sách "cần xử lý" trước khi khoá tháng,
  không đoán.
- Báo cáo: **bảng nhập – xuất – tồn** theo mặt hàng và theo tháng; số dư cuối kỳ phải khớp TK 156.
- Công ty chỉ làm dịch vụ thì ẩn toàn bộ phần này.
- Tab Sheets thêm: `Mat_hang` (ID, tên, ĐVT, tên gọi khác), `Kho_phat_sinh` (ID, ngày, mặt hàng, nhập / xuất, số lượng,
  đơn giá, chứng từ).

### 4.6 Kiểm thử
- Bộ dữ liệu mẫu cho một công ty giả 1 năm (khoảng 40 nghiệp vụ). Kết quả kỳ vọng của BCTC do kế toán lập tay; test
  so sánh từng chỉ tiêu.
- Bất biến kiểm cho mọi bộ dữ liệu: mọi bút toán cân; bảng cân đối tài khoản cân; Tổng tài sản = Tổng nguồn vốn; tiền
  trên B03 khớp B01a; lãi sau thuế trên B02 khớp phần thay đổi của 421; tổng khấu hao từng tài sản = nguyên giá.
- Đọc XML hoá đơn: bộ file mẫu từ vài nhà cung cấp HĐĐT phổ biến (cấu trúc theo TT 78; chênh lệch nhỏ giữa các nhà
  cung cấp, ví dụ tên thẻ thuế suất "KCT", "KKKNT", "8%").

---

## 5. Thuế

### 5.1 Thuế GTGT (kê khai quý, mẫu 01/GTGT)
App tính sẵn các chỉ tiêu chính của tờ khai:
- [23][24] tổng tiền hàng và thuế GTGT **đầu vào**; [25] thuế được khấu trừ (loại trừ HĐ ≥ 5 triệu trả tiền mặt và
  các khoản đánh dấu không được khấu trừ).
- [29]→[33] doanh thu **bán ra** theo nhóm không chịu thuế / 0 % / 5 % / 8 % / 10 % và thuế tương ứng.
- [22] thuế còn được khấu trừ kỳ trước chuyển sang; số phải nộp hoặc còn được khấu trừ chuyển kỳ sau.
- Kèm bảng kê hoá đơn mua vào / bán ra để đối chiếu.
- Xuất: Excel trình bày đúng thứ tự chỉ tiêu để điền vào HTKK / iHTKK.

### 5.2 Thuế TNDN
- **Tạm nộp theo quý**: lợi nhuận luỹ kế × thuế suất (20 %, hoặc mức ưu đãi trong cấu hình), hiện số tạm nộp còn thiếu
  và nhắc nghĩa vụ tạm nộp đủ tối thiểu theo tỉ lệ quy định khi quyết toán năm.
- **Quyết toán năm** (03/TNDN): lợi nhuận kế toán ± chênh lệch (chi phí không được trừ: chi không có hoá đơn hợp lệ,
  khấu hao phần vượt mức của ô tô, chi phạt…) → thu nhập tính thuế → thuế phải nộp; chuyển lỗ các năm trước (tối đa 5 năm).
- Các khoản "không được trừ" được đánh dấu ngay lúc nhập chứng từ, nên cuối năm không phải lục lại.

### 5.3 Lịch nộp (hiện ở Tổng quan, có nhắc trước)
| Việc | Kỳ | Hạn (theo quy định hiện hành, cần xác nhận) |
|---|---|---|
| Tờ khai GTGT | quý | ngày cuối tháng đầu của quý sau |
| Tạm nộp thuế TNDN | quý | ngày 30 tháng đầu của quý sau |
| BCTC năm + quyết toán TNDN | năm | ngày cuối tháng thứ 3 sau khi kết thúc năm tài chính |
| Lệ phí môn bài | năm | 30/01 |
| Báo cáo tình hình sử dụng hoá đơn | quý | chỉ khi còn dùng hoá đơn đặt in |

Hạn rơi vào ngày nghỉ thì lùi sang ngày làm việc kế tiếp. Danh sách ngày nghỉ nằm trong cấu hình theo năm.

---

## 6. Giao diện

### 6.1 Web (làm chính, vì kế toán làm trên máy tính)
Menu mới **Kế toán**, gồm các trang:
`Tổng quan` · `Hoá đơn vào` · `Hoá đơn ra` · `Thu chi khác` · `Cổ đông & góp vốn` · `Tài sản cố định` · `Bút toán` ·
`Báo cáo` · `Thuế` · `Khoá sổ` · `Thiết lập kế toán`.
- Danh sách hoá đơn dạng bảng như trang **Lưu hàng loạt** (sửa nhanh trên ô, lọc theo kỳ / trạng thái / người bán, tổng
  ở chân bảng).
- Trang **Báo cáo**: chọn kỳ (tháng / quý / năm, so sánh với kỳ trước); 3 báo cáo thành 3 tab; bấm vào một chỉ tiêu thì
  mở danh sách bút toán tạo nên nó. Nút **Xuất Excel**, **Xuất PDF**, **Lưu bản chốt lên Drive**.
- Kỳ đã khoá có nhãn 🔒. Sửa chứng từ trong kỳ đã khoá thì phải mở khoá (ghi nhật ký).

### 6.2 Mobile (Doc Vault)
Không làm sổ sách đầy đủ trên điện thoại. Chỉ làm:
- **Chụp hoá đơn đầu vào** (luồng task 1) → lưu vào `Hoa_don_vao` ở trạng thái "chờ kế toán xử lý", có ảnh/PDF.
- Xem **Tổng quan**: lãi/lỗ, tiền, thuế quý này, việc cần làm.
- Xem **cổ đông & góp vốn**, ghi nhận một lần góp vốn kèm ảnh uỷ nhiệm chi.

### 6.3 Ai được làm gì: kế toán dùng, giám đốc xem
Không có hệ thống tài khoản riêng. Quyền dựa vào quyền chia sẻ file Sheets / thư mục Drive của Google, và app tự nhận
vai trò theo quyền đó khi mở sổ.

| | **Kế toán** (quyền Editor) | **Giám đốc** (quyền Viewer) |
|---|---|---|
| Nhập / sửa hoá đơn, thu chi, góp vốn, TSCĐ, kho | ✓ | — |
| Khoá / mở khoá kỳ, lập và chốt báo cáo | ✓ | — |
| Xem Tổng quan, báo cáo, sổ cổ đông, công nợ, thuế phải nộp | ✓ | ✓ |
| Bấm từ báo cáo xuống bút toán và chứng từ gốc | ✓ | ✓ |
| Tải Excel / PDF báo cáo đã chốt | ✓ | ✓ |
| Chụp hoá đơn trên điện thoại gửi kế toán (trạng thái "chờ xử lý") | ✓ | ✓ (Giám đốc chỉ ghi được vào hộp thư này) |

- Thiết lập B6: kế toán nhập Gmail giám đốc → app chia sẻ quyền **xem** file sổ và thư mục chứng từ.
- Giao diện giám đốc gọn hơn: một trang **Tổng quan cho giám đốc** (doanh thu, lãi/lỗ, tiền, phải thu / phải trả, thuế
  sắp nộp, so với kỳ trước và cùng kỳ năm trước, biểu đồ theo tháng) cùng các báo cáo đã chốt. Không hiện nút nhập liệu.
- Giám đốc gửi hoá đơn từ điện thoại: không ghi được vào file sổ (chỉ có quyền xem), nên ảnh được lưu vào thư mục
  `Ke_toan/Cho_xu_ly/` trên Drive của chính giám đốc rồi chia sẻ cho kế toán. Ở web, kế toán thấy chúng trong mục
  "Hoá đơn chờ xử lý".
- Mỗi báo cáo có nhãn **"Bản nháp"** (kỳ chưa khoá) hoặc **"Đã chốt ngày … bởi …"**, để giám đốc biết số nào là số chính thức.

---

## 7. Các bước triển khai (mỗi bước chạy được, có test)

| Bước | Nội dung | Xong khi |
|---|---|---|
| **K1** | Engine: danh mục TK, bút toán, bảng cân đối TK, B01a / B02 / B03 từ mẫu JSON (`tt133/` trước); 4 bộ dữ liệu giả 1 năm: TNHH dịch vụ mới thành lập · cổ phần thương mại đang hoạt động · TT 132 dịch vụ · TT 132 thương mại | Test so sánh từng chỉ tiêu với kết quả kế toán lập tay; mọi bất biến (4.6) đạt |
| **K2** | Sheets `So_ke_toan` (tạo, đọc, ghi, chống trùng), thiết lập công ty với các lựa chọn chế độ, số dư đầu kỳ | Tạo sổ ở cả 2 tình trạng; nhập số dư đầu, bảng cân đối đầu kỳ cân |
| **K3** | Hoá đơn vào / ra: nhập tay, đọc XML, dán bảng kê, phân loại, thanh toán, công nợ, lưu chứng từ lên Drive | Nhập 50 XML mẫu đúng 100 %; công nợ 131 / 331 khớp |
| **K4** | Cổ đông (cổ phần) / thành viên (TNHH), góp vốn, sổ đăng ký, giấy chứng nhận góp vốn | % sở hữu và số còn phải góp đúng ở cả 2 loại hình; xuất được sổ |
| **K5** | TSCĐ, khấu hao, chi phí trả trước, thanh lý | Bảng khấu hao khớp tính tay; tổng KH = nguyên giá |
| **K5b** | Kho đơn giản (chế độ thương mại): mặt hàng, nhập – xuất – tồn, giá bình quân cuối tháng | Tồn kho cuối kỳ khớp TK 156; giá vốn khớp tính tay |
| **K6** | Khoá sổ, kết chuyển, trang Báo cáo, xuất Excel / PDF, bản chốt lên Drive; thêm bộ mẫu `tt132/` | BCTC năm của cả 4 bộ dữ liệu mẫu đúng; Excel đúng mẫu của từng chế độ |
| **K7** | Thuế: chỉ tiêu 01/GTGT quý, TNDN tạm nộp và quyết toán, lịch nộp & nhắc, xuất Excel | Số liệu tờ khai khớp kế toán làm tay trên cùng dữ liệu |
| **K8** | Vai trò kế toán / giám đốc: tự nhận vai trò theo quyền Sheets, mời giám đốc, Tổng quan cho giám đốc, nhãn nháp / đã chốt | Tài khoản Viewer không thấy nút nhập liệu; xem được mọi báo cáo đã chốt |
| **K9** | Mobile: chụp hoá đơn đầu vào (kế toán ghi thẳng vào sổ, giám đốc gửi vào "chờ xử lý"), Tổng quan, góp vốn | Hoá đơn chụp trên điện thoại hiện ở web đúng chỗ theo vai trò |
| **K10** | Liên kết sổ Thu chi (task 2) hai chiều, kiểm thử E2E toàn luồng, tài liệu hướng dẫn cho kế toán và giám đốc | Một quý dữ liệu thật của PSI chạy trọn vẹn, kế toán duyệt |

Thứ tự ưu tiên: K1 → K3 → K6 cho ra BCTC sớm nhất. K4, K5, K5b xen vào trước K6 vì bảng cân đối cần chúng.
`tt133/` làm trước; `tt132/` thêm ở K6, khi engine đã ổn định.

---

## 8. Rủi ro và cách giảm

| Rủi ro | Cách giảm |
|---|---|
| Số liệu sai dẫn tới nộp thuế sai | Kế toán duyệt trước khi nộp; mọi con số truy được về chứng từ; bất biến kiểm tự động; ghi rõ trên báo cáo "Lập bởi phần mềm, cần kế toán kiểm tra" |
| Quy định / mẫu biểu thay đổi | Mẫu biểu là JSON có phiên bản (4.5); ngưỡng (30 triệu TSCĐ, 5 triệu tiền mặt, 1,6 tỷ ô tô, 20 % TNDN) để trong cấu hình theo năm |
| Người dùng sửa tay trong Google Sheets làm hỏng dữ liệu | Kiểm tra cấu trúc khi mở sổ; báo dòng lỗi thay vì tính sai; bảo vệ (protect) các tab hệ thống bằng Sheets API |
| Sheets chậm khi nhiều dòng | Một công ty nhỏ khoảng vài nghìn chứng từ / năm, đọc theo khoảng ô và cache trên máy; quá ngưỡng thì tách sổ theo năm (`So_ke_toan_2027`) |
| XML hoá đơn khác nhau giữa các nhà cung cấp | Bộ đọc chịu lỗi, luôn cho người dùng xem lại trước khi lưu; bộ file mẫu trong test |
| Dữ liệu tài chính nhạy cảm | Chỉ nằm trong Drive / Sheets của công ty (quyền `drive.file`); không gửi đi đâu; xuất file có ghi người lập và thời điểm |

---

## 9. Đã chốt (2026-12-02)
| # | Câu hỏi | Quyết định | Ảnh hưởng tới plan |
|---|---|---|---|
| 1 | Chế độ kế toán | **Cả TT 133 và TT 132**, người dùng chọn | 2 bộ mẫu `tt133/`, `tt132/` (mục 4.5) |
| 2 | Loại hình | **Cả TNHH và cổ phần**, người dùng chọn | Sổ thành viên / sổ cổ đông, chữ trên báo cáo đổi theo (2.4, 4.5) |
| 3 | Thuế GTGT | **Khấu trừ, kê khai theo quý** | Không làm phương pháp trực tiếp |
| 4 | Dịch vụ hay hàng hoá | **Cả hai** | Thêm kho đơn giản, giá bình quân cuối tháng (4.7, K5b) |
| 5 | Mới thành lập / đang hoạt động | **Cả hai**, người dùng chọn | Bước số dư đầu kỳ chỉ hiện khi đang hoạt động (2.1) |
| 6 | Người dùng | **Kế toán dùng, giám đốc xem** | Vai trò theo quyền Google, Tổng quan cho giám đốc (6.3, K8) |
| 7 | Nộp thuế | **Xuất Excel là đủ** | Không làm XML HTKK |

Còn mở: **kế toán nào** lập tay kết quả kỳ vọng cho 4 bộ dữ liệu mẫu ở K1 và xác nhận mẫu biểu TT 132 / TT 133 hiện hành.

---

## 10. Tiến độ (cập nhật 2026-12-02)

| Bước | Trạng thái |
|---|---|
| K1 engine | ✅ `packages/docvault-core/src/accounting/`, 68 test đạt. Số kỳ vọng của 4 bộ dữ liệu do người viết code tính, **chưa có kế toán đối chiếu** |
| K2 sổ Sheets, thiết lập | ✅ engine + web (`#/acc/setup`: tạo sổ, chế độ, số dư đầu kỳ, tồn kho đầu kỳ) |
| K3 hoá đơn | ✅ web `#/acc/in`, `#/acc/out`: kéo thả XML (tự nhận vào/ra theo MST), nhập tay có dòng hàng, dán bảng kê, phân loại, thanh toán, công nợ, chống trùng, cảnh báo; `#/acc/other` thu chi khác |
| K4 vốn góp | ✅ web `#/acc/capital`: TNHH / CP, góp tiền / tài sản, chuyển nhượng, sổ đăng ký (Excel / in), giấy chứng nhận (in → PDF) |
| K5, K5b | ✅ web `#/acc/assets` (TSCĐ, trả trước, ghi giảm, bảng khấu hao), `#/acc/stock` (nhập – xuất – tồn, gộp tên mặt hàng) |
| K6 | ✅ web `#/acc/journal` (bút toán, sổ cái, bút toán tay), `#/acc/reports` (B01/B02/B03/F01/B09, bấm xuống bút toán → chứng từ, Excel, in PDF, bản chốt), `#/acc/close` (kiểm tra, khoá / mở khoá có lý do) |
| K7 thuế | Engine xong; **chưa có trang Thuế** (chỉ hiện số GTGT ở Tổng quan / Khoá sổ) |
| K8 vai trò | Một phần: nhận vai trò theo quyền Sheets, ẩn nút nhập liệu, mời giám đốc xem. Chưa có “Tổng quan cho giám đốc” riêng, biểu đồ |
| K9 mobile | Chưa làm |
| K10 | Chưa: ghi ngược thanh toán sang sổ Thu chi, nút lấy giao dịch từ sổ Thu chi, chạy với Google thật |

Ghi chú: PDF xuất bằng hộp thoại in của trình duyệt (“Lưu dưới dạng PDF”). Kiểm thử web: `hopdongonline/test/accounting.mjs` (Chromium + Google giả lập).
