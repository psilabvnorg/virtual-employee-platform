// Cắt trang sau khi bấm chụp: tự nhận 4 góc tờ giấy (iOS: Apple Vision qua plugin capacitor-native-ocr; Android / web,
// hoặc Vision không thấy: findPaper của docvault-core) → người dùng
// chỉnh trong CropHost (components/CropEditor) → làm phẳng. Máy không nhận được thì khung mặc định, kéo góc bằng tay.
import { Capacitor } from '@capacitor/core';
import { FULL_QUAD, type Quad, cropSize, findPaper, imageToJpeg, isUsableQuad, orderQuad, warpQuad } from 'docvault-core';
import { NativeOcr, nativeOcrAvailable, toJpegBase64 } from './ocr';

export interface CropImage {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

/** Khung mặc định khi không nhận được mép giấy. */
export const DEFAULT_QUAD: Quad = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
];

/** Ảnh gốc → JPEG đúng chiều, vừa phải (canvas iOS giới hạn điểm ảnh). `rotate`: xoay thêm. */
export async function loadCropImage(blob: Blob, rotate = 0): Promise<CropImage> {
  const j = await imageToJpeg({ blob, rotate }, { maxDim: 3000, jpeg: 0.93 });
  const out = new Blob([j.bytes as BlobPart], { type: 'image/jpeg' });
  return { blob: out, url: URL.createObjectURL(out), width: j.width, height: j.height };
}

/** 4 góc tờ giấy trong ảnh; null nếu máy không nhận được. */
export async function detectQuad(blob: Blob): Promise<Quad | null> {
  return (await detectNative(blob)) ?? (await detectLocal(blob).catch(() => null));
}

async function detectLocal(blob: Blob): Promise<Quad | null> {
  const bmp = await createImageBitmap(blob);
  const q = findIn(bmp, bmp.width, bmp.height);
  bmp.close();
  return q;
}

function shrink(src: CanvasImageSource, w: number, h: number, max: number): HTMLCanvasElement {
  const s = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * s);
  canvas.height = Math.round(h * s);
  canvas.getContext('2d', { willReadFrequently: true })?.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function findIn(src: CanvasImageSource, w: number, h: number): Quad | null {
  const c = shrink(src, w, h, 320);
  const px = c.getContext('2d')?.getImageData(0, 0, c.width, c.height);
  c.width = c.height = 0;
  return px ? findPaper(px) : null;
}

let nextNative = 0;
/** 4 góc giấy trong khung hình camera đang chạy (gọi liên tục). iOS: không thấy thì hỏi thêm Vision, tối đa ~3 lần / giây. */
export async function detectFrame(v: HTMLVideoElement): Promise<Quad | null> {
  const q = findIn(v, v.videoWidth, v.videoHeight);
  if (q || Capacitor.getPlatform() !== 'ios' || performance.now() < nextNative) return q;
  nextNative = performance.now() + 350;
  const c = shrink(v, v.videoWidth, v.videoHeight, 640);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.7));
  return blob && detectNative(blob);
}

async function detectNative(blob: Blob): Promise<Quad | null> {
  if (Capacitor.getPlatform() !== 'ios' || !nativeOcrAvailable()) return null;
  try {
    const { corners } = await NativeOcr.detectDocument({ image: await toJpegBase64({ blob }, 1400) });
    if (corners?.length !== 4) return null;
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    const q = orderQuad(corners.map(([x, y]) => ({ x: clamp(x), y: clamp(y) })));
    return isUsableQuad(q, 0.05) ? q : null;
  } catch (err) {
    console.warn('[crop] không nhận được mép giấy:', err);
    return null;
  }
}

const isFull = (q: Quad) => q.every((p, i) => Math.hypot(p.x - FULL_QUAD[i].x, p.y - FULL_QUAD[i].y) < 0.002);

/** Cắt theo 4 góc và làm phẳng. */
export async function cropPage(img: CropImage, quad: Quad): Promise<Blob> {
  if (isFull(quad)) return img.blob;
  const bmp = await createImageBitmap(img.blob);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D unavailable');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const src = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const size = cropSize(quad, src.width, src.height);
  const out = ctx.createImageData(size.width, size.height);
  warpQuad(src, quad, out);
  canvas.width = size.width;
  canvas.height = size.height;
  ctx.putImageData(out, 0, 0);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error('Canvas export failed');
  return blob;
}

// ---------- yêu cầu cắt ảnh (lib/capture gọi, CropHost trong App hiện màn chỉnh) ----------

export interface CropResult {
  /** Trang đã cắt; null = bỏ ảnh này */
  blob: Blob | null;
  /** Chụp tiếp trang nữa */
  more: boolean;
}
export interface CropRequest {
  photo: Blob;
  /** Trang thứ mấy trong lượt chụp này */
  index: number;
  /** Chỉ cắt một ảnh có sẵn: ẩn nút "Chụp trang tiếp" */
  single?: boolean;
  /** Khung thấy lúc ngắm, dùng khi không nhận được trên ảnh đã chụp */
  hint: Quad | null;
  resolve: (r: CropResult) => void;
}

/** Ảnh vừa chụp trong màn ngắm; null = người dùng đóng; 'unavailable' = không mở được camera trong app. */
export type ShotResult = { photo: Blob; quad: Quad | null } | null | 'unavailable';
export interface ShotRequest {
  resolve: (r: ShotResult) => void;
}

/** Hộp chờ một yêu cầu: `ask` mở màn tương ứng (host trong App đọc qua store) và chờ người dùng xong. */
function makeAsk<Res, Req extends { resolve: (r: Res) => void }>() {
  let current: Req | null = null;
  const listeners = new Set<() => void>();
  const set = (r: Req | null) => {
    current = r;
    listeners.forEach((l) => l());
  };
  return {
    store: {
      subscribe(l: () => void) {
        listeners.add(l);
        return () => void listeners.delete(l);
      },
      get: () => current,
    },
    ask: (input: Omit<Req, 'resolve'>) =>
      new Promise<Res>((done) => {
        const req = {
          ...input,
          resolve: (r: Res) => {
            if (current !== req) return;
            set(null);
            done(r);
          },
        } as Req;
        set(req);
      }),
  };
}

const crop = makeAsk<CropResult, CropRequest>();
export const cropStore = crop.store;
/** Mở màn chỉnh khung giấy cho ảnh vừa chụp. */
export const askCrop = crop.ask;

const shot = makeAsk<ShotResult, ShotRequest>();
export const shotStore = shot.store;
/** Mở màn ngắm chụp (khung bám theo giấy, bấm mới chụp). */
export const askShot = () => shot.ask({});
