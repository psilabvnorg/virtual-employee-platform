// Chuyển sổ Google Sheets cũ sang sổ JSON (task5.md mục 7): đọc Book + nhật ký bằng AccountingClient (cần Google
// Sheets API lần cuối), ghi thành MỘT commit "Chuyển từ Google Sheets", kiểm tra lại số bản ghi và tổng tiền.
// File Sheets cũ được đổi tên và bỏ đánh dấu sổ (không xoá) để bản app cũ không tìm thấy mà ghi tiếp vào đó.
import { ACCOUNTING_PROP, type AccountingClient } from '../accounting/sheets.ts';
import type { Book } from '../accounting/types.ts';
import type { DriveClient } from '../drive.ts';
import type { JsonStore } from './json-store.ts';
import type { LogRow, Rec } from './ops.ts';
import { bookFingerprint, bookTables } from './state.ts';

export interface MigrateResult {
  counts: Record<string, { n: number; sum: number }>;
  logRows: number;
}

export class MigrateError extends Error {
  diff: string[];
  constructor(message: string, diff: string[] = []) {
    super(message);
    this.name = 'MigrateError';
    this.diff = diff;
  }
}

export function fingerprintDiff(a: Book, b: Book): string[] {
  const fa = bookFingerprint(a);
  const fb = bookFingerprint(b);
  const out: string[] = [];
  for (const k of Object.keys(fa)) {
    const x = fa[k];
    const y = fb[k];
    if (!y || x.n !== y.n || x.sum !== y.sum) out.push(`${k}: Sheets ${x.n} dòng / ${x.sum} — JSON ${y?.n ?? 0} dòng / ${y?.sum ?? 0}`);
  }
  return out;
}

/** Ghi toàn bộ sổ Sheets vào JsonStore (đang trống) thành một commit. */
export async function migrateFromSheets(sheets: AccountingClient, spreadsheetId: string, store: JsonStore): Promise<MigrateResult> {
  const book = await sheets.readBook(spreadsheetId);
  const log: LogRow[] = await sheets.readLog(spreadsheetId).catch(() => []);
  const t = bookTables(book);
  const total = Object.values(t.tables).reduce((s, x) => s + x.length, 0) + t.opening.length;
  await store.transaction('Chuyển từ Google Sheets', `${total} bản ghi, ${log.length} dòng nhật ký`, async () => {
    await store.saveCompany(spreadsheetId, book.company);
    for (const [name, rows] of Object.entries(t.tables) as [string, Rec[]][]) if (rows.length) await store.append(spreadsheetId, name, rows, 'migrate');
    if (t.opening.length) await store.replaceAll(spreadsheetId, 'opening', t.opening);
    store.attachLog(log);
  });
  const diff = fingerprintDiff(book, store.bookSync());
  if (diff.length) throw new MigrateError('Dữ liệu sau khi chuyển không khớp sổ Google Sheets — chưa chuyển. Chi tiết: ' + diff.join('; '), diff);
  return { counts: bookFingerprint(book), logRows: log.length };
}

/** Đổi tên file Sheets cũ, thêm tab "ĐÃ CHUYỂN" ở đầu, bỏ đánh dấu sổ kế toán. Không xoá. */
export async function retireSheetsBook(drive: DriveClient, sheets: AccountingClient | null, spreadsheetId: string, today: string, oldName = 'So_thu_chi'): Promise<void> {
  const d = `${today.slice(6, 8)}-${today.slice(4, 6)}-${today.slice(0, 4)}`;
  await drive.updateMetadata(spreadsheetId, {
    name: `${oldName} (cũ - đã chuyển ${d})`,
    appProperties: { [ACCOUNTING_PROP]: null as unknown as string },
    description: 'Sổ cũ — dữ liệu đã chuyển sang sổ mới của app (thư mục .data). Chỉ để đối chiếu, sửa ở đây không thay đổi sổ.',
  });
  if (!sheets) return;
  try {
    await sheets.sheets.batchUpdate(spreadsheetId, [
      { addSheet: { properties: { sheetId: 99, title: 'ĐÃ CHUYỂN', index: 0 } } },
      {
        updateCells: {
          start: { sheetId: 99, rowIndex: 0, columnIndex: 0 },
          rows: [
            { values: [{ userEnteredValue: { stringValue: `Sổ này đã được chuyển sang sổ mới của app ngày ${d}.` } }] },
            { values: [{ userEnteredValue: { stringValue: 'Mọi thay đổi ở file này KHÔNG được app đọc nữa. Nhập / sửa trong app; cần file Excel thì bấm "Xuất Excel".' } }] },
          ],
          fields: 'userEnteredValue',
        },
      },
    ]);
  } catch {
    // tab ghi chú là phụ — đổi tên file là đủ
  }
}
