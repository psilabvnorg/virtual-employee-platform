import React from 'react';
import { useTranslation } from 'react-i18next';
import { type DocMeta, buildFileName, folderPath, isValidYmd } from 'docvault-core';
import { pickFromGallery, pickPdf, takePages } from '../lib/capture';
import type { PageItem, PickedPdf } from '../lib/draft';
import { getStoredRoot } from '../lib/drive';
import { openExternal } from '../lib/labels';

/**
 * Đính kèm giấy tờ: chụp nhiều trang / chọn ảnh / chọn PDF (cùng cách lấy trang với luồng "Lưu tài liệu"), xem
 * trang đã chọn, bỏ từng trang. Dùng cho ảnh hoá đơn và hợp đồng khi nhập thu chi.
 * `run` bọc thao tác lấy ảnh (hiện "Đang xử lý…", báo lỗi camera) — do trang chứa quyết định.
 */
export function DocAttach({
  pages,
  setPages,
  picked,
  setPicked,
  run,
  existingUrl,
  viewLabel,
}: {
  pages: PageItem[];
  setPages: React.Dispatch<React.SetStateAction<PageItem[]>>;
  picked: PickedPdf | null;
  setPicked: (p: PickedPdf | null) => void;
  run: (fn: () => Promise<void>) => void;
  /** Sửa khoản đã có giấy tờ: nút xem bản cũ (chọn mới thì thay) */
  existingUrl?: string;
  viewLabel?: string;
}) {
  const { t } = useTranslation();
  const addPages = (list: PageItem[]) => {
    if (!list.length) return;
    setPicked(null);
    setPages((x) => [...x, ...list]);
  };
  const shoot = () => run(async () => addPages(await takePages()));
  const gallery = () => run(async () => addPages(await pickFromGallery()));
  const pdf = () =>
    run(async () => {
      const f = await pickPdf();
      if (!f) return;
      setPages((x) => {
        x.forEach((p) => URL.revokeObjectURL(p.url));
        return [];
      });
      setPicked(f);
    });
  const removePage = (pid: string) =>
    setPages((x) => {
      const p = x.find((y) => y.id === pid);
      if (p) URL.revokeObjectURL(p.url);
      return x.filter((y) => y.id !== pid);
    });
  const btn = 'min-h-[52px] bg-surface text-fg text-sm font-semibold rounded-2xl border border-muted active:opacity-80';

  return (
    <>
      {existingUrl && !picked && !pages.length && (
        <div className="flex items-center gap-2 mb-2">
          <button type="button" onClick={() => openExternal(existingUrl)} className="min-h-[44px] px-4 rounded-2xl bg-surface border border-muted text-accent text-sm font-semibold">
            📎 {viewLabel ?? t('cash_view_receipt')}
          </button>
          <span className="text-xs text-dim">{t('cash_replace_receipt')}</span>
        </div>
      )}
      {picked ? (
        <div className="bg-surface rounded-2xl p-3 flex items-center gap-3 border border-fg/5 mb-1">
          <div className="w-10 h-12 rounded-md bg-red-600 text-white font-black flex items-center justify-center text-xs shrink-0">PDF</div>
          <p className="text-fg text-sm truncate flex-1">{picked.name}</p>
          <button type="button" onClick={() => setPicked(null)} className="tap rounded-xl text-red-400 active:bg-fg/10" aria-label={t('receipt_clear')}>
            ✕
          </button>
        </div>
      ) : (
        pages.length > 0 && (
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
            {pages.map((p, i) => (
              <div key={p.id} className="relative shrink-0 w-20 h-24 rounded-xl overflow-hidden bg-surface border border-fg/10">
                <img src={p.url} alt={t('page_n', { n: i + 1 })} className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => removePage(p.id)}
                  aria-label={t('remove')}
                  className="absolute top-0 right-0 w-9 h-9 flex items-center justify-center text-white bg-black/60 rounded-bl-xl text-sm"
                >
                  ✕
                </button>
                <span className="absolute bottom-0 inset-x-0 text-center text-[10px] bg-black/60 text-white">{i + 1}</span>
              </div>
            ))}
          </div>
        )
      )}
      <div className="grid grid-cols-3 gap-2 mt-1">
        <button type="button" onClick={shoot} className={btn}>
          📷 {t('receipt_take')}
        </button>
        <button type="button" onClick={gallery} className={btn}>
          🖼 {t('receipt_gallery')}
        </button>
        <button type="button" onClick={pdf} className={btn}>
          📎 {t('receipt_pdf')}
        </button>
      </div>
      {pages.length > 0 && <p className="text-xs text-dim mt-2">{t('receipt_pages', { count: pages.length })}</p>}
    </>
  );
}

/** Tên file và thư mục trên Drive của một giấy tờ (cùng quy tắc đặt tên với "Lưu tài liệu"). */
export function DriveNamePreview({ meta }: { meta: DocMeta }) {
  const { t } = useTranslation();
  if (!isValidYmd(meta.date)) return null;
  const root = getStoredRoot();
  return (
    <section className="bg-surface rounded-2xl p-4 border border-fg/5">
      <p className="text-xs text-dim uppercase tracking-wider font-semibold">{t('filename_preview')}</p>
      <p className="text-accent font-mono text-sm break-all mt-1">{buildFileName(meta)}</p>
      <p className="text-xs text-dim uppercase tracking-wider font-semibold mt-3">{t('folder_preview')}</p>
      <p className="text-fg2 font-mono text-xs break-all mt-1">
        {root?.name ?? 'PSI_DOCS'} / {folderPath(meta).join(' / ')}
      </p>
    </section>
  );
}
