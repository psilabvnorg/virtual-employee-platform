// Ghép các phần của tính năng kế toán: vị trí sổ trong _docvault_config.json, chứng từ trên Drive,
// liên kết với sổ Thu chi (task 2).
import type { DriveClient, DriveFile } from '../drive.ts';
import { slugify, uniqueName } from '../naming.ts';
import type { Transaction } from '../ledger/schema.ts';
import { CONFIG_FILE, type DocVaultConfig, parseConfig } from '../tags.ts';
import { quarterOfDate } from './period.ts';
import { ACCOUNTING_FOLDER_NAME, type AccountingSettings, PENDING_FOLDER_NAME } from './sheets.ts';
import type { Invoice, OtherTx } from './types.ts';

export function accountingSettingsOf(config: DocVaultConfig | null | undefined): AccountingSettings | null {
  const raw = (config as Record<string, unknown> | null | undefined)?.accounting as Partial<AccountingSettings> | undefined;
  if (!raw || typeof raw !== 'object' || typeof raw.spreadsheetId !== 'string' || !raw.spreadsheetId) return null;
  return { spreadsheetId: raw.spreadsheetId, folderId: String(raw.folderId ?? ''), url: raw.url, updatedAt: raw.updatedAt };
}

/** Ghi vị trí sổ kế toán vào cấu hình chung (đọc lại ngay trước khi ghi để không mất thay đổi của máy khác). */
export async function saveAccountingSettings(drive: DriveClient, rootId: string, settings: AccountingSettings): Promise<DocVaultConfig> {
  const current = await drive.readJson<unknown>(rootId, CONFIG_FILE);
  const now = new Date().toISOString();
  const config = { ...parseConfig(current?.data), accounting: { ...settings, updatedAt: now }, updatedAt: now } as DocVaultConfig;
  await drive.writeJson(rootId, CONFIG_FILE, config, current?.id);
  return config;
}

/** Thư mục chứng từ: <Root>/Ke_toan/<năm>/Q<n>/Hoa_don_vao | Hoa_don_ra */
export function invoiceFolderPath(inv: Pick<Invoice, 'date' | 'direction'>): string[] {
  const q = quarterOfDate(inv.date);
  return [ACCOUNTING_FOLDER_NAME, String(q.year), `Q${q.quarter}`, inv.direction === 'in' ? 'Hoa_don_vao' : 'Hoa_don_ra'];
}

/** Tên file chứng từ: yyyymmdd_<ky-hieu>-<so>_<doi-tac>.pdf / .xml */
export function invoiceFileName(inv: Pick<Invoice, 'date' | 'series' | 'number' | 'partyName'>, ext: 'pdf' | 'xml' | 'jpg'): string {
  return `${inv.date}_${slugify(`${inv.series}-${inv.number}`, 40) || 'hd'}_${slugify(inv.partyName, 40) || 'xxx'}.${ext}`;
}

/** Tải PDF / XML hoá đơn lên Drive đúng thư mục kỳ; trả về file đã tạo. */
export async function uploadInvoiceFile(
  drive: DriveClient,
  rootId: string,
  inv: Pick<Invoice, 'id' | 'date' | 'direction' | 'series' | 'number' | 'partyName'>,
  data: Blob | Uint8Array,
  ext: 'pdf' | 'xml' | 'jpg',
  cache?: Map<string, string>,
): Promise<DriveFile> {
  const folderId = await drive.ensurePath(rootId, invoiceFolderPath(inv), cache);
  const taken = await drive.namesIn(folderId);
  const name = uniqueName(invoiceFileName(inv, ext), taken);
  const mime = ext === 'pdf' ? 'application/pdf' : ext === 'xml' ? 'application/xml' : 'image/jpeg';
  return drive.uploadFile({ name, parentId: folderId, data, mimeType: mime, appProperties: { ketoan_hd: inv.id }, description: `Kế toán · ${inv.direction === 'in' ? 'Hoá đơn đầu vào' : 'Hoá đơn đầu ra'}` });
}

/** Thư mục báo cáo đã chốt: <Root>/Ke_toan/<năm>/Bao_cao */
export async function uploadReport(drive: DriveClient, rootId: string, year: number, name: string, data: Uint8Array, mimeType: string): Promise<DriveFile> {
  const folderId = await drive.ensurePath(rootId, [ACCOUNTING_FOLDER_NAME, String(year), 'Bao_cao']);
  const taken = await drive.namesIn(folderId);
  return drive.uploadFile({ name: uniqueName(name, taken), parentId: folderId, data, mimeType, description: 'Kế toán · Báo cáo đã chốt' });
}

/** Thư mục "chờ xử lý" (giám đốc gửi ảnh hoá đơn cho kế toán). */
export function pendingFolderPath(): string[] {
  return [ACCOUNTING_FOLDER_NAME, PENDING_FOLDER_NAME];
}

// ---------- liên kết sổ Thu chi (task 2) ----------
/** Ánh xạ TK ở sổ Thu chi → TK kế toán (1111 tiền mặt / 1121 ngân hàng). Lưu trong _docvault_config.json. */
export interface CashLink {
  ledgerAccountId: string;
  name: string;
  account: '1111' | '1121';
  bankAccountNo?: string;
}

export function cashLinksOf(config: DocVaultConfig | null | undefined): CashLink[] {
  const raw = (config as Record<string, unknown> | null | undefined)?.accountingCash;
  return Array.isArray(raw) ? (raw as CashLink[]).filter((x) => x && typeof x.ledgerAccountId === 'string') : [];
}

export async function saveCashLinks(drive: DriveClient, rootId: string, links: CashLink[]): Promise<DocVaultConfig> {
  const current = await drive.readJson<unknown>(rootId, CONFIG_FILE);
  const now = new Date().toISOString();
  const config = { ...parseConfig(current?.data), accountingCash: links, updatedAt: now } as DocVaultConfig;
  await drive.writeJson(rootId, CONFIG_FILE, config, current?.id);
  return config;
}

/** Phân loại (type tag) ở sổ Thu chi → loại thu chi khác của kế toán. */
const TAG_TO_TYPE: Record<string, OtherTx['type']> = { lao_dong: 'tra_luong' };

/**
 * Giao dịch ở sổ Thu chi có phân loại → dòng Thu_chi_khac (không phải nhập hai lần).
 * Bỏ qua giao dịch đã đưa sang (theo ledgerTxId), giao dịch không có ID, hoặc ghi ngược từ thanh toán hoá đơn (nguồn "ke_toan").
 */
export function ledgerToOthers(link: CashLink, txs: Transaction[], existing: Pick<OtherTx, 'ledgerTxId'>[]): OtherTx[] {
  const done = new Set(existing.map((o) => o.ledgerTxId).filter(Boolean));
  const out: OtherTx[] = [];
  for (const t of txs) {
    if (!t.id || !t.date || !t.amount || !t.kind || done.has(t.id) || t.source === 'ke_toan' || !t.category) continue;
    const type: OtherTx['type'] = t.kind === 'thu' ? 'thu_khac' : TAG_TO_TYPE[t.category] ?? 'chi_phi';
    out.push({
      id: `tc_${t.id}`,
      date: t.date,
      type,
      amount: t.amount,
      memo: t.reason,
      cashAccount: link.account,
      ledgerAccountId: link.ledgerAccountId,
      ledgerTxId: t.id,
      docUrl: t.receiptUrl ?? undefined,
    });
  }
  return out;
}
