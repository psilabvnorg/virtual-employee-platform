// Xuất báo cáo và số liệu thuế ra Excel (đúng thứ tự chỉ tiêu để điền HTKK / iHTKK), và bảng giá trị cho tab BC_<kỳ>.
import { buildXlsx, type XlsxCell, type XlsxSheet } from '../xlsx.ts';
import { accountName } from './chart.ts';
import type { ItemMonth } from './inventory.ts';
import { formatYmd } from './period.ts';
import type { FinancialStatements, ReportResult } from './reports/statements.ts';
import { depreciationSchedule } from './schedule.ts';
import type { ShareholderRegister } from './shareholders.ts';
import { type CitAnnual, type CitProvisional, VAT_LABELS, type VatReturn, invoiceListing } from './tax.ts';
import type { Book, JournalEntry } from './types.ts';

export interface ExportMeta {
  company: { name: string; taxCode: string; address: string };
  /** "Bản nháp" hoặc "Đã chốt ngày … bởi …" */
  status: string;
  preparedBy?: string;
  preparedAt?: string;
}

const head = (meta: ExportMeta, title: string, sub: string[], width: number): { rows: XlsxCell[][]; merges: string[] } => {
  const last = String.fromCharCode(64 + Math.max(1, width));
  const rows: XlsxCell[][] = [
    [{ v: `Đơn vị: ${meta.company.name}`, s: 'bold' }],
    [`Mã số thuế: ${meta.company.taxCode}`],
    [`Địa chỉ: ${meta.company.address}`],
    [],
    [{ v: title, s: 'title' }],
    ...sub.map((s): XlsxCell[] => [{ v: s, s: 'italic' }]),
    [{ v: `${meta.status} — Lập bởi phần mềm, cần kế toán kiểm tra trước khi ký, nộp.`, s: 'italic' }],
    [],
  ];
  const merges = [`A5:${last}5`, ...sub.map((_, i) => `A${6 + i}:${last}${6 + i}`)];
  return { rows, merges };
};

const footer = (meta: ExportMeta): XlsxCell[][] => [[], [`Người lập: ${meta.preparedBy ?? ''}`, '', `Lập lúc: ${meta.preparedAt ?? ''}`]];

export function reportSheet(r: ReportResult, meta: ExportMeta, periodLabel: string, sheetName?: string): XlsxSheet {
  const width = 3 + r.columns.length;
  const h = head(meta, r.title, [r.subtitle ?? '', `Kỳ: ${periodLabel}`, `Mẫu ${r.id}${r.submit ? '' : ` — ${r.submitNote ?? 'không phải nộp'}`}`, 'Đơn vị tính: đồng'].filter(Boolean), width);
  const rows: XlsxCell[][] = [...h.rows, [{ v: 'Chỉ tiêu', s: 'header' }, { v: 'Mã số', s: 'header' }, { v: 'Thuyết minh', s: 'header' }, ...r.columns.map((c) => ({ v: c.label, s: 'header' as const }))]];
  for (const row of r.rows) {
    if (row.hidden) continue;
    if (row.heading) {
      rows.push([{ v: row.label, s: 'bold' }]);
      continue;
    }
    const s = row.bold || row.total ? 'moneyBold' : row.italic ? 'moneyItalic' : 'money';
    rows.push([{ v: row.label, s: row.bold || row.total ? 'bold' : row.italic ? 'italic' : 'wrap' }, row.code, '', ...row.values.map((v) => ({ v, s: s as 'money' }))]);
  }
  for (const c of r.checks) if (!c.ok) rows.push([], [{ v: `⚠ Chưa khớp: ${c.label} (${c.left} ≠ ${c.right})`, s: 'bold' }]);
  return { name: sheetName ?? r.id, rows: [...rows, ...footer(meta)], widths: [62, 8, 10, ...r.columns.map(() => 20)], merges: h.merges, freezeRows: h.rows.length + 1 };
}

export function trialSheet(fs: FinancialStatements, meta: ExportMeta): XlsxSheet {
  const t = fs.trial;
  const h = head(meta, t.template.title, [`Kỳ: ${fs.period.label} (${formatYmd(fs.period.from)} – ${formatYmd(fs.period.to)})`, `Mẫu ${t.template.id}`, 'Đơn vị tính: đồng'], 8);
  const rows: XlsxCell[][] = [...h.rows, [{ v: 'Số hiệu TK', s: 'header' }, { v: 'Tên tài khoản', s: 'header' }, ...t.template.columns.map((c) => ({ v: c.label, s: 'header' as const }))]];
  for (const r of t.rows) {
    const s = r.level === 1 ? 'moneyBold' : 'money';
    rows.push([{ v: r.account, s: r.level === 1 ? 'bold' : undefined }, { v: r.name, s: r.level === 1 ? 'bold' : undefined }, ...[r.openDr, r.openCr, r.movDr, r.movCr, r.closeDr, r.closeCr].map((v) => ({ v, s: s as 'money' }))]);
  }
  const x = t.total;
  rows.push([{ v: 'Tổng cộng', s: 'bold' }, '', ...[x.openDr, x.openCr, x.movDr, x.movCr, x.closeDr, x.closeCr].map((v) => ({ v, s: 'moneyBold' as const }))]);
  return { name: t.template.id, rows: [...rows, ...footer(meta)], widths: [10, 44, 18, 18, 18, 18, 18, 18], merges: h.merges, freezeRows: h.rows.length + 1 };
}

export function notesSheet(fs: FinancialStatements, meta: ExportMeta): XlsxSheet {
  const n = fs.notes;
  const h = head(meta, n.title, [`Kỳ: ${fs.period.label}`, `Mẫu ${n.id}`], 7);
  const rows: XlsxCell[][] = [...h.rows];
  for (const s of n.sections) {
    rows.push([{ v: s.title, s: 'bold' }]);
    if (s.text) rows.push([{ v: s.text, s: 'wrap' }]);
    if (s.table) {
      rows.push(s.table.head.map((v) => ({ v, s: 'header' as const })));
      for (const r of s.table.rows) rows.push(r.map((v) => (typeof v === 'number' ? { v, s: 'money' as const } : v)));
    }
    rows.push([]);
  }
  return { name: n.id, rows: [...rows, ...footer(meta)], widths: [48, 18, 18, 18, 18, 18, 18], merges: h.merges };
}

/** Bộ BCTC đầy đủ một file Excel: B01, B02, B03, F01, B09. */
export function statementsWorkbook(fs: FinancialStatements, meta: ExportMeta): Uint8Array {
  return buildXlsx([
    reportSheet(fs.balance, meta, fs.period.label),
    reportSheet(fs.income, meta, fs.period.label),
    reportSheet(fs.cashflow, meta, fs.period.label),
    trialSheet(fs, meta),
    notesSheet(fs, meta),
  ]);
}

export function vatSheets(v: VatReturn, meta: ExportMeta): XlsxSheet[] {
  const h = head(meta, 'TỜ KHAI THUẾ GIÁ TRỊ GIA TĂNG (Mẫu 01/GTGT) — số liệu để điền', [`Kỳ tính thuế: Quý ${v.quarter}/${v.year} (${formatYmd(v.from)} – ${formatYmd(v.to)})`, `Hạn nộp: ${formatYmd(v.deadline)}`, 'Đơn vị tính: đồng'], 3);
  const main: XlsxCell[][] = [...h.rows, [{ v: 'Chỉ tiêu', s: 'header' }, { v: 'Mã', s: 'header' }, { v: 'Số tiền', s: 'header' }]];
  for (const [code, label] of VAT_LABELS) main.push([{ v: label, s: 'wrap' }, `[${code}]`, { v: v.c[code] ?? 0, s: ['40', '43', '36'].includes(code) ? 'moneyBold' : 'money' }]);
  if (v.c.giam_8_dt) main.push([], [{ v: 'Phụ lục giảm thuế GTGT (thuế suất 8%)', s: 'bold' }], ['Doanh thu hàng hoá, dịch vụ áp dụng 8%', '', { v: v.c.giam_8_dt, s: 'money' }], ['Thuế GTGT được giảm (2%)', '', { v: v.c.giam_8_thue, s: 'money' }]);
  const listing = (title: string, rows: VatReturn['purchases']): XlsxSheet => {
    const hh = head(meta, title, [`Quý ${v.quarter}/${v.year}`], 8);
    const body: XlsxCell[][] = [...hh.rows, ['STT', 'Ký hiệu - Số HĐ', 'Ngày', 'Tên người bán / mua', 'MST', 'Thuế suất', 'Giá trị chưa thuế', 'Thuế GTGT'].map((x) => ({ v: x, s: 'header' as const }))];
    for (const r of invoiceListing(rows)) body.push([r.stt, r.label, r.date, r.party, r.taxCode, r.rate, { v: r.net, s: 'money' }, { v: r.vat, s: 'money' }]);
    body.push(['', { v: 'Tổng cộng', s: 'bold' }, '', '', '', '', { v: rows.reduce((s, r) => s + r.net, 0), s: 'moneyBold' }, { v: rows.reduce((s, r) => s + r.vat, 0), s: 'moneyBold' }]);
    return { name: title.includes('mua') ? 'Bang ke mua vao' : 'Bang ke ban ra', rows: body, widths: [6, 18, 12, 40, 16, 10, 18, 16], merges: hh.merges, freezeRows: hh.rows.length + 1 };
  };
  const excl: XlsxCell[][] = [[{ v: 'Hoá đơn đầu vào không được khấu trừ', s: 'bold' }], ['Ký hiệu - Số', 'Ngày', 'Người bán', 'Thuế GTGT', 'Lý do'].map((x) => ({ v: x, s: 'header' as const }))];
  for (const e of v.excluded) excl.push([`${e.invoice.series}-${e.invoice.number}`, formatYmd(e.invoice.date), e.invoice.partyName, { v: e.invoice.vat, s: 'money' }, e.reason]);
  return [
    { name: `01-GTGT Q${v.quarter}-${v.year}`, rows: [...main, ...footer(meta)], widths: [80, 8, 20], merges: h.merges },
    listing('BẢNG KÊ HOÁ ĐƠN HÀNG HOÁ, DỊCH VỤ MUA VÀO', v.purchases),
    listing('BẢNG KÊ HOÁ ĐƠN HÀNG HOÁ, DỊCH VỤ BÁN RA', v.sales),
    { name: 'Khong duoc khau tru', rows: excl, widths: [18, 12, 40, 16, 50] },
  ];
}

export function vatWorkbook(v: VatReturn, meta: ExportMeta): Uint8Array {
  return buildXlsx(vatSheets(v, meta));
}

export function citSheets(annual: CitAnnual | null, quarters: CitProvisional[], meta: ExportMeta): XlsxSheet[] {
  const sheets: XlsxSheet[] = [];
  if (quarters.length) {
    const h = head(meta, 'TẠM NỘP THUẾ TNDN THEO QUÝ', ['Luỹ kế từ đầu năm tài chính', 'Đơn vị tính: đồng'], 8);
    const rows: XlsxCell[][] = [...h.rows, ['Quý', 'LN kế toán trước thuế (luỹ kế)', 'Chi phí không được trừ', 'Lỗ được chuyển', 'Thu nhập tính thuế', 'Thuế TNDN tạm tính', 'Đã nộp', 'Còn phải tạm nộp', 'Hạn nộp'].map((x) => ({ v: x, s: 'header' as const }))];
    for (const q of quarters) rows.push([`Q${q.quarter}/${q.year}`, ...[q.ytd.profitBeforeTax, q.ytd.nonDeductible, q.ytd.lossUsed, q.ytd.taxable, q.ytd.tax, q.paid, q.due].map((v) => ({ v, s: 'money' as const })), formatYmd(q.deadline)]);
    sheets.push({ name: 'TNDN tam nop', rows: [...rows, ...footer(meta)], widths: [10, 20, 18, 16, 18, 18, 16, 18, 12], merges: h.merges });
  }
  if (annual) {
    const r = annual.result;
    const h = head(meta, `QUYẾT TOÁN THUẾ TNDN NĂM ${annual.year} (Mẫu 03/TNDN) — số liệu để điền`, [`Kỳ: ${formatYmd(annual.from)} – ${formatYmd(annual.to)}`, `Hạn nộp: ${formatYmd(annual.deadline)}`, 'Đơn vị tính: đồng'], 3);
    const rows: XlsxCell[][] = [
      ...h.rows,
      [{ v: 'Chỉ tiêu', s: 'header' }, { v: 'Mã', s: 'header' }, { v: 'Số tiền', s: 'header' }],
      ['Tổng lợi nhuận kế toán trước thuế TNDN', 'A1', { v: r.profitBeforeTax, s: 'money' }],
      ['Điều chỉnh tăng: chi phí không được trừ', '', { v: r.nonDeductible, s: 'money' }],
      ['Thu nhập sau điều chỉnh', '', { v: r.adjustedIncome, s: 'money' }],
      ['Lỗ từ các năm trước được chuyển', '', { v: r.lossUsed, s: 'money' }],
      ['Thu nhập tính thuế', '', { v: r.taxable, s: 'moneyBold' }],
      [`Thuế suất`, '', `${Math.round(r.rate * 100)}%`],
      ['Thuế TNDN phải nộp trong kỳ', '', { v: r.tax, s: 'moneyBold' }],
      ['Đã tạm nộp trong năm', '', { v: annual.provisionalPaid, s: 'money' }],
      [`Tạm nộp tối thiểu (${'80%'} số quyết toán)`, '', { v: annual.minProvisional, s: 'money' }],
      ['Thiếu so với mức tạm nộp tối thiểu', '', { v: annual.shortfall, s: 'money' }],
      ['Còn phải nộp khi quyết toán', '', { v: annual.payable, s: 'moneyBold' }],
      ['Lỗ phát sinh năm nay (chuyển các năm sau)', '', { v: r.lossCreated, s: 'money' }],
      [],
      [{ v: 'Chi tiết chi phí không được trừ', s: 'bold' }],
      ['Ngày', 'TK', 'Diễn giải', 'Số tiền'].map((x) => ({ v: x, s: 'header' as const })),
      ...annual.nonDeductibleItems.map((i): XlsxCell[] => [formatYmd(i.date), i.account, i.memo, { v: i.amount, s: 'money' }]),
    ];
    sheets.push({ name: `03-TNDN ${annual.year}`, rows: [...rows, ...footer(meta)], widths: [60, 8, 40, 18], merges: h.merges });
  }
  return sheets;
}

export function registerSheet(reg: ShareholderRegister, book: Book, meta: ExportMeta, asOf: string): XlsxSheet {
  const cp = book.company.entity === 'cp';
  const h = head(meta, cp ? 'SỔ ĐĂNG KÝ CỔ ĐÔNG' : 'SỔ ĐĂNG KÝ THÀNH VIÊN', [`Tại ngày ${formatYmd(asOf)}`, cp ? `Mệnh giá cổ phần: ${book.company.parValue.toLocaleString('vi-VN')} đồng` : 'Đơn vị tính: đồng'], 11);
  const headers = cp
    ? ['STT', 'Tên cổ đông', 'CCCD / MST', 'Địa chỉ', 'Cổ phần cam kết', 'Vốn cam kết', 'Đã góp', 'Cổ phần đã góp', 'Còn phải góp', '% theo vốn thực góp', '% theo cam kết', 'Hạn góp']
    : ['STT', 'Tên thành viên', 'CCCD / MST', 'Địa chỉ', '', 'Phần vốn cam kết', 'Đã góp', '', 'Còn phải góp', '% theo vốn thực góp', '% theo cam kết', 'Hạn góp'];
  const rows: XlsxCell[][] = [...h.rows, headers.map((v) => ({ v, s: 'header' as const }))];
  reg.rows.forEach((r, i) =>
    rows.push([i + 1, r.name, r.idNumber, r.address, cp ? r.committedShares : '', { v: r.committed, s: 'money' }, { v: r.paid, s: 'money' }, cp ? r.paidShares : '', { v: r.remaining, s: 'money' }, +(r.pctPaid * 100).toFixed(2), +(r.pctCommitted * 100).toFixed(2), formatYmd(r.deadline)]),
  );
  rows.push(['', { v: 'Tổng cộng', s: 'bold' }, '', '', '', { v: reg.totalCommitted, s: 'moneyBold' }, { v: reg.totalPaid, s: 'moneyBold' }, '', { v: reg.totalCommitted - reg.totalPaid, s: 'moneyBold' }, 100, 100, '']);
  return { name: cp ? 'So co dong' : 'So thanh vien', rows: [...rows, ...footer(meta)], widths: [5, 28, 16, 30, 12, 16, 16, 12, 16, 12, 12, 12], merges: h.merges };
}

export function depreciationSheet(book: Book, meta: ExportMeta, from: string, to: string): XlsxSheet {
  const h = head(meta, 'BẢNG TÍNH VÀ PHÂN BỔ KHẤU HAO TSCĐ', [`Từ ${formatYmd(from)} đến ${formatYmd(to)}`, 'Đơn vị tính: đồng'], 7);
  const rows: XlsxCell[][] = [...h.rows, ['Tài sản', 'Tháng', 'Nguyên giá', 'Khấu hao tháng', 'Luỹ kế', 'Giá trị còn lại', 'Không được trừ (TNDN)'].map((v) => ({ v, s: 'header' as const }))];
  for (const a of book.assets) {
    for (const r of depreciationSchedule(a, book.company.startDate || '19000101')) {
      if (r.date < from || r.date > to) continue;
      rows.push([a.name, `${r.date.slice(4, 6)}/${r.date.slice(0, 4)}`, { v: a.cost, s: 'money' }, { v: r.amount, s: 'money' }, { v: r.accumulated, s: 'money' }, { v: r.remaining, s: 'money' }, { v: r.nd, s: 'money' }]);
    }
  }
  return { name: 'Bang khau hao', rows: [...rows, ...footer(meta)], widths: [36, 10, 16, 16, 16, 16, 16], merges: h.merges, freezeRows: h.rows.length + 1 };
}

export function inventorySheet(months: ItemMonth[], meta: ExportMeta): XlsxSheet {
  const h = head(meta, 'BẢNG NHẬP – XUẤT – TỒN', ['Giá xuất kho: bình quân gia quyền cuối tháng'], 12);
  const rows: XlsxCell[][] = [...h.rows, ['Tháng', 'Mặt hàng', 'ĐVT', 'Tồn đầu SL', 'Tồn đầu GT', 'Nhập SL', 'Nhập GT', 'Xuất SL', 'Xuất GT', 'Tồn cuối SL', 'Tồn cuối GT', 'Đơn giá BQ'].map((v) => ({ v, s: 'header' as const }))];
  for (const m of months) rows.push([`${m.month.slice(4, 6)}/${m.month.slice(0, 4)}`, m.name, m.unit, m.openQty, { v: m.openValue, s: 'money' }, m.inQty, { v: m.inValue, s: 'money' }, m.outQty, { v: m.outValue, s: 'money' }, m.closeQty, { v: m.closeValue, s: 'money' }, { v: m.avgPrice, s: 'money' }]);
  return { name: 'Nhap xuat ton', rows: [...rows, ...footer(meta)], widths: [9, 32, 8, 10, 16, 10, 16, 10, 16, 10, 16, 14], merges: h.merges, freezeRows: h.rows.length + 1 };
}

export function journalSheet(entries: JournalEntry[], meta: ExportMeta, regime: Book['company']['regime']): XlsxSheet {
  const h = head(meta, 'SỔ NHẬT KÝ CHUNG', [], 8);
  const rows: XlsxCell[][] = [...h.rows, ['Ngày', 'Số CT', 'Diễn giải', 'TK', 'Tên TK', 'Đối tượng', 'Nợ', 'Có'].map((v) => ({ v, s: 'header' as const }))];
  for (const e of entries) for (const l of e.lines) rows.push([formatYmd(e.date), e.docNo, e.memo, l.account, accountName(l.account, regime), l.party ?? '', { v: l.debit || null, s: 'money' }, { v: l.credit || null, s: 'money' }]);
  return { name: 'Nhat ky chung', rows, widths: [11, 16, 48, 8, 30, 18, 16, 16], merges: h.merges, freezeRows: h.rows.length + 1 };
}

/** Giá trị phẳng của một báo cáo để ghi ra tab BC_<kỳ> trong Google Sheets (chỉ giá trị, không công thức). */
export function reportValues(r: ReportResult): (string | number)[][] {
  return [
    [r.title, r.id],
    ['Chỉ tiêu', 'Mã số', ...r.columns.map((c) => c.label)],
    ...r.rows.filter((x) => !x.hidden).map((x) => [x.label, x.code, ...x.values]),
  ];
}
