'use strict';
/* Cấu hình giao diện Hợp Đồng Online.
 *
 * mode:
 *   'auto' (mặc định) — có máy chủ Express (/api trả lời) thì chạy đầy đủ, không có thì chạy bản "lite".
 *   'lite'            — web tĩnh: không đăng nhập, không database. Soạn hợp đồng từ mẫu, xuất PDF, lưu PDF lên
 *                       Google Drive, Tải tài liệu. Hồ sơ công ty lưu trên trình duyệt.
 *   'full'            — luôn dùng máy chủ.
 *
 * googleClientId: OAuth client "Web application" trong Google Cloud project DÙNG CHUNG với app Doc Vault
 *   (Authorized JavaScript origins phải có địa chỉ trang này). Chỉ bản lite dùng; bản đầy đủ dùng
 *   GOOGLE_CLIENT_ID của máy chủ. Client ID không phải bí mật.
 */
window.HDO_CONFIG = Object.assign(
  {
    mode: 'auto',
    googleClientId: '',
    // Chỉ để kiểm thử với Google giả lập; để trống khi chạy thật.
    driveApiBase: '',
    sheetsApiBase: '',
  },
  window.HDO_CONFIG || {}
);
