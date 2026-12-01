// Ghép các phần của tính năng thu chi: vị trí sổ trong _docvault_config.json và tải ảnh hoá đơn.
import type { DriveClient, UploadedDoc } from '../drive.ts';
import type { DocMeta } from '../naming.ts';
import { CONFIG_FILE, type DocVaultConfig, parseConfig } from '../tags.ts';
import type { TxKind } from './schema.ts';

/** Lưu trong _docvault_config.json, khoá "ledger", để app và web cùng mở đúng một file. */
export interface LedgerSettings {
  spreadsheetId: string;
  folderId: string;
  url?: string;
  updatedAt?: string;
}

export function ledgerSettingsOf(config: DocVaultConfig | null | undefined): LedgerSettings | null {
  const raw = config?.ledger as Partial<LedgerSettings> | undefined;
  if (!raw || typeof raw !== 'object' || typeof raw.spreadsheetId !== 'string' || !raw.spreadsheetId) return null;
  return { spreadsheetId: raw.spreadsheetId, folderId: String(raw.folderId ?? ''), url: raw.url, updatedAt: raw.updatedAt };
}

/** Ghi vị trí sổ vào cấu hình chung (đọc lại ngay trước khi ghi để không làm mất tag máy khác vừa thêm). */
export async function saveLedgerSettings(drive: DriveClient, rootId: string, settings: LedgerSettings): Promise<DocVaultConfig> {
  const current = await drive.readJson<unknown>(rootId, CONFIG_FILE);
  const now = new Date().toISOString();
  const config: DocVaultConfig = { ...parseConfig(current?.data), ledger: { ...settings, updatedAt: now }, updatedAt: now };
  await drive.writeJson(rootId, CONFIG_FILE, config, current?.id);
  return config;
}

export function ledgerSheetUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
}

/** Meta của ảnh hoá đơn: cùng chỗ với hoá đơn ở phần lưu tài liệu (Hop_dong_va_hoa_don/<năm>/<quý>/). */
export function receiptMeta(tx: { date: string; reason: string; category?: string | null }): DocMeta {
  return { category: 'hop_dong_va_hoa_don', docType: 'hoa_don', type: tx.category || '', name: tx.reason, date: tx.date };
}

/** Tải ảnh hoá đơn (PDF) lên Drive, gắn appProperties để tìm ngược lại giao dịch. */
export function uploadReceipt(
  drive: DriveClient,
  rootId: string,
  tx: { id: string; accountId: string; date: string; reason: string; category?: string | null; kind: TxKind },
  pdf: Blob | Uint8Array,
  cache?: Map<string, string>,
): Promise<UploadedDoc> {
  return drive.uploadDoc({
    rootId,
    meta: receiptMeta(tx),
    pdf,
    cache,
    description: `Thu chi · ${tx.kind === 'thu' ? 'Khoản thu' : 'Khoản chi'}`,
    extraAppProperties: { thuchi_tk: tx.accountId, thuchi_id: tx.id },
  });
}
