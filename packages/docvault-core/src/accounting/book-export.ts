// Nút "Xuất Excel (.xlsx)" (task5.md 6.7): cả sổ thành một file Excel dễ đọc để xem, lưu trữ, gửi kế toán ngoài /
// giám đốc. Tạo ngay trên máy (offline được), không cần Google Sheets API. Bản xuất chỉ để xem: sửa trong file không
// thay đổi sổ.
import { ymdToSerial } from '../ledger/schema.ts';
import { buildXlsx, type XlsxCell, type XlsxSheet } from '../xlsx.ts';
import { buildJournal } from './build.ts';
import { bankShort } from './banks.ts';
import { accountIdOf, CASH_VAT_RATES, cashAccountLabel, cashAccountList, cashAccountSummary, cashJournal, cashTagLabel, cashTotals } from './cashbook.ts';
import { isDemoId } from './demo.ts';
import { depreciationSheet, type ExportMeta, inventorySheet, journalSheet, trialSheet } from './export.ts';
import { inventoryCosting } from './inventory.ts';
import { addDays, formatYmd, monthEnd, monthStart } from './period.ts';
import { financialStatements } from './reports/statements.ts';
import { invoiceRow, TABLES, type TableDef } from './sheets.ts';
import type { Tag } from '../taxonomy.ts';
import type { Book, CompanySettings } from './types.ts';

export interface BookExportOptions {
  /** yyyymmdd, rỗng = từ đầu sổ */
  from: string;
  /** yyyymmdd, rỗng = tới chứng từ mới nhất */
  to: string;
  /** 'cash' = chỉ thu chi · 'full' = toàn bộ sổ */
  scope: 'cash' | 'full';
  /** Chỉ xuất thu chi của một tài khoản tiền ('' = ngân hàng chưa gán). Bỏ trống = mọi tài khoản. */
  account?: string;
  /** Danh sách tag của người dùng (gồm tag tự thêm) để ghi tên tag */
  tags?: readonly Tag[];
  meta: {
    company: Pick<CompanySettings, 'name' | 'taxCode' | 'address'> & Partial<CompanySettings>;
    preparedBy?: string;
    preparedAt?: string;
    log?: { at: string; user: string; action: string; detail: string }[];
  };
}

const DATE_KEYS = new Set(['date', 'inServiceDate', 'startDate', 'deadline', 'disposalDate']);
const LINK_KEYS = new Set(['pdfUrl', 'xmlUrl', 'docUrl']);

const dateCell = (ymd: string): XlsxCell => (/^\d{8}$/.test(ymd) ? { v: ymdToSerial(ymd), s: 'date' } : ymd);
const linkCell = (url: string | undefined, label = 'Mở'): XlsxCell => (url ? { v: label, href: url } : '');

/** Độ rộng cột theo nội dung (ký tự), tối đa 60. */
function autoWidths(rows: XlsxCell[][], min = 8): number[] {
  const w: number[] = [];
  for (const row of rows)
    row.forEach((cell, i) => {
      const o = cell !== null && typeof cell === 'object' ? cell : { v: cell, s: undefined };
      const len = o.s === 'date' ? 11 : typeof o.v === 'number' ? (o.s === 'money' || o.s === 'moneyBold' ? 15 : String(o.v).length + 2) : String(o.v ?? '').length + 2;
      w[i] = Math.min(60, Math.max(w[i] ?? min, len));
    });
  return w;
}

/** Sheet bảng dữ liệu theo định nghĩa cột của sổ (cùng tên cột tiếng Việt như tab Google Sheets cũ). */
function tableSheet(name: string, def: TableDef, rows: Record<string, unknown>[], extra: { header: string; value: (r: Record<string, unknown>) => XlsxCell }[] = [], demo = false): XlsxSheet {
  const cols = def.cols.filter((c) => c.key !== 'recordedAt' && c.key !== 'source');
  const header: XlsxCell[] = [...cols.map((c) => ({ v: c.header, s: 'header' as const })), ...extra.map((e) => ({ v: e.header, s: 'header' as const })), ...(demo ? [{ v: 'Mẫu', s: 'header' as const }] : [])];
  const body = rows.map((r): XlsxCell[] => [
    ...cols.map((c): XlsxCell => {
      const v = r[c.key];
      if (v === undefined || v === null || v === '') return '';
      if (LINK_KEYS.has(c.key)) return linkCell(String(v), c.key === 'xmlUrl' ? 'XML' : 'Mở hồ sơ');
      if (c.type === 'date' || DATE_KEYS.has(c.key)) return dateCell(String(v));
      if (c.type === 'money') return { v: Number(v) || 0, s: 'money' };
      if (c.type === 'bool') return v ? 'Có' : '';
      if (c.type === 'enum') return c.options?.find(([k]) => k === String(v))?.[1] ?? String(v);
      if (c.type === 'json') return JSON.stringify(v);
      return typeof v === 'number' ? v : String(v);
    }),
    ...extra.map((e) => e.value(r)),
    ...(demo ? [isDemoId(r.id ?? r.invoiceId) ? '✓' : ''] : []),
  ]);
  const all = [header, ...body];
  return { name, rows: all, widths: autoWidths(all), freezeRows: 1 };
}

/** Tên file: So_ke_toan_<ten-cong-ty>[_<tai-khoan>]_<tu-ngay>_<den-ngay>.xlsx */
export function bookExportName(company: Pick<CompanySettings, 'name'>, from: string, to: string, account = ''): string {
  const slugOf = (text: string) =>
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
  return `${['So_ke_toan', slugOf(String(company.name || '')) || 'cong-ty', slugOf(account), from, to].filter(Boolean).join('_')}.xlsx`;
}

/** Kỳ thực tế của bản xuất (điền from / to rỗng theo dữ liệu sổ). */
export function exportRange(book: Book, from: string, to: string, today: string): { from: string; to: string } {
  const dates = [...book.invoices.map((i) => i.date), ...book.payments.map((p) => p.date), ...book.others.map((o) => o.date), ...book.contributions.map((c) => c.date)].filter(Boolean).sort();
  return { from: from || book.company.startDate || dates[0] || today, to: to || (dates.length && dates[dates.length - 1] > today ? dates[dates.length - 1] : today) };
}

export function bookWorkbook(book: Book, o: BookExportOptions): Uint8Array {
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, '');
  const { from, to } = exportRange(book, o.from, o.to, today);
  const inP = (d: string | undefined) => !!d && d >= from && d <= to;
  const c = { ...book.company, ...o.meta.company };
  const demo =
    book.invoices.some((i) => isDemoId(i.id)) || book.others.some((x) => isDemoId(x.id)) || book.payments.some((x) => isDemoId(x.id)) || book.shareholders.some((x) => isDemoId(x.id));
  const sheets: XlsxSheet[] = [];
  const accounts = new Map(cashAccountList(book, { archived: true }).map((a) => [a.id, a]));
  const only = o.account;
  // Xuất một tài khoản: chỉ phần thu chi — các sheet của cả sổ (hoá đơn, nhật ký chung…) không tách được theo tài khoản
  const scope = only === undefined ? o.scope : 'cash';
  const ownerText = (a: { owner: string } | undefined) => (a ? (a.owner === 'personal' ? 'Cá nhân' : 'Công ty') : '');

  // ---------- Thông tin ----------
  const info: XlsxCell[][] = [
    [{ v: 'SỔ KẾ TOÁN — BẢN XUẤT EXCEL', s: 'title' }],
    [],
    [{ v: 'Tên công ty', s: 'bold' }, c.name],
    [{ v: 'Mã số thuế', s: 'bold' }, c.taxCode],
    [{ v: 'Địa chỉ', s: 'bold' }, c.address],
    [{ v: 'Chế độ kế toán', s: 'bold' }, c.regime === 'tt132' ? 'TT 132 (DN siêu nhỏ)' : 'TT 133 (DN nhỏ và vừa)'],
    [{ v: 'Kỳ xuất', s: 'bold' }, `${formatYmd(from)} – ${formatYmd(to)}`],
    [{ v: 'Nội dung', s: 'bold' }, scope === 'full' ? 'Toàn bộ sổ' : 'Thu chi'],
    [{ v: 'Tài khoản tiền', s: 'bold' }, only === undefined ? 'Tất cả' : cashAccountLabel(accounts.get(only))],
    [{ v: 'Thời điểm xuất', s: 'bold' }, o.meta.preparedAt ?? new Date().toLocaleString('vi-VN', { hour12: false })],
    [{ v: 'Người xuất', s: 'bold' }, o.meta.preparedBy ?? ''],
    [],
    [{ v: 'Bản xuất để xem — sửa ở đây không thay đổi sổ. Muốn sửa, hãy sửa trong app.', s: 'italic' }],
  ];
  if (demo) info.push([{ v: 'Có dữ liệu mẫu (cột "Mẫu" = ✓). Xoá ở Thiết lập → Dữ liệu → Xoá dữ liệu mẫu.', s: 'bold' }]);
  sheets.push({ name: 'Thông tin', rows: info, widths: [22, 70], merges: ['A1:B1'] });

  // ---------- Thu chi ----------
  const journal = cashJournal(book);
  const inPeriod = journal.filter((r) => inP(r.date)).reverse();
  const cash = only === undefined ? inPeriod : inPeriod.filter((r) => r.accountId === only);
  const head = ['Ngày', 'Loại', 'Tag', 'Nội dung', 'Đối tác', 'Thu', 'Chi', 'Thuế suất GTGT', 'VAT đầu ra', 'VAT đầu vào', 'Tài khoản tiền', 'Ngân hàng', 'Số tài khoản', 'Chủ tài khoản', 'TK của', 'Số HĐ', 'Hồ sơ', 'Hợp đồng', 'Số file', 'Ghi chú', ...(demo ? ['Mẫu'] : [])].map((v) => ({ v, s: 'header' as const }));
  const rows: XlsxCell[][] = [head];
  // Thuế GTGT của dòng tiền lấy từ hoá đơn: dòng thanh toán → hoá đơn được trả (trả một phần thì chia theo tỉ lệ)
  const invoices = new Map(book.invoices.map((i) => [i.id, i]));
  const paidInvoice = new Map(book.payments.map((p) => [p.id, p.invoiceId]));
  const rateLabels = new Map<string, string>(CASH_VAT_RATES);
  const vatTotal: Record<string, number> = { Thu: 0, Chi: 0 };
  for (const r of cash) {
    const inv = invoices.get(paidInvoice.get(r.sourceId) ?? r.sourceId);
    const vat = !inv ? 0 : inv.total && r.amount !== inv.total ? Math.round((inv.vat * r.amount) / inv.total) : inv.vat;
    if (inv && !r.open) vatTotal[r.flow] += vat;
    const tax = (flow: string): XlsxCell => (inv && r.flow === flow ? { v: vat, s: r.open ? 'moneyItalic' : 'money' } : '');
    const money = (flow: string): XlsxCell => (r.flow === flow ? { v: r.amount, s: r.open ? 'moneyItalic' : 'money' } : '');
    // Hoá đơn chưa thanh toán chưa có tài khoản tiền → để trống
    const acc = r.accountId === undefined ? undefined : accounts.get(r.accountId);
    rows.push([
      dateCell(r.date),
      r.type,
      cashTagLabel(r.tag ?? '', o.tags),
      r.memo,
      r.party,
      money('Thu'),
      money('Chi'),
      inv ? (rateLabels.get(inv.rate) ?? inv.rate) : '',
      tax('Thu'),
      tax('Chi'),
      r.accountId === undefined ? '' : cashAccountLabel(acc),
      bankShort(acc?.bank),
      acc?.number ?? '', // chữ, không phải số: giữ số 0 ở đầu
      acc?.holder ?? '',
      ownerText(acc),
      r.docNo && r.docNo !== '(chưa có số)' ? r.docNo : '',
      linkCell(r.docUrl, 'Mở hồ sơ'),
      linkCell(r.files?.find((f) => f.kind === 'contract')?.url, 'Mở hợp đồng'),
      r.files && r.files.length > 1 ? r.files.length : '',
      r.open ?? '',
      ...(demo ? [isDemoId(r.sourceId) || isDemoId(r.id) ? '✓' : ''] : []),
    ]);
  }
  const tot = cashTotals(cash);
  rows.push([{ v: `Tổng (${cash.filter((r) => !r.open).length} khoản)`, s: 'bold' }, '', '', '', '', { v: tot.thu, s: 'moneyBold' }, { v: tot.chi, s: 'moneyBold' }, '', { v: vatTotal.Thu, s: 'moneyBold' }, { v: vatTotal.Chi, s: 'moneyBold' }, { v: 'Chênh lệch', s: 'bold' }, { v: tot.thu - tot.chi, s: 'moneyBold' }]);
  if (cash.some((r) => r.open)) rows.push([{ v: 'Dòng in nghiêng: hoá đơn chưa thanh toán — không cộng vào tổng.', s: 'italic' }]);
  sheets.push({ name: 'Thu chi', rows, widths: [11, 26, 16, 44, 26, 15, 15, 16, 14, 14, 24, 16, 20, 26, 10, 16, 11, 13, 8, 16, ...(demo ? [6] : [])], freezeRows: 1 });

  // ---------- File đính kèm: mọi hoá đơn / hợp đồng của các khoản trong kỳ ----------
  const withFiles = cash.filter((r) => r.files?.length);
  if (withFiles.length) {
    const fileRows: XlsxCell[][] = [['Ngày', 'Nội dung', 'Số tiền', 'Loại file', 'Tên file', 'Link'].map((v) => ({ v, s: 'header' as const }))];
    for (const r of withFiles)
      for (const f of r.files!)
        fileRows.push([dateCell(r.date), r.memo, { v: r.amount, s: 'money' }, f.kind === 'contract' ? 'Hợp đồng / giấy tờ liên quan' : 'Hoá đơn / chứng từ', f.name ?? '', linkCell(f.url, 'Mở')]);
    sheets.push({ name: 'File đính kèm', rows: fileRows, widths: [11, 44, 15, 28, 50, 8], freezeRows: 1 });
  }

  // ---------- Theo tài khoản ----------
  const sums = cashAccountSummary(book, journal, inPeriod, to).filter((x) => only === undefined || x.id === only);
  const byAcc: XlsxCell[][] = [
    ['Tài khoản tiền', 'Ngân hàng', 'Số tài khoản', 'Chủ tài khoản', 'TK của', 'Số khoản', `Số dư trước ${formatYmd(from)}`, 'Tổng thu', 'Tổng chi', `Số dư tới ${formatYmd(to)}`].map((v) => ({ v, s: 'header' as const })),
    ...sums.map((x): XlsxCell[] => [
      x.label,
      bankShort(x.account?.bank),
      x.account?.number ?? '',
      x.account?.holder ?? '',
      ownerText(x.account),
      x.n,
      { v: x.balance - x.thu + x.chi, s: 'money' },
      { v: x.thu, s: 'money' },
      { v: x.chi, s: 'money' },
      { v: x.balance, s: 'money' },
    ]),
    [],
    [{ v: 'Số dư = số dư lúc bắt đầu ghi sổ của tài khoản + thu − chi trong Nhật ký thu chi.', s: 'italic' }],
  ];
  if (sums.some((x) => x.account?.owner === 'personal')) byAcc.push([{ v: 'Tài khoản cá nhân: số dư âm = công ty đang nợ chủ khoản đã chi hộ; dương = chủ đang giữ tiền của công ty.', s: 'italic' }]);
  sheets.push({ name: 'Theo tài khoản', rows: byAcc, widths: [24, 16, 20, 26, 10, 10, 22, 18, 18, 22], freezeRows: 1 });

  // ---------- Tổng hợp tháng ----------
  const build = buildJournal(book, { through: monthEnd(to > today ? to : today) });
  const months: string[] = [];
  for (let m = monthStart(from); m <= to; m = monthStart(addDays(monthEnd(m), 1))) months.push(m);
  const sum: XlsxCell[][] = [['Tháng', 'Tổng thu', 'Tổng chi', 'Chênh lệch', only === undefined ? 'Tiền cuối tháng (111 + 112)' : 'Số dư tài khoản cuối tháng'].map((v) => ({ v, s: 'header' as const }))];
  for (const m of months) {
    const t = cashTotals(cash.filter((r) => r.date.slice(0, 6) === m.slice(0, 6)));
    const end = monthEnd(m) < to ? monthEnd(m) : to;
    sum.push([`${m.slice(4, 6)}/${m.slice(0, 4)}`, { v: t.thu, s: 'money' }, { v: t.chi, s: 'money' }, { v: t.thu - t.chi, s: 'money' }, { v: only === undefined ? build.index.balance(['111', '112'], end) : cashAccountSummary(book, journal, [], end).find((x) => x.id === only)?.balance ?? 0, s: 'money' }]);
  }
  sum.push([{ v: 'Cộng', s: 'bold' }, { v: tot.thu, s: 'moneyBold' }, { v: tot.chi, s: 'moneyBold' }, { v: tot.thu - tot.chi, s: 'moneyBold' }, '']);
  sheets.push({ name: 'Tổng hợp tháng', rows: sum, widths: [10, 18, 18, 18, 26], freezeRows: 1 });

  if (scope === 'full') {
    const meta: ExportMeta = { company: { name: c.name, taxCode: c.taxCode, address: c.address }, status: 'Bản xuất để xem', preparedBy: o.meta.preparedBy, preparedAt: o.meta.preparedAt };
    const paidOf = new Map<string, number>();
    for (const p of book.payments) paidOf.set(p.invoiceId, (paidOf.get(p.invoiceId) ?? 0) + p.amount);
    const payCols = [
      { header: 'Đã trả / đã thu', value: (r: Record<string, unknown>): XlsxCell => ({ v: paidOf.get(String(r.id)) ?? 0, s: 'money' }) },
      { header: 'Còn nợ', value: (r: Record<string, unknown>): XlsxCell => ({ v: (Number(r.total) || 0) - (paidOf.get(String(r.id)) ?? 0), s: 'money' }) },
    ];
    const invs = book.invoices.filter((i) => inP(i.date));
    // Cột Tag ghi tên tiếng Việt, không ghi mã
    const rowsOf = (list: object[]) => (list as Record<string, unknown>[]).map((r) => (r.tag ? { ...r, tag: cashTagLabel(String(r.tag), o.tags) } : r));
    // Cột tài khoản của bảng gốc chứa ID nội bộ (tk_…) → thay bằng tên + số tài khoản
    const known = new Set(accounts.keys());
    const named = (list: { ledgerAccountId?: string; cashAccount?: string }[]) =>
      rowsOf(list.map((r) => {
        const a = accounts.get(accountIdOf(r, known));
        return { ...r, ledgerAccountId: a ? [cashAccountLabel(a), a.number].filter(Boolean).join(' — ') : undefined };
      }));
    sheets.push(tableSheet('Hoá đơn vào', TABLES.purchases, rowsOf(invs.filter((i) => i.direction === 'in').map((i) => invoiceRow(i))), payCols, demo));
    sheets.push(tableSheet('Hoá đơn ra', TABLES.sales, rowsOf(invs.filter((i) => i.direction === 'out').map((i) => invoiceRow(i))), payCols, demo));
    const lines = invs.flatMap((i) => i.lines.map((l, k) => ({ invoiceId: i.id, stt: k + 1, ...l })));
    if (lines.length) sheets.push(tableSheet('Dòng hàng hoá đơn', TABLES.lines, lines, [], demo));
    sheets.push(tableSheet('Thanh toán', TABLES.payments, named(book.payments.filter((p) => inP(p.date))), [], demo));
    sheets.push(tableSheet('Thu chi khác', TABLES.others, named(book.others.filter((x) => inP(x.date))), [], demo));
    if (book.shareholders.length) sheets.push(tableSheet(c.entity === 'cp' ? 'Cổ đông' : 'Thành viên', TABLES.shareholders, rowsOf(book.shareholders), [], demo));
    if (book.contributions.length) sheets.push(tableSheet('Góp vốn', TABLES.contributions, rowsOf(book.contributions.filter((x) => inP(x.date))), [], demo));
    if (book.assets.length) {
      sheets.push(tableSheet('TSCĐ', TABLES.assets, rowsOf(book.assets), [], demo));
      sheets.push({ ...depreciationSheet(book, meta, from, to), name: 'Khấu hao TSCĐ' });
    }
    if (book.prepaids.length) sheets.push(tableSheet('Chi phí trả trước', TABLES.prepaids, rowsOf(book.prepaids), [], demo));
    const goods = book.invoices.some((i) => i.category === 'goods');
    if (book.items.length || goods) {
      if (book.items.length) sheets.push(tableSheet('Mặt hàng', TABLES.items, rowsOf(book.items), [], demo));
      const inv = inventoryCosting(book, to);
      sheets.push({ ...inventorySheet(inv.months.filter((m) => m.month.slice(0, 6) >= from.slice(0, 6) && m.month.slice(0, 6) <= to.slice(0, 6)), meta), name: 'Nhập – xuất – tồn' });
    }
    if (book.company.status === 'existing' && book.opening.length) sheets.push(tableSheet('Số dư đầu kỳ', TABLES.opening, rowsOf(book.opening)));
    sheets.push({ ...journalSheet(build.entries.filter((e) => inP(e.date)), meta, c.regime ?? 'tt133'), name: 'Sổ nhật ký chung' });
    const fs = financialStatements(book, build.index, { from, to, label: `${formatYmd(from)} – ${formatYmd(to)}`, kind: 'custom' });
    sheets.push({ ...trialSheet(fs, meta), name: 'Cân đối số phát sinh' });
    const log = (o.meta.log ?? []).filter((l) => {
      const d = String(l.at).slice(0, 10).replace(/-/g, '');
      return !/^\d{8}$/.test(d) || (d >= from && d <= to);
    });
    const lr: XlsxCell[][] = [['Thời điểm', 'Người dùng', 'Thao tác', 'Chi tiết'].map((v) => ({ v, s: 'header' as const })), ...log.map((l) => [String(l.at).replace('T', ' ').slice(0, 16), l.user, l.action, l.detail])];
    sheets.push({ name: 'Nhật ký sổ', rows: lr, widths: [18, 26, 28, 70], freezeRows: 1 });
  }
  return buildXlsx(sheets);
}
