import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type DocMeta, buildFileName, folderPath, isValidYmd } from 'docvault-core';
import { getStoredRoot } from '../lib/drive';
import { ConfirmDialog } from './ConfirmDialog';
import { type AttachedDoc, type CaptureStart, EMPTY_DOC, fmtSize, hasDoc, releaseDoc } from './PageCapture';

/**
 * Đính kèm giấy tờ khi nhập thu chi. Chưa có gì: Chụp / Chọn ảnh / Chọn PDF — mở cửa sổ chụp (CaptureWindow, do trang
 * chứa vẽ). Đã có: thẻ PDF (số trang, dung lượng) với nút thêm / sửa trang và bỏ.
 */
export function DocAttach({ doc, onChange, onOpen }: { doc: AttachedDoc; onChange: (d: AttachedDoc) => void; onOpen: (start?: CaptureStart) => void }) {
  const { t } = useTranslation();
  const [askClear, setAskClear] = useState(false);
  const { pages, picked, pdf } = doc;
  const clear = () => {
    setAskClear(false);
    releaseDoc(doc);
    onChange(EMPTY_DOC);
  };
  const btn = 'min-h-[52px] bg-surface text-fg text-sm font-semibold rounded-2xl border border-muted active:opacity-80';

  if (!hasDoc(doc))
    return (
      <div className="grid grid-cols-3 gap-2 mt-1">
        <button type="button" onClick={() => onOpen('camera')} className={btn}>
          📷 {t('receipt_take')}
        </button>
        <button type="button" onClick={() => onOpen('gallery')} className={btn}>
          🖼 {t('receipt_gallery')}
        </button>
        <button type="button" onClick={() => onOpen('pdf')} className={btn}>
          📎 {t('receipt_pdf')}
        </button>
      </div>
    );

  return (
    <div className="bg-surface rounded-2xl p-3 border border-fg/5">
      <div className="flex items-center gap-3">
        {picked ? (
          <div className="w-12 h-14 rounded-md bg-red-600 text-white font-black flex items-center justify-center text-xs shrink-0">PDF</div>
        ) : (
          <div className="relative w-12 h-14 rounded-md overflow-hidden bg-ink border border-fg/10 shrink-0">
            <img src={pages[0].url} alt="" className="w-full h-full object-cover" style={{ rotate: `${pages[0].rotate}deg` }} />
            {pdf && <span className="absolute bottom-0 inset-x-0 bg-red-600 text-white text-[9px] font-black text-center">PDF</span>}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-fg text-sm font-semibold truncate">{picked ? picked.name : t('pages', { count: pages.length })}</p>
          <p className="text-dim text-xs">{picked ? fmtSize(picked.blob.size) : pdf ? `${t('attach_merged')} · ${fmtSize(pdf.size)}` : t('attach_merge_on_save')}</p>
        </div>
        <button type="button" onClick={() => (picked ? clear() : setAskClear(true))} className="tap rounded-xl text-red-400 active:bg-fg/10" aria-label={t(picked ? 'receipt_clear' : 'remove')}>
          ✕
        </button>
      </div>
      {!picked && (
        <div className="grid grid-cols-2 gap-2 mt-3">
          <button type="button" onClick={() => onOpen('camera')} className={btn}>
            📷 {t('take_next')}
          </button>
          <button type="button" onClick={() => onOpen()} className={btn}>
            ✏️ {t('attach_edit')}
          </button>
        </div>
      )}
      <ConfirmDialog open={askClear} title={t('attach_clear_title', { count: pages.length })} confirmLabel={t('remove')} danger onConfirm={clear} onCancel={() => setAskClear(false)} />
    </div>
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
