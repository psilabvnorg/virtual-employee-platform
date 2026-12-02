import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type DriveFile, FOLDER_MIME, qstr } from 'docvault-core';
import { DocSearch } from './DocSearch';
import { useBackInterceptor } from '../lib/back';
import { ensureRoot, getDrive, isSignedIn } from '../lib/drive';
import { openExternal } from '../lib/labels';

interface Crumb {
  id: string;
  name: string;
}

const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;

/**
 * Tài liệu trên Drive (nửa dưới trang chủ): ô tìm kiếm + bộ lọc, và duyệt thư mục từ thư mục gốc Doc Vault.
 * Đang tìm thì hiện kết quả thay cho danh sách thư mục. Chỉ thấy file / thư mục do app tạo (drive.file).
 */
export function FolderBrowser() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [path, setPath] = useState<Crumb[]>([]);
  const [items, setItems] = useState<DriveFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searching, setSearching] = useState(false);
  const current = path[path.length - 1];
  const signedIn = isSignedIn();

  const load = useCallback(async (folderId: string) => {
    setLoading(true);
    setError('');
    try {
      const files = await getDrive().listAll(`${qstr(folderId)} in parents and trashed=false`, {
        fields: 'id,name,mimeType,webViewLink,modifiedTime',
      });
      // Thư mục trước, rồi file; năm / quý / file (tên bắt đầu bằng ngày) mới nhất trước.
      files.sort((a, b) => Number(b.mimeType === FOLDER_MIME) - Number(a.mimeType === FOLDER_MIME) || b.name.localeCompare(a.name, 'vi', { numeric: true }));
      setItems(files);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    if (!navigator.onLine) return setError(t('search_offline'));
    ensureRoot()
      .then((root) => setPath([{ id: root.id, name: root.name }]))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [t, signedIn]);

  useEffect(() => {
    if (current) load(current.id);
  }, [current, load]);

  // Back (Android) trong thư mục con: lên một cấp.
  useBackInterceptor(() => {
    setPath((p) => p.slice(0, -1));
    return true;
  }, path.length > 1 && !searching);

  return (
    <section className="flex flex-col">
      <div className="flex items-center justify-between px-4 pt-5 pb-1">
        <h2 className="text-lg font-bold text-fg">📂 {t('drive_docs')}</h2>
        {current && (
          <button type="button" onClick={() => openExternal(folderUrl(current.id))} className="min-h-[40px] px-2 rounded-lg text-accent text-sm font-semibold active:bg-fg/10">
            {t('open_drive')} ↗
          </button>
        )}
      </div>

      {!signedIn ? (
        <div className="mx-4 mt-2 bg-surface rounded-2xl p-4 text-sm text-dim flex items-center justify-between gap-3">
          <span>{t('sign_in_first')}</span>
          <button type="button" onClick={() => navigate('/settings')} className="min-h-[40px] px-3 rounded-xl bg-accent text-on-accent font-bold shrink-0">
            {t('nav_settings')}
          </button>
        </div>
      ) : (
        <>
          <DocSearch onActiveChange={setSearching} />
          {!searching && (
            <>
              {path.length > 0 && (
                <nav className="flex items-center gap-1 px-4 pt-3 pb-1 overflow-x-auto no-scrollbar text-sm" aria-label="breadcrumb">
                  {path.map((c, i) => (
                    <React.Fragment key={c.id}>
                      {i > 0 && <span className="text-faint">/</span>}
                      <button
                        type="button"
                        onClick={() => setPath((p) => p.slice(0, i + 1))}
                        className={`min-h-[40px] px-2 rounded-lg whitespace-nowrap ${i === path.length - 1 ? 'text-accent font-semibold' : 'text-dim active:bg-fg/5'}`}
                      >
                        {c.name}
                      </button>
                    </React.Fragment>
                  ))}
                </nav>
              )}
              <div className="px-4">
                {error && <p className="text-center text-sm text-dim py-8">{error}</p>}
                {loading && (
                  <div className="flex justify-center py-10">
                    <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
                {!loading && !error && current && items.length === 0 && <p className="text-center text-sm text-dim py-8">{t('folder_empty')}</p>}
                {!loading && (
                  <ul className="divide-y divide-fg/5" data-el="folder-list">
                    {items.map((f) => {
                      const isFolder = f.mimeType === FOLDER_MIME;
                      return (
                        <li key={f.id}>
                          <button
                            type="button"
                            onClick={() => (isFolder ? setPath((p) => [...p, { id: f.id, name: f.name }]) : openExternal(f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`))}
                            className="w-full min-h-[56px] flex items-center gap-3 py-2 text-left active:bg-fg/5"
                          >
                            <span className="text-2xl shrink-0">{isFolder ? '📁' : f.mimeType === 'application/pdf' ? '📄' : '🗒️'}</span>
                            <span className={`flex-1 min-w-0 break-all ${isFolder ? 'text-fg font-semibold' : 'text-fg2 font-mono text-[13px]'}`}>{f.name}</span>
                            <span className="text-faint shrink-0">{isFolder ? '›' : '↗'}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
