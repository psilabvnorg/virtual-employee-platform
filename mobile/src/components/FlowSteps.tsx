import React from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Tiến độ luồng tải tài liệu: thanh "Bước n/4 · còn k bước", các bước đã xong (✓ + tóm tắt) và bước đang làm.
 * Bước 1 = Home + DocType, 2 = Capture, 3 = Review, 4 = Tags (tải lên).
 */
export type FlowStep = 1 | 2 | 3 | 4;
const LABELS = ['step_type', 'step_capture', 'step_review', 'step_upload'] as const;
const TOTAL = LABELS.length;

export function StepProgress({ current, done = {} }: { current: FlowStep; done?: Partial<Record<number, string>> }) {
  const { t } = useTranslation();
  const left = TOTAL - current;
  return (
    <div className="mb-3" data-el="step-progress">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-bold text-accent">{t('step_of', { n: current, total: TOTAL })}</span>
        <span className="text-dim">{left > 0 ? t('steps_left', { count: left }) : t('last_step')}</span>
      </div>
      <div className="flex gap-1.5 mt-1.5" aria-hidden="true">
        {LABELS.map((_, i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full ${i < current ? 'bg-accent' : 'bg-muted'}`} />
        ))}
      </div>
      <ol className="mt-3 space-y-1.5">
        {LABELS.slice(0, current - 1).map((key, i) => (
          <li key={key} className="flex items-center gap-2 text-xs min-w-0">
            <span className="w-5 h-5 shrink-0 rounded-full bg-green-600 text-white grid place-items-center text-[11px] font-bold">✓</span>
            <span className="font-semibold text-fg2 shrink-0">{t(key)}</span>
            {done[i + 1] && <span className="text-dim truncate">· {done[i + 1]}</span>}
          </li>
        ))}
        <li className="flex items-center gap-2 min-w-0" aria-current="step">
          <span className="w-6 h-6 shrink-0 rounded-full bg-accent text-on-accent grid place-items-center text-xs font-bold">{current}</span>
          <span className="font-bold text-fg text-sm">{t(LABELS[current - 1])}</span>
        </li>
      </ol>
    </div>
  );
}
