# Đẩy bản iOS lên TestFlight từ máy Windows

Apple bắt buộc build bằng Xcode trên macOS. Repo dùng máy macOS của **GitHub Actions**: bạn chỉ cần trình duyệt
trên Windows. Repo đang public nên máy chạy chuẩn của GitHub không tính phí.

| Thành phần | File |
|---|---|
| Workflow | `.github/workflows/ios-testflight.yml` |
| Script build (dùng chung với máy Mac) | `mobile/scripts/ios-release.sh` |
| App | Doc Vault PsiLab, `com.psilab.docvault`, team `33FLK3D558` |

## 1. Thiết lập một lần

### 1.1. Tạo API key trên App Store Connect

1. Vào [appstoreconnect.apple.com](https://appstoreconnect.apple.com) → **Users and Access** → **Integrations** →
   **App Store Connect API** → **Team Keys** → **+**.
2. Đặt tên (vd. `github-ci`), **Access: Admin**. Quyền thấp hơn sẽ lỗi `Cloud signing permission error`.
3. Ghi lại **Key ID** và **Issuer ID** (ở đầu trang).
4. **Download API Key** để lấy file `AuthKey_XXXXXXXXXX.p8`. Apple **chỉ cho tải một lần**.

Cần tài khoản Admin. Nếu chưa thấy nút tạo key, Account Holder phải bật quyền dùng API trước.

### 1.2. Đưa key vào GitHub Secrets

Trên repo GitHub: **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
Tạo đúng 3 secret:

| Tên | Giá trị |
|---|---|
| `ASC_KEY_ID` | Key ID |
| `ASC_ISSUER_ID` | Issuer ID |
| `ASC_KEY_P8` | Toàn bộ nội dung file `.p8`, gồm cả dòng `BEGIN` và `END` |

Chép nội dung file `.p8` bằng PowerShell:

```powershell
Get-Content -Raw .\AuthKey_XXXXXXXXXX.p8 | Set-Clipboard
```

Không thấy mục **Settings** nghĩa là tài khoản GitHub của bạn không đủ quyền; nhờ admin của repo thêm.

> **Bảo mật:** key Admin có quyền rất rộng. Không commit file `.p8`, không gửi qua chat. Người có quyền ghi vào repo
> có thể viết workflow dùng được secret này. Lộ key thì **Revoke** ngay trên App Store Connect và tạo key mới.

## 2. Mỗi lần phát hành

1. Merge code vào `master`.
2. GitHub → tab **Actions** → **iOS TestFlight** → **Run workflow** → chọn nhánh → **Run workflow**.
3. Chờ job xanh, rồi chờ Apple xử lý thêm một lúc (thường 10–30 phút).
4. App Store Connect → **Doc Vault PsiLab** → **TestFlight**. Lần đầu: tạo nhóm **Internal Testing** và thêm người thử.
5. Trên iPhone, mở app **TestFlight** và cài bản mới.

Đã cài [GitHub CLI](https://cli.github.com) thì chạy được từ PowerShell:

```powershell
gh workflow run ios-testflight.yml --ref master
gh run watch
```

Nút **Run workflow** chỉ xuất hiện khi file workflow đã có trên `master`.

## 3. Số phiên bản

- **Version** lấy từ `version` trong `mobile/package.json` (`3.2.0` → `3.2`).
- **Build number** tự sinh theo giờ (`YYYYMMDDHHMM`), không phải sửa.

Khi một version đã **Ready for Distribution**, Apple không nhận thêm build cho version đó. Tăng version trước khi build
tiếp:

```powershell
npm version minor --no-git-tag-version -w doc-vault-mobile
```

Sửa luôn `APP_VERSION` trong `mobile/src/lib/branding.ts` (số hiện trong Cài đặt), rồi commit cả
`mobile/package.json` và `package-lock.json`.

## 4. Lỗi thường gặp

| Lỗi trong log | Cách xử lý |
|---|---|
| `Thiếu secret ASC_...` | Làm lại mục 1.2, đúng tên secret |
| `Cloud signing permission error` | Key phải có quyền **Admin** |
| `No profiles for 'com.psilab.docvault' were found` | Kiểm tra quyền của key và team `33FLK3D558` |
| `Invalid Pre-Release Train` / `bundle version must be higher` | Tăng version (mục 3) |
| `Authentication` / `401` | Sai Key ID, Issuer ID, nội dung `.p8`, hoặc key đã bị revoke |
| Lỗi ở bước `tsc` | Lỗi TypeScript trong code mobile; sửa rồi chạy lại |
| Yêu cầu chấp nhận agreement | Account Holder đăng nhập developer.apple.com và chấp nhận |

## 5. Cách ký

Máy CI mới tinh ở mỗi lần chạy. Nếu ký ngay lúc archive, Xcode tạo thêm một chứng chỉ Development mỗi lần và sớm chạm
giới hạn của Apple. Vì vậy CI đặt `IOS_UNSIGNED_ARCHIVE=1`: archive **không ký**, đến bước export mới ký bằng chứng chỉ
Distribution do Apple quản lý trên cloud. Không cần tạo file `.p12` hay provisioning profile.

App hiện không có file entitlements. Nếu sau này thêm capability (Push, iCloud, Sign in with Apple...), kiểm tra lại
bước ký vì archive không ký không mang theo entitlements.

Build trên máy Mac vẫn như cũ: `cd mobile && npm run ios:release`.
