// Xoá file trên Google Drive từ Thiết lập → Dữ liệu.
// App dùng quyền drive.file nên chỉ thấy (và chỉ xoá được) file do chính app tạo. File được chuyển vào
// Thùng rác của Drive — người dùng vẫn khôi phục được trong 30 ngày.
import { qstr } from 'docvault-core';
import { getDrive } from './drive';
import { truncateAll } from './cashbook';

const PDF_MIME = 'application/pdf';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
// Sổ thu chi Google Sheets cũ (task2) — xoá sổ thì bỏ luôn vị trí sổ đã nhớ trên máy.
const LEDGER_KEYS = ['ledger-settings', 'ledger-accounts', 'ledger-last-account'];

/** Chuyển vào thùng rác mọi file khớp `q`; trả về số file đã xoá. */
async function trashAll(q: string, onProgress?: (done: number, total: number) => void): Promise<number> {
  const drive = getDrive();
  let done = 0;
  // Lặp theo lô: file đã vào thùng rác không còn khớp `trashed=false`, nên lô sau là phần còn lại.
  for (let round = 0; round < 20; round++) {
    const files = await drive.listAll(`${q} and trashed=false`, { fields: 'id,name', max: 500 });
    if (!files.length) return done;
    const total = done + files.length;
    let i = 0;
    const worker = async () => {
      while (i < files.length) {
        const f = files[i++];
        await drive.trash(f.id);
        done++;
        onProgress?.(done, total);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  }
  return done; // chặn vòng lặp vô hạn nếu Drive vẫn liệt kê file đã xoá
}

/** Xoá mọi file PDF app đã tải lên Drive (hồ sơ, chứng từ). */
export function trashDrivePdfs(onProgress?: (done: number, total: number) => void): Promise<number> {
  return trashAll(`mimeType=${qstr(PDF_MIME)}`, onProgress);
}

/**
 * Xoá dữ liệu sổ: mọi khoản thu chi / kế toán trong dữ liệu JSON (xoá theo cách đồng bộ được, web và các
 * máy khác xoá theo), rồi chuyển các file Google Sheets do app tạo vào thùng rác.
 */
export async function wipeBookData(): Promise<number> {
  await truncateAll();
  const sheets = await trashAll(`mimeType=${qstr(SHEET_MIME)}`);
  for (const k of LEDGER_KEYS) localStorage.removeItem(k);
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k?.startsWith('ledger-tx-')) localStorage.removeItem(k);
  }
  return sheets;
}
