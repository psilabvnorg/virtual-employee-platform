import React from 'react';
import { useTranslation } from 'react-i18next';
import { useBackInterceptor } from '../lib/back';

interface Props {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Nhãn nút thứ hai (mặc định "Huỷ") */
  cancelLabel?: string;
  /** Nút back Android (mặc định = onCancel) — khi nút thứ hai là một lựa chọn chứ không phải "Huỷ" */
  onDismiss?: () => void;
}

export function ConfirmDialog({ open, title, message, confirmLabel, danger, onConfirm, onCancel, cancelLabel, onDismiss }: Props) {
  const { t } = useTranslation();
  // Nút back Android khi hộp thoại đang mở: đóng hộp thoại.
  useBackInterceptor(() => {
    (onDismiss ?? onCancel)();
    return true;
  }, open);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-4 safe-bottom" role="dialog" aria-modal="true">
      <div className="w-full max-w-sm bg-surface rounded-3xl p-5 border border-muted">
        <h2 className="text-fg text-lg font-bold">{title}</h2>
        {message && <p className="text-dim text-sm mt-2 leading-relaxed">{message}</p>}
        <div className="flex gap-3 mt-5">
          <button type="button" onClick={onCancel} className="flex-1 min-h-[48px] rounded-2xl bg-muted text-fg2 font-semibold active:opacity-70">
            {cancelLabel ?? t('cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 min-h-[48px] rounded-2xl font-bold active:opacity-80 ${danger ? 'bg-red-600 text-white' : 'bg-accent text-on-accent'}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
