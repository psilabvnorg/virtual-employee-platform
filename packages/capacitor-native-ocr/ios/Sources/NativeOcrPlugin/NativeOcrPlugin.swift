import Capacitor
import Foundation
import UIKit
import Vision

/// OCR bằng Apple Vision (VNRecognizeTextRequest) — chạy hoàn toàn trên máy, không cần mạng.
/// JS: NativeOcr.recognize({ image: <base64 JPEG/PNG>, languages?: ["vi-VN", "en-US"] }) → { text, engine, languages }
@objc(NativeOcrPlugin)
public class NativeOcrPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeOcrPlugin"
    public let jsName = "NativeOcr"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "recognize", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "supportedLanguages", returnType: CAPPluginReturnPromise)
    ]

    @objc func supportedLanguages(_ call: CAPPluginCall) {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        let langs = (try? request.supportedRecognitionLanguages()) ?? []
        call.resolve(["languages": langs, "engine": "vision"])
    }

    @objc func recognize(_ call: CAPPluginCall) {
        guard var b64 = call.getString("image"), !b64.isEmpty else {
            call.reject("Thiếu ảnh để nhận dạng chữ.")
            return
        }
        if b64.hasPrefix("data:"), let comma = b64.firstIndex(of: ",") {
            b64 = String(b64[b64.index(after: comma)...])
        }
        guard let data = Data(base64Encoded: b64, options: .ignoreUnknownCharacters),
              let image = UIImage(data: data),
              let cgImage = image.cgImage else {
            call.reject("Không đọc được ảnh.")
            return
        }
        let orientation = NativeOcrPlugin.cgOrientation(image.imageOrientation)
        let wanted = call.getArray("languages", String.self) ?? ["vi-VN", "en-US"]

        DispatchQueue.global(qos: .userInitiated).async {
            let request = VNRecognizeTextRequest()
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            // Chỉ đặt các ngôn ngữ máy hỗ trợ (tiếng Việt chỉ có trên iOS mới); không có thì để Vision tự chọn.
            let supported = (try? request.supportedRecognitionLanguages()) ?? []
            let langs = wanted.filter { supported.contains($0) }
            if !langs.isEmpty {
                request.recognitionLanguages = langs
            } else if #available(iOS 16.0, *) {
                request.automaticallyDetectsLanguage = true
            }
            let handler = VNImageRequestHandler(cgImage: cgImage, orientation: orientation, options: [:])
            do {
                try handler.perform([request])
            } catch {
                call.reject("Nhận dạng chữ lỗi: \(error.localizedDescription)", nil, error)
                return
            }
            let text = NativeOcrPlugin.plainText(request.results ?? [])
            call.resolve(["text": text, "engine": "vision", "languages": request.recognitionLanguages])
        }
    }

    /// Ghép các đoạn chữ thành văn bản: theo dòng từ trên xuống, trong dòng từ trái sang phải.
    static func plainText(_ observations: [VNRecognizedTextObservation]) -> String {
        struct Piece { let text: String; let box: CGRect }
        let pieces: [Piece] = observations.compactMap { obs in
            guard let top = obs.topCandidates(1).first else { return nil }
            return Piece(text: top.string, box: obs.boundingBox)
        }
        // Toạ độ Vision: gốc ở góc dưới trái → y lớn hơn là ở trên.
        let sorted = pieces.sorted { $0.box.midY > $1.box.midY }
        var lines: [[Piece]] = []
        for p in sorted {
            if let last = lines.last?.last, abs(last.box.midY - p.box.midY) < min(last.box.height, p.box.height) * 0.5 {
                lines[lines.count - 1].append(p)
            } else {
                lines.append([p])
            }
        }
        return lines
            .map { $0.sorted { $0.box.minX < $1.box.minX }.map(\.text).joined(separator: " ") }
            .joined(separator: "\n")
    }

    static func cgOrientation(_ o: UIImage.Orientation) -> CGImagePropertyOrientation {
        switch o {
        case .up: return .up
        case .down: return .down
        case .left: return .left
        case .right: return .right
        case .upMirrored: return .upMirrored
        case .downMirrored: return .downMirrored
        case .leftMirrored: return .leftMirrored
        case .rightMirrored: return .rightMirrored
        @unknown default: return .up
        }
    }
}
