// Mở sổ JSON của tài khoản Google (task5.md 6.1, mục 7) — dùng chung cho web và điện thoại:
//   1. _docvault_config.json khoá "accounting" có store: "json" → mở thư mục sổ đó.
//   2. Không có: tìm thư mục sổ do app tạo (kể cả được chia sẻ — giám đốc).
//   3. Có sổ Google Sheets cũ → chuyển dữ liệu một lần (cần Sheets API), đổi tên file cũ, không xoá.
//   4. Không có gì: tạo <Root>/.data/book-<id>, sổ mới có thông tin công ty mẫu + dữ liệu mẫu.
// Vị trí sổ (gồm ID thư mục commits / snapshots) được lưu trong cấu hình chung → máy khác mở được cả khi offline.
import { CASHBOOK_FILE_NAME, CASHBOOK_SAMPLE_NAME } from '../accounting/cashbook.ts';
import { accountingSettingsOf } from '../accounting/flow.ts';
import type { AccountingClient } from '../accounting/sheets.ts';
import type { CompanySettings } from '../accounting/types.ts';
import { type DriveClient, DriveError } from '../drive.ts';
import { randomId } from '../ledger/schema.ts';
import { CONFIG_FILE, type DocVaultConfig, loadConfig, parseConfig } from '../tags.ts';
import { DATA_FOLDER_NAME, DriveLog } from './drive-log.ts';
import { JsonStore } from './json-store.ts';
import { migrateFromSheets, type MigrateResult, retireSheetsBook } from './migrate.ts';
import type { LocalPersist } from './persist.ts';

export const MIN_CLIENT = '1.2.0';

export interface JsonBookSettings {
  store: 'json';
  bookId: string;
  /** = ID thư mục book-<id> (giữ tên cũ để code cũ coi như "ID sổ") */
  spreadsheetId: string;
  /** Thư mục chứa chứng từ / thư mục gốc (chia sẻ cho giám đốc) */
  folderId: string;
  commitsId: string;
  snapshotsId: string;
  dataFolderId?: string;
  url?: string;
  updatedAt?: string;
  legacySpreadsheetId?: string;
  migratedAt?: string;
  minClient?: string;
}

export function jsonSettingsOf(config: DocVaultConfig | null | undefined): JsonBookSettings | null {
  const raw = (config as Record<string, unknown> | null | undefined)?.accounting as Partial<JsonBookSettings> | undefined;
  if (!raw || raw.store !== 'json' || !raw.bookId || !raw.spreadsheetId || !raw.commitsId || !raw.snapshotsId) return null;
  return raw as JsonBookSettings;
}

export async function saveJsonSettings(drive: DriveClient, rootId: string, s: JsonBookSettings): Promise<DocVaultConfig> {
  const current = await drive.readJson<unknown>(rootId, CONFIG_FILE);
  const now = new Date().toISOString();
  const config = { ...parseConfig(current?.data), accounting: { ...s, updatedAt: now }, updatedAt: now } as DocVaultConfig;
  await drive.writeJson(rootId, CONFIG_FILE, config, current?.id);
  return config;
}

export function driveLogOf(drive: DriveClient, s: Pick<JsonBookSettings, 'bookId' | 'spreadsheetId' | 'commitsId' | 'snapshotsId'>): DriveLog {
  return new DriveLog(drive, s.bookId, { folderId: s.spreadsheetId, commitsId: s.commitsId, snapshotsId: s.snapshotsId });
}

const settingsOfLog = (log: DriveLog, rootId: string, extra: Partial<JsonBookSettings> = {}): JsonBookSettings => ({
  store: 'json',
  bookId: log.bookId,
  spreadsheetId: log.folderId,
  folderId: rootId,
  commitsId: log.commitsId,
  snapshotsId: log.snapshotsId,
  url: `https://drive.google.com/drive/folders/${log.folderId}`,
  minClient: MIN_CLIENT,
  ...extra,
});

/** Thông tin công ty khi tự tạo sổ: tên mẫu, sổ bắt đầu từ đầu năm của ~3 tháng trước (dữ liệu mẫu lùi 3 tháng). */
export function sampleCompany(today: string, c: Partial<CompanySettings> = {}): Partial<CompanySettings> {
  const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(4, 6) - 1, +today.slice(6, 8) - 100));
  const y = d.getUTCFullYear();
  return { name: CASHBOOK_SAMPLE_NAME, regime: 'tt133', entity: 'tnhh', service: true, trade: true, status: 'new', startDate: `${y}0101`, foundedDate: `${y}0101`, ...c };
}

export interface OpenBookOptions {
  /** Dữ liệu trên máy của một sổ */
  persistFor: (bookId: string) => LocalPersist;
  user?: string;
  source?: string;
  devicePrefix?: string;
  /** Có thì chuyển được sổ Google Sheets cũ */
  sheets?: AccountingClient | null;
  /** Thông tin công ty khi tạo sổ mới */
  company?: Partial<CompanySettings>;
  /** Sổ mới có dữ liệu mẫu (mặc định có) */
  demo?: boolean;
  /** yyyymmdd */
  today: string;
  onProgress?: (message: string) => void;
}

export interface OpenedBook {
  store: JsonStore;
  settings: JsonBookSettings;
  created: boolean;
  migrated?: MigrateResult & { from: string };
}

async function openStore(drive: DriveClient, s: JsonBookSettings, o: OpenBookOptions): Promise<JsonStore> {
  return JsonStore.open({ persist: o.persistFor(s.bookId), log: driveLogOf(drive, s), bookId: s.bookId, user: o.user, source: o.source, devicePrefix: o.devicePrefix });
}

/** Máy khác vừa ghi cấu hình sổ JSON trước mình (hai máy cùng tạo / chuyển một lúc): dùng sổ của máy kia. */
async function winnerOf(drive: DriveClient, rootId: string, mine: string): Promise<JsonBookSettings | null> {
  const other = jsonSettingsOf(await loadConfig(drive, rootId).catch(() => null));
  if (!other || other.spreadsheetId === mine) return null;
  return (await drive.alive(other.spreadsheetId).catch(() => false)) ? other : null;
}

/**
 * Sổ JSON của tài khoản này (mở / tìm / chuyển từ Sheets / tạo mới). Cần mạng.
 * Sau khi mở: dữ liệu trên máy đã có; đã chạy một lượt sync().
 */
export async function openJsonBook(drive: DriveClient, rootId: string, o: OpenBookOptions): Promise<OpenedBook> {
  const say = o.onProgress ?? (() => {});
  const config = await loadConfig(drive, rootId).catch(() => null);
  const cur = jsonSettingsOf(config);
  const finish = async (s: JsonBookSettings, created: boolean): Promise<OpenedBook> => {
    const store = await openStore(drive, s, o);
    const st = await store.sync();
    if (st.phase === 'error' && st.needsUpdate) throw new Error(st.error);
    if (store.empty && st.phase === 'idle' && !(await driveLogOf(drive, s).listCommits()).length) {
      // sổ mới, hoặc sổ tạo dở (thư mục có mà chưa có commit nào)
      await store.initBook(o.company ?? sampleCompany(o.today), { demo: o.demo !== false, today: o.today });
      await store.sync();
      created = true;
    }
    return { store, settings: s, created };
  };

  // 1. theo cấu hình
  if (cur) {
    if (await drive.alive(cur.spreadsheetId).catch((e) => (e instanceof DriveError && e.status === 0 ? true : false))) return finish(cur, false);
  }

  // 2. thư mục sổ do app tạo (của mình hoặc được chia sẻ)
  // Sổ trong <rootId>/.data trước; sổ ở chỗ khác chỉ dùng khi không phải của mình (giám đốc được chia sẻ riêng thư mục sổ) —
  // nhân viên vừa chuyển sang thư mục công ty (members.ts) không được mở nhầm sổ trong thư mục riêng của họ.
  const all = await DriveLog.findBooks(drive);
  const dataId = all.length ? (await drive.findFolder(DATA_FOLDER_NAME, rootId).catch(() => null))?.id : undefined;
  const inRoot = dataId ? all.filter((b) => b.parents?.includes(dataId)) : [];
  const books = inRoot.length ? inRoot : all.filter((b) => (b as { ownedByMe?: boolean }).ownedByMe !== true);
  if (books.length) {
    const log = await DriveLog.open(drive, books[0].id);
    const s = settingsOfLog(log, rootId, { dataFolderId: books[0].parents?.[0] });
    await saveJsonSettings(drive, rootId, s).catch(() => undefined); // giám đốc chỉ xem: có thể không ghi được cấu hình của mình
    return finish(s, false);
  }

  // 3. sổ Google Sheets cũ
  const legacy = accountingSettingsOf(config);
  let legacyId = '';
  if (legacy && !(config as Record<string, any>)?.accounting?.store && (await drive.alive(legacy.spreadsheetId).catch(() => false))) legacyId = legacy.spreadsheetId;
  if (!legacyId && o.sheets) legacyId = (await o.sheets.findBook().catch(() => null))?.id ?? '';

  // 4. tạo thư mục sổ mới
  say(legacyId ? 'Đang nâng cấp sổ…' : 'Đang tạo sổ…');
  const bookId = randomId('').replace(/[^A-Za-z0-9]/g, '').slice(0, 16) || String(Date.now());
  const log = await DriveLog.create(drive, rootId, bookId, { createdBy: o.user, minClient: MIN_CLIENT, name: CASHBOOK_FILE_NAME });
  const dataFolderId = await drive.findOrCreateFolder(DATA_FOLDER_NAME, rootId);
  let s = settingsOfLog(log, rootId, { dataFolderId });

  if (legacyId) {
    if (!o.sheets) throw new Error('Cần Google Sheets API để chuyển sổ cũ sang dạng mới.');
    const store = await openStore(drive, s, o);
    let migrated: MigrateResult;
    try {
      migrated = await migrateFromSheets(o.sheets, legacyId, store);
    } catch (err) {
      await drive.trash(log.folderId).catch(() => undefined);
      await o.persistFor(bookId).reset().catch(() => undefined);
      throw err;
    }
    say('Đang gửi sổ đã chuyển lên Drive…');
    const st = await store.sync();
    if (st.phase !== 'idle') throw new Error(`Chưa gửi được sổ đã chuyển lên Drive: ${st.error ?? ''}`);
    const other = await winnerOf(drive, rootId, log.folderId);
    if (other) {
      await drive.trash(log.folderId).catch(() => undefined);
      await o.persistFor(bookId).reset().catch(() => undefined);
      return finish(other, false);
    }
    s = { ...s, legacySpreadsheetId: legacyId, migratedAt: new Date().toISOString() };
    await saveJsonSettings(drive, rootId, s);
    await retireSheetsBook(drive, o.sheets, legacyId, o.today).catch((e) => console.warn('Đổi tên sổ cũ:', e));
    return { store, settings: s, created: false, migrated: { ...migrated, from: legacyId } };
  }

  const other = await winnerOf(drive, rootId, log.folderId);
  if (other) {
    await drive.trash(log.folderId).catch(() => undefined);
    return finish(other, false);
  }
  await saveJsonSettings(drive, rootId, s);
  return finish(s, true);
}

/** Mở sổ theo vị trí đã lưu trên máy, KHÔNG cần mạng (điện thoại offline). */
export function openCachedJsonBook(drive: DriveClient, s: JsonBookSettings, o: Pick<OpenBookOptions, 'persistFor' | 'user' | 'source' | 'devicePrefix'>): Promise<JsonStore> {
  return JsonStore.open({ persist: o.persistFor(s.bookId), log: driveLogOf(drive, s), bookId: s.bookId, user: o.user, source: o.source, devicePrefix: o.devicePrefix });
}
