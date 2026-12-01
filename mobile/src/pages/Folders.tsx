import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type DriveFile, FOLDER_MIME, qstr } from 'docvault-core';
import { AppHeader } from '../components/AppHeader';
import { TabBar } from '../components/TabBar';
import { useBackInterceptor } from '../lib/back';
import { ensureRoot, getDrive, isSignedIn } from '../lib/drive';
import { openExternal } from '../lib/labels';

interface Crumb {
  id: string;
  name: string;
}

const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;

/** Duyệt thư mục trên Drive, bắt đầu từ thư mục gốc Doc Vault (chỉ thấy file/thư mục do app tạo — drive.file). */
export default function Folders() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [path, setPath] = useState<Crumb[]>([]);
  const [items, setItems] = useState<DriveFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const current = path[path.length - 1];

  const load = useCallback(async (folderId: string) => {
    setLoading(true);
    setError('');
    try {
      const files = await getDrive().listAll(`${qstr(folderId)} in parents and trashed=false`, {
        fields: 'id,name,mimeType,webViewLink,modifiedTime',
      });
      // Thư mục trước, rồi file; trong mỗi nhóm: thư mục năm/quý mới nhất trước, file theo tên giảm dần (ngày mới trước).
      files.sort((a, b) => Number(b.mimeType === FOLDER_MIME) - Number(a.mimeType === FOLDER_MIME) || b.name.localeCompare(a.name, 'vi', { numeric: true }));
      setItems(files);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Mở trang: tìm thư mục gốc.
  useEffect(() => {
    if (!isSignedIn()) return setError(t('sign_in_first'));
    if (!navigator.onLine) return setError(t('search_offline'));
    ensureRoot()
      .then((root) => setPath([{ id: root.id, name: root.name }]))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [t]);

  useEffect(() => {
    if (current) load(current.id);
  }, [current, load]);

  const up = () => setPath((p) => p.slice(0, -1));
  // Back (header hoặc Android) trong thư mục con: lên một cấp.
  useBackInterceptor(() => {
    up();
    return true;
  }, path.length > 1);

  return (
    <div className="min-h-dvh bg-ink flex flex-col pb-tabbar">
      <AppHeader
        subtitle={t('app_name')}
        title={t('folders_title')}
        onBack={() => navigate('/', { replace: true })}
        right={
          current && (
            <button type="button" onClick={() => openExternal(folderUrl(current.id))} className="tap px-3 rounded-xl text-accent text-sm font-semibold active:bg-white/10">
              {t('open_drive')} ↗
            </button>
          )
        }
      />

      {path.length > 0 && (
        <nav className="flex items-center gap-1 px-4 py-2 overflow-x-auto no-scrollbar text-sm border-b border-white/5">
          {path.map((c, i) => (
            <React.Fragment key={c.id}>
              {i > 0 && <span className="text-gray-600">/</span>}
              <button
                type="button"
                onClick={() => setPath((p) => p.slice(0, i + 1))}
                className={`min-h-[40px] px-2 rounded-lg whitespace-nowrap ${i === path.length - 1 ? 'text-accent font-semibold' : 'text-gray-400 active:bg-white/5'}`}
              >
                {c.name}
              </button>
            </React.Fragment>
          ))}
        </nav>
      )}

      <div className="flex-1 px-4 pt-2">
        {error && <p className="text-center text-sm text-gray-400 py-10">{error}</p>}
        {loading && (
          <div className="flex justify-center py-12">
            <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        {!loading && !error && current && items.length === 0 && <p className="text-center text-sm text-gray-500 py-10">{t('folder_empty')}</p>}
        {!loading && (
          <ul className="divide-y divide-white/5">
            {items.map((f) => {
              const isFolder = f.mimeType === FOLDER_MIME;
              return (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => (isFolder ? setPath((p) => [...p, { id: f.id, name: f.name }]) : openExternal(f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`))}
                    className="w-full min-h-[56px] flex items-center gap-3 py-2 text-left active:bg-white/5"
                  >
                    <span className="text-2xl shrink-0">{isFolder ? '📁' : f.mimeType === 'application/pdf' ? '📄' : '🗒️'}</span>
                    <span className={`flex-1 min-w-0 break-all ${isFolder ? 'text-white font-semibold' : 'text-gray-200 font-mono text-[13px]'}`}>{f.name}</span>
                    <span className="text-gray-600 shrink-0">{isFolder ? '›' : '↗'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <TabBar active="folder" />
    </div>
  );
}
