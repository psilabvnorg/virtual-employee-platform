import React from 'react';
import type { SearchHit, Tag } from 'docvault-core';
import { categoryLabel, docTypeLabel, fmtYmd, openExternal, tagLabel, useLang } from '../lib/labels';

const CATEGORY_COLORS: Record<string, string> = {
  hop_dong_va_hoa_don: 'bg-blue-900 text-blue-200',
  chung_chi: 'bg-yellow-900 text-yellow-200',
  giay_to_tuy_than: 'bg-red-900 text-red-200',
  khac: 'bg-muted text-gray-200',
};

export function DocCard({ doc, tags }: { doc: SearchHit; tags: Tag[] }) {
  const lang = useLang();
  const m = doc.meta;
  return (
    <button
      type="button"
      onClick={() => openExternal(doc.webViewLink)}
      className="w-full text-left block bg-surface rounded-2xl p-4 active:opacity-70 transition-opacity border border-white/5"
    >
      <div className="flex items-center gap-2 mb-2 flex-wrap">
        {m && (
          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${CATEGORY_COLORS[m.category] ?? CATEGORY_COLORS.khac}`}>
            {m.docType ? docTypeLabel(m.docType, lang) : categoryLabel(m.category, lang)}
          </span>
        )}
        {m && m.type !== 'khac' && <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-gray-300">{tagLabel(m.type, tags, lang)}</span>}
        <span className="text-xs text-gray-500 ml-auto font-mono">{fmtYmd(m?.date)}</span>
      </div>
      <p className="text-sm text-white font-mono break-all leading-snug">{doc.name}</p>
    </button>
  );
}
