import React, { useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type DocMeta, buildFileName, folderPath, isValidYmd, labelOf, ymdToIso } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { StepProgress } from '../components/FlowSteps';
import { LoadingOverlay } from '../components/LoadingOverlay';
import { draftMeta, setTags, suggestedDate, useDraft } from '../lib/draft';
import { SessionExpiredError, getStoredRoot, isSignedIn } from '../lib/drive';
import { categoryLabel, docTypeLabel, useLang } from '../lib/labels';
import { useTags } from '../lib/tags';
import { uploadDocument } from '../lib/upload';
import { enqueueDoc } from '../hooks/useOfflineQueue';

export interface DoneState {
  status: 'uploaded' | 'queued';
  fileName: string;
  link?: string;
  meta: DocMeta;
}

export default function Tags() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const lang = useLang();
  const draft = useDraft();
  const { tags, add, offlineAdded } = useTags(draft.category);
  const [adding, setAdding] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);

  if (!draft.category) return <Navigate to="/" replace />;
  if (!draft.pdf) return <Navigate to={draft.pages.length ? '/review' : '/capture'} replace />;

  const suggested = suggestedDate(draft);
  const date = draft.date ?? suggested.date;
  const meta = draftMeta(draft)!;
  const fileName = buildFileName(meta);
  const folder = folderPath(meta).join(' / ');
  const root = getStoredRoot();
  const online = navigator.onLine;
  const dateHint = draft.date ? '' : t(suggested.source === 'camera' ? 'date_from_camera' : suggested.source === 'exif' ? 'date_from_exif' : 'date_from_upload');

  async function submitTag() {
    const label = newTag.trim();
    if (!label) return setAdding(false);
    try {
      const tag = await add(label);
      setTags({ type: tag.id });
      setNewTag('');
      setAdding(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function save(m: DocMeta, forceOffline = false) {
    setError('');
    setExpired(false);
    flushSync(() => setBusy(true));
    const pdf = draft.pdf!;
    const pageCount = draft.pageCount || 1;
    try {
      if (forceOffline || !navigator.onLine || !isSignedIn()) {
        await enqueueDoc(m, pdf, pageCount);
        navigate('/done', { replace: true, state: { status: 'queued', fileName: buildFileName(m), meta: m } satisfies DoneState });
        return;
      }
      const up = await uploadDocument(m, pdf);
      navigate('/done', { replace: true, state: { status: 'uploaded', fileName: up.name, link: up.webViewLink, meta: m } satisfies DoneState });
    } catch (err) {
      if (err instanceof SessionExpiredError) {
        setExpired(true);
        setError(t('session_expired'));
      } else setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  /** Bỏ qua: không gắn tag — chỉ giữ name/type tự điền từ tài liệu cùng bộ (nếu có). */
  function skip() {
    const m: DocMeta = { ...meta, type: draft.carried ? meta.type : '', name: draft.carried ? meta.name : '', date };
    save(m);
  }

  if (busy) return <LoadingOverlay message={t('uploading')} />;

  const subtitle = [categoryLabel(draft.category, lang), docTypeLabel(draft.docType, lang)].filter(Boolean).join(' · ');
  const selected = draft.type;

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader
        subtitle={subtitle}
        title={t('tags_title')}
        right={
          <button type="button" onClick={skip} className="tap px-3 rounded-xl text-fg2 font-semibold text-sm active:bg-fg/10">
            {t('skip')}
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto px-4 pt-3 pb-6 space-y-5">
        <StepProgress
          current={4}
          done={{
            1: subtitle,
            2: draft.picked ? draft.picked.name : t('pages', { count: draft.pageCount || draft.pages.length }),
            3: draft.picked ? t('step_skipped') : `PDF · ${t('pages', { count: draft.pageCount || draft.pages.length })}`,
          }}
        />
        <p className="text-xs text-dim">{t('tags_hint')}</p>
        {!isSignedIn() && !expired && <p className="text-sm text-yellow-600 bg-yellow-500/15 rounded-xl px-3 py-2">{t('sign_in_first')}</p>}
        {error && (
          <div className="text-sm bg-red-500/10 rounded-xl px-3 py-3 space-y-2">
            <p className="text-red-500 font-semibold">{t('upload_failed')}</p>
            <p className="text-red-400 break-words">{error}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {expired && (
                <button type="button" onClick={() => navigate('/settings')} className="min-h-[44px] px-4 rounded-xl bg-accent text-on-accent font-bold">
                  {t('sign_in_again')}
                </button>
              )}
              <button type="button" onClick={() => save({ ...meta, date }, true)} className="min-h-[44px] text-accent underline underline-offset-2">
                {t('save_offline')}
              </button>
            </div>
          </div>
        )}

        <section>
          <p className="text-xs text-dim uppercase tracking-wider font-semibold mb-2">{t('type_label')}</p>
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <button
                key={tag.id}
                type="button"
                aria-pressed={selected === tag.id}
                onClick={() => setTags({ type: selected === tag.id ? '' : tag.id })}
                className={`min-h-[44px] px-4 rounded-full text-sm font-medium border transition-colors ${
                  selected === tag.id ? 'bg-accent text-on-accent border-accent' : 'bg-surface text-fg2 border-fg/10'
                }`}
              >
                {labelOf(tag.label, lang)}
              </button>
            ))}
            {selected && !tags.some((x) => x.id === selected) && (
              <span className="min-h-[44px] px-4 rounded-full text-sm font-medium bg-accent text-on-accent flex items-center">{selected}</span>
            )}
            {adding ? (
              <form
                className="flex gap-2 w-full"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitTag();
                }}
              >
                <input
                  autoFocus
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder={t('add_tag_placeholder')}
                  maxLength={60}
                  className="flex-1 min-h-[44px] bg-surface text-fg rounded-xl px-3 text-base border border-accent outline-none"
                />
                <button type="submit" className="min-h-[44px] px-4 bg-accent text-on-accent rounded-xl font-bold">
                  ＋
                </button>
              </form>
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="min-h-[44px] px-4 rounded-full text-sm font-medium border border-dashed border-accent text-accent">
                ＋ {t('add_tag')}
              </button>
            )}
          </div>
          {offlineAdded && <p className="text-xs text-dim mt-2">{t('tag_saved_locally')}</p>}
        </section>

        <label className="block">
          <span className="text-xs text-dim uppercase tracking-wider font-semibold">{t('name_label')}</span>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => setTags({ name: e.target.value })}
            placeholder={t('name_placeholder')}
            maxLength={80}
            autoCapitalize="none"
            className="mt-1 w-full min-h-[48px] bg-surface text-fg rounded-xl px-4 text-base border border-muted focus:border-accent outline-none placeholder-faint"
          />
        </label>

        <label className="block">
          <span className="text-xs text-dim uppercase tracking-wider font-semibold">{t('date_label')}</span>
          <input
            type="date"
            value={ymdToIso(date)}
            onChange={(e) => {
              const v = e.target.value.replace(/-/g, '');
              setTags({ date: isValidYmd(v) ? v : null });
            }}
            className="mt-1 w-full min-h-[48px] bg-surface text-fg rounded-xl px-4 text-base border border-muted focus:border-accent outline-none"
          />
          {dateHint && <span className="block text-xs text-dim mt-1">{dateHint}</span>}
        </label>

        <section className="bg-surface rounded-2xl p-4 border border-fg/5">
          <p className="text-xs text-dim uppercase tracking-wider font-semibold">{t('filename_preview')}</p>
          <p className="text-accent font-mono text-sm break-all mt-1">{fileName}</p>
          <p className="text-xs text-dim uppercase tracking-wider font-semibold mt-3">{t('folder_preview')}</p>
          <p className="text-fg2 font-mono text-xs break-all mt-1">
            {root?.name ?? 'PSI_DOCS'} / {folder}
          </p>
        </section>
      </div>

      <div className="px-4 pt-3 pb-4 border-t border-fg/5">
        <button type="button" onClick={() => save({ ...meta, date })} className="w-full min-h-[56px] bg-accent text-on-accent font-bold rounded-2xl text-base active:opacity-80">
          {online && isSignedIn() ? `☁️ ${t('upload_now')}` : `📦 ${t('save_offline_btn')}`}
        </button>
      </div>
    </div>
  );
}
