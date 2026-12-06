/* Nhật ký giao dịch: một bảng phẳng mọi giao dịch của sổ (hoá đơn vào / ra, thanh toán, thu chi khác, góp vốn),
   mỗi giao dịch một dòng kèm link chứng từ. Sinh lại từ sổ (không nhập tay) → ghi vào tab Nhat_ky_giao_dich. */
import { OTHER_TYPES, TAB, invoiceLabel } from './posting.ts';
import type { Book } from './types.ts';

export interface TxLogRow {
  id: string;
  date: string;
  /** Loại giao dịch (chữ hiển thị) */
  type: string;
  /** Thu / Chi tiền thật, '' nếu không có tiền chạy (hoá đơn ghi công nợ, bút toán dồn tích) */
  flow: 'Thu' | 'Chi' | '';
  docNo: string;
  party: string;
  memo: string;
  net?: number;
  vat?: number;
  amount: number;
  /** TK tiền (1111 / 1121) hoặc công nợ (131 / 331) */
  account: string;
  status: string;
  docUrl?: string;
  sourceTab: string;
  sourceId: string;
}

const THU_TYPES = new Set(['thu_khac', 'lai_tien_gui', 'vay']);

export function transactionLog(book: Book): TxLogRow[] {
  const out: TxLogRow[] = [];
  const invById = new Map(book.invoices.map((i) => [i.id, i]));
  for (const i of book.invoices) {
    const isIn = i.direction === 'in';
    out.push({
      id: i.id,
      date: i.date,
      type: isIn ? 'Hoá đơn đầu vào' : 'Hoá đơn đầu ra',
      flow: '',
      docNo: invoiceLabel(i),
      party: i.partyName || i.partyTaxCode,
      memo: i.note || '',
      net: i.net,
      vat: i.vat,
      amount: i.total,
      account: isIn ? '331' : '131',
      status: i.status === 'pending' ? 'Chờ xử lý' : 'Đã ghi sổ',
      docUrl: i.pdfUrl || i.xmlUrl,
      sourceTab: isIn ? TAB.purchases : TAB.sales,
      sourceId: i.id,
    });
  }
  for (const p of book.payments) {
    const i = invById.get(p.invoiceId);
    const isIn = !i || i.direction === 'in';
    out.push({
      id: p.id,
      date: p.date,
      type: isIn ? 'Trả tiền hoá đơn' : 'Thu tiền hoá đơn',
      flow: isIn ? 'Chi' : 'Thu',
      docNo: i ? invoiceLabel(i) : '',
      party: i ? i.partyName || i.partyTaxCode : '',
      memo: p.note || (i && i.note) || '',
      amount: p.amount,
      account: p.cashAccount,
      status: 'Đã ghi sổ',
      docUrl: i ? i.pdfUrl || i.xmlUrl : undefined,
      sourceTab: TAB.payments,
      sourceId: p.id,
    });
  }
  for (const o of book.others) {
    const info = OTHER_TYPES[o.type];
    out.push({
      id: o.id,
      date: o.date,
      type: info?.label || o.type,
      flow: !info?.cash || o.type === 'chuyen_tien' ? '' : THU_TYPES.has(o.type) ? 'Thu' : 'Chi',
      docNo: '',
      party: o.party || '',
      memo: o.memo,
      amount: o.amount,
      account: o.type === 'chuyen_tien' ? `${o.cashAccount} → ${o.toCashAccount || ''}` : info?.cash ? o.cashAccount : o.debitAccount || o.account || '',
      status: 'Đã ghi sổ',
      docUrl: o.docUrl,
      sourceTab: TAB.others,
      sourceId: o.id,
    });
  }
  const holder = new Map(book.shareholders.map((s) => [s.id, s.name]));
  for (const c of book.contributions) {
    const transfer = c.method === 'transfer';
    out.push({
      id: c.id,
      date: c.date,
      type: transfer ? 'Chuyển nhượng vốn' : c.method === 'asset' ? 'Góp vốn bằng tài sản' : 'Góp vốn',
      flow: transfer || c.method === 'asset' ? '' : 'Thu',
      docNo: '',
      party: holder.get(c.shareholderId) || '',
      memo: c.note || '',
      amount: c.amount,
      account: transfer || c.method === 'asset' ? '4111' : c.cashAccount,
      status: 'Đã ghi sổ',
      docUrl: c.docUrl,
      sourceTab: TAB.contributions,
      sourceId: c.id,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.sourceTab.localeCompare(b.sourceTab) || a.id.localeCompare(b.id));
}
