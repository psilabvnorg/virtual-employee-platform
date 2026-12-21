// Màn ngắm chụp tài liệu: camera ngay trong app, khung màu bám theo tờ giấy, người dùng BẤM mới chụp (không tự chụp).
// Chụp xong → CropEditor với khung đã nhận. Không mở được camera ở đây → báo lý do, cho dùng camera của hệ điều hành
// (máy không có camera nào, vd. máy tính để bàn: chuyển luôn).
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { Quad } from 'docvault-core';
import { useBackInterceptor } from '../lib/back';
import { type ShotRequest, detectFrame, shotStore } from '../lib/crop';

export function LiveCameraHost() {
  const req = useSyncExternalStore(shotStore.subscribe, shotStore.get);
  return req ? <LiveCamera req={req} /> : null;
}

const SCAN_MS = 120; // nghỉ giữa hai lần nhận giấy
const HOLD_MS = 500; // mất dấu thoáng qua thì giữ khung cũ, đỡ nhấp nháy

/** Khung mới gần khung cũ thì trượt dần cho đỡ rung; giấy khác / máy lia đi thì nhảy luôn. */
function follow(prev: Quad | null, next: Quad): Quad {
  if (!prev || next.some((p, i) => Math.hypot(p.x - prev[i].x, p.y - prev[i].y) > 0.12)) return next;
  return next.map((p, i) => ({ x: (p.x + prev[i].x) / 2, y: (p.y + prev[i].y) / 2 })) as Quad;
}

function LiveCamera({ req }: { req: ShotRequest }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 }); // khổ hình của camera
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [quad, setQuad] = useState<Quad | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null); // null = máy không có / không điều khiển được
  const [shooting, setShooting] = useState(false);
  const [fail, setFail] = useState(''); // lý do không mở được camera
  const [attempt, setAttempt] = useState(0);

  const cancel = () => req.resolve(null);
  useBackInterceptor(() => {
    cancel();
    return true;
  });

  // Mở camera; quay lại app sau khi ra ngoài thì iOS có thể đã ngắt → mở lại.
  useEffect(() => {
    let live = true;
    let opening = false;
    const stop = () => {
      track.current?.stop();
      track.current = null;
    };
    const open = async () => {
      if (opening) return;
      opening = true;
      stop();
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no getUserMedia');
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        });
        const v = video.current;
        if (!live || !v) return stream.getTracks().forEach((x) => x.stop());
        track.current = stream.getVideoTracks()[0];
        const caps = track.current.getCapabilities?.() as { torch?: boolean } | undefined;
        setTorch(caps?.torch ? false : null);
        v.srcObject = stream;
        await v.play().catch(() => undefined); // iOS: autoplay + playsInline tự phát
      } catch (err) {
        console.warn('[camera] không mở được trong app:', err);
        const name = err instanceof Error ? err.name : '';
        if (!live) return;
        if (name === 'NotFoundError') req.resolve('unavailable');
        else setFail(err instanceof Error ? `${name}: ${err.message}` : String(err));
      } finally {
        opening = false;
      }
    };
    void open();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && track.current?.readyState !== 'live') void open();
      else if (document.visibilityState === 'visible') void video.current?.play().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVisible);
      stop();
    };
  }, [req, attempt]);

  // Xin được camera nhưng mãi không có hình
  useEffect(() => {
    if (size.w || fail) return;
    const id = setTimeout(() => {
      const v = video.current;
      setFail(`no picture (track ${track.current?.readyState ?? 'none'}, video ${v?.readyState ?? '-'}${v?.paused ? ', paused' : ''})`);
    }, 12000);
    return () => clearTimeout(id);
  }, [size.w, fail, attempt]);

  // Nhận giấy liên tục
  useEffect(() => {
    let live = true;
    let timer = 0;
    let seen = 0;
    const scan = async () => {
      const v = video.current;
      if (v && v.videoWidth && v.readyState >= 2 && document.visibilityState === 'visible') {
        const found = await detectFrame(v).catch(() => null);
        if (!live) return;
        const now = performance.now();
        if (found) {
          seen = now;
          setQuad((q) => follow(q, found));
        } else if (now - seen > HOLD_MS) setQuad(null);
      }
      if (live) timer = window.setTimeout(scan, SCAN_MS);
    };
    void scan();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  async function shoot() {
    const v = video.current;
    if (!v?.videoWidth || shooting) return;
    setShooting(true);
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')?.drawImage(v, 0, 0);
    const photo = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.95));
    canvas.width = canvas.height = 0;
    if (photo) req.resolve({ photo, quad });
    else req.resolve('unavailable');
  }

  async function toggleTorch() {
    try {
      await track.current?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  }

  const k = size.w ? Math.min(area.w / size.w, area.h / size.h) : 0;
  const w = size.w * k;
  const h = size.h * k;
  const left = (area.w - w) / 2;
  const top = (area.h - h) / 2;
  const onSize = () => video.current && setSize({ w: video.current.videoWidth, h: video.current.videoHeight });

  return (
    <div className="fixed inset-0 z-[60] bg-black text-white flex flex-col safe-top safe-bottom" role="dialog" aria-modal="true" aria-label={t('live_title')}>
      <div className="flex items-center px-2 min-h-[56px]">
        <button type="button" onClick={cancel} className="tap text-2xl" aria-label={t('cancel')}>
          ✕
        </button>
        <p className="flex-1 text-center text-sm font-semibold" aria-live="polite">
          {fail ? '' : size.w ? t(quad ? 'live_found' : 'live_looking') : t('live_opening')}
        </p>
        {torch === null ? (
          <span className="w-12" />
        ) : (
          <button type="button" onClick={toggleTorch} aria-pressed={torch} aria-label={t('live_torch')} className={`tap rounded-full text-xl ${torch ? 'bg-white/25' : ''}`}>
            🔦
          </button>
        )}
      </div>

      <div ref={areaRef} className="relative flex-1 min-h-0 overflow-hidden">
        <video ref={video} autoPlay playsInline muted onLoadedMetadata={onSize} onResize={onSize} className="absolute inset-0 w-full h-full object-contain" />
        {quad && w > 0 && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none text-accent" data-live={JSON.stringify(quad)}>
            <polygon
              points={quad.map((p) => `${left + p.x * w},${top + p.y * h}`).join(' ')}
              fill="currentColor"
              fillOpacity="0.25"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </svg>
        )}
        {fail && (
          <div className="absolute inset-0 bg-black flex flex-col items-center justify-center gap-3 px-6 text-center" role="alert">
            <p className="font-bold">{t('live_failed')}</p>
            <p className="text-sm text-white/70 break-words select-text">{fail}</p>
            <button
              type="button"
              onClick={() => {
                setFail('');
                setSize({ w: 0, h: 0 });
                setAttempt((n) => n + 1);
              }}
              className="w-full min-h-[52px] rounded-2xl bg-white/10 font-semibold mt-3"
            >
              {t('try_again')}
            </button>
            <button type="button" onClick={() => req.resolve('unavailable')} className="w-full min-h-[52px] rounded-2xl bg-accent text-on-accent font-bold">
              {t('live_system')}
            </button>
          </div>
        )}
      </div>

      <div className="flex justify-center py-5">
        <button
          type="button"
          onClick={shoot}
          disabled={!size.w || shooting || !!fail}
          aria-label={t('live_shoot')}
          className={`w-[76px] h-[76px] rounded-full border-4 p-1 active:scale-95 transition disabled:opacity-40 ${quad ? 'border-accent' : 'border-white'}`}
        >
          <span className="block w-full h-full rounded-full bg-white" />
        </button>
      </div>
    </div>
  );
}
