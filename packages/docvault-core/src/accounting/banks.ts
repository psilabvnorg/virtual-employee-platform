/* Ngân hàng phổ biến ở Việt Nam — để chọn khi thêm tài khoản tiền (task6.md 3.2).
   `bin` = mã BIN NAPAS, để dành cho mã QR VietQR sau này (chưa dùng — kiểm lại với bảng NAPAS trước khi dùng). */
export interface BankInfo {
  code: string;
  short: string;
  name: string;
  bin?: string;
}

export const BANKS: readonly BankInfo[] = [
  { code: 'VCB', short: 'Vietcombank', name: 'Ngân hàng TMCP Ngoại thương Việt Nam', bin: '970436' },
  { code: 'BIDV', short: 'BIDV', name: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam', bin: '970418' },
  { code: 'CTG', short: 'VietinBank', name: 'Ngân hàng TMCP Công thương Việt Nam', bin: '970415' },
  { code: 'AGR', short: 'Agribank', name: 'Ngân hàng Nông nghiệp và Phát triển Nông thôn', bin: '970405' },
  { code: 'TCB', short: 'Techcombank', name: 'Ngân hàng TMCP Kỹ thương Việt Nam', bin: '970407' },
  { code: 'MB', short: 'MB Bank', name: 'Ngân hàng TMCP Quân đội', bin: '970422' },
  { code: 'ACB', short: 'ACB', name: 'Ngân hàng TMCP Á Châu', bin: '970416' },
  { code: 'VPB', short: 'VPBank', name: 'Ngân hàng TMCP Việt Nam Thịnh Vượng', bin: '970432' },
  { code: 'TPB', short: 'TPBank', name: 'Ngân hàng TMCP Tiên Phong', bin: '970423' },
  { code: 'STB', short: 'Sacombank', name: 'Ngân hàng TMCP Sài Gòn Thương Tín', bin: '970403' },
  { code: 'VIB', short: 'VIB', name: 'Ngân hàng TMCP Quốc tế Việt Nam', bin: '970441' },
  { code: 'HDB', short: 'HDBank', name: 'Ngân hàng TMCP Phát triển TP.HCM', bin: '970437' },
  { code: 'SHB', short: 'SHB', name: 'Ngân hàng TMCP Sài Gòn – Hà Nội', bin: '970443' },
  { code: 'MSB', short: 'MSB', name: 'Ngân hàng TMCP Hàng Hải Việt Nam', bin: '970426' },
  { code: 'OCB', short: 'OCB', name: 'Ngân hàng TMCP Phương Đông', bin: '970448' },
  { code: 'SCB', short: 'SCB', name: 'Ngân hàng TMCP Sài Gòn', bin: '970429' },
  { code: 'SEAB', short: 'SeABank', name: 'Ngân hàng TMCP Đông Nam Á', bin: '970440' },
  { code: 'EIB', short: 'Eximbank', name: 'Ngân hàng TMCP Xuất Nhập khẩu Việt Nam', bin: '970431' },
  { code: 'LPB', short: 'LPBank', name: 'Ngân hàng TMCP Lộc Phát Việt Nam', bin: '970449' },
  { code: 'NAB', short: 'Nam A Bank', name: 'Ngân hàng TMCP Nam Á', bin: '970428' },
  { code: 'ABB', short: 'ABBANK', name: 'Ngân hàng TMCP An Bình', bin: '970425' },
  { code: 'BAB', short: 'Bac A Bank', name: 'Ngân hàng TMCP Bắc Á', bin: '970409' },
  { code: 'KLB', short: 'KienlongBank', name: 'Ngân hàng TMCP Kiên Long', bin: '970452' },
  { code: 'PGB', short: 'PGBank', name: 'Ngân hàng TMCP Thịnh vượng và Phát triển', bin: '970430' },
  { code: 'NCB', short: 'NCB', name: 'Ngân hàng TMCP Quốc Dân', bin: '970419' },
  { code: 'BVB', short: 'BVBank', name: 'Ngân hàng TMCP Bản Việt', bin: '970454' },
  { code: 'VAB', short: 'VietABank', name: 'Ngân hàng TMCP Việt Á', bin: '970427' },
  { code: 'PVCB', short: 'PVcomBank', name: 'Ngân hàng TMCP Đại Chúng Việt Nam', bin: '970412' },
  { code: 'SGB', short: 'Saigonbank', name: 'Ngân hàng TMCP Sài Gòn Công Thương', bin: '970400' },
  { code: 'CAKE', short: 'Cake', name: 'Ngân hàng số Cake by VPBank' },
  { code: 'TIMO', short: 'Timo', name: 'Ngân hàng số Timo' },
];

/** Tên ngắn để hiển thị: mã trong danh sách → "Vietcombank"; tên tự gõ giữ nguyên. */
export function bankShort(code: string | undefined): string {
  if (!code) return '';
  return BANKS.find((b) => b.code === code)?.short ?? code;
}
