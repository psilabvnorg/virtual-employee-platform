import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { type DriveFile, FOLDER_MIME, qstr } from 'docvault-core';
import { useBackInterceptor } from '../lib/back';
import { ensureRoot, getDrive, isSignedIn } from '../lib/drive';

export interface Crumb {
  id: string;
  name: string;
}

const LAST_KEY = 'doc-vault-last-save-folder';

function lastPath(): Crumb[] | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    const p = raw ? (JSON.parse(raw) as Crumb[]) : null;
    return Array.isArray(p) && p.length ? p : null;
  } catch {
    return null;
  }
}

interface Props {
  open: boolean;
  onCancel: () => void;
  /** Gọi khi bấm "Lưu vào đây": path[0] là thư mục gốc Doc Vault, phần tử cuối là thư mục đích. */
  onPick: (path: Crumb[]) => void;
}

/**
 * Bảng chọn thư mục Drive (bottom sheet): duyệt từ thư mục gốc Doc Vault, tạo thư mục con, chọn nơi lưu.
 * Với scope drive.file chỉ thấy thư mục do app tạo. Nhớ thư mục chọn lần trước.
 */
export function DriveFolderPicker({ open, onCancel, onPick }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [path, setPath] = useState<Crumb[]>([]);
  const [folders, setFolders] = useState<DriveFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState<string | null>(null);
  const current = path[path.length - 1];
  const signedIn = isSignedIn();

  useBackInterceptor(() => {
    if (newName !== null) setNewName(null);
    else if (path.length > 1) setPath((p) => p.slice(0, -1));
    else onCancel();
    return true;
  }, open);

  // Mở bảng: bắt đầu ở thư mục lần trước (nếu cùng thư mục gốc), không thì ở thư mục gốc.
  useEffect(() => {
    if (!open || !signedIn) return;
    setError('');
    setNewName(null);
    if (!navigator.onLine) return setError(t('drive_offline'));
    setLoading(true);
    ensureRoot()
      .then(async (root) => {
        const last = lastPath();
        if (last && last[0].id === root.id && (await getDrive().alive(last[last.length - 1].id))) setPath([{ id: root.id, name: root.name }, ...last.slice(1)]);
        else setPath([{ id: root.id, name: root.name }]);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });
  }, [open, signedIn, t]);

  const load = useCallback(async (folderId: string) => {
    setLoading(true);
    setError('');
    try {
      const list = await getDrive().listAll(`${qstr(folderId)} in parents and mimeType=${qstr(FOLDER_MIME)} and trashed=false`, { fields: 'id,name' });
      list.sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }));
      setFolders(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setFolders([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && current) load(current.id);
  }, [open, current, load]);

  async function createFolder() {
    const name = (newName ?? '').trim().replace(/[\\/]+/g, '-');
    if (!name || !current) return;
    setLoading(true);
    setError('');
    try {
      const id = await getDrive().findOrCreateFolder(name, current.id);
      setNewName(null);
      setPath((p) => [...p, { id, name }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setLoading(false);
    }
  }

  function pick() {
    if (!current) return;
    localStorage.setItem(LAST_KEY, JSON.stringify(path));
    onPick(path);
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center kb-lift" role="dialog" aria-modal="true" onClick={onCancel}>
      <div
        className="w-full max-w-md bg-surface rounded-t-3xl sm:rounded-3xl border border-muted flex flex-col max-h-[85dvh] safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-5 pb-2">
          <h2 className="text-fg text-lg font-bold">{t('drive_pick_title')}</h2>
          <button type="button" onClick={onCancel} aria-label={t('cancel')} className="w-10 h-10 rounded-full grid place-items-center text-dim active:bg-fg/10">
            ✕
          </button>
        </div>

        {!signedIn ? (
          <div className="px-5 pb-5 space-y-4">
            <p className="text-sm text-dim">{t('sign_in_first')}</p>
            <button type="button" onClick={() => navigate('/settings')} className="w-full min-h-[48px] rounded-2xl bg-accent text-on-accent font-bold">
              {t('nav_settings')}
            </button>
          </div>
        ) : (
          <>
            <nav className="flex items-center gap-1 px-4 pb-1 overflow-x-auto no-scrollbar text-sm" aria-label="breadcrumb">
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

            <div className="flex-1 min-h-[160px] overflow-y-auto px-4">
              {error && <p className="text-red-500 text-sm bg-red-500/10 rounded-xl px-3 py-2 my-2 break-words">{error}</p>}
              {loading ? (
                <div className="flex justify-center py-10">
                  <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin" />
                </div>
              ) : (
                <ul className="divide-y divide-fg/5">
                  {folders.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => setPath((p) => [...p, { id: f.id, name: f.name }])}
                        className="w-full min-h-[52px] flex items-center gap-3 py-2 text-left active:bg-fg/5"
                      >
                        <span className="text-2xl shrink-0">📁</span>
                        <span className="flex-1 min-w-0 break-all text-fg font-semibold">{f.name}</span>
                        <span className="text-faint shrink-0">›</span>
                      </button>
                    </li>
                  ))}
                  {!error && current && folders.length === 0 && <li className="text-center text-sm text-dim py-6">{t('drive_pick_no_sub')}</li>}
                </ul>
              )}
            </div>

            <div className="px-4 pt-3 pb-4 space-y-3 border-t border-fg/5">
              {newName !== null ? (
                <div className="flex gap-2">
                  <input
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && createFolder()}
                    maxLength={100}
                    placeholder={t('drive_new_folder_ph')}
                    className="flex-1 min-w-0 min-h-[48px] bg-card text-fg rounded-xl px-4 text-base border border-line focus:border-accent outline-none"
                  />
                  <button type="button" onClick={createFolder} disabled={!newName.trim() || loading} className="min-h-[48px] px-4 rounded-xl bg-accent text-on-accent font-bold disabled:opacity-40">
                    {t('create_folder')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setNewName('')}
                  disabled={!current || loading}
                  className="w-full min-h-[44px] rounded-2xl text-accent font-semibold border border-dashed border-accent/50 active:bg-accent/5 disabled:opacity-40"
                >
                  ＋ {t('drive_new_folder')}
                </button>
              )}
              <button
                type="button"
                onClick={pick}
                disabled={!current || loading}
                className="w-full min-h-[52px] rounded-2xl bg-accent text-on-accent font-bold text-base active:opacity-80 disabled:opacity-40"
              >
                ☁️ {t('drive_save_here')}{current ? ` · ${current.name}` : ''}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
