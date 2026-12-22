// Màn chỉnh khung giấy: hiện ngay sau khi bấm chụp (Cài đặt → Tự cắt trang khi chụp). App tự đặt 4 góc theo mép giấy,
// người dùng kéo góc / cạnh cho khớp → cắt nền, làm phẳng. Vẽ một lần ở App, mọi nơi chụp đều dùng (lib/crop.askCrop).
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { FULL_QUAD, type Pt, type Quad, isUsableQuad, rotateQuad } from 'docvault-core';
import { useBackInterceptor } from '../lib/back';
import { type CropImage, type CropRequest, DEFAULT_QUAD, cropPage, cropStore, detectQuad, loadCropImage } from '../lib/crop';

export function CropHost() {
  const req = useSyncExternalStore(cropStore.subscribe, cropStore.get);
  return req ? <CropEditor key={req.index} req={req} /> : null;
}

const PAD = 24; // chừa chỗ để ngón tay nắm được góc sát mép ảnh
const GRAB = 44; // bán kính bắt góc / cạnh (px)
const LOUPE = 112;

function CropEditor({ req }: { req: CropRequest }) {
  const { t } = useTranslation();
  const [img, setImg] = useState<CropImage | null>(null);
  const [quad, setQuad] = useState<Quad>(DEFAULT_QUAD);
  const [auto, setAuto] = useState<Quad | null>(null); // khung máy nhận được
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState<{ corners: number[]; x: number; y: number; start: Quad } | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const areaRef = useRef<HTMLDivElement>(null);

  const discard = () => req.resolve({ blob: null, more: false });
  useBackInterceptor(() => {
    discard();
    return true;
  });

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const loaded = await loadCropImage(req.photo);
        if (!live) return URL.revokeObjectURL(loaded.url);
        const found = (await detectQuad(loaded.blob)) ?? req.hint;
        if (!live) return URL.revokeObjectURL(loaded.url);
        setImg(loaded);
        setAuto(found);
        setQuad(found ?? DEFAULT_QUAD);
      } catch (err) {
        if (live) setError(err instanceof Error ? err.message : String(err));
      }
      if (live) setBusy(false);
    })();
    return () => {
      live = false;
    };
  }, [req]);
  useEffect(() => () => void (img && URL.revokeObjectURL(img.url)), [img]);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = img ? Math.max(0, Math.min((area.w - 2 * PAD) / img.width, (area.h - 2 * PAD) / img.height)) : 0;
  const w = img ? img.width * scale : 0;
  const h = img ? img.height * scale : 0;
  const left = (area.w - w) / 2;
  const top = (area.h - h) / 2;
  const at = (p: Pt) => ({ x: left + p.x * w, y: top + p.y * h });
  const pts = quad.map(at);
  const mids = pts.map((p, i) => ({ x: (p.x + pts[(i + 1) % 4].x) / 2, y: (p.y + pts[(i + 1) % 4].y) / 2 }));

  const pos = (e: React.PointerEvent) => {
    const r = areaRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function down(e: React.PointerEvent) {
    if (busy || !img || drag) return;
    const p = pos(e);
    const near = (list: Pt[]) => {
      let best = -1;
      let min = GRAB;
      list.forEach((q, i) => {
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < min) [best, min] = [i, d];
      });
      return best;
    };
    const c = near(pts); // góc ưu tiên hơn cạnh
    const m = c < 0 ? near(mids) : -1;
    if (c < 0 && m < 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ corners: c >= 0 ? [c] : [m, (m + 1) % 4], ...p, start: quad });
  }
  function move(e: React.PointerEvent) {
    if (!drag) return;
    const p = pos(e);
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    const next = drag.start.map((q, i) =>
      drag.corners.includes(i) ? { x: clamp(q.x + (p.x - drag.x) / w), y: clamp(q.y + (p.y - drag.y) / h) } : q,
    ) as Quad;
    if (isUsableQuad(next)) setQuad(next); // không cho kéo thành hình bắt chéo
  }

  async function rotate() {
    if (!img || busy) return;
    setBusy(true);
    try {
      setImg(await loadCropImage(img.blob, 90));
      setQuad(rotateQuad(quad));
      setAuto(auto && rotateQuad(auto));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  }

  async function finish(more: boolean) {
    if (!img || busy) return;
    setBusy(true);
    setError('');
    await new Promise((r) => setTimeout(r, 30)); // vẽ vòng chờ trước khi tính
    try {
      req.resolve({ blob: await cropPage(img, quad), more });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const isWhole = quad === FULL_QUAD;
  const focus = drag?.corners.length === 1 ? drag.corners[0] : -1;
  const tool = 'min-h-[48px] flex-1 rounded-2xl bg-white/10 text-white text-sm font-semibold active:opacity-70 disabled:opacity-40';

  return (
    <div className="fixed inset-0 z-[60] bg-black text-white flex flex-col safe-top safe-bottom" role="dialog" aria-modal="true" aria-label={t('crop_title')}>
      <div className="flex items-center px-2 min-h-[56px]">
        <button type="button" onClick={discard} className="tap text-2xl" aria-label={t('crop_discard')}>
          ✕
        </button>
        <div className="flex-1 text-center">
          <p className="font-bold">{t('crop_title')}</p>
          <p className="text-xs text-white/60">{busy || error ? ' ' : t(auto ? 'crop_found' : 'crop_manual')}</p>
        </div>
        <span className="w-12" />
      </div>

      <div
        ref={areaRef}
        className="relative flex-1 min-h-0 overflow-hidden select-none"
        style={{ touchAction: 'none' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
      >
        {img && w > 0 && (
          <>
            <img src={img.url} alt="" draggable={false} className="absolute max-w-none pointer-events-none" style={{ left, top, width: w, height: h }} />
            <svg className="absolute inset-0 w-full h-full pointer-events-none" data-quad={JSON.stringify(quad)}>
              <path
                fillRule="evenodd"
                fill="rgba(0,0,0,.5)"
                d={`M${left} ${top}h${w}v${h}h${-w}Z M${pts.map((p) => `${p.x} ${p.y}`).join('L')}Z`}
              />
              <polygon points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#fff" strokeWidth="2" />
              {mids.map((m, i) => {
                const a = pts[i];
                const b = pts[(i + 1) % 4];
                const n = Math.hypot(b.x - a.x, b.y - a.y) || 1;
                const dx = ((b.x - a.x) / n) * 12;
                const dy = ((b.y - a.y) / n) * 12;
                return <line key={i} x1={m.x - dx} y1={m.y - dy} x2={m.x + dx} y2={m.y + dy} stroke="#fff" strokeWidth="6" strokeLinecap="round" />;
              })}
              {pts.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={i === focus ? 14 : 9} fill={i === focus ? 'none' : '#fff'} stroke="#fff" strokeWidth="2" />
              ))}
            </svg>
            {focus >= 0 && (
              // Kính lúp: ngón tay che mất góc đang kéo
              <div
                className="absolute rounded-full border-2 border-white overflow-hidden bg-black pointer-events-none"
                style={{ width: LOUPE, height: LOUPE, top: 8, ...(pts[focus].x < area.w / 2 ? { right: 8 } : { left: 8 }) }}
              >
                <img
                  src={img.url}
                  alt=""
                  className="absolute max-w-none"
                  style={{ width: w * 2.5, height: h * 2.5, left: LOUPE / 2 - 2 - quad[focus].x * w * 2.5, top: LOUPE / 2 - 2 - quad[focus].y * h * 2.5 }}
                />
                <span className="absolute left-1/2 top-0 h-full w-px bg-accent" />
                <span className="absolute top-1/2 left-0 w-full h-px bg-accent" />
              </div>
            )}
          </>
        )}
        {busy && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/60">
            <div className="w-10 h-10 border-4 border-accent border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-white/80">{t('processing')}</p>
          </div>
        )}
        {error && <p className="absolute inset-x-4 top-4 text-sm bg-red-600 rounded-xl px-3 py-2 break-words">{error}</p>}
      </div>

      <div className="px-4 pt-3 pb-2 space-y-3">
        <div className="flex gap-3">
          <button type="button" onClick={rotate} disabled={!img || busy} className={tool}>
            ⟳ {t('rotate')}
          </button>
          <button type="button" onClick={() => setQuad(isWhole ? auto ?? DEFAULT_QUAD : FULL_QUAD)} disabled={!img || busy} className={tool}>
            {isWhole ? `▱ ${t('crop_frame')}` : `⤢ ${t('crop_whole')}`}
          </button>
        </div>
        {!req.single && (
          <button type="button" onClick={() => finish(true)} disabled={!img || busy} className="w-full min-h-[56px] rounded-2xl border-2 border-accent bg-accent/20 text-white font-bold text-base active:opacity-80 disabled:opacity-40">
            📷 {t('take_next')}
          </button>
        )}
        <button type="button" onClick={() => finish(false)} disabled={!img || busy} className="w-full min-h-[56px] rounded-2xl bg-accent text-on-accent font-bold text-base active:opacity-80 disabled:opacity-40">
          ✓ {t('crop_done')}
        </button>
      </div>
    </div>
  );
}
