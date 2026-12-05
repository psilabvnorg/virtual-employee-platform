// Đọc file XML hoá đơn điện tử theo TT 78/2021 (cấu trúc HDon/DLHDon/TTChung/NDHDon…), chịu được khác biệt nhỏ giữa
// các nhà cung cấp: có / không bọc <TDiep>, tiền tố namespace, CDATA, thuế suất "10%", "KCT", "KKKNT", "KHAC:5.26%",
// thiếu thẻ tổng theo thuế suất… Không dùng DOMParser để chạy được cả trên máy chủ / kiểm thử.
// Kết quả luôn cần người dùng xem lại trước khi lưu (task3.md mục 8).
import type { InvoiceLine, VatRate } from './types.ts';

interface XNode {
  name: string;
  children: XNode[];
  text: string;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ENT[e] ?? m;
  });

/** Bộ phân tích XML tối giản: chỉ lấy cây thẻ và nội dung chữ (bỏ thuộc tính, chú thích, khai báo). */
export function parseXml(src: string): XNode {
  const root: XNode = { name: '#root', children: [], text: '' };
  const stack: XNode[] = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[^>]*?)?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) {
      const name = local(m[2]);
      // đóng tới thẻ cùng tên gần nhất (chịu được thẻ không đóng)
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].name === name) {
          stack.length = i;
          break;
        }
      }
    } else if (m[3]) {
      const node: XNode = { name: local(m[3]), children: [], text: '' };
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined) top.text += decode(m[6]);
  }
  return root;
}

const local = (n: string) => n.slice(n.indexOf(':') + 1);

function find(n: XNode | undefined, ...path: string[]): XNode | undefined {
  let cur = n;
  for (const p of path) {
    if (!cur) return undefined;
    cur = cur.children.find((c) => c.name === p);
  }
  return cur;
}

/** Tìm thẻ đầu tiên theo tên ở mọi cấp. */
function deep(n: XNode | undefined, name: string): XNode | undefined {
  if (!n) return undefined;
  for (const c of n.children) {
    if (c.name === name) return c;
    const hit = deep(c, name);
    if (hit) return hit;
  }
  return undefined;
}

const txt = (n: XNode | undefined) => (n?.text ?? '').trim();

/** "1.234.567,5" / "1234567.5" / "1,234,567" → số. */
export function parseNumber(s: string): number {
  const t = s.trim().replace(/\s/g, '');
  if (!t) return 0;
  let norm = t;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) norm = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) norm = t.replace(/,/g, '');
  else if (/^-?\d+,\d+$/.test(t)) norm = t.replace(',', '.');
  const n = Number(norm);
  return Number.isFinite(n) ? n : 0;
}

/** Thuế suất trong XML → VatRate. "KHAC:x%" (thuế suất khác) quy về số gần nhất trong danh sách. */
export function parseVatRate(s: string): VatRate | null {
  const t = s.trim().toUpperCase().replace(/\s/g, '');
  if (!t) return null;
  if (t === 'KCT' || t.includes('KHONGCHIU')) return 'KCT';
  if (t === 'KKKNT') return 'KKKNT';
  const m = /([\d.,]+)%?$/.exec(t.replace(/^KHAC:/, ''));
  if (!m) return null;
  const v = parseNumber(m[1]);
  const pct = v > 0 && v < 1 ? v * 100 : v;
  for (const r of ['0', '5', '8', '10'] as const) if (Math.abs(pct - Number(r)) < 0.01) return r;
  return null;
}

export interface ParsedInvoice {
  /** Ký hiệu mẫu số + ký hiệu, ví dụ "1C26TAA" */
  series: string;
  number: string;
  /** yyyymmdd */
  date: string;
  sellerTaxCode: string;
  sellerName: string;
  sellerAddress: string;
  buyerTaxCode: string;
  buyerName: string;
  buyerAddress: string;
  currency: string;
  exchangeRate: number;
  net: number;
  vat: number;
  total: number;
  rate: VatRate | 'multi';
  lines: InvoiceLine[];
  /** Mã của cơ quan thuế (hoá đơn có mã) */
  taxAuthorityCode: string;
  warnings: string[];
}

export class EInvoiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EInvoiceError';
  }
}

function ymdFrom(s: string): string {
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}${m[2]}${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t);
  if (m) return `${m[3]}${m[2]}${m[1]}`;
  return /^\d{8}$/.test(t) ? t : '';
}

/** Đọc một file XML hoá đơn. Số tiền quy đổi sang VND theo tỉ giá trên hoá đơn, làm tròn tới đồng. */
export function parseEInvoiceXml(xml: string): ParsedInvoice {
  const doc = parseXml(xml);
  const hdon = deep(doc, 'HDon') ?? doc;
  const dl = deep(hdon, 'DLHDon');
  if (!dl) throw new EInvoiceError('File không phải XML hoá đơn điện tử (thiếu thẻ DLHDon).');
  const tt = find(dl, 'TTChung');
  const nd = find(dl, 'NDHDon');
  if (!tt || !nd) throw new EInvoiceError('XML hoá đơn thiếu phần thông tin chung (TTChung) hoặc nội dung (NDHDon).');
  const warnings: string[] = [];
  const rateFx = parseNumber(txt(find(tt, 'TGia'))) || 1;
  const vnd = (n: number) => Math.round(n * rateFx);
  const currency = txt(find(tt, 'DVTTe')) || 'VND';
  if (currency !== 'VND') warnings.push(`Hoá đơn bằng ${currency}, đã quy đổi theo tỉ giá ${rateFx} ghi trên hoá đơn.`);

  const nban = find(nd, 'NBan');
  const nmua = find(nd, 'NMua');
  const lines: InvoiceLine[] = [];
  for (const h of find(nd, 'DSHHDVu')?.children.filter((c) => c.name === 'HHDVu') ?? []) {
    const kind = txt(find(h, 'TChat')) || '1';
    if (kind === '4') continue; // dòng ghi chú
    const qty = parseNumber(txt(find(h, 'SLuong')));
    const price = parseNumber(txt(find(h, 'DGia')));
    let net = parseNumber(txt(find(h, 'ThTien')));
    if (!net && qty && price) net = qty * price;
    if (kind === '3' && net > 0) net = -net; // chiết khấu thương mại
    const rate = parseVatRate(txt(find(h, 'TSuat'))) ?? null;
    const lineVat = find(h, 'TThue') ? parseNumber(txt(find(h, 'TThue'))) : null;
    lines.push({
      name: txt(find(h, 'THHDVu')),
      unit: txt(find(h, 'DVTinh')),
      qty,
      price: vnd(price),
      net: vnd(net),
      rate: rate ?? 'KCT',
      vat: lineVat !== null ? vnd(kind === '3' && lineVat > 0 ? -lineVat : lineVat) : 0,
    });
    if (!rate && kind !== '2') warnings.push(`Dòng "${txt(find(h, 'THHDVu'))}": không đọc được thuế suất "${txt(find(h, 'TSuat'))}".`);
  }

  const ttoan = find(nd, 'TToan');
  const byRate = find(ttoan, 'THTTLTSuat')?.children.filter((c) => c.name === 'LTSuat') ?? [];
  // Thuế của từng dòng: nếu XML không ghi, chia theo bảng tổng hợp thuế suất (dòng cuối của mỗi nhóm nhận phần lẻ)
  for (const g of byRate) {
    const rate = parseVatRate(txt(find(g, 'TSuat')));
    const total = vnd(parseNumber(txt(find(g, 'TThue'))));
    const members = lines.filter((l) => l.rate === rate);
    if (!rate || !members.length || members.some((l) => l.vat)) continue;
    const base = members.reduce((s, l) => s + l.net, 0);
    let left = total;
    members.forEach((l, i) => {
      l.vat = i === members.length - 1 ? left : base ? Math.round((total * l.net) / base) : 0;
      left -= l.vat;
    });
  }
  // Không có bảng tổng hợp: tính thuế theo thuế suất từng dòng
  if (!byRate.length) for (const l of lines) if (!l.vat && /^\d+$/.test(l.rate)) l.vat = Math.round((l.net * Number(l.rate)) / 100);

  const sumNet = lines.reduce((s, l) => s + l.net, 0);
  const sumVat = lines.reduce((s, l) => s + l.vat, 0);
  const tNet = find(ttoan, 'TgTCThue');
  const tVat = find(ttoan, 'TgTThue');
  const tTotal = find(ttoan, 'TgTTTBSo');
  const net = tNet ? vnd(parseNumber(txt(tNet))) : sumNet;
  const vat = tVat ? vnd(parseNumber(txt(tVat))) : sumVat;
  let total = tTotal ? vnd(parseNumber(txt(tTotal))) : net + vat;
  if (net + vat !== total) {
    // phí khác / làm tròn quy đổi ngoại tệ: giữ net + vat, báo để người dùng xem lại
    warnings.push(`Tổng thanh toán trên hoá đơn (${total}) khác tiền hàng + thuế (${net + vat}); đã dùng tiền hàng + thuế.`);
    total = net + vat;
  }
  if (lines.length && sumNet !== net) warnings.push(`Tổng thành tiền các dòng (${sumNet}) khác tổng tiền hàng (${net}).`);
  const rates = [...new Set(lines.filter((l) => l.net).map((l) => l.rate))];
  const rate: VatRate | 'multi' = rates.length > 1 ? 'multi' : rates[0] ?? parseVatRate(txt(find(byRate[0], 'TSuat'))) ?? 'KCT';

  const series = `${txt(find(tt, 'KHMSHDon'))}${txt(find(tt, 'KHHDon'))}`;
  const number = txt(find(tt, 'SHDon'));
  const date = ymdFrom(txt(find(tt, 'NLap')));
  if (!number) throw new EInvoiceError('XML hoá đơn thiếu số hoá đơn (SHDon).');
  if (!date) throw new EInvoiceError('XML hoá đơn thiếu ngày lập (NLap).');
  return {
    series,
    number,
    date,
    sellerTaxCode: txt(find(nban, 'MST')),
    sellerName: txt(find(nban, 'Ten')),
    sellerAddress: txt(find(nban, 'DChi')),
    buyerTaxCode: txt(find(nmua, 'MST')),
    buyerName: txt(find(nmua, 'Ten')) || txt(find(nmua, 'HVTNMHang')),
    buyerAddress: txt(find(nmua, 'DChi')),
    currency,
    exchangeRate: rateFx,
    net,
    vat,
    total,
    rate,
    lines,
    taxAuthorityCode: txt(deep(hdon, 'MCCQT')),
    warnings,
  };
}

// ---------- bảng kê tải từ hoadondientu.gdt.gov.vn (dán từ Excel) ----------
export interface ListingRow {
  series: string;
  number: string;
  date: string;
  partyTaxCode: string;
  partyName: string;
  net: number;
  vat: number;
  total: number;
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Đọc bảng kê hoá đơn dán từ Excel (cột cách nhau bằng Tab). Tìm dòng tiêu đề có "Số hoá đơn", nhận cột theo tên.
 * direction = 'in': đối tác là người bán; 'out': người mua.
 */
export function parseInvoiceListing(text: string, direction: 'in' | 'out'): { rows: ListingRow[]; warnings: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.split('\t'));
  const hi = lines.findIndex((cells) => cells.some((c) => /^so hoa don$/.test(norm(c))));
  if (hi < 0) return { rows: [], warnings: ['Không thấy dòng tiêu đề có cột "Số hoá đơn".'] };
  const head = lines[hi].map(norm);
  // Khớp chính xác trước (theo thứ tự tên ưu tiên), rồi mới khớp tiền tố — "ky hieu" không được bắt nhầm "ky hieu mau so".
  const col = (...names: string[]) => {
    for (const n of names) {
      const i = head.indexOf(n);
      if (i >= 0) return i;
    }
    for (const n of names) {
      const i = head.findIndex((h) => h.startsWith(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const party = direction === 'in' ? 'nguoi ban' : 'nguoi mua';
  const idx = {
    form: col('ky hieu mau so', 'mau so'),
    series: col('ky hieu hoa don', 'ky hieu'),
    number: col('so hoa don'),
    date: col('ngay lap', 'ngay hoa don', 'ngay'),
    taxCode: col(`mst ${party}`, `ma so thue ${party}`, 'mst'),
    name: col(`ten ${party}`, 'ten'),
    net: col('tong tien chua thue', 'tien chua thue'),
    vat: col('tong tien thue', 'tien thue'),
    total: col('tong tien thanh toan', 'tong tien'),
  };
  const rows: ListingRow[] = [];
  const warnings: string[] = [];
  for (const cells of lines.slice(hi + 1)) {
    const get = (i: number) => (i >= 0 ? (cells[i] ?? '').trim() : '');
    const number = get(idx.number);
    if (!number || !/\d/.test(number)) continue;
    const d = get(idx.date);
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(d) ?? null;
    const date = m ? `${m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}` : ymdFrom(d);
    const net = Math.round(parseNumber(get(idx.net)));
    const vat = Math.round(parseNumber(get(idx.vat)));
    let total = Math.round(parseNumber(get(idx.total)));
    if (!total) total = net + vat;
    if (net + vat !== total) warnings.push(`HĐ ${number}: tiền hàng + thuế ≠ tổng thanh toán.`);
    const series = `${get(idx.form)}${get(idx.series)}`;
    rows.push({ series, number, date, partyTaxCode: get(idx.taxCode), partyName: get(idx.name), net, vat, total: net + vat });
  }
  return { rows, warnings };
}
