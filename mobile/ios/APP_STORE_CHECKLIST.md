# App Store Submission Checklist — Doc Vault (`com.psilab.docvault`)

> **Status: Submitted for App Store Review** — 2026-06-13. Apple estimates 24–48 hours.

> For the full step-by-step publishing guide, see [APP_STORE_SUBMIT_REVIEW.md](APP_STORE_SUBMIT_REVIEW.md).

## Table of Contents
- [Apple Developer Account](#apple-developer-account)
- [App Store Connect Metadata](#app-store-connect-metadata)
- [Screenshots](#screenshots-must-show-app-in-use-not-just-loginsplash-screen)
- [App Icon](#app-icon)
- [Technical Requirements](#technical-requirements)
- [Privacy Requirements](#privacy-requirements)
- [Capacitor / Web Wrapper Considerations](#capacitor--web-wrapper-considerations)
- [App Review Information](#app-review-information-fill-in-app-store-connect-before-submitting)
- [Pre-Submission Testing](#pre-submission-testing)
- [After Submission — Good to Know](#after-submission--good-to-know)
- [Next Steps](#next-steps)

---

---

## Version 3.0 (build 1) — cập nhật theo task1 (12/2026)

> App Store Connect: 2.0 đã Ready for Distribution; 3.0 đang Prepare for Submission. Code đã đặt `MARKETING_VERSION = 3.0`, `CURRENT_PROJECT_VERSION = 1` (nếu upload lỗi trùng build thì tăng lên). Team ký: organization `33FLK3D558`.

### Đã làm trong code
- [x] `MARKETING_VERSION = 3.0`, `CURRENT_PROJECT_VERSION = 1` (project.pbxproj), `APP_VERSION` trong `src/lib/branding.ts`
- [x] `viewport-fit=cover` + header dùng chung `AppHeader` (nút back 48×48, chevron + "Quay lại", `padding-top: max(safe-area-inset-top, 12px)`) — sửa lỗi nút back khó bấm, header sát Dynamic Island
- [x] Thanh tab dưới có `safe-bottom`, mỗi nút cao ≥ 48px
- [x] Scope Google đổi từ `drive` (restricted, cần thẩm định CASA) sang **`drive.file`** — bỏ màn hình chọn thư mục có sẵn; app tự tạo thư mục gốc `PSI_DOCS` (gắn `appProperties.docvaultRoot=1`)
- [x] **Privacy manifest** `App/PrivacyInfo.xcprivacy` (đã thêm vào target App → Copy Bundle Resources): không tracking; thu thập Email, User ID (linked), Photos, Other User Content (not linked), mục đích App Functionality
- [x] Chụp nhiều trang → ghép 1 PDF trên máy → màn hình tag → tải lên; hàng đợi offline v2 (PDF + metadata, tự chuyển dữ liệu v1); trang Tìm kiếm hoạt động (lọc category/năm/quý/loại giấy tờ/type/tên)
- [x] Chính sách bảo mật (`docs/privacy-policy.html`) cập nhật: `drive.file`, PDF ghép trên máy, file `_docvault_config.json`

### Việc phải làm ngoài code
- [ ] **Google Cloud — dùng CHUNG một project với web Hợp Đồng Online** (với `drive.file`, client khác project không thấy file của nhau):
  - [x] OAuth client **iOS** "Doc Vault iOS" `6665982716-1t6a7l2sd4b4uec9o0bp9qsl8tsdp9b5` (project claw69, bundle `com.psilab.docvault`, team `33FLK3D558`) — đã gắn vào `useGoogleAuth.ts` + URL scheme `Info.plist` (12/2026). Trước đó iOS dùng chung client Android.
  - OAuth client **iOS** nằm trong project chung. Nếu tạo client mới: đặt `VITE_GOOGLE_CLIENT_ID` khi build và sửa URL scheme `com.googleusercontent.apps.<id>` trong `Info.plist`
  - OAuth consent screen: **bỏ scope `.../auth/drive`**, chỉ giữ `drive.file` + `openid email profile` → không còn là restricted scope, không cần CASA
- [x] `npm run build -w doc-vault-mobile && npx cap sync ios` (đã chạy 12/2026)
- (cũ) `npm run build -w doc-vault-mobile && npx cap sync ios` (đường dẫn plugin SPM giờ là `../../../../node_modules` vì repo chuyển sang npm workspaces)
- [ ] Mở Xcode, kiểm tra `PrivacyInfo.xcprivacy` có trong *Build Phases → Copy Bundle Resources*; Archive → Upload
- [ ] **App Privacy** trên App Store Connect: thêm *Other User Content* (tag, tên tài liệu) cho khớp privacy manifest
- [ ] **Ảnh chụp màn hình mới** (luồng mới): (1) Trang chủ 4 category, (2) Chọn loại giấy tờ, (3) Chụp nhiều trang, (4) Xem lại trang, (5) Màn hình tag với tên file xem trước, (6) Tìm kiếm có bộ lọc. Bỏ ảnh "Drive Storage Selected" (không còn chọn thư mục)
- [ ] Mô tả: thay dòng “Choose exactly which Google Drive folder receives your files” bằng “Files are organised automatically: category → year → quarter, named by date, name and type”
- [ ] **Test trên thiết bị**: iPhone 14 Pro Max (Dynamic Island) và iPhone SE (màn nhỏ, có nút Home): nút back bấm trúng ngay lần đầu, header không bị Dynamic Island che, tab bar không đè thanh home; đăng nhập lại (scope mới) → tạo thư mục → chụp 3 trang → tag → tải lên → mở trên Drive; tắt mạng → lưu offline → bật mạng → tự tải
- [ ] Người dùng bản 1.0 phải **đăng nhập lại** (scope đổi). File cũ trong thư mục họ tự chọn trước đây vẫn nằm nguyên, nhưng app 1.1 không thấy nữa (giới hạn của `drive.file`)

### What's New (3.0)
```
• Capture multi-page documents and merge them into a single PDF
• New categories: Contracts & Invoices (by year/quarter), Certificates, Personal ID, Other
• Tag documents by type and name — file names are generated automatically
• Search by category, year, quarter, document type, tag and name
• Bigger, easier back button; layout fixed for Dynamic Island and small screens
• Doc Vault now only accesses files it creates in your Google Drive
```

## Apple Developer Account
- [x] Team ID cũ `59TK72Z3PP` (tài khoản cá nhân Nathan) — **đã chuyển sang organization, team mới `33FLK3D558`** ✅
- [x] Assigned **Admin** role in App Store Connect ✅
- [x] Bundle ID `com.psilab.docvault` registered under Nathan's team ✅
- [x] App registered in App Store Connect under Nathan's account ✅
- [x] Distribution certificate + provisioning profile created via Automatic Signing ✅
- [x] Note: Tài khoản đã là Organization; Cuong có quyền Admin nên tự Archive/Upload được từ Mac của mình (đăng nhập Xcode bằng tài khoản cá nhân) ✅

---

## App Store Connect Metadata

- [x] **App name**: `Doc Vault PsiLab` ✅
- [x] **Subtitle**: `Scan & Store to Google Drive` ✅
- [x] **Description**: filled ✅
- [x] **Keywords**: `document scanner,google drive,scan,invoice,receipt,contract,ocr,vault,storage` ✅
- [x] **Support URL**: `https://psilabvnorg.github.io/virtual-employee-platform` ✅
- [x] **Privacy Policy URL**: `https://psilabvnorg.github.io/virtual-employee-platform/privacy-policy.html` ✅
- [x] **Copyright**: `© 2026 PSI` ✅
- [x] **Category**: Primary — Productivity / Secondary — Business ✅
- [x] **Age Rating**: 4+ questionnaire completed ✅

### Description Draft

```
Doc Vault turns your phone into a portable document scanner that saves everything straight to your Google Drive — no new accounts, no extra storage, no monthly fees.

CAPTURE & ORGANISE
Photograph documents with your camera or import from your photo library. Every file is automatically sorted into categories: Invoices, Contracts, Certificates, Government IDs, Receipts, and more.

YOUR DATA, YOUR DRIVE
Files go directly into your own Google Drive folder — Doc Vault has no servers and stores nothing on our end. You stay in full control of your documents at all times.

WORKS OFFLINE TOO
No internet? No problem. Doc Vault queues your uploads and syncs them automatically the moment you're back online.

TEXT RECOGNITION
Extract text from scanned documents with built-in OCR, making your files searchable.

SIMPLE & PRIVATE
• Sign in once with Google — no separate account needed
• Files are organised automatically: category → year → quarter, named by date, name and type
• Delete all app data at any time from Settings
• Available in English and Vietnamese

Doc Vault is ideal for freelancers, small business owners, and anyone who needs a reliable, private place to keep important paperwork.
```

### What's New (for version 1.0)

```
Initial release.
```

---

## Screenshots (must show app in use, not just login/splash screen)

- [x] **iPhone 6.9"** (iPhone 16 Pro Max): 1320×2868 px ✅
- [x] **iPhone 6.5"** (iPhone 14 Plus): 1284×2778 px ✅
- [x] iPad 13" — skipped (iPhone-only submission) ✅

> Upload order: (1) Category Selection, (2) Review and Upload Receipt Image, (3) Receipt Text Extracted, (4) Drive Storage Selected, (5) Settings

---

## App Icon

- [x] `AppIcon-512@2x.png` (1024×1024) renders correctly on device ✅
- [x] Icon meets 4+ age rating standards ✅
- [x] Icon does not infringe any trademarks ✅

---

## Technical Requirements

- [x] No crashes — tested on physical device ✅
- [x] IPv6 compatibility — tested on 4G/LTE network ✅
- [x] `NSAllowsArbitraryLoadsInWebContent` — required for Capacitor WKWebView fetch() ✅
- [x] `UIRequiredDeviceCapabilities` = `arm64` ✅
- [x] Google OAuth URL scheme registered in `Info.plist` ✅
- [x] Marketing version `1.0` and build number `1` set ✅
- [x] Export Compliance answered during upload — answered "No" to France/government question, exempt from encryption regulations ✅

---

## Privacy Requirements

- [x] `NSCameraUsageDescription` — set with concrete example ✅
- [x] `NSPhotoLibraryUsageDescription` — set ✅
- [x] `NSPhotoLibraryAddUsageDescription` — set ✅
- [x] In-app link to Privacy Policy — Settings → About ✅
- [x] Account deletion flow — "Delete All App Data" in Settings ✅
- [x] **App Privacy nutrition label** — filled in App Store Connect ✅
- [x] No third-party analytics or advertising SDKs ✅

---

## Capacitor / Web Wrapper Considerations

- [x] Native plugins in use: Camera, Filesystem, Browser — not a bare web wrapper ✅
- [x] No backend required — app works entirely via Google APIs ✅
- [x] **Demo Google account** — real Google account with sample documents in Drive ready for Apple reviewers ✅

---

## App Review Information

- [x] Demo account credentials provided ✅
- [x] Special configuration notes filled ✅
- [x] Contact information filled ✅
- [x] Review notes filled — includes Capacitor explanation, NSAllowsArbitraryLoadsInWebContent justification, Sign in with Apple exception ✅

---

## Pre-Submission Testing

- [x] Test on a physical iPhone with the latest iOS version ✅
- [x] Test all permission prompts (camera, photo library) ✅
- [x] Test Google Sign-In flow end-to-end ✅
- [x] IPv6 compatibility — tested on 4G/LTE ✅
- [x] Verify all public links work ✅
- [x] Tested on TestFlight build — app opened successfully on Phancuong's iPhone ✅

---

## After Submission — Good to Know

- 90% of apps reviewed within **24 hours** — check status in App Store Connect
- If rejected: respond in App Store Connect, fix, resubmit — do not create a new listing
- One **appeal** allowed per rejection at developer.apple.com/contact/app-store
- **Expedited review** available for critical bugs or time-sensitive releases
- Version number must be **incremented** for every new build upload (bump `CURRENT_PROJECT_VERSION` in Xcode)
- For future updates: Cuong (Admin của organization) có thể archive từ Mac của mình — pull latest from git, `npm install && npm run build && npx cap sync ios`, then Archive

---

## Next Steps

| # | TODO | Who | Status |
|---|---|---|---|
| 1 | Register `com.psilab.docvault` on developer.apple.com | Nathan | ✅ Done |
| 2 | Accept Program License Agreement | Nathan | ✅ Done |
| 3 | Create app listing in App Store Connect | Cuong | ✅ Done |
| 4 | Paste Support URL + Privacy Policy URL | Cuong | ✅ Done |
| 5 | Fill Age Rating questionnaire | Cuong | ✅ Done |
| 6 | Fill App Privacy nutrition label | Cuong | ✅ Done |
| 7 | Fill App Review Information | Cuong | ✅ Done |
| 8 | Archive + upload build via Xcode | Nathan | ✅ Done |
| 9 | TestFlight — build processed, tested on device | Cuong | ✅ Done |
| 10 | Submit for App Store review | Cuong | ✅ **Submitted 2026-06-13** |
| 11 | App approved and live on App Store | Apple | ⏳ Pending (24–48 hrs) |

---

### For Future Updates — Archive Checklist

```bash
git pull origin master
npm install            # tại thư mục gốc (npm workspaces)
npm run build -w doc-vault-mobile
cd mobile
npx cap sync ios
npx cap open ios
```

In Xcode:
1. Bump `CURRENT_PROJECT_VERSION` (Build Number) — e.g. 1 → 2
2. Connect any iPhone via USB (needed for provisioning profile)
3. Target: **Any iOS Device (arm64)**
4. **Product → Archive → Distribute App → App Store Connect → Upload**
5. Export Compliance: **No** to France question → **Yes** to exempt
