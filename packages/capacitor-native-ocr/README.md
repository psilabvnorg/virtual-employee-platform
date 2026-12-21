# capacitor-native-ocr

Plugin Capacitor nội bộ: nhận dạng chữ trong ảnh bằng engine có sẵn của máy, trả về **văn bản thuần**.

| Nền tảng | Engine | Mạng |
|---|---|---|
| iOS 15+ | Apple Vision `VNRecognizeTextRequest` (accurate) — tiếng Việt khi iOS hỗ trợ `vi-VN`, không thì tự chọn | không cần |
| Android 7+ | Google ML Kit Text Recognition v2, mô hình Latin đóng gói | không cần |

```ts
import { registerPlugin } from '@capacitor/core';
const NativeOcr = registerPlugin<{ recognize(o: { image: string; languages?: string[] }): Promise<{ text: string; engine: string }> }>('NativeOcr');
const { text } = await NativeOcr.recognize({ image: base64Jpeg });
```

Chỉ iOS: `NativeOcr.detectDocument({ image })` → `{ corners: [[x, y] × 4], confidence }` — 4 góc tờ giấy trong ảnh (Vision
`VNDetectDocumentSegmentationRequest`, toạ độ 0..1 gốc trên trái), rỗng nếu không thấy. Dùng trong `mobile/src/lib/crop.ts`.

App dùng qua `mobile/src/lib/ocr.ts`. Sau khi sửa code native: `npx cap sync` trong `mobile/`.
