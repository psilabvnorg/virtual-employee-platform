import { useCallback, useState } from 'react';
import { ocrImage } from '../lib/ocr';

/** OCR một ảnh (trang Xem lại): engine native của máy, tesseract khi chạy trên trình duyệt. */
export function useOcr() {
  const [text, setText] = useState('');
  const [progress, setProgress] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  const scan = useCallback(async (file: Blob, rotate = 0) => {
    setScanning(true);
    setProgress(0);
    setError('');
    setText('');
    try {
      setText(await ocrImage({ blob: file, rotate }));
    } catch (err) {
      setError(`OCR failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setScanning(false);
    }
  }, []);

  const reset = useCallback(() => {
    setText('');
    setProgress(0);
    setError('');
  }, []);

  return { scan, reset, text, progress, scanning, error };
}
