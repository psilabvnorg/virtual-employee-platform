// Dashboard phân quyền: mỗi người (Gmail) nhập bao nhiêu khoản thu chi, tổng thu / chi, hoạt động gần nhất (members.ts).
// Người nhập = RecordRow.by (Gmail ghi bản ghi lần cuối) — dữ liệu cũ / app bản cũ không có → "không rõ" (khoá '').
import { type CashJournalRow, cashJournal } from '../accounting/cashbook.ts';
import { TAB } from '../accounting/posting.ts';
import type { Book } from '../accounting/types.ts';
import type { LogRow, StoreTable } from './ops.ts';

/** Gmail chuẩn hoá; tên máy cũ ('mobile', 'web', tên công ty…) → '' (không rõ). */
export function userKey(u: string | undefined | null): string {
  const s = String(u ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}

export interface TeamUserStat {
  /** Gmail, '' = không rõ */
  user: string;
  /** Số khoản thu / chi trong kỳ */
  entries: number;
  thu: number;
  chi: number;
  /** Ngày chứng từ mới nhất người này nhập (yyyymmdd) */
  lastEntry?: string;
  /** Số thao tác trong nhật ký trong kỳ (thêm / sửa / xoá / gắn file…) */
  actions: number;
  /** ISO — thao tác gần nhất (mọi thời gian) */
  lastAt?: string;
}

export interface TeamDashboard {
  users: TeamUserStat[];
  /** Hoạt động gần đây trong kỳ, mới nhất trước — chỉ `opt.recent` dòng (mặc định 3) */
  recent: LogRow[];
  /** Tổng số hoạt động trong kỳ (để hiện "Xem thêm n") */
  recentTotal: number;
  total: { entries: number; thu: number; chi: number };
}

export interface TeamSource {
  bookSync(): Book;
  authorOf(t: StoreTable, id: string): string;
  logSync(): readonly LogRow[];
}

const TABLE_OF_TAB: Record<string, StoreTable> = Object.fromEntries(Object.entries(TAB).map(([k, v]) => [v, k as StoreTable]));
const ymdOfIso = (iso: string) => iso.slice(0, 10).replace(/-/g, '');

/** Người nhập một dòng sổ thu chi. */
export function journalAuthor(src: Pick<TeamSource, 'authorOf'>, r: Pick<CashJournalRow, 'sourceTab' | 'sourceId'>): string {
  const t = TABLE_OF_TAB[r.sourceTab];
  return t ? userKey(src.authorOf(t, r.sourceId)) : '';
}

/**
 * Thống kê theo người trong kỳ [from, to] (yyyymmdd, bỏ trống = không giới hạn).
 * Khoản hoá đơn chưa thanh toán (open) không cộng tiền — như tổng của sổ thu chi.
 */
export function teamDashboard(src: TeamSource, opt: { from?: string; to?: string; recent?: number } = {}): TeamDashboard {
  const from = opt.from || '';
  const to = opt.to || '99999999';
  const inRange = (ymd: string) => ymd >= from && ymd <= to;
  const by = new Map<string, TeamUserStat>();
  const stat = (u: string) => by.get(u) ?? by.set(u, { user: u, entries: 0, thu: 0, chi: 0, actions: 0 }).get(u)!;
  const total = { entries: 0, thu: 0, chi: 0 };

  for (const r of cashJournal(src.bookSync())) {
    if (r.open || !inRange(r.date)) continue;
    const s = stat(journalAuthor(src, r));
    s.entries++;
    total.entries++;
    const amt = Number(r.amount) || 0;
    if (r.flow === 'Thu') (s.thu += amt), (total.thu += amt);
    else (s.chi += amt), (total.chi += amt);
    if (!s.lastEntry || r.date > s.lastEntry) s.lastEntry = r.date;
  }

  // Chỉ giữ `limit` dòng mới nhất (chèn vào mảng nhỏ đã sắp) — không sắp xếp / sao chép cả nhật ký.
  const limit = Math.max(0, opt.recent ?? 3);
  const recent: LogRow[] = [];
  let recentTotal = 0;
  for (const l of src.logSync()) {
    if (!l.at) continue;
    const s = stat(userKey(l.user));
    if (!s.lastAt || l.at > s.lastAt) s.lastAt = l.at;
    if (!inRange(ymdOfIso(l.at))) continue;
    s.actions++;
    recentTotal++;
    if (!limit || (recent.length === limit && l.at <= recent[limit - 1].at)) continue;
    let i = recent.length;
    while (i > 0 && recent[i - 1].at < l.at) i--;
    recent.splice(i, 0, l);
    if (recent.length > limit) recent.pop();
  }

  // người có hoạt động / khoản nhập; '' (không rõ) cuối cùng
  const users = [...by.values()]
    .filter((s) => s.entries || s.actions || s.user)
    .sort((a, b) => (a.user === '' ? 1 : 0) - (b.user === '' ? 1 : 0) || b.entries - a.entries || b.actions - a.actions || a.user.localeCompare(b.user));
  return { users, recent, recentTotal, total };
}

/** Kỳ thường dùng của dashboard (theo ngày hôm nay yyyymmdd). */
export function teamPeriod(kind: 'month' | 'prev' | 'year' | 'all', today: string): { from: string; to: string } {
  const y = +today.slice(0, 4);
  const m = +today.slice(4, 6);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (kind === 'month') return { from: `${y}${pad(m)}01`, to: `${y}${pad(m)}31` };
  if (kind === 'prev') {
    const py = m === 1 ? y - 1 : y;
    const pm = m === 1 ? 12 : m - 1;
    return { from: `${py}${pad(pm)}01`, to: `${py}${pad(pm)}31` };
  }
  if (kind === 'year') return { from: `${y}0101`, to: `${y}1231` };
  return { from: '', to: '' };
}
