// Hệ thống tài khoản (phần dùng tới) theo TT 133/2016 (DN nhỏ và vừa) và TT 132/2018 (DN siêu nhỏ).
// Mã cấp 1 (3 số) là tài khoản tổng hợp; bút toán chỉ ghi vào tài khoản "lá" (không có tài khoản con).
// Số dư / phát sinh luôn tính theo tiền tố mã: số dư TK 133 = tổng số dư 1331 + 1332.
//
// ⚠ Danh mục TT 132 cần kế toán xác nhận (task3.md mục 4.5). Engine không phụ thuộc danh mục: chỉ khác tên / tài khoản
// được phép dùng.

export type AccountKind = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense' | 'closing';
/** Số dư thường nằm bên nào. 'both' = tài khoản lưỡng tính (131, 331, 333…), trình bày theo chi tiết đối tượng. */
export type NormalSide = 'debit' | 'credit' | 'both';

export interface ChartAccount {
  code: string;
  name: string;
  kind: AccountKind;
  normal: NormalSide;
}

export type Regime = 'tt133' | 'tt132';

const a = (code: string, name: string, kind: AccountKind, normal: NormalSide): ChartAccount => ({ code, name, kind, normal });

const TT133: ChartAccount[] = [
  a('111', 'Tiền mặt', 'asset', 'debit'),
  a('1111', 'Tiền Việt Nam', 'asset', 'debit'),
  a('112', 'Tiền gửi ngân hàng', 'asset', 'debit'),
  a('1121', 'Tiền Việt Nam', 'asset', 'debit'),
  a('128', 'Đầu tư nắm giữ đến ngày đáo hạn', 'asset', 'debit'),
  a('131', 'Phải thu của khách hàng', 'asset', 'both'),
  a('133', 'Thuế GTGT được khấu trừ', 'asset', 'debit'),
  a('1331', 'Thuế GTGT được khấu trừ của hàng hoá, dịch vụ', 'asset', 'debit'),
  a('1332', 'Thuế GTGT được khấu trừ của TSCĐ', 'asset', 'debit'),
  a('138', 'Phải thu khác', 'asset', 'both'),
  a('1381', 'Tài sản thiếu chờ xử lý', 'asset', 'debit'),
  a('1388', 'Phải thu khác', 'asset', 'both'),
  a('141', 'Tạm ứng', 'asset', 'debit'),
  a('152', 'Nguyên liệu, vật liệu', 'asset', 'debit'),
  a('153', 'Công cụ, dụng cụ', 'asset', 'debit'),
  a('154', 'Chi phí sản xuất, kinh doanh dở dang', 'asset', 'debit'),
  a('156', 'Hàng hoá', 'asset', 'debit'),
  a('211', 'Tài sản cố định', 'asset', 'debit'),
  a('2111', 'TSCĐ hữu hình', 'asset', 'debit'),
  a('2113', 'TSCĐ vô hình', 'asset', 'debit'),
  a('214', 'Hao mòn tài sản cố định', 'asset', 'credit'),
  a('2141', 'Hao mòn TSCĐ hữu hình', 'asset', 'credit'),
  a('2143', 'Hao mòn TSCĐ vô hình', 'asset', 'credit'),
  a('241', 'Xây dựng cơ bản dở dang', 'asset', 'debit'),
  a('242', 'Chi phí trả trước', 'asset', 'debit'),
  a('331', 'Phải trả cho người bán', 'liability', 'both'),
  a('333', 'Thuế và các khoản phải nộp Nhà nước', 'liability', 'both'),
  a('3331', 'Thuế giá trị gia tăng phải nộp', 'liability', 'both'),
  a('33311', 'Thuế GTGT đầu ra', 'liability', 'both'),
  a('3334', 'Thuế thu nhập doanh nghiệp', 'liability', 'both'),
  a('3335', 'Thuế thu nhập cá nhân', 'liability', 'both'),
  a('3338', 'Thuế bảo vệ môi trường và các loại thuế khác', 'liability', 'both'),
  a('3339', 'Phí, lệ phí và các khoản phải nộp khác', 'liability', 'both'),
  a('334', 'Phải trả người lao động', 'liability', 'both'),
  a('338', 'Phải trả, phải nộp khác', 'liability', 'both'),
  a('3383', 'Bảo hiểm xã hội, y tế, thất nghiệp, KPCĐ', 'liability', 'both'),
  a('3388', 'Phải trả, phải nộp khác', 'liability', 'both'),
  a('341', 'Vay và nợ thuê tài chính', 'liability', 'credit'),
  a('3411', 'Các khoản đi vay', 'liability', 'credit'),
  a('411', 'Vốn đầu tư của chủ sở hữu', 'equity', 'credit'),
  a('4111', 'Vốn góp của chủ sở hữu', 'equity', 'credit'),
  a('4112', 'Thặng dư vốn cổ phần', 'equity', 'credit'),
  a('4118', 'Vốn khác', 'equity', 'credit'),
  a('421', 'Lợi nhuận sau thuế chưa phân phối', 'equity', 'both'),
  a('4211', 'Lợi nhuận sau thuế chưa phân phối năm trước', 'equity', 'both'),
  a('4212', 'Lợi nhuận sau thuế chưa phân phối năm nay', 'equity', 'both'),
  a('511', 'Doanh thu bán hàng và cung cấp dịch vụ', 'revenue', 'credit'),
  a('5111', 'Doanh thu bán hàng hoá', 'revenue', 'credit'),
  a('5113', 'Doanh thu cung cấp dịch vụ', 'revenue', 'credit'),
  a('5118', 'Doanh thu khác', 'revenue', 'credit'),
  a('515', 'Doanh thu hoạt động tài chính', 'revenue', 'credit'),
  a('632', 'Giá vốn hàng bán', 'expense', 'debit'),
  a('635', 'Chi phí tài chính', 'expense', 'debit'),
  a('642', 'Chi phí quản lý kinh doanh', 'expense', 'debit'),
  a('6421', 'Chi phí bán hàng', 'expense', 'debit'),
  a('6422', 'Chi phí quản lý doanh nghiệp', 'expense', 'debit'),
  a('711', 'Thu nhập khác', 'revenue', 'credit'),
  a('811', 'Chi phí khác', 'expense', 'debit'),
  a('821', 'Chi phí thuế thu nhập doanh nghiệp', 'expense', 'debit'),
  a('911', 'Xác định kết quả kinh doanh', 'closing', 'both'),
];

// TT 132: cùng mã với TT 133 cho phần dùng tới; bỏ các TK DN siêu nhỏ không dùng. Cần kế toán xác nhận.
const TT132_EXCLUDE = new Set(['128', '1381', '241', '4112', '4118']);
const TT132: ChartAccount[] = TT133.filter((x) => !TT132_EXCLUDE.has(x.code)).map((x) =>
  x.code === '411' ? { ...x, name: 'Vốn góp của chủ sở hữu' } : x,
);

export const CHARTS: Readonly<Record<Regime, readonly ChartAccount[]>> = { tt133: TT133, tt132: TT132 };

export function chartOf(regime: Regime): readonly ChartAccount[] {
  return CHARTS[regime] ?? TT133;
}

export function findAccount(code: string, regime: Regime = 'tt133'): ChartAccount | undefined {
  return chartOf(regime).find((x) => x.code === code);
}

/** Tài khoản lá: không có tài khoản nào khác trong danh mục bắt đầu bằng mã này. */
export function isLeaf(code: string, regime: Regime = 'tt133'): boolean {
  const chart = chartOf(regime);
  return chart.some((x) => x.code === code) && !chart.some((x) => x.code !== code && x.code.startsWith(code));
}

/** Tài khoản cấp trên gần nhất có trong danh mục (hoặc chính nó). */
export function accountOrParent(code: string, regime: Regime = 'tt133'): ChartAccount | undefined {
  for (let n = code.length; n >= 3; n--) {
    const hit = findAccount(code.slice(0, n), regime);
    if (hit) return hit;
  }
  return undefined;
}

export function accountName(code: string, regime: Regime = 'tt133'): string {
  return findAccount(code, regime)?.name ?? accountOrParent(code, regime)?.name ?? code;
}

export const CASH_PREFIXES = ['111', '112'] as const;
export const isCashAccount = (code: string) => code.startsWith('111') || code.startsWith('112');
/** Loại 5–9: kết chuyển về 911 cuối năm. */
export const isResultAccount = (code: string) => /^[5-9]/.test(code);

// ---------- phân loại khoản chi → tài khoản ----------
// Dùng chung type tag của task 1 / task 2 (an_uong, xang…). Người dùng sửa được ánh xạ trong cấu hình công ty.

export interface ExpenseCategory {
  id: string;
  label: string;
  account: string;
}

export const EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  { id: 'van_phong', label: 'Văn phòng phẩm, vật dụng', account: '6422' },
  { id: 'xang', label: 'Xăng xe, đi lại', account: '6422' },
  { id: 'an_uong', label: 'Ăn uống, tiếp khách', account: '6422' },
  { id: 'thue_tai_san', label: 'Thuê nhà, thuê tài sản', account: '6422' },
  { id: 'dich_vu', label: 'Dịch vụ mua ngoài (điện, nước, internet…)', account: '6422' },
  { id: 'lao_dong', label: 'Lao động, thuê ngoài', account: '6422' },
  { id: 'quang_cao', label: 'Quảng cáo, bán hàng, vận chuyển hàng bán', account: '6421' },
  { id: 'khac', label: 'Chi phí khác', account: '6422' },
];

export function expenseAccountFor(category: string | null | undefined, map?: Record<string, string> | null): string {
  if (category && map?.[category]) return map[category];
  return EXPENSE_CATEGORIES.find((c) => c.id === category)?.account ?? '6422';
}
