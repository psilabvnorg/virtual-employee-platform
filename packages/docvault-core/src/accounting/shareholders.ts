// Sổ đăng ký cổ đông (công ty cổ phần) / thành viên (công ty TNHH): vốn cam kết, đã góp, còn thiếu, tỉ lệ sở hữu.
// Chuyển nhượng giữa cổ đông: giảm người chuyển, tăng người nhận (cả cam kết và đã góp), không có bút toán tiền.
import { addDays } from './period.ts';
import { rulesFor } from './rules.ts';
import type { Book, Contribution, Shareholder } from './types.ts';

export interface ShareholderRow {
  id: string;
  name: string;
  type: Shareholder['type'];
  idNumber: string;
  address: string;
  committed: number;
  committedShares: number;
  paid: number;
  paidShares: number;
  remaining: number;
  /** Tỉ lệ theo vốn thực góp (0..1) */
  pctPaid: number;
  /** Tỉ lệ theo vốn cam kết (0..1) */
  pctCommitted: number;
  deadline: string;
  overdue: boolean;
  history: Contribution[];
}

export interface ShareholderRegister {
  rows: ShareholderRow[];
  totalCommitted: number;
  totalPaid: number;
  /** Cảnh báo: tổng cam kết ≠ vốn điều lệ, TNHH 1 thành viên có nhiều chủ… */
  warnings: string[];
}

export function capitalDeadline(sh: Shareholder, book: Pick<Book, 'company'>): string {
  if (sh.deadline) return sh.deadline;
  const f = book.company.foundedDate;
  return /^\d{8}$/.test(f) ? addDays(f, rulesFor(Number(f.slice(0, 4))).capitalDeadlineDays) : '';
}

export function shareholderRegister(book: Book, asOf: string, today = asOf): ShareholderRegister {
  const par = book.company.parValue || 10_000;
  const cp = book.company.entity === 'cp';
  const rows: ShareholderRow[] = book.shareholders.map((sh) => {
    const committed = cp && sh.committedShares ? sh.committedShares * par : sh.committedAmount;
    return {
      id: sh.id,
      name: sh.name,
      type: sh.type,
      idNumber: sh.idNumber,
      address: sh.address,
      committed,
      committedShares: cp ? (sh.committedShares || Math.round(committed / par)) : 0,
      paid: sh.paidOpening || 0,
      paidShares: 0,
      remaining: 0,
      pctPaid: 0,
      pctCommitted: 0,
      deadline: capitalDeadline(sh, book),
      overdue: false,
      history: [],
    };
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const c of [...book.contributions].sort((a, b) => a.date.localeCompare(b.date))) {
    if (c.date > asOf) continue;
    const from = byId.get(c.shareholderId);
    if (c.method === 'transfer') {
      const to = c.toShareholderId ? byId.get(c.toShareholderId) : undefined;
      const amount = cp && c.shares ? c.shares * par : c.amount;
      const shares = cp ? c.shares || Math.round(amount / par) : 0;
      if (from) {
        from.committed -= amount;
        from.committedShares -= shares;
        from.paid -= amount;
        from.history.push(c);
      }
      if (to) {
        to.committed += amount;
        to.committedShares += shares;
        to.paid += amount;
        to.history.push(c);
      }
      continue;
    }
    if (from) {
      from.paid += c.amount;
      from.history.push(c);
    }
  }
  const totalCommitted = rows.reduce((s, r) => s + r.committed, 0);
  const totalPaid = rows.reduce((s, r) => s + r.paid, 0);
  for (const r of rows) {
    r.paidShares = cp ? Math.floor(r.paid / par) : 0;
    r.remaining = Math.max(0, r.committed - r.paid);
    r.pctPaid = totalPaid ? r.paid / totalPaid : 0;
    r.pctCommitted = totalCommitted ? r.committed / totalCommitted : 0;
    r.overdue = r.remaining > 0 && !!r.deadline && today > r.deadline;
  }
  const warnings: string[] = [];
  if (book.company.charterCapital && totalCommitted !== book.company.charterCapital) {
    warnings.push(`Tổng vốn cam kết (${totalCommitted.toLocaleString('vi-VN')}) khác vốn điều lệ đăng ký (${book.company.charterCapital.toLocaleString('vi-VN')}).`);
  }
  if (book.company.entity === 'tnhh' && book.company.singleMember && rows.filter((r) => r.committed > 0).length > 1) {
    warnings.push('Công ty TNHH một thành viên chỉ có một chủ sở hữu.');
  }
  for (const r of rows) if (r.overdue) warnings.push(`${r.name} chưa góp đủ vốn, quá hạn ${r.deadline.slice(6, 8)}/${r.deadline.slice(4, 6)}/${r.deadline.slice(0, 4)} (còn thiếu ${r.remaining.toLocaleString('vi-VN')} đ).`);
  return { rows, totalCommitted, totalPaid, warnings };
}
