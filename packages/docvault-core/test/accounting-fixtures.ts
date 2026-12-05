// Bộ dữ liệu giả cho kiểm thử kế toán (task3.md K1). Kết quả kỳ vọng tính tay ghi trong accounting.test.ts.
// ⚠ Số kỳ vọng do người viết code tính tay — vẫn cần một kế toán lập tay độc lập và đối chiếu (task3.md mục 9).
import {
  type Book,
  type Contribution,
  type FixedAsset,
  type Invoice,
  type InvoiceLine,
  type OtherTx,
  type Payment,
  type Prepaid,
  type VatRate,
  defaultCompany,
  emptyBook,
} from '../src/index.ts';

let seq = 0;
const id = (p: string) => `${p}${String(++seq).padStart(4, '0')}`;

export function inv(
  direction: 'in' | 'out',
  date: string,
  party: [string, string],
  net: number,
  rate: VatRate,
  category: Invoice['category'],
  extra: Partial<Invoice> = {},
): Invoice {
  const vat = /^\d+$/.test(rate) ? Math.round((net * Number(rate)) / 100) : 0;
  return {
    id: id(direction === 'in' ? 'hdv_' : 'hdr_'),
    direction,
    series: direction === 'in' ? '1C26TAA' : '1C26TBB',
    number: String(seq),
    date,
    partyTaxCode: party[0],
    partyName: party[1],
    net,
    vat,
    total: net + vat,
    rate,
    category,
    deductible: true,
    status: 'ok',
    lines: [],
    ...extra,
  };
}

export const line = (name: string, unit: string, qty: number, price: number, rate: VatRate): InvoiceLine => {
  const net = qty * price;
  return { name, unit, qty, price, net, rate, vat: /^\d+$/.test(rate) ? Math.round((net * Number(rate)) / 100) : 0 };
};

export function goodsInv(direction: 'in' | 'out', date: string, party: [string, string], lines: InvoiceLine[], extra: Partial<Invoice> = {}): Invoice {
  const net = lines.reduce((s, l) => s + l.net, 0);
  const vat = lines.reduce((s, l) => s + l.vat, 0);
  const rates = [...new Set(lines.map((l) => l.rate))];
  return { ...inv(direction, date, party, net, rates.length === 1 ? rates[0] : '10', 'goods', extra), vat, total: net + vat, rate: rates.length === 1 ? rates[0] : 'multi', lines };
}

export const pay = (i: Invoice, date: string, amount = i.total, cashAccount = '1121'): Payment => ({ id: id('tt_'), date, invoiceId: i.id, amount, cashAccount });

export const other = (date: string, type: OtherTx['type'], amount: number, extra: Partial<OtherTx> = {}): OtherTx => ({
  id: id('tc_'),
  date,
  type,
  amount,
  memo: '',
  cashAccount: '1121',
  ...extra,
});

export const contrib = (date: string, shareholderId: string, amount: number, extra: Partial<Contribution> = {}): Contribution => ({
  id: id('gv_'),
  date,
  shareholderId,
  amount,
  shares: 0,
  method: 'bank',
  cashAccount: '1121',
  ...extra,
});

// ---------------------------------------------------------------------------------------------------------------
// A. Công ty TNHH dịch vụ, mới thành lập 05/01/2026, TT 133, năm 2026
// ---------------------------------------------------------------------------------------------------------------
export function datasetA(regime: 'tt133' | 'tt132' = 'tt133'): Book {
  const b = emptyBook(
    defaultCompany({
      name: 'Công ty TNHH Dịch vụ Mẫu A',
      taxCode: '0100000001',
      address: 'Hà Nội',
      charterCapital: 1_000_000_000,
      foundedDate: '20260105',
      regime,
      entity: 'tnhh',
      service: true,
      trade: false,
      status: 'new',
      startDate: '20260101',
    }),
  );
  b.shareholders = [
    { id: 'm1', name: 'Nguyễn Văn Một', type: 'individual', idNumber: '001000000001', address: 'Hà Nội', committedShares: 0, committedAmount: 600_000_000, deadline: '', paidOpening: 0 },
    { id: 'm2', name: 'Trần Thị Hai', type: 'individual', idNumber: '001000000002', address: 'Hà Nội', committedShares: 0, committedAmount: 400_000_000, deadline: '', paidOpening: 0 },
  ];
  b.contributions = [contrib('20260110', 'm1', 600_000_000), contrib('20260215', 'm2', 300_000_000)];

  const X: [string, string] = ['0300000001', 'Cty Máy tính X'];
  const R: [string, string] = ['0300000009', 'Cty Cho thuê VP'];
  const K1: [string, string] = ['0400000001', 'Khách hàng 1'];
  const K2: [string, string] = ['0400000002', 'Khách hàng 2'];
  const K3: [string, string] = ['0400000003', 'Khách hàng 3'];

  const laptop = inv('in', '20260115', X, 60_000_000, '10', 'asset', { note: 'Máy tính, máy chủ' });
  const soft = inv('in', '20260105', ['0300000008', 'Cty Phần mềm'], 24_000_000, '10', 'prepaid', { note: 'Thuê bao phần mềm 12 tháng' });
  const rents = ['20260105', '20260405', '20260705', '20261005'].map((d) => inv('in', d, R, 30_000_000, '10', 'expense', { expenseType: 'thue_tai_san' }));
  const e1 = inv('in', '20260320', ['0300000002', 'Nhà hàng Y'], 4_000_000, '8', 'expense', { expenseType: 'an_uong' });
  const e2 = inv('in', '20260610', ['0300000003', 'VPP Z'], 6_000_000, '10', 'expense', { expenseType: 'van_phong', deductible: false });
  const e3 = inv('in', '20260905', ['0300000004', 'Petrolimex'], 2_000_000, '10', 'expense', { expenseType: 'xang' });
  const e4 = inv('in', '20261220', ['0300000005', 'Cty Quảng cáo'], 20_000_000, '10', 'expense', { expenseType: 'quang_cao' });
  const e5 = inv('in', '20260715', ['0300000002', 'Nhà hàng Y'], 3_000_000, '8', 'expense', { expenseType: 'an_uong', citNonDeductible: true });

  const s1 = inv('out', '20260228', K1, 100_000_000, '10', 'service');
  const s2 = inv('out', '20260331', K2, 150_000_000, '10', 'service');
  const s3 = inv('out', '20260531', K1, 120_000_000, '10', 'service');
  const s4 = inv('out', '20260630', K3, 80_000_000, '8', 'service');
  const s5 = inv('out', '20260831', K2, 200_000_000, '10', 'service');
  const s6 = inv('out', '20260930', K1, 90_000_000, '10', 'service');
  const s7 = inv('out', '20261130', K3, 50_000_000, 'KCT', 'service');
  const s8 = inv('out', '20261215', K2, 160_000_000, '10', 'service');

  b.invoices = [laptop, soft, ...rents, e1, e2, e3, e4, e5, s1, s2, s3, s4, s5, s6, s7, s8];
  b.payments = [
    pay(laptop, '20260120'),
    pay(soft, '20260105'),
    ...rents.map((r) => pay(r, r.date)),
    pay(e1, '20260320', undefined, '1111'),
    pay(e2, '20260610', undefined, '1111'),
    pay(e3, '20260905', undefined, '1111'),
    pay(e5, '20260715', undefined, '1111'),
    pay(s1, '20260310'),
    pay(s2, '20260415'),
    pay(s3, '20260620'),
    pay(s4, '20260710'),
    pay(s5, '20260915', 110_000_000),
    pay(s6, '20261020'),
    pay(s8, '20261228'),
  ];
  const asset: FixedAsset = {
    id: 'ts_laptop',
    name: 'Máy tính, máy chủ',
    group: 'thiet_bi_van_phong',
    intangible: false,
    cost: 60_000_000,
    inServiceDate: '20260115',
    months: 36,
    accumulatedOpening: 0,
    expenseAccount: '6422',
    acquisition: 'invoice',
    sourceInvoiceId: laptop.id,
    status: 'active',
  };
  b.assets = [asset];
  const pp: Prepaid = { id: 'tt_soft', name: 'Thuê bao phần mềm', amount: 24_000_000, startDate: '20260101', months: 12, expenseAccount: '6422', sourceInvoiceId: soft.id, allocatedOpening: 0 };
  b.prepaids = [pp];
  b.others = [
    other('20260112', 'chuyen_tien', 50_000_000, { cashAccount: '1121', toCashAccount: '1111', memo: 'Rút tiền về quỹ' }),
    ...['20260331', '20260630', '20260930', '20261231'].flatMap((d) => [other(d, 'tinh_luong', 60_000_000), other(d, 'trich_bh', 12_000_000)]),
    ...['20260410', '20260710', '20261010'].flatMap((d) => [other(d, 'tra_luong', 60_000_000), other(d, 'nop_bh', 12_000_000)]),
    other('20260630', 'phi_ngan_hang', 330_000),
    other('20261231', 'phi_ngan_hang', 440_000),
    other('20260630', 'lai_tien_gui', 1_200_000),
    other('20261231', 'lai_tien_gui', 1_500_000),
    other('20261105', 'chi_khac', 500_000, { cashAccount: '1111', memo: 'Phạt chậm nộp tờ khai' }),
    other('20260428', 'nop_thue', 13_280_000, { account: '33311', memo: 'Nộp thuế GTGT Q1' }),
    other('20260728', 'nop_thue', 15_400_000, { account: '33311', memo: 'Nộp thuế GTGT Q2' }),
    other('20261028', 'nop_thue', 25_560_000, { account: '33311', memo: 'Nộp thuế GTGT Q3' }),
    other('20261030', 'nop_thue', 5_000_000, { account: '3334', memo: 'Tạm nộp TNDN' }),
  ];
  return b;
}

// ---------------------------------------------------------------------------------------------------------------
// B. Công ty cổ phần thương mại, đang hoạt động, bắt đầu ghi sổ 01/01/2026, TT 133
// ---------------------------------------------------------------------------------------------------------------
export function datasetB(regime: 'tt133' | 'tt132' = 'tt133'): Book {
  const b = emptyBook(
    defaultCompany({
      name: 'Công ty Cổ phần Thương mại Mẫu B',
      taxCode: '0200000002',
      address: 'TP. Hồ Chí Minh',
      charterCapital: 600_000_000,
      foundedDate: '20200301',
      regime,
      entity: 'cp',
      service: false,
      trade: true,
      status: 'existing',
      startDate: '20260101',
      parValue: 10_000,
    }),
  );
  b.opening = [
    { account: '1121', debit: 500_000_000, credit: 0 },
    { account: '1111', debit: 20_000_000, credit: 0 },
    { account: '131', debit: 50_000_000, credit: 0, party: '0500000001' },
    { account: '156', debit: 30_000_000, credit: 0 },
    { account: '2111', debit: 200_000_000, credit: 0 },
    { account: '2141', debit: 0, credit: 80_000_000 },
    { account: '331', debit: 0, credit: 40_000_000, party: '0600000001' },
    { account: '3334', debit: 0, credit: 5_000_000 },
    { account: '4111', debit: 0, credit: 600_000_000, party: 'SH1+SH2' },
    { account: '4212', debit: 0, credit: 75_000_000 },
  ];
  b.shareholders = [
    { id: 'sh1', name: 'Công ty ABC', type: 'organization', idNumber: '0109999999', address: 'Hà Nội', committedShares: 40_000, committedAmount: 0, deadline: '', paidOpening: 400_000_000 },
    { id: 'sh2', name: 'Lê Văn Ba', type: 'individual', idNumber: '079000000003', address: 'TP.HCM', committedShares: 20_000, committedAmount: 0, deadline: '', paidOpening: 200_000_000 },
    { id: 'sh3', name: 'Phạm Thị Bốn', type: 'individual', idNumber: '079000000004', address: 'TP.HCM', committedShares: 0, committedAmount: 0, deadline: '', paidOpening: 0 },
  ];
  b.contributions = [{ id: 'cn_1', date: '20260501', shareholderId: 'sh2', toShareholderId: 'sh3', amount: 50_000_000, shares: 5_000, method: 'transfer', cashAccount: '' }];
  b.items = [{ id: 'giay', name: 'Giấy A4 Double A', unit: 'ram', aliases: ['Giay A4 DA'] }];
  b.stockMoves = [{ id: 'tk_dau', date: '20251231', itemId: 'giay', dir: 'in', qty: 300, value: 30_000_000, kind: 'opening' }];

  const B: [string, string] = ['0600000001', 'NCC B'];
  const C: [string, string] = ['0600000002', 'NCC C'];
  const KA: [string, string] = ['0500000001', 'Khách A'];
  const KD: [string, string] = ['0500000002', 'Khách D'];
  const p1 = goodsInv('in', '20260110', B, [line('Giấy A4 Double A', 'ram', 500, 95_000, '10')]);
  const p2 = goodsInv('in', '20260212', C, [line('Bút bi TL', 'cái', 2_000, 5_000, '8')]);
  const p3 = goodsInv('in', '20260405', B, [line('Giay A4 DA', 'ram', 400, 98_000, '10')]);
  const s1 = goodsInv('out', '20260120', KA, [line('Giấy A4 Double A', 'ram', 600, 130_000, '10')]);
  const s2 = goodsInv('out', '20260225', KD, [line('Bút bi TL', 'cái', 1_500, 8_000, '8')]);
  const s3 = goodsInv('out', '20260420', KA, [line('Giấy A4 Double A', 'ram', 500, 135_000, '10')]);
  b.invoices = [p1, p2, p3, s1, s2, s3];
  b.payments = [pay(p1, '20260210'), pay(p2, '20260212'), pay(p3, '20260505'), pay(s1, '20260220'), pay(s2, '20260225')];
  b.assets = [
    {
      id: 'ts_photo',
      name: 'Máy photocopy',
      group: 'may_moc',
      intangible: false,
      cost: 200_000_000,
      inServiceDate: '20240101',
      months: 60,
      accumulatedOpening: 80_000_000,
      expenseAccount: '6422',
      acquisition: 'opening',
      status: 'active',
    },
  ];
  b.others = [
    other('20260115', 'tu_nhap', 50_000_000, { debitAccount: '1121', creditAccount: '131', party: '0500000001', memo: 'Thu nợ cũ khách A' }),
    other('20260120', 'le_phi', 3_000_000, { memo: 'Lệ phí môn bài 2026' }),
    other('20260125', 'nop_thue', 3_000_000, { account: '3339', memo: 'Nộp lệ phí môn bài' }),
    other('20260301', 'vay', 100_000_000, { party: 'VCB', memo: 'Vay ngắn hạn VCB' }),
    other('20260330', 'nop_thue', 5_000_000, { account: '3334', memo: 'Nộp thuế TNDN 2025' }),
    other('20260331', 'tinh_luong', 30_000_000),
    other('20260410', 'tra_luong', 30_000_000),
    other('20260630', 'tinh_luong', 30_000_000),
    other('20260630', 'tra_lai_vay', 2_500_000),
    other('20260630', 'tra_no_vay', 50_000_000, { party: 'VCB' }),
  ];
  return b;
}
