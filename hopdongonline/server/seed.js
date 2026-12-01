'use strict';
// Mẫu hợp đồng hệ thống. Cú pháp:
//   "^ "  dòng căn giữa        "# "  tiêu đề lớn căn giữa
//   "## " tên điều khoản       **đậm**
//   {{Tên trường}} là chỗ cần điền; các trường "… bên A/B" được tự điền từ hồ sơ công ty / đối tác.

const HEADER = `^ **CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM**
^ **Độc lập - Tự do - Hạnh phúc**
^ ---------------`;

const PARTY = (x, role) => `**BÊN ${x}${role ? ` (${role})` : ''}: {{Tên bên ${x}}}**
Địa chỉ: {{Địa chỉ bên ${x}}}
Mã số thuế: {{Mã số thuế bên ${x}}}
Điện thoại: {{Điện thoại bên ${x}}}
Đại diện: Ông/Bà {{Đại diện bên ${x}}} - Chức vụ: {{Chức vụ bên ${x}}}`;

const CLOSING = `Hợp đồng có hiệu lực kể từ ngày ký. Hợp đồng được lập thành 02 (hai) bản có giá trị pháp lý như nhau, mỗi bên giữ 01 (một) bản.`;

module.exports = [
  {
    name: 'Hợp đồng lao động',
    category: 'Lao động',
    department: 'Nhân sự',
    description: 'Hợp đồng lao động xác định hoặc không xác định thời hạn theo Bộ luật Lao động 2019.',
    content: `${HEADER}

# HỢP ĐỒNG LAO ĐỘNG
^ Số: {{Số hợp đồng}}

Căn cứ Bộ luật Lao động số 45/2019/QH14 và các văn bản hướng dẫn thi hành;
Căn cứ nhu cầu và năng lực của hai bên.

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

**BÊN A (Người sử dụng lao động): {{Tên bên A}}**
Địa chỉ: {{Địa chỉ bên A}}
Mã số thuế: {{Mã số thuế bên A}}
Điện thoại: {{Điện thoại bên A}}
Đại diện: Ông/Bà {{Đại diện bên A}} - Chức vụ: {{Chức vụ bên A}}

**BÊN B (Người lao động): Ông/Bà {{Tên bên B}}**
Ngày sinh: {{Ngày sinh người lao động}}
Số CCCD: {{Số CCCD người lao động}}, cấp ngày {{Ngày cấp CCCD}}
Địa chỉ thường trú: {{Địa chỉ bên B}}
Điện thoại: {{Điện thoại bên B}}

Hai bên thoả thuận ký kết hợp đồng lao động với các điều khoản sau:

## Điều 1. Công việc và địa điểm làm việc
1.1. Loại hợp đồng: {{Loại hợp đồng lao động}}.
1.2. Thời hạn: từ ngày {{Ngày bắt đầu làm việc}} đến ngày {{Ngày kết thúc hợp đồng}}.
1.3. Chức danh, vị trí công việc: {{Chức danh công việc}}.
1.4. Địa điểm làm việc: {{Địa điểm làm việc}}.
1.5. Công việc phải làm: theo bản mô tả công việc và sự phân công của người quản lý trực tiếp.

## Điều 2. Thời giờ làm việc, nghỉ ngơi
2.1. Thời giờ làm việc: 08 giờ/ngày, không quá 48 giờ/tuần, theo nội quy lao động của Bên A.
2.2. Bên B được nghỉ hằng tuần, nghỉ lễ, Tết, nghỉ hằng năm và nghỉ việc riêng theo quy định của pháp luật lao động và nội quy của Bên A.

## Điều 3. Tiền lương và chế độ
3.1. Mức lương chính: {{Mức lương}} đồng/tháng.
3.2. Phụ cấp và các khoản bổ sung khác: {{Phụ cấp}}.
3.3. Hình thức trả lương: chuyển khoản, vào ngày {{Ngày trả lương}} hằng tháng.
3.4. Chế độ nâng lương, tiền thưởng: theo quy chế của Bên A.
3.5. Bảo hiểm xã hội, bảo hiểm y tế, bảo hiểm thất nghiệp: hai bên tham gia và đóng theo quy định của pháp luật.

## Điều 4. Quyền và nghĩa vụ của Bên B
4.1. Được trả lương đầy đủ, đúng hạn; được bảo đảm an toàn, vệ sinh lao động và các chế độ theo hợp đồng này.
4.2. Hoàn thành công việc được giao; chấp hành nội quy lao động, quy trình làm việc và sự điều hành hợp pháp của Bên A.
4.3. Bảo vệ tài sản, bí mật kinh doanh, bí mật công nghệ của Bên A trong và sau thời gian làm việc.

## Điều 5. Quyền và nghĩa vụ của Bên A
5.1. Điều hành, phân công công việc; khen thưởng, xử lý kỷ luật lao động theo nội quy và quy định của pháp luật.
5.2. Bảo đảm việc làm, thanh toán đầy đủ và đúng hạn các chế độ đã cam kết với Bên B.

## Điều 6. Chấm dứt hợp đồng
Việc chấm dứt hợp đồng lao động, thời hạn báo trước và trách nhiệm của mỗi bên khi chấm dứt được thực hiện theo quy định của Bộ luật Lao động.

## Điều 7. Điều khoản thi hành
7.1. Những vấn đề không ghi trong hợp đồng này được áp dụng theo nội quy lao động, thoả ước lao động tập thể (nếu có) và quy định của pháp luật lao động.
7.2. ${CLOSING}`,
  },
  {
    name: 'Hợp đồng mua bán hàng hoá',
    category: 'Mua bán',
    department: 'Kinh doanh',
    description: 'Hợp đồng bán hàng giữa hai doanh nghiệp: hàng hoá, giá, giao nhận, thanh toán, bảo hành.',
    content: `${HEADER}

# HỢP ĐỒNG MUA BÁN HÀNG HOÁ
^ Số: {{Số hợp đồng}}

Căn cứ Bộ luật Dân sự số 91/2015/QH13;
Căn cứ Luật Thương mại số 36/2005/QH11;
Căn cứ nhu cầu và khả năng của hai bên.

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

${PARTY('A', 'Bên bán')}

${PARTY('B', 'Bên mua')}

Hai bên thống nhất ký kết hợp đồng với các điều khoản sau:

## Điều 1. Hàng hoá
1.1. Bên A đồng ý bán và Bên B đồng ý mua hàng hoá sau: {{Tên hàng hoá, quy cách, số lượng}}.
1.2. Chất lượng: hàng mới 100%, đúng quy cách, tiêu chuẩn của nhà sản xuất và có đầy đủ chứng từ hợp lệ.

## Điều 2. Giá trị hợp đồng
2.1. Tổng giá trị hợp đồng: {{Giá trị hợp đồng}} đồng (Bằng chữ: {{Giá trị bằng chữ}}).
2.2. Giá trên {{Đã/chưa bao gồm thuế GTGT}} thuế giá trị gia tăng.

## Điều 3. Giao nhận hàng hoá
3.1. Thời gian giao hàng: {{Thời gian giao hàng}}.
3.2. Địa điểm giao hàng: {{Địa điểm giao hàng}}.
3.3. Chi phí vận chuyển, bốc xếp do {{Bên chịu phí vận chuyển}} chịu.
3.4. Khi nhận hàng, hai bên lập biên bản giao nhận. Quyền sở hữu và rủi ro đối với hàng hoá chuyển sang Bên B kể từ thời điểm ký biên bản giao nhận.

## Điều 4. Thanh toán
4.1. Hình thức: chuyển khoản vào tài khoản của Bên A số {{Số tài khoản bên A}} tại {{Ngân hàng bên A}}.
4.2. Tiến độ thanh toán: {{Tiến độ thanh toán}}.
4.3. Bên A xuất hoá đơn giá trị gia tăng hợp lệ cho Bên B theo từng đợt giao hàng.

## Điều 5. Bảo hành
Hàng hoá được bảo hành {{Thời hạn bảo hành}} kể từ ngày giao nhận, theo điều kiện bảo hành của nhà sản xuất.

## Điều 6. Trách nhiệm do vi phạm hợp đồng
6.1. Bên chậm giao hàng hoặc chậm thanh toán chịu phạt {{Mức phạt chậm (%/ngày)}}%/ngày trên giá trị phần nghĩa vụ chậm thực hiện, tổng mức phạt không quá 8% giá trị phần nghĩa vụ bị vi phạm.
6.2. Bên vi phạm phải bồi thường thiệt hại thực tế, trực tiếp phát sinh cho bên bị vi phạm theo quy định của pháp luật.

## Điều 7. Bất khả kháng
Bên gặp sự kiện bất khả kháng được miễn trách nhiệm với điều kiện thông báo bằng văn bản cho bên kia trong vòng 07 ngày kể từ khi sự kiện xảy ra.

## Điều 8. Giải quyết tranh chấp
Mọi tranh chấp phát sinh trước hết được giải quyết bằng thương lượng. Nếu không thương lượng được, tranh chấp được đưa ra Toà án nhân dân có thẩm quyền để giải quyết.

## Điều 9. Điều khoản chung
9.1. Mọi sửa đổi, bổ sung hợp đồng phải được lập thành văn bản và có chữ ký của hai bên.
9.2. ${CLOSING}`,
  },
  {
    name: 'Hợp đồng dịch vụ',
    category: 'Dịch vụ',
    department: 'Kinh doanh',
    description: 'Hợp đồng cung cấp dịch vụ: phạm vi công việc, phí, nghiệm thu, thanh toán.',
    content: `${HEADER}

# HỢP ĐỒNG DỊCH VỤ
^ Số: {{Số hợp đồng}}

Căn cứ Bộ luật Dân sự số 91/2015/QH13;
Căn cứ Luật Thương mại số 36/2005/QH11;
Căn cứ nhu cầu và khả năng của hai bên.

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

${PARTY('A', 'Bên sử dụng dịch vụ')}

${PARTY('B', 'Bên cung ứng dịch vụ')}

Hai bên thống nhất ký kết hợp đồng với các điều khoản sau:

## Điều 1. Nội dung dịch vụ
1.1. Bên B cung ứng cho Bên A dịch vụ sau: {{Mô tả dịch vụ}}.
1.2. Thời gian thực hiện: từ ngày {{Ngày bắt đầu}} đến ngày {{Ngày kết thúc}}.
1.3. Địa điểm thực hiện: {{Địa điểm thực hiện}}.

## Điều 2. Phí dịch vụ và thanh toán
2.1. Phí dịch vụ: {{Giá trị hợp đồng}} đồng (Bằng chữ: {{Giá trị bằng chữ}}), {{Đã/chưa bao gồm thuế GTGT}} thuế giá trị gia tăng.
2.2. Tiến độ thanh toán: {{Tiến độ thanh toán}}.
2.3. Hình thức: chuyển khoản vào tài khoản của Bên B số {{Số tài khoản bên B}} tại {{Ngân hàng bên B}}.

## Điều 3. Nghiệm thu
Kết quả dịch vụ được nghiệm thu bằng biên bản có chữ ký của hai bên. Trong 05 ngày làm việc kể từ khi nhận đề nghị nghiệm thu, Bên A phải nghiệm thu hoặc nêu rõ yêu cầu chỉnh sửa bằng văn bản.

## Điều 4. Quyền và nghĩa vụ của Bên A
4.1. Cung cấp đầy đủ, kịp thời thông tin, tài liệu cần thiết để Bên B thực hiện dịch vụ.
4.2. Thanh toán đầy đủ, đúng hạn theo Điều 2.
4.3. Yêu cầu Bên B thực hiện dịch vụ đúng chất lượng, tiến độ đã thoả thuận.

## Điều 5. Quyền và nghĩa vụ của Bên B
5.1. Thực hiện dịch vụ đúng nội dung, chất lượng, tiến độ đã thoả thuận.
5.2. Không giao cho bên thứ ba thực hiện thay nếu chưa có sự đồng ý bằng văn bản của Bên A.
5.3. Bảo mật mọi thông tin, tài liệu nhận được từ Bên A trong quá trình thực hiện hợp đồng.

## Điều 6. Trách nhiệm do vi phạm hợp đồng
Bên vi phạm chịu phạt {{Mức phạt vi phạm (%)}}% giá trị phần nghĩa vụ bị vi phạm (không quá 8%) và bồi thường thiệt hại thực tế cho bên bị vi phạm.

## Điều 7. Chấm dứt hợp đồng
Hợp đồng chấm dứt khi hai bên hoàn thành nghĩa vụ, theo thoả thuận của hai bên, hoặc khi một bên đơn phương chấm dứt do bên kia vi phạm nghiêm trọng nghĩa vụ và không khắc phục trong vòng 15 ngày kể từ khi nhận được thông báo bằng văn bản.

## Điều 8. Giải quyết tranh chấp
Mọi tranh chấp phát sinh trước hết được giải quyết bằng thương lượng. Nếu không thương lượng được, tranh chấp được đưa ra Toà án nhân dân có thẩm quyền để giải quyết.

## Điều 9. Điều khoản chung
${CLOSING}`,
  },
  {
    name: 'Hợp đồng thuê văn phòng',
    category: 'Thuê tài sản',
    department: 'Hành chính',
    description: 'Hợp đồng thuê nhà, văn phòng, mặt bằng kinh doanh.',
    content: `${HEADER}

# HỢP ĐỒNG THUÊ VĂN PHÒNG
^ Số: {{Số hợp đồng}}

Căn cứ Bộ luật Dân sự số 91/2015/QH13;
Căn cứ Luật Kinh doanh bất động sản và các văn bản hướng dẫn thi hành;
Căn cứ nhu cầu và khả năng của hai bên.

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

${PARTY('A', 'Bên cho thuê')}

${PARTY('B', 'Bên thuê')}

Hai bên thống nhất ký kết hợp đồng với các điều khoản sau:

## Điều 1. Đối tượng thuê
1.1. Bên A đồng ý cho Bên B thuê mặt bằng tại địa chỉ: {{Địa chỉ mặt bằng thuê}}.
1.2. Diện tích thuê: {{Diện tích thuê (m2)}} m2.
1.3. Mục đích sử dụng: {{Mục đích thuê}}.

## Điều 2. Thời hạn thuê
Thời hạn thuê là {{Thời hạn thuê}}, từ ngày {{Ngày bắt đầu}} đến ngày {{Ngày kết thúc}}. Bên B được ưu tiên gia hạn nếu thông báo bằng văn bản trước khi hết hạn ít nhất 30 ngày.

## Điều 3. Giá thuê, đặt cọc và thanh toán
3.1. Giá thuê: {{Giá thuê mỗi tháng}} đồng/tháng, {{Đã/chưa bao gồm thuế GTGT}} thuế giá trị gia tăng.
3.2. Tiền đặt cọc: {{Tiền đặt cọc}} đồng, được Bên A hoàn trả khi kết thúc hợp đồng sau khi trừ các khoản Bên B còn nợ (nếu có).
3.3. Kỳ thanh toán: {{Kỳ thanh toán}}, bằng chuyển khoản vào tài khoản của Bên A số {{Số tài khoản bên A}} tại {{Ngân hàng bên A}}.
3.4. Tiền điện, nước, internet và các chi phí sử dụng khác do Bên B thanh toán theo thực tế sử dụng.

## Điều 4. Quyền và nghĩa vụ của Bên A
4.1. Bàn giao mặt bằng đúng thời hạn, đúng hiện trạng đã thoả thuận; bảo đảm quyền sử dụng ổn định của Bên B trong thời hạn thuê.
4.2. Sửa chữa các hư hỏng thuộc kết cấu công trình không do lỗi của Bên B.

## Điều 5. Quyền và nghĩa vụ của Bên B
5.1. Sử dụng mặt bằng đúng mục đích; thanh toán tiền thuê đầy đủ, đúng hạn.
5.2. Không cho thuê lại, không cải tạo, sửa chữa làm thay đổi kết cấu khi chưa có sự đồng ý bằng văn bản của Bên A.
5.3. Bàn giao lại mặt bằng khi hết hạn thuê theo hiện trạng ban đầu, trừ hao mòn tự nhiên.

## Điều 6. Chấm dứt hợp đồng trước hạn
Bên muốn chấm dứt hợp đồng trước hạn phải thông báo bằng văn bản cho bên kia trước ít nhất {{Số ngày báo trước}} ngày. Nếu Bên B đơn phương chấm dứt trái thoả thuận thì mất tiền đặt cọc; nếu Bên A đơn phương chấm dứt trái thoả thuận thì hoàn trả tiền đặt cọc và bồi thường một khoản tương đương tiền đặt cọc.

## Điều 7. Giải quyết tranh chấp
Mọi tranh chấp phát sinh trước hết được giải quyết bằng thương lượng. Nếu không thương lượng được, tranh chấp được đưa ra Toà án nhân dân có thẩm quyền để giải quyết.

## Điều 8. Điều khoản chung
${CLOSING}`,
  },
  {
    name: 'Thoả thuận bảo mật thông tin (NDA)',
    category: 'Bảo mật',
    department: 'Pháp chế',
    description: 'Thoả thuận bảo mật hai chiều dùng trước khi trao đổi, hợp tác với đối tác.',
    content: `${HEADER}

# THOẢ THUẬN BẢO MẬT THÔNG TIN
^ Số: {{Số hợp đồng}}

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

${PARTY('A', '')}

${PARTY('B', '')}

Xét rằng hai bên có nhu cầu trao đổi thông tin để phục vụ mục đích: {{Mục đích trao đổi thông tin}} ("Mục đích"), hai bên thống nhất các điều khoản sau:

## Điều 1. Thông tin bảo mật
"Thông tin bảo mật" là mọi thông tin, tài liệu, dữ liệu kỹ thuật, tài chính, kinh doanh, khách hàng, bí quyết, phần mềm và thông tin khác mà một bên ("Bên tiết lộ") cung cấp cho bên kia ("Bên nhận") dưới bất kỳ hình thức nào, trừ thông tin: (a) đã được công bố hợp pháp; (b) Bên nhận đã biết hợp pháp trước khi được tiết lộ; (c) Bên nhận nhận được hợp pháp từ bên thứ ba không có nghĩa vụ bảo mật; hoặc (d) phải tiết lộ theo yêu cầu của cơ quan nhà nước có thẩm quyền.

## Điều 2. Nghĩa vụ của Bên nhận
2.1. Chỉ sử dụng Thông tin bảo mật cho Mục đích nêu trên.
2.2. Không tiết lộ cho bên thứ ba khi chưa có sự đồng ý bằng văn bản của Bên tiết lộ; chỉ cung cấp cho nhân sự cần biết và bảo đảm những người này tuân thủ nghĩa vụ bảo mật tương đương.
2.3. Áp dụng biện pháp bảo vệ không thấp hơn mức bảo vệ dành cho thông tin mật của chính mình.
2.4. Hoàn trả hoặc tiêu huỷ toàn bộ Thông tin bảo mật trong vòng 10 ngày kể từ khi Bên tiết lộ yêu cầu.

## Điều 3. Thời hạn
Thoả thuận có hiệu lực kể từ ngày ký. Nghĩa vụ bảo mật kéo dài {{Thời hạn bảo mật}} kể từ ngày ký, kể cả khi hai bên không tiếp tục hợp tác.

## Điều 4. Quyền sở hữu
Thông tin bảo mật thuộc quyền sở hữu của Bên tiết lộ. Thoả thuận này không chuyển giao bất kỳ quyền sở hữu trí tuệ nào cho Bên nhận.

## Điều 5. Trách nhiệm do vi phạm
Bên vi phạm phải bồi thường toàn bộ thiệt hại thực tế phát sinh cho bên bị vi phạm và chịu khoản phạt vi phạm là {{Mức phạt vi phạm}} đồng cho mỗi lần vi phạm.

## Điều 6. Luật áp dụng và giải quyết tranh chấp
Thoả thuận được điều chỉnh bởi pháp luật Việt Nam. Tranh chấp không thương lượng được sẽ đưa ra Toà án nhân dân có thẩm quyền để giải quyết.

## Điều 7. Điều khoản chung
Thoả thuận được lập thành 02 (hai) bản có giá trị pháp lý như nhau, mỗi bên giữ 01 (một) bản.`,
  },
  {
    name: 'Hợp đồng cho thuê xe ô tô',
    category: 'Cho thuê xe',
    department: 'Kinh doanh',
    description: 'Cho thuê xe tải, xe con có hoặc không kèm lái xe: giá thuê, bàn giao, trách nhiệm khi hư hỏng, tai nạn.',
    content: `${HEADER}

# HỢP ĐỒNG CHO THUÊ XE Ô TÔ
^ Số: {{Số hợp đồng}}

Căn cứ Bộ luật Dân sự số 91/2015/QH13;
Căn cứ Luật Trật tự, an toàn giao thông đường bộ và các văn bản hướng dẫn thi hành;
Căn cứ nhu cầu và khả năng của hai bên.

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

${PARTY('A', 'Bên cho thuê')}

${PARTY('B', 'Bên thuê')}

Hai bên thống nhất ký kết hợp đồng với các điều khoản sau:

## Điều 1. Xe cho thuê
1.1. Loại xe, nhãn hiệu: {{Loại xe, nhãn hiệu}}; biển số: {{Biển số xe}}; số khung: {{Số khung}}; số máy: {{Số máy}}.
1.2. Tải trọng / số chỗ: {{Tải trọng hoặc số chỗ}}; năm sản xuất: {{Năm sản xuất}}.
1.3. Xe được Bên A bàn giao kèm Giấy đăng ký xe (bản sao có chứng thực), Giấy chứng nhận kiểm định còn hiệu lực, Giấy chứng nhận bảo hiểm trách nhiệm dân sự bắt buộc của chủ xe và dụng cụ theo xe.
1.4. Hình thức thuê: {{Thuê tự lái / thuê kèm lái xe}}.

## Điều 2. Thời hạn thuê và mục đích sử dụng
2.1. Thời hạn thuê: từ {{Giờ, ngày bắt đầu thuê}} đến {{Giờ, ngày kết thúc thuê}}.
2.2. Mục đích sử dụng: {{Mục đích sử dụng xe}}. Phạm vi hoạt động: {{Phạm vi hoạt động}}.
2.3. Bên B không được dùng xe chở hàng cấm, chở quá tải trọng hoặc quá số người cho phép, không được cho thuê lại, cầm cố, thế chấp xe.

## Điều 3. Giá thuê, đặt cọc và thanh toán
3.1. Giá thuê: {{Giá thuê}} đồng/{{Đơn vị tính (ngày/tháng/chuyến)}}, {{Đã/chưa bao gồm thuế GTGT}} thuế giá trị gia tăng. Giá thuê {{Đã/chưa bao gồm nhiên liệu, phí cầu đường, bến bãi}}.
3.2. Tiền đặt cọc: {{Tiền đặt cọc}} đồng, được hoàn trả khi Bên B trả xe và thanh toán đủ các khoản phát sinh.
3.3. Kỳ thanh toán: {{Kỳ thanh toán}}, bằng chuyển khoản vào tài khoản của Bên A số {{Số tài khoản bên A}} tại {{Ngân hàng bên A}}.
3.4. Trả xe muộn so với thời hạn thuê: Bên B trả thêm {{Phí trả xe muộn}} đồng cho mỗi giờ quá hạn, trừ khi có thoả thuận gia hạn bằng văn bản.

## Điều 4. Bàn giao và nhận lại xe
4.1. Khi giao và nhận lại xe, hai bên lập biên bản ghi rõ tình trạng xe, số km đồng hồ, mức nhiên liệu, giấy tờ và dụng cụ kèm theo, có ảnh chụp hiện trạng.
4.2. Bên B trả xe đúng thời hạn, tại {{Địa điểm trả xe}}, trong tình trạng như khi nhận, trừ hao mòn tự nhiên.

## Điều 5. Trách nhiệm của các bên
5.1. Bên A bảo đảm xe đủ điều kiện kỹ thuật và giấy tờ hợp lệ để lưu hành; chịu chi phí bảo dưỡng định kỳ và sửa chữa hư hỏng do hao mòn tự nhiên.
5.2. Bên B sử dụng xe đúng mục đích, đúng quy định giao thông; người điều khiển xe phải có giấy phép lái xe phù hợp.
5.3. Bên B chịu toàn bộ tiền phạt vi phạm hành chính về giao thông phát sinh trong thời gian thuê (kể cả phạt nguội) và chi phí sửa chữa hư hỏng do lỗi của mình.
5.4. Khi xảy ra tai nạn, mất cắp: Bên B phải báo ngay cho Bên A và cơ quan chức năng. Phần thiệt hại được bảo hiểm chi trả do bảo hiểm chịu; phần còn lại do bên có lỗi chịu.

## Điều 6. Chấm dứt hợp đồng trước hạn
Bên muốn chấm dứt trước hạn phải báo cho bên kia trước ít nhất {{Số ngày báo trước}} ngày. Bên A được thu hồi xe ngay nếu Bên B sử dụng xe sai mục đích, cho thuê lại hoặc chậm thanh toán quá {{Số ngày chậm thanh toán}} ngày.

## Điều 7. Giải quyết tranh chấp
Mọi tranh chấp phát sinh trước hết được giải quyết bằng thương lượng. Nếu không thương lượng được, tranh chấp được đưa ra Toà án nhân dân có thẩm quyền để giải quyết.

## Điều 8. Điều khoản chung
${CLOSING}`,
  },
  {
    name: 'Hợp đồng sửa chữa, bảo dưỡng xe',
    category: 'Sửa chữa - bảo dưỡng xe',
    department: 'Kỹ thuật - Xưởng',
    description: 'Thuê garage/xưởng sửa chữa, bảo dưỡng xe: hạng mục, phụ tùng, báo giá phát sinh, bảo hành.',
    content: `${HEADER}

# HỢP ĐỒNG SỬA CHỮA, BẢO DƯỠNG XE
^ Số: {{Số hợp đồng}}

Căn cứ Bộ luật Dân sự số 91/2015/QH13;
Căn cứ Luật Thương mại số 36/2005/QH11;
Căn cứ nhu cầu và khả năng của hai bên.

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

${PARTY('A', 'Chủ xe')}

${PARTY('B', 'Đơn vị sửa chữa')}

Hai bên thống nhất ký kết hợp đồng với các điều khoản sau:

## Điều 1. Xe và hạng mục công việc
1.1. Xe: {{Loại xe, nhãn hiệu}}, biển số {{Biển số xe}}, số km hiện tại {{Số km đồng hồ}}.
1.2. Hạng mục sửa chữa, bảo dưỡng: {{Hạng mục sửa chữa, bảo dưỡng}}, chi tiết theo báo giá số {{Số báo giá}} đính kèm là phần không tách rời của hợp đồng.
1.3. Phụ tùng thay thế: {{Chính hãng / tương đương}}, mới 100%. Phụ tùng cũ được trả lại cho Bên A nếu Bên A yêu cầu.

## Điều 2. Thời gian và địa điểm
2.1. Bên A giao xe ngày {{Ngày giao xe}} tại {{Địa điểm xưởng}}; Bên B trả xe chậm nhất ngày {{Ngày trả xe}}.
2.2. Khi giao, nhận xe hai bên lập biên bản ghi tình trạng xe, số km, nhiên liệu và tài sản để trên xe.

## Điều 3. Chi phí và thanh toán
3.1. Tổng chi phí theo báo giá: {{Giá trị hợp đồng}} đồng (Bằng chữ: {{Giá trị bằng chữ}}), {{Đã/chưa bao gồm thuế GTGT}} thuế giá trị gia tăng.
3.2. Hư hỏng phát sinh ngoài báo giá: Bên B phải thông báo và chỉ thực hiện khi có xác nhận bằng văn bản (kể cả tin nhắn, email) của Bên A. Chi phí không được Bên A xác nhận thì Bên A không phải trả.
3.3. Thanh toán: {{Tiến độ thanh toán}}, bằng chuyển khoản vào tài khoản của Bên B số {{Số tài khoản bên B}} tại {{Ngân hàng bên B}}. Bên B xuất hoá đơn giá trị gia tăng cho Bên A.

## Điều 4. Trách nhiệm của Bên B
4.1. Sửa chữa đúng hạng mục, đúng quy trình kỹ thuật của nhà sản xuất, dùng đúng loại phụ tùng đã thoả thuận.
4.2. Bảo quản xe và tài sản trên xe trong thời gian xe ở xưởng; bồi thường nếu để xe hư hỏng, mất mát phụ tùng hoặc tài sản.
4.3. Không sử dụng xe của Bên A vào việc khác, trừ chạy thử để kiểm tra sau sửa chữa.
4.4. Trả xe chậm so với thời hạn tại Điều 2: chịu phạt {{Mức phạt trả xe chậm}} đồng cho mỗi ngày chậm, trừ trường hợp chờ phụ tùng đã được Bên A đồng ý.

## Điều 5. Bảo hành
Hạng mục sửa chữa và phụ tùng thay thế được bảo hành {{Thời hạn bảo hành}} hoặc {{Số km bảo hành}} km, tuỳ điều kiện nào đến trước, kể từ ngày trả xe. Trong thời hạn bảo hành, lỗi do tay nghề hoặc phụ tùng được Bên B khắc phục miễn phí.

## Điều 6. Giải quyết tranh chấp
Mọi tranh chấp phát sinh trước hết được giải quyết bằng thương lượng. Nếu không thương lượng được, tranh chấp được đưa ra Toà án nhân dân có thẩm quyền để giải quyết.

## Điều 7. Điều khoản chung
${CLOSING}`,
  },
  {
    name: 'Hợp đồng mua bán xe ô tô',
    category: 'Mua bán xe',
    department: 'Kinh doanh',
    description: 'Mua bán xe ô tô (mới hoặc đã qua sử dụng): thông tin xe, giá, giao xe, sang tên đăng ký.',
    content: `${HEADER}

# HỢP ĐỒNG MUA BÁN XE Ô TÔ
^ Số: {{Số hợp đồng}}

Căn cứ Bộ luật Dân sự số 91/2015/QH13;
Căn cứ Luật Thương mại số 36/2005/QH11;
Căn cứ quy định của Bộ Công an về đăng ký xe;
Căn cứ nhu cầu và khả năng của hai bên.

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

${PARTY('A', 'Bên bán')}

${PARTY('B', 'Bên mua')}

Hai bên thống nhất ký kết hợp đồng với các điều khoản sau:

## Điều 1. Xe mua bán
1.1. Nhãn hiệu, số loại: {{Loại xe, nhãn hiệu}}; màu sơn: {{Màu sơn}}; năm sản xuất: {{Năm sản xuất}}.
1.2. Số khung: {{Số khung}}; số máy: {{Số máy}}; biển số (nếu có): {{Biển số xe}}.
1.3. Tình trạng: {{Xe mới / xe đã qua sử dụng}}; số km đã đi: {{Số km đồng hồ}}.
1.4. Giấy tờ kèm theo: {{Giấy tờ kèm theo xe}}.
1.5. Bên A cam kết xe thuộc quyền sở hữu hợp pháp của mình, không bị tranh chấp, cầm cố, thế chấp hay kê biên, không thuộc diện bị tịch thu hoặc truy tìm.

## Điều 2. Giá bán và thanh toán
2.1. Giá bán: {{Giá trị hợp đồng}} đồng (Bằng chữ: {{Giá trị bằng chữ}}), {{Đã/chưa bao gồm thuế GTGT}} thuế giá trị gia tăng.
2.2. Tiến độ thanh toán: {{Tiến độ thanh toán}}.
2.3. Hình thức: chuyển khoản vào tài khoản của Bên A số {{Số tài khoản bên A}} tại {{Ngân hàng bên A}}.

## Điều 3. Giao xe và sang tên
3.1. Thời gian giao xe: {{Thời gian giao xe}}; địa điểm: {{Địa điểm giao xe}}. Hai bên lập biên bản bàn giao xe và giấy tờ.
3.2. Quyền sở hữu xe chuyển sang Bên B kể từ khi Bên B thanh toán đủ và hai bên ký biên bản bàn giao; rủi ro đối với xe chuyển sang Bên B kể từ thời điểm nhận xe.
3.3. Bên A có trách nhiệm làm thủ tục thu hồi đăng ký, biển số (nếu có) và cung cấp đầy đủ giấy tờ để Bên B đăng ký sang tên trong thời hạn luật định. Lệ phí trước bạ và lệ phí đăng ký do {{Bên chịu lệ phí sang tên}} chịu.
3.4. Mọi vi phạm giao thông, nghĩa vụ tài chính liên quan đến xe phát sinh trước thời điểm bàn giao do Bên A chịu; phát sinh sau thời điểm bàn giao do Bên B chịu.

## Điều 4. Bảo hành
{{Điều kiện bảo hành (theo chính sách hãng / không bảo hành với xe đã qua sử dụng)}}.

## Điều 5. Trách nhiệm do vi phạm hợp đồng
5.1. Bên chậm giao xe hoặc chậm thanh toán chịu phạt {{Mức phạt chậm (%/ngày)}}%/ngày trên giá trị phần nghĩa vụ chậm thực hiện, tổng mức phạt không quá 8% giá trị phần nghĩa vụ bị vi phạm.
5.2. Nếu thông tin cam kết tại khoản 1.5 không đúng, Bên A phải hoàn trả toàn bộ tiền đã nhận và bồi thường thiệt hại cho Bên B.

## Điều 6. Giải quyết tranh chấp
Mọi tranh chấp phát sinh trước hết được giải quyết bằng thương lượng. Nếu không thương lượng được, tranh chấp được đưa ra Toà án nhân dân có thẩm quyền để giải quyết.

## Điều 7. Điều khoản chung
${CLOSING}`,
  },
  {
    name: 'Hợp đồng vận chuyển hàng hoá',
    category: 'Vận chuyển hàng hoá',
    department: 'Kinh doanh',
    description: 'Vận chuyển hàng hoá đường bộ bằng xe tải: tuyến đường, cước, giao nhận, trách nhiệm khi hàng hư hỏng, thất lạc.',
    content: `${HEADER}

# HỢP ĐỒNG VẬN CHUYỂN HÀNG HOÁ
^ Số: {{Số hợp đồng}}

Căn cứ Bộ luật Dân sự số 91/2015/QH13;
Căn cứ Luật Thương mại số 36/2005/QH11;
Căn cứ quy định về kinh doanh và điều kiện kinh doanh vận tải bằng xe ô tô;
Căn cứ nhu cầu và khả năng của hai bên.

Hôm nay, ngày {{Ngày ký}}, tại {{Nơi ký}}, chúng tôi gồm:

${PARTY('A', 'Bên thuê vận chuyển')}

${PARTY('B', 'Bên vận chuyển')}

Hai bên thống nhất ký kết hợp đồng với các điều khoản sau:

## Điều 1. Hàng hoá và tuyến vận chuyển
1.1. Hàng hoá: {{Tên hàng hoá, khối lượng, quy cách đóng gói}}.
1.2. Điểm nhận hàng: {{Điểm nhận hàng}}; điểm giao hàng: {{Điểm giao hàng}}.
1.3. Phương tiện: {{Loại xe, tải trọng}}; số chuyến dự kiến: {{Số chuyến}}.
1.4. Thời gian vận chuyển: {{Thời gian vận chuyển}}.

## Điều 2. Cước phí và thanh toán
2.1. Cước vận chuyển: {{Cước vận chuyển}} đồng/{{Đơn vị tính (chuyến/tấn/km)}}, {{Đã/chưa bao gồm thuế GTGT}} thuế giá trị gia tăng. Cước {{Đã/chưa bao gồm phí cầu đường, bốc xếp}}.
2.2. Thanh toán: {{Tiến độ thanh toán}}, căn cứ biên bản giao nhận hàng có xác nhận của bên nhận hàng, bằng chuyển khoản vào tài khoản của Bên B số {{Số tài khoản bên B}} tại {{Ngân hàng bên B}}.

## Điều 3. Giao nhận hàng
3.1. Bên A chuẩn bị hàng, đóng gói phù hợp và cung cấp đầy đủ chứng từ hợp lệ của hàng hoá. Việc bốc hàng lên xe do {{Bên chịu trách nhiệm bốc xếp}} thực hiện.
3.2. Khi nhận và giao hàng, các bên kiểm đếm số lượng, tình trạng bên ngoài của hàng và ký biên bản giao nhận.
3.3. Thời gian chờ bốc dỡ vượt quá {{Thời gian chờ miễn phí}} giờ được tính phí lưu xe {{Phí lưu xe}} đồng/giờ.

## Điều 4. Trách nhiệm của Bên B
4.1. Bố trí xe đủ điều kiện lưu hành, có phù hiệu vận tải và lái xe có giấy phép phù hợp; vận chuyển đúng tuyến, đúng thời gian.
4.2. Không chở quá tải trọng cho phép; không chở thêm hàng khác lẫn với hàng của Bên A nếu chưa được Bên A đồng ý.
4.3. Bồi thường cho Bên A khi hàng bị mất mát, hư hỏng trong quá trình vận chuyển do lỗi của Bên B, theo giá trị thực tế của hàng bị thiệt hại nhưng không quá {{Mức bồi thường tối đa}} đồng/chuyến, trừ khi Bên A đã kê khai giá trị hàng hoá.

## Điều 5. Trách nhiệm của Bên A
5.1. Cung cấp thông tin trung thực về hàng hoá; chịu trách nhiệm về tính hợp pháp của hàng hoá và chứng từ.
5.2. Thanh toán cước đầy đủ, đúng hạn theo Điều 2.

## Điều 6. Giải quyết tranh chấp
Mọi tranh chấp phát sinh trước hết được giải quyết bằng thương lượng. Nếu không thương lượng được, tranh chấp được đưa ra Toà án nhân dân có thẩm quyền để giải quyết.

## Điều 7. Điều khoản chung
${CLOSING}`,
  },
];
