// Nút back: nút trên header, nút back cứng / cử chỉ vuốt back của Android dùng chung một logic.
// Trang nào cần chặn back (ví dụ hỏi trước khi bỏ ảnh đã chụp, đóng hộp thoại) thì đăng ký handler;
// handler đăng ký sau cùng được gọi trước, trả về true nghĩa là đã xử lý xong.
import { useEffect, useRef } from 'react';
import type { NavigateFunction } from 'react-router-dom';

type Handler = () => boolean;
const stack: { fn: { current: Handler }; leave: boolean }[] = [];

/**
 * @param leave true = chặn cả việc rời trang bằng thanh tab dưới cùng (trang có dữ liệu chưa lưu: hỏi trước khi bỏ).
 *   false (mặc định) = chỉ áp dụng cho nút back (đóng hộp thoại, lùi một bước trong trang…).
 */
export function useBackInterceptor(handler: Handler, active = true, leave = false) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!active) return;
    const entry = { fn: ref, leave };
    stack.push(entry);
    return () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active, leave]);
}

/** Trước khi rời trang bằng thanh tab: chỉ hỏi ở trang có dữ liệu chưa lưu. true = đã chặn (đang hỏi). */
export function runLeaveGuards(): boolean {
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i].leave && stack[i].fn.current()) return true;
  return false;
}

/** Gọi các handler đã đăng ký; true nếu một handler đã xử lý. */
export function runInterceptors(): boolean {
  for (let i = stack.length - 1; i >= 0; i--) if (stack[i].fn.current()) return true;
  return false;
}

/** Quay lại trang trước; mở thẳng (không có lịch sử) thì về trang chủ. */
export function goBack(navigate: NavigateFunction, fallback = '/') {
  const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  if (idx > 0) navigate(-1);
  else navigate(fallback, { replace: true });
}
