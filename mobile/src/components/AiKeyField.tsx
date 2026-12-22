import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { looksLikeApiKey } from 'docvault-core';
import { getApiKey, setApiKey } from '../lib/extract';
import { openExternal } from '../lib/labels';

/** Nhập / xoá API key Claude. Dùng ở Cài đặt và ngay trong form thu chi (không phải rời form, khỏi mất ảnh đã chụp). */
export function AiKeyField({ onChange }: { onChange: (hasKey: boolean) => void }) {
  const { t } = useTranslation();
  const [hasKey, setHasKey] = useState(() => !!getApiKey());
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const update = (key: string) => {
    setApiKey(key);
    setValue('');
    setError('');
    setHasKey(!!key);
    onChange(!!key);
  };
  const save = () => (looksLikeApiKey(value) ? update(value) : setError(t('ai_key_invalid')));

  if (hasKey)
    return (
      <button type="button" onClick={() => update('')} className="min-h-[40px] text-sm text-red-400">
        {t('ai_key_remove')}
      </button>
    );
  return (
    <div className="space-y-2">
      <p className="text-xs text-dim">{t('ai_key_hint')}</p>
      <button type="button" onClick={() => openExternal('https://console.anthropic.com/settings/keys')} className="min-h-[32px] text-xs text-accent">
        console.anthropic.com ↗
      </button>
      <div className="flex gap-2">
        <input
          type="password"
          className="flex-1 min-w-0 min-h-[48px] bg-surface border border-muted rounded-2xl px-4 text-fg text-base focus:outline-none focus:border-accent"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault(); // đang nằm trong form thu chi: không gửi form
            save();
          }}
          placeholder="sk-ant-…"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label="API key Claude"
        />
        <button type="button" onClick={save} className="min-h-[48px] px-4 rounded-2xl bg-accent text-on-accent font-semibold text-sm">
          {t('save')}
        </button>
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}
