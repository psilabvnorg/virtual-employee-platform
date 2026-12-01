// Danh sách tag người dùng tự thêm, lưu trong <thư mục gốc>/_docvault_config.json trên Drive.
// Mobile và web cùng đọc/ghi file này nên tag thêm ở bên này hiện ở bên kia, không cần database.
import type { DriveClient } from './drive.ts';
import { slugify } from './naming.ts';
import { type CategoryId, DEFAULT_TAGS, type Tag, isCategoryId } from './taxonomy.ts';

export const CONFIG_FILE = '_docvault_config.json';

export interface CustomTag {
  id: string;
  /** Chữ người dùng nhập (có dấu). */
  label: string;
  addedAt: string;
}

export interface DocVaultConfig {
  version: 1;
  customTags: Partial<Record<CategoryId, CustomTag[]>>;
  updatedAt: string;
  /** Các khoá khác (ví dụ của task sau) được giữ nguyên khi ghi lại. */
  [key: string]: unknown;
}

export function emptyConfig(): DocVaultConfig {
  return { version: 1, customTags: {}, updatedAt: new Date(0).toISOString() };
}

/** Đọc cấu hình từ dữ liệu bất kỳ (file hỏng / thiếu trường thì lấy mặc định). */
export function parseConfig(raw: unknown): DocVaultConfig {
  const cfg = emptyConfig();
  if (!raw || typeof raw !== 'object') return cfg;
  const src = raw as Record<string, unknown>;
  Object.assign(cfg, src, { version: 1 });
  const tags: DocVaultConfig['customTags'] = {};
  const srcTags = (src.customTags && typeof src.customTags === 'object' ? src.customTags : {}) as Record<string, unknown>;
  for (const [cat, list] of Object.entries(srcTags)) {
    if (!isCategoryId(cat) || !Array.isArray(list)) continue;
    const seen = new Set<string>();
    tags[cat] = list
      .filter((x): x is CustomTag => !!x && typeof x === 'object' && typeof (x as CustomTag).label === 'string')
      .map((x) => ({ id: slugify(x.id || x.label), label: String(x.label).trim().slice(0, 60), addedAt: String(x.addedAt || '') }))
      .filter((x) => x.id && !seen.has(x.id) && seen.add(x.id));
  }
  cfg.customTags = tags;
  cfg.updatedAt = typeof src.updatedAt === 'string' ? src.updatedAt : cfg.updatedAt;
  return cfg;
}

/** Tag mặc định + tag tự thêm của một category (không trùng id). */
export function tagsFor(category: CategoryId, config?: DocVaultConfig | null): Tag[] {
  const out: Tag[] = [...DEFAULT_TAGS[category]];
  const ids = new Set(out.map((t) => t.id));
  for (const c of config?.customTags?.[category] ?? []) {
    if (ids.has(c.id)) continue;
    ids.add(c.id);
    out.push({ id: c.id, label: { vi: c.label, en: c.label }, custom: true });
  }
  return out;
}

/** Thêm tag vào cấu hình (thuần, không gọi mạng). Trả về cấu hình mới và tag vừa thêm. */
export function withTag(config: DocVaultConfig, category: CategoryId, label: string): { config: DocVaultConfig; tag: Tag } {
  const clean = label.trim().slice(0, 60);
  const id = slugify(clean);
  if (!id) throw new Error('Tên tag không hợp lệ.');
  const existing = tagsFor(category, config).find((t) => t.id === id);
  if (existing) return { config, tag: existing };
  const list = [...(config.customTags[category] ?? []), { id, label: clean, addedAt: new Date().toISOString() }];
  const next: DocVaultConfig = { ...config, customTags: { ...config.customTags, [category]: list }, updatedAt: new Date().toISOString() };
  return { config: next, tag: { id, label: { vi: clean, en: clean }, custom: true } };
}

/** Gộp hai bản cấu hình (bản trên Drive và bản sửa cục bộ) — không làm mất tag của bên nào. */
export function mergeConfigs(a: DocVaultConfig, b: DocVaultConfig): DocVaultConfig {
  const out: DocVaultConfig = { ...a, ...b, customTags: {} };
  const cats = new Set([...Object.keys(a.customTags), ...Object.keys(b.customTags)]) as Set<CategoryId>;
  for (const cat of cats) {
    const byId = new Map<string, CustomTag>();
    for (const t of [...(a.customTags[cat] ?? []), ...(b.customTags[cat] ?? [])]) if (!byId.has(t.id)) byId.set(t.id, t);
    out.customTags[cat] = [...byId.values()];
  }
  out.updatedAt = a.updatedAt > b.updatedAt ? a.updatedAt : b.updatedAt;
  return out;
}

export async function loadConfig(drive: DriveClient, rootId: string): Promise<DocVaultConfig> {
  const file = await drive.readJson<unknown>(rootId, CONFIG_FILE);
  return parseConfig(file?.data);
}

export async function saveConfig(drive: DriveClient, rootId: string, config: DocVaultConfig): Promise<void> {
  await drive.writeJson(rootId, CONFIG_FILE, config);
}

/**
 * Thêm tag và ghi lên Drive. Đọc lại file ngay trước khi ghi rồi gộp, để tag máy khác vừa thêm
 * không bị ghi đè mất.
 */
export async function addTag(drive: DriveClient, rootId: string, category: CategoryId, label: string): Promise<{ config: DocVaultConfig; tag: Tag }> {
  const current = await drive.readJson<unknown>(rootId, CONFIG_FILE);
  const { config, tag } = withTag(parseConfig(current?.data), category, label);
  await drive.writeJson(rootId, CONFIG_FILE, config, current?.id);
  return { config, tag };
}
