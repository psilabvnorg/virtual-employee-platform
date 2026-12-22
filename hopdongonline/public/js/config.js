'use strict';
/* Cấu hình giao diện Hợp Đồng Online.
 *
 * mode:
 *   'auto' (mặc định) — có máy chủ Express (/api trả lời) thì chạy đầy đủ, không có thì chạy bản "lite".
 *   'lite'            — web tĩnh: không đăng nhập, không database. Soạn hợp đồng từ mẫu, xuất PDF, lưu PDF lên
 *                       Google Drive, Lưu tài liệu. Hồ sơ công ty lưu trên trình duyệt.
 *   'full'            — luôn dùng máy chủ.
 *
 * googleClientId: OAuth client "Web application" trong Google Cloud project DÙNG CHUNG với app Doc Vault
 *   (Authorized JavaScript origins phải có địa chỉ trang này). Đây là chỗ DUY NHẤT đặt Client ID cho web —
 *   không có trang nhập trên giao diện. Không dùng được client Android/iOS của app (Google chặn trên trình duyệt).
 *   Cách tạo / thay: README.md → "Google Client ID". Chỉ bản lite dùng; bản đầy đủ dùng GOOGLE_CLIENT_ID của máy chủ.
 *   Client ID không phải bí mật.
 */
window.HDO_CONFIG = Object.assign(
  {
    mode: 'auto',
    // Địa chỉ đọc hoá đơn bằng AI: '' = tự chọn (api/extract của platform), 'off' = tắt.
    extractUrl: '',
    googleClientId: '6665982716-rf2fkpiklpfnnr14sdu357it55b4rcob.apps.googleusercontent.com', // "Doc Vault Web", project claw69
    // Chỉ để kiểm thử với Google giả lập; để trống khi chạy thật.
    driveApiBase: '',
    sheetsApiBase: '',
  },
  window.HDO_CONFIG || {}
);
