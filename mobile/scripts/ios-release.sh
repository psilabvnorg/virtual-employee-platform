#!/usr/bin/env bash
# Build, archive and upload the iOS app to App Store Connect.
#
#   npm run ios:release            # archive + upload
#   npm run ios:release -- --no-upload   # archive + export .ipa only
#
# Version (CFBundleShortVersionString) comes from package.json "version".
#   Next store version (3.1 -> 3.2): npm version minor --no-git-tag-version
# Build number (CFBundleVersion) is generated from the current time
# (YYYYMMDDHHMM), so it always increases and never needs editing by hand.
#
# Optional, used by CI (.github/workflows/ios-testflight.yml, see ios/TESTFLIGHT_CI.md):
#   ASC_KEY_PATH, ASC_KEY_ID, ASC_ISSUER_ID   App Store Connect API key instead of the Xcode login
#   IOS_UNSIGNED_ARCHIVE=1                    archive unsigned, sign only at export
set -euo pipefail

UPLOAD=1
[[ "${1:-}" == "--no-upload" ]] && UPLOAD=0

MOBILE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
IOS_DIR="$MOBILE_DIR/ios/App"
OUT_DIR="$IOS_DIR/build"

# 3.1.0 -> 3.1 (App Store shows two-part versions); 3.1.2 stays 3.1.2
VERSION="$(node -p "require('$MOBILE_DIR/package.json').version.replace(/\\.0$/, '')")"
BUILD="$(date +%Y%m%d%H%M)"
ARCHIVE="$OUT_DIR/App-$VERSION-$BUILD.xcarchive"

echo "==> Doc Vault iOS release: version $VERSION, build $BUILD"

cd "$MOBILE_DIR"
npm run build
npx cap sync ios

mkdir -p "$OUT_DIR"

AUTH=()
if [[ -n "${ASC_KEY_PATH:-}" ]]; then
  AUTH=(-authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
fi

# Máy CI mới tinh mà ký lúc archive thì mỗi lần lại sinh thêm một chứng chỉ Development (Apple giới hạn số lượng).
if [[ "${IOS_UNSIGNED_ARCHIVE:-}" == "1" ]]; then
  SIGNING=(CODE_SIGNING_ALLOWED=NO)
else
  # ${AUTH[@]+...}: bash 3.2 của macOS báo lỗi khi mở mảng rỗng lúc set -u
  SIGNING=(-allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"})
fi

echo "==> Archiving"
xcodebuild \
  -project "$IOS_DIR/App.xcodeproj" \
  -scheme App \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  "${SIGNING[@]}" \
  MARKETING_VERSION="$VERSION" \
  CURRENT_PROJECT_VERSION="$BUILD" \
  archive

EXPORT_PLIST="$OUT_DIR/ExportOptions.plist"
if [[ $UPLOAD -eq 1 ]]; then DEST=upload; else DEST=export; fi
cat > "$EXPORT_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$DEST</string>
  <key>teamID</key><string>33FLK3D558</string>
  <key>signingStyle</key><string>automatic</string>
  <key>uploadSymbols</key><true/>
</dict>
</plist>
EOF

echo "==> Exporting ($DEST)"
xcodebuild \
  -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportOptionsPlist "$EXPORT_PLIST" \
  -exportPath "$OUT_DIR/export-$BUILD" \
  -allowProvisioningUpdates ${AUTH[@]+"${AUTH[@]}"}

if [[ $UPLOAD -eq 1 ]]; then
  echo "==> Uploaded $VERSION ($BUILD). It appears in App Store Connect after processing (10-30 min)."
else
  echo "==> IPA in $OUT_DIR/export-$BUILD"
fi
