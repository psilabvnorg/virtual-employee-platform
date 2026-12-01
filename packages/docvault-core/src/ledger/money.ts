// Số tiền VND: chỉ số nguyên dương, hiển thị kiểu Việt Nam "1.250.000".

/** Giới hạn trên để không vượt quá độ chính xác của số thực (và của Google Sheets). */
export const MAX_AMOUNT = 999_999_999_999_999;

/** 1250000 → "1.250.000". Số âm có dấu "-" phía trước. */
export function formatVnd(amount: number): string {
  if (!Number.isFinite(amount)) return '';
  const n = Math.round(Math.abs(amount));
  const s = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return amount < 0 && n !== 0 ? `-${s}` : s;
}

/** formatVnd + " đ". */
export function formatVndUnit(amount: number): string {
  return `${formatVnd(amount)} đ`;
}

/**
 * Đọc số tiền người dùng gõ: bỏ mọi ký tự không phải chữ số ("1.250.000", "1 250 000 đ", "1,250,000").
 * Trả về null nếu rỗng, bằng 0 hoặc quá lớn.
 */
export function parseVnd(text: string | number | null | undefined): number | null {
  if (typeof text === 'number') return Number.isInteger(text) && text > 0 && text <= MAX_AMOUNT ? text : null;
  const digits = String(text ?? '').replace(/\D/g, '');
  if (!digits) return null;
  const n = Number(digits.replace(/^0+(?=\d)/, ''));
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_AMOUNT ? n : null;
}

/** Định dạng lại chuỗi đang gõ trong ô nhập (giữ chỉ chữ số, thêm dấu chấm hàng nghìn). */
export function formatVndInput(text: string): string {
  const digits = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 15);
  return digits ? formatVnd(Number(digits)) : '';
}
