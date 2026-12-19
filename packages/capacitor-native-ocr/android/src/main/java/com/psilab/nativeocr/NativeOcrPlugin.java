package com.psilab.nativeocr;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

/**
 * OCR bằng Google ML Kit Text Recognition (chữ Latin, gồm cả tiếng Việt có dấu) — chạy trên máy, không cần mạng.
 * JS: NativeOcr.recognize({ image: base64 JPEG/PNG }) → { text, engine: "mlkit" }
 */
@CapacitorPlugin(name = "NativeOcr")
public class NativeOcrPlugin extends Plugin {

    private TextRecognizer recognizer;

    private synchronized TextRecognizer recognizer() {
        if (recognizer == null) recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        return recognizer;
    }

    @PluginMethod
    public void supportedLanguages(PluginCall call) {
        JSObject r = new JSObject();
        r.put("languages", new JSArray());
        r.put("engine", "mlkit");
        call.resolve(r);
    }

    @PluginMethod
    public void recognize(PluginCall call) {
        String data = call.getString("image");
        if (data == null || data.isEmpty()) {
            call.reject("Thiếu ảnh để nhận dạng chữ.");
            return;
        }
        if (data.startsWith("data:") && data.indexOf(',') > 0) data = data.substring(data.indexOf(',') + 1);
        Bitmap bitmap;
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (IllegalArgumentException e) {
            call.reject("Không đọc được ảnh.", e);
            return;
        }
        if (bitmap == null) {
            call.reject("Không đọc được ảnh.");
            return;
        }
        InputImage image = InputImage.fromBitmap(bitmap, 0);
        recognizer()
            .process(image)
            .addOnSuccessListener(
                (Text result) -> {
                    JSObject r = new JSObject();
                    r.put("text", result.getText());
                    r.put("engine", "mlkit");
                    call.resolve(r);
                }
            )
            .addOnFailureListener((Exception e) -> call.reject("Nhận dạng chữ lỗi: " + e.getMessage(), e))
            .addOnCompleteListener(t -> bitmap.recycle());
    }

    @Override
    protected void handleOnDestroy() {
        if (recognizer != null) {
            recognizer.close();
            recognizer = null;
        }
        super.handleOnDestroy();
    }
}
