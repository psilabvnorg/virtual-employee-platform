import React, { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { COMPRESS_TARGETS, formatBytes } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { TabBar } from '../components/TabBar';
import { IconTile } from '../components/PdfHeroArt';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { compressFile, compressedName, isPdfFile, pickFiles } from '../lib/compress';
import { saveFiles, savedNoticeKey, shareFiles } from '../lib/share';

/**
 * Nén PDF / ảnh xuống dưới một dung lượng (vd. 2 MB → 1 MB, 10 MB → dưới 2 MB), ngay trên máy, không cần mạng.
 * Mục tiêu áp dụng cho TỪNG tệp. Mở từ trang Ảnh → PDF (có thể mang sẵn file PDF vừa tạo).
 */
interface Input {
  file: Blob;
  name: string;
  kind: 'pdf' | 'image';
}
interface Output extends Input {
  out: Blob;
  outName: string;
  before: number;
  after: number;
  reached: boolean;
  unchanged: boolean;
}

// Tệp được trang khác chuyển sang (vd. PDF vừa ghép ở Ảnh → PDF).
let handoff: { blob: Blob; name: string }[] = [];
export function setCompressInput(files: { blob: Blob; name: string }[]) {
  handoff = files;
}

/** Mục tiêu mặc định theo tệp lớn nhất: ≤ 4 MB → 1 MB, ≤ 20 MB → 2 MB, lớn hơn → 5 MB. */
function defaultTarget(maxSize: number) {
  if (maxSize <= 4 * 1024 * 1024) return maxSize <= 1024 * 1024 ? 500 * 1024 : 1024 * 1024;
  return maxSize <= 20 * 1024 * 1024 ? 2 * 1024 * 1024 : 5 * 1024 * 1024;
}

const ZipIcon = () => (
  <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 3v5l4 3 4-3V3M8 21v-5l4-3 4 3v5" />
    <path d="M4 12h3M17 12h3" />
  </svg>
);

function FileBadge({ kind }: { kind: 'pdf' | 'image' }) {
  return (
    <span className={`w-10 h-12 shrink-0 rounded-lg grid place-items-center text-[11px] font-black ${kind === 'pdf' ? 'bg-red-600 text-white' : 'bg-accent/15 text-accent'}`}>
      {kind === 'pdf' ? 'PDF' : 'JPG'}
    </span>
  );
}

export default function Compress() {
  const { t } = useTranslation();
  const [inputs, setInputs] = useState<Input[]>([]);
  const [target, setTarget] = useState<number>(1024 * 1024);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [results, setResults] = useState<Output[] | null>(null);

  async function load(files: { blob: Blob; name: string }[]) {
    setError('');
    setResults(null);
    const list: Input[] = [];
    for (const f of files) {
      const pdf = await isPdfFile(f.blob);
      if (!pdf && !f.blob.type.startsWith('image/')) continue;
      list.push({ file: f.blob, name: f.name, kind: pdf ? 'pdf' : 'image' });
    }
    if (!list.length && files.length) setError(t('compress_bad_type'));
    setInputs(list);
    setCustom('');
    if (list.length) setTarget(defaultTarget(Math.max(...list.map((x) => x.file.size))));
  }

  useEffect(() => {
    if (handoff.length) {
      const files = handoff;
      handoff = [];
      void load(files);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function choose() {
    const files = await pickFiles();
    if (files.length) await load(files.map((f) => ({ blob: f, name: f.name })));
  }

  const customBytes = Math.round(parseFloat(custom.replace(',', '.')) * 1024 * 1024);
  const goal = custom && customBytes > 0 ? customBytes : target;

  async function run() {
    setError('');
    const out: Output[] = [];
    try {
      for (let i = 0; i < inputs.length; i++) {
        const it = inputs[i];
        const prefix = inputs.length > 1 ? `${i + 1}/${inputs.length} · ` : '';
        flushSync(() => setBusy(`${prefix}${t('compress_working')}`));
        const r = await compressFile(it.file, goal, {
          onProgress: (p) => setBusy(`${prefix}${p.phase === 'read' ? t('compress_reading', { done: p.done, total: p.total }) : t('compress_working')}`),
        });
        out.push({ ...it, out: r.blob, outName: compressedName(it.name, r.kind, r.unchanged), before: r.before, after: r.after, reached: r.reached, unchanged: r.unchanged });
      }
      setResults(out);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  }

  async function share() {
    if (!results) return;
    setError('');
    setNotice('');
    try {
      if ((await shareFiles(results.map((r) => ({ blob: r.out, name: r.outName })))) === 'saved') setNotice(t(savedNoticeKey()));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/cancel|abort/i.test(msg)) setError(msg);
    }
  }
  async function save() {
    if (!results) return;
    setError('');
    setNotice('');
    try {
      await saveFiles(results.map((r) => ({ blob: r.out, name: r.outName })));
      setNotice(t(savedNoticeKey()));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }


  if (busy) return <LoadingOverlay message={busy} />;
  const totalBefore = results?.reduce((a, r) => a + r.before, 0) ?? 0;
  const totalAfter = results?.reduce((a, r) => a + r.after, 0) ?? 0;

  return (
    <div className="min-h-dvh bg-app flex flex-col pb-tabbar">
      <AppHeader subtitle={t('app_name')} title={t('compress_title')} />

      <div className="flex-1 px-4 pt-3 space-y-4">
        {error && <p className="text-red-500 text-sm bg-red-500/10 rounded-xl px-3 py-2 break-words">{error}</p>}
        {notice && <p className="text-green-700 text-sm bg-green-500/10 rounded-xl px-3 py-2 break-words">{notice}</p>}

        {!inputs.length ? (
          <>
            <section className="relative overflow-hidden rounded-[28px] bg-card border border-line px-5 py-7 text-center shadow-[0_18px_40px_-24px_rgb(var(--c-accent)/0.55)]">
              <div className="absolute -top-16 -right-14 w-44 h-44 rounded-full bg-accent/10" aria-hidden="true" />
              <div className="relative mx-auto w-20 h-20 rounded-3xl grid place-items-center bg-gradient-to-br from-accent to-accent/70 text-on-accent shadow-[inset_0_1px_0_rgba(255,255,255,.4),0_14px_28px_-12px_rgb(var(--c-accent)/0.9)]">
                <svg className="w-10 h-10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5" />
                  <path d="M12 10v7M9.5 14.5L12 17l2.5-2.5" />
                </svg>
              </div>
              <h2 className="relative mt-4 text-[22px] leading-tight font-extrabold text-fg">{t('compress_hero')}</h2>
              <p className="relative mt-1.5 text-sm text-dim leading-relaxed">{t('compress_hint')}</p>
              <div className="relative mt-3 flex justify-center gap-1.5 flex-wrap">
                {['10 MB → 2 MB', '2 MB → 1 MB'].map((x) => (
                  <span key={x} className="px-2.5 py-1 rounded-full bg-accent/10 text-accent text-xs font-semibold">{x}</span>
                ))}
              </div>
            </section>
            <button
              type="button"
              onClick={choose}
              className="w-full min-h-[92px] rounded-3xl px-4 flex items-center gap-4 text-left bg-gradient-to-br from-accent to-accent/80 text-on-accent shadow-[0_14px_28px_-14px_rgb(var(--c-accent)/0.9),inset_0_1px_0_rgba(255,255,255,.3)] active:scale-[0.98] transition-transform"
            >
              <IconTile inverted>
                <ZipIcon />
              </IconTile>
              <span className="flex-1 min-w-0">
                <span className="block text-lg font-bold">{t('compress_pick')}</span>
                <span className="block text-sm opacity-85">{t('compress_pick_sub')}</span>
              </span>
              <span className="text-2xl opacity-80" aria-hidden="true">›</span>
            </button>
          </>
        ) : (
          <>
            {/* Tệp đã chọn / kết quả */}
            <section className="bg-card rounded-3xl border border-line divide-y divide-line">
              {(results ?? inputs).map((it, i) => {
                const r = results?.[i];
                const pct = r && !r.unchanged ? Math.round((1 - r.after / r.before) * 100) : 0;
                return (
                  <div key={i} className="flex items-center gap-3 px-4 py-3">
                    <FileBadge kind={it.kind} />
                    <div className="flex-1 min-w-0">
                      <p className="text-fg font-semibold text-sm truncate">{r ? r.outName : it.name}</p>
                      {r ? (
                        <p className="text-xs mt-0.5">
                          <span className="text-dim line-through">{formatBytes(r.before)}</span>
                          <span className="text-dim"> → </span>
                          <span className="text-fg font-bold">{formatBytes(r.after)}</span>
                          {r.unchanged && <span className="text-dim"> · {t('compress_unchanged')}</span>}
                          {!r.unchanged && !r.reached && <span className="text-amber-600"> · {t('compress_not_reached')}</span>}
                        </p>
                      ) : (
                        <p className="text-dim text-xs mt-0.5">{formatBytes(it.file.size)}</p>
                      )}
                    </div>
                    {pct > 0 && <span className="shrink-0 px-2 py-1 rounded-full bg-green-600/15 text-green-700 text-xs font-bold">−{pct}%</span>}
                  </div>
                );
              })}
            </section>

            {results ? (
              <>
                {results.length > 1 && (
                  <p className="text-sm text-dim text-center">
                    {t('compress_total')}: <b className="text-fg">{formatBytes(totalBefore)} → {formatBytes(totalAfter)}</b>
                  </p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" onClick={save} className="min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base active:opacity-80">
                    💾 {t('save_to_device')}
                  </button>
                  <button type="button" onClick={share} className="min-h-[56px] bg-card text-accent font-bold rounded-2xl text-base border border-accent active:opacity-80">
                    📤 {t('share_action')}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" onClick={() => setResults(null)} className="min-h-[48px] bg-card text-fg font-semibold rounded-2xl text-sm border border-line active:opacity-80">
                    {t('compress_change_target')}
                  </button>
                  <button type="button" onClick={choose} className="min-h-[48px] bg-card text-fg font-semibold rounded-2xl text-sm border border-line active:opacity-80">
                    {t('compress_other')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <section>
                  <p className="text-xs text-dim uppercase tracking-widest font-mono mb-2">{t('compress_target')}</p>
                  <div className="grid grid-cols-4 gap-2">
                    {COMPRESS_TARGETS.map((b) => {
                      const on = !custom && target === b;
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            setTarget(b);
                            setCustom('');
                          }}
                          className={`min-h-[48px] rounded-2xl text-sm font-bold border transition-colors ${on ? 'bg-accent text-on-accent border-accent' : 'bg-card text-fg2 border-line'}`}
                        >
                          ≤ {formatBytes(b)}
                        </button>
                      );
                    })}
                  </div>
                  <label className="mt-2 flex items-center gap-2 bg-card border border-line rounded-2xl px-4 min-h-[48px] focus-within:border-accent">
                    <span className="text-sm text-dim shrink-0">{t('compress_custom')}</span>
                    <input
                      inputMode="decimal"
                      value={custom}
                      onChange={(e) => setCustom(e.target.value.replace(/[^\d.,]/g, ''))}
                      placeholder="1.5"
                      className="flex-1 min-w-0 bg-transparent text-fg text-base outline-none text-right"
                    />
                    <span className="text-sm text-dim shrink-0">MB</span>
                  </label>
                  <p className="text-xs text-dim mt-2 leading-relaxed">
                    {t('compress_per_file')}
                    {inputs.some((x) => x.kind === 'pdf') && ` ${t('compress_pdf_note')}`}
                  </p>
                </section>
                <button type="button" onClick={run} className="w-full min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base active:opacity-80">
                  {t('compress_go', { size: formatBytes(goal) })}
                </button>
                <button type="button" onClick={choose} className="w-full min-h-[44px] text-accent text-sm font-semibold">
                  {t('compress_other')}
                </button>
              </>
            )}
          </>
        )}
      </div>

      <TabBar active="pdf" />
    </div>
  );
}
