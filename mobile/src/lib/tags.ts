// Tag dùng chung giữa mobile và web: đọc/ghi _docvault_config.json trong thư mục gốc trên Drive.
// Bản sao lưu trong localStorage để màn hình tag hiện ngay và dùng được khi offline.
import { useCallback, useEffect, useState } from 'react';
import {
  type CategoryId,
  type DocVaultConfig,
  type Tag,
  addTag,
  emptyConfig,
  loadConfig,
  parseConfig,
  tagsFor,
  withTag,
} from 'docvault-core';
import { ensureRoot, getDrive, isSignedIn } from './drive';

const CACHE_KEY = 'doc-vault-tags-config';
const PENDING_KEY = 'doc-vault-tags-pending';

interface PendingTag {
  category: CategoryId;
  label: string;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function cachedConfig(): DocVaultConfig {
  return parseConfig(readJson<unknown>(CACHE_KEY, emptyConfig()));
}
function storeConfig(cfg: DocVaultConfig) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(cfg));
}

/** Đẩy các tag thêm lúc offline lên Drive. */
export async function flushPendingTags(): Promise<void> {
  const pending = readJson<PendingTag[]>(PENDING_KEY, []);
  if (!pending.length || !navigator.onLine || !isSignedIn()) return;
  const root = await ensureRoot();
  let cfg: DocVaultConfig | null = null;
  for (const p of pending) cfg = (await addTag(getDrive(), root.id, p.category, p.label)).config;
  localStorage.removeItem(PENDING_KEY);
  if (cfg) storeConfig(cfg);
}

/** Tải lại cấu hình tag từ Drive (gồm tag thêm trên web hoặc máy khác). */
export async function refreshTags(): Promise<DocVaultConfig> {
  if (!navigator.onLine || !isSignedIn()) return cachedConfig();
  await flushPendingTags();
  const root = await ensureRoot();
  const cfg = await loadConfig(getDrive(), root.id);
  storeConfig(cfg);
  return cfg;
}

export function useTags(category: CategoryId | null) {
  const [config, setConfig] = useState<DocVaultConfig>(cachedConfig);
  const [offlineAdded, setOfflineAdded] = useState(false);

  useEffect(() => {
    let alive = true;
    refreshTags()
      .then((cfg) => alive && setConfig(cfg))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const add = useCallback(
    async (label: string): Promise<Tag> => {
      if (!category) throw new Error('no category');
      if (navigator.onLine && isSignedIn()) {
        try {
          const root = await ensureRoot();
          const r = await addTag(getDrive(), root.id, category, label);
          storeConfig(r.config);
          setConfig(r.config);
          return r.tag;
        } catch {
          // mạng chập chờn: lưu tạm như offline
        }
      }
      const r = withTag(cachedConfig(), category, label);
      storeConfig(r.config);
      setConfig(r.config);
      localStorage.setItem(PENDING_KEY, JSON.stringify([...readJson<PendingTag[]>(PENDING_KEY, []), { category, label }]));
      setOfflineAdded(true);
      return r.tag;
    },
    [category],
  );

  return { tags: category ? tagsFor(category, config) : [], add, offlineAdded };
}
