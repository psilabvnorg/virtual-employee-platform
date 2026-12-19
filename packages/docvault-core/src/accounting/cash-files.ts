// File đính kèm khoản thu chi: nhiều hoá đơn / chứng từ và hợp đồng / giấy tờ liên quan cho một khoản.
//
// Lưu: bảng `cashFiles` của sổ JSON, mỗi file một bản ghi {id, tx, kind, url, name, docType, addedAt}. Mỗi file một bản
// ghi nên hai máy cùng thêm / xoá file của một khoản không đè nhau (LWW theo bản ghi).
//
// Tương thích ngược:
//   - Link chứng từ cũ trên bản ghi chính (others.docUrl / hoá đơn pdfUrl) vẫn là "file hoá đơn đầu tiên" (legacy) —
//     hiện trong danh sách, xoá được (xoá = bỏ link trên bản ghi).
//   - Thêm hoá đơn vào khoản chưa có link → ghi luôn vào docUrl / pdfUrl, nên máy bản cũ, Excel cột "Hồ sơ", sổ kế
//     toán đầy đủ vẫn thấy chứng từ. Xoá file đang là link đó → link chuyển sang hoá đơn còn lại (hoặc bỏ trống).
//   - Máy bản cũ không biết bảng cashFiles: giữ và đồng bộ bản ghi, chỉ không hiện.
import { cashDocMeta, cashTxCurrent, type CashStore, type CashTxInput } from './cashbook.ts';
import type { DocMeta } from '../naming.ts';
import { newId } from './sheets.ts';
import type { Book, CashFile } from './types.ts';

type Rec = Record<string, unknown>;
const str = (x: unknown) => (x === undefined || x === null ? '' : String(x));
const opt = (x: unknown) => (x === undefined || x === null || x === '' ? undefined : String(x));

export type CashFileKind = CashFile['kind'];
export const CASH_FILE_KINDS: readonly [CashFileKind, string][] = [
  ['invoice', 'Hoá đơn / chứng từ'],
  ['contract', 'Hợp đồng / giấy tờ liên quan'],
];
const LEGACY_PREFIX = 'legacy_';

/** Bản ghi cashFiles → CashFile (chuẩn hoá). */
export function cashFileOf(d: Rec): CashFile {
  const f: CashFile = { id: str(d.id), tx: str(d.tx), kind: d.kind === 'contract' ? 'contract' : 'invoice', url: str(d.url) };
  const name = opt(d.name);
  const docType = opt(d.docType);
  const addedAt = opt(d.addedAt);
  if (name) f.name = name;
  if (docType) f.docType = docType;
  if (addedAt) f.addedAt = addedAt;
  return f;
}

const byAdded = (a: CashFile, b: CashFile) => str(a.addedAt).localeCompare(str(b.addedAt)) || a.id.localeCompare(b.id);

/** Gộp link cũ + bản ghi cashFiles của một khoản: hoá đơn trước, hợp đồng sau, cũ trước mới sau; bỏ trùng link. */
function merge(tx: string, legacyUrl: string | undefined, rows: CashFile[]): CashFile[] {
  const out: CashFile[] = [];
  if (legacyUrl && !rows.some((r) => r.url === legacyUrl)) out.push({ id: `${LEGACY_PREFIX}${tx}`, tx, kind: 'invoice', url: legacyUrl, legacy: true });
  const sorted = [...rows].sort(byAdded);
  out.push(...sorted.filter((f) => f.kind === 'invoice'), ...sorted.filter((f) => f.kind === 'contract'));
  return out;
}

/** File của một khoản thu chi (đọc từ sổ). */
export function cashTxFiles(store: Pick<CashStore, 'rows'>, tx: string): CashFile[] {
  const cur = cashTxCurrent(store, tx);
  const rows = store.rows('cashFiles').map(cashFileOf).filter((f) => f.tx === tx && f.url);
  return merge(tx, cur?.input.docUrl, rows);
}

/**
 * File theo khoản thu chi cho cả sổ (nhật ký, Excel). `links`: ID gốc → link cũ trên bản ghi (lấy từ nhật ký thu chi).
 * Khoản không có file nào thì không có trong map.
 */
export function cashFilesByTx(book: Pick<Book, 'cashFiles'>, links: Map<string, string | undefined> = new Map()): Map<string, CashFile[]> {
  const rows = new Map<string, CashFile[]>();
  for (const f of book.cashFiles ?? []) {
    if (!f.tx || !f.url) continue;
    const list = rows.get(f.tx);
    if (list) list.push(f);
    else rows.set(f.tx, [f]);
  }
  const out = new Map<string, CashFile[]>();
  for (const tx of new Set([...rows.keys(), ...links.keys()])) {
    const files = merge(tx, links.get(tx), rows.get(tx) ?? []);
    if (files.length) out.set(tx, files);
  }
  return out;
}

/**
 * Bản ghi chính của khoản (hoá đơn hoặc thu chi khác) và trường chứa link chứng từ cũ. null: khoản không còn ở dạng
 * đơn giản (kế toán đã sửa ở chế độ đầy đủ, vd. thêm lần thanh toán) hoặc đã bị xoá — file vẫn ghi / bỏ được trong
 * bảng cashFiles, chỉ không đụng link cũ.
 */
function mainOf(store: Pick<CashStore, 'rows'>, tx: string) {
  const cur = cashTxCurrent(store, tx);
  if (!cur) return null;
  const main = cur.records[0];
  return { memo: cur.input.memo, main, field: main.t === 'others' ? 'docUrl' : 'pdfUrl' };
}

/**
 * Thêm một file vào khoản thu chi (một commit). Hoá đơn đầu tiên của khoản chưa có link → ghi luôn vào link cũ.
 * Gửi lại cùng `id` (mạng chập chờn) không tạo bản trùng.
 */
export async function addCashFile(
  store: CashStore,
  tx: string,
  f: { id?: string; kind: CashFileKind; url: string; name?: string; docType?: string; addedAt?: string },
): Promise<CashFile> {
  if (!f.url) throw new Error('Thiếu link file.');
  const m = mainOf(store, tx);
  const file = cashFileOf({ ...f, id: f.id || newId('cf_'), tx, addedAt: f.addedAt || new Date().toISOString() });
  const exists = store.rows('cashFiles').some((r) => str(r.id) === file.id);
  const setLink = !!m && file.kind === 'invoice' && !str(m.main.data[m.field]);
  if (exists && !setLink) return file;
  await store.transaction('Thêm file', `${m?.memo ?? tx}: ${file.name || (file.kind === 'contract' ? 'hợp đồng' : 'hoá đơn')}`, async () => {
    if (!exists) await store.append('', 'cashFiles', [file as unknown as Rec]);
    if (setLink && m) await store.update('', m.main.t, { ...m.main.data, [m.field]: file.url });
  });
  return file;
}

/**
 * Xoá một file khỏi khoản thu chi (một commit; file trên Drive giữ nguyên). File đang là link cũ trên bản ghi → link
 * chuyển sang hoá đơn còn lại, không còn thì bỏ trống.
 */
export async function removeCashFile(store: CashStore, tx: string, fileId: string): Promise<void> {
  const m = mainOf(store, tx);
  const files = cashTxFiles(store, tx);
  const f = files.find((x) => x.id === fileId);
  if (!f) return;
  const linked = !!m && str(m.main.data[m.field]) === f.url;
  await store.transaction('Xoá file', `${m?.memo ?? tx}: ${f.name || (f.kind === 'contract' ? 'hợp đồng' : 'hoá đơn')}`, async () => {
    if (!f.legacy) await store.remove('', 'cashFiles', (v) => str(v.id) === f.id);
    if (linked && m) {
      const next = files.find((x) => x.kind === 'invoice' && x.id !== f.id && x.url !== f.url);
      const data: Rec = { ...m.main.data };
      if (next) data[m.field] = next.url;
      else delete data[m.field];
      await store.update('', m.main.t, data);
    }
  });
}

/** Xoá bản ghi file của một khoản (khi xoá khoản thu chi) — gọi trong transaction của việc xoá. */
export async function removeCashFilesOf(store: CashStore, tx: string): Promise<void> {
  if (store.rows('cashFiles').some((r) => str(r.tx) === tx)) await store.remove('', 'cashFiles', (v) => str(v.tx) === tx);
}

/** Loại giấy tờ chọn được cho hợp đồng / giấy tờ liên quan (cùng danh sách với "Lưu tài liệu"). */
export const CONTRACT_DOC_TYPES = ['hop_dong', 'phu_luc_hop_dong', 'co_cq', 'khac'] as const;

/**
 * Tên file / thư mục trên Drive của file đính kèm (web và điện thoại dùng chung): hoá đơn như chứng từ thu chi
 * (hoa_don / bien_lai), hợp đồng theo loại giấy tờ chọn — đều trong Hop_dong_va_hoa_don/<năm>/Q<n>/.
 */
export function cashFileMeta(
  input: Pick<CashTxInput, 'kind' | 'date' | 'memo' | 'party'>,
  f: { kind: CashFileKind; docType?: string; name?: string },
  tag = '',
): DocMeta {
  if (f.kind === 'invoice') return cashDocMeta(input, { tag, docName: f.name });
  return {
    category: 'hop_dong_va_hoa_don',
    docType: (f.docType || 'hop_dong') as DocMeta['docType'],
    type: tag,
    name: f.name?.trim() || input.memo.trim() || input.party?.trim() || '',
    date: input.date,
  };
}
