// Ngưỡng theo quy định — để trong cấu hình theo năm (task3.md mục 8), không rải trong code.
// ⚠ Cần kế toán xác nhận giá trị hiện hành trước khi dùng số liệu để nộp.

export interface TaxRules {
  /** Nguyên giá tối thiểu của TSCĐ (TT 45/2013) */
  fixedAssetMin: number;
  /** Hoá đơn đầu vào từ mức này (đã gồm thuế) trả bằng tiền mặt thì không được khấu trừ GTGT */
  cashVatLimit: number;
  /** Phần nguyên giá ô tô chở người dưới 9 chỗ vượt mức này: khấu hao không được trừ */
  carCostCap: number;
  /** Thuế suất TNDN phổ thông */
  citRate: number;
  /** Phân bổ chi phí trả trước tối đa (tháng) */
  prepaidMaxMonths: number;
  /** Hạn góp vốn kể từ ngày cấp GCN ĐKDN (ngày) */
  capitalDeadlineDays: number;
  /** Tổng tạm nộp TNDN 4 quý tối thiểu so với số quyết toán */
  provisionalMinRatio: number;
  /** Số năm được chuyển lỗ */
  lossCarryYears: number;
}

const BASE: TaxRules = {
  fixedAssetMin: 30_000_000,
  cashVatLimit: 5_000_000,
  carCostCap: 1_600_000_000,
  citRate: 0.2,
  prepaidMaxMonths: 36,
  capitalDeadlineDays: 90,
  provisionalMinRatio: 0.8,
  lossCarryYears: 5,
};

/** Ghi đè theo năm: năm nào có thay đổi thì thêm vào đây (hoặc truyền overrides từ cấu hình). */
const BY_YEAR: Record<number, Partial<TaxRules>> = {};

export function rulesFor(year: number, overrides?: Partial<TaxRules> | null): TaxRules {
  const merged: TaxRules = { ...BASE };
  for (const y of Object.keys(BY_YEAR).map(Number).sort((a, b) => a - b)) if (y <= year) Object.assign(merged, BY_YEAR[y]);
  return { ...merged, ...(overrides ?? {}) };
}

/** Khung thời gian khấu hao (năm) theo nhóm — gợi ý theo Phụ lục I TT 45/2013, có kiểm tra min–max. */
export const DEPRECIATION_RANGES: Readonly<Record<string, { label: string; min: number; max: number; suggest: number }>> = {
  nha_cua: { label: 'Nhà cửa, vật kiến trúc', min: 6, max: 50, suggest: 25 },
  may_moc: { label: 'Máy móc, thiết bị', min: 3, max: 15, suggest: 7 },
  phuong_tien: { label: 'Phương tiện vận tải', min: 6, max: 10, suggest: 8 },
  thiet_bi_van_phong: { label: 'Thiết bị, dụng cụ quản lý (máy tính, văn phòng)', min: 3, max: 8, suggest: 3 },
  phan_mem: { label: 'Phần mềm, TSCĐ vô hình', min: 2, max: 20, suggest: 3 },
  khac: { label: 'TSCĐ khác', min: 4, max: 25, suggest: 5 },
};
