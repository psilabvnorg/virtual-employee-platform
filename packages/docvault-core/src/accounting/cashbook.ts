/* Sổ thu chi (chế độ đơn giản) — dùng chung cho web và app điện thoại.
   Một file Google Sheets mặc định ở thư mục gốc (PSI_DOCS/So_thu_chi), cũng chính là sổ kế toán: mỗi khoản thu / chi
   ghi vào đúng tab của sổ (hoá đơn + thanh toán, hoặc thu chi khác) nên bật chế độ kế toán đầy đủ là có ngay
   bút toán, báo cáo. Web và điện thoại tìm sổ qua _docvault_config.json (khoá "accounting") → luôn cùng một file. */
import type { DriveClient } from '../drive.ts';
import { type DocMeta, parseFileName } from '../naming.ts';
import { DEFAULT_TAGS, type Tag, TYPE_FALLBACK } from '../taxonomy.ts';
import { EXPENSE_CATEGORIES } from './chart.ts';
import { quarterOfDate, quarterPeriod } from './period.ts';
import { loadConfig } from '../tags.ts';
import { formatVnd } from '../ledger/money.ts';
import { bankShort } from './banks.ts';
import { invoiceProblem } from './build.ts';
import { PERSONAL_PAY_WARNING } from './checks.ts';
import { accountingSettingsOf, saveAccountingSettings } from './flow.ts';
import { formatYmd } from './period.ts';
import { PERSONAL_CASH_CODE, postOther, TAB } from './posting.ts';
import { rulesFor } from './rules.ts';
import { type AccountingClient, type AccountingSettings, invoiceRow, newId, TABLES } from './sheets.ts';
import type { AccountingStore } from './store.ts';
import { transactionLog, type TxLogRow } from './txlog.ts';
import { type Book, type CashAccount, type CashFile, type CompanySettings, DEFAULT_VAT_RATE, defaultCompany, type Invoice, type OtherTx, type VatRate } from './types.ts';
import { cashFilesByTx, removeCashFilesOf } from './cash-files.ts';

export const CASHBOOK_FILE_NAME = 'So_thu_chi';
export const CASHBOOK_SAMPLE_NAME = 'Công ty mẫu (sửa ở Thiết lập)';

export type CashFlow = 'Thu' | 'Chi';
/** 'inv' = có hoá đơn (hoá đơn vào / ra + thanh toán ngay); còn lại = loại Thu chi khác (+ 'luong'). */
export type CashKind = 'inv' | 'luong' | 'nop_thue' | 'tra_no_vay' | 'chi_phi' | 'vay' | 'lai_tien_gui' | 'thu_khac';

export const CASH_KINDS: Readonly<Record<CashFlow, readonly (readonly [CashKind, string])[]>> = {
  Chi: [
    ['inv', 'Mua hàng / dịch vụ — có hoá đơn'],
    ['luong', 'Trả lương'],
    ['nop_thue', 'Nộp thuế'],
    ['tra_no_vay', 'Trả nợ vay'],
    ['chi_phi', 'Chi khác — không có hoá đơn'],
  ],
  Thu: [
    ['inv', 'Bán hàng / dịch vụ — có hoá đơn'],
    ['vay', 'Nhận tiền vay'],
    ['lai_tien_gui', 'Lãi tiền gửi ngân hàng'],
    ['thu_khac', 'Thu khác'],
  ],
};

export const CASH_VAT_RATES: readonly (readonly [string, string])[] = [
  ['10', '10%'],
  ['8', '8%'],
  ['5', '5%'],
  ['0', '0%'],
  ['KCT', 'Không có thuế GTGT'],
];

export const CASH_ACCOUNTS: readonly (readonly [string, string])[] = [
  ['1121', 'Chuyển khoản'],
  ['1111', 'Tiền mặt'],
];

/** Thuế suất GTGT điền sẵn (Thiết lập công ty) — 8% nếu sổ chưa chỉnh. */
export const defaultVatOf = (company: Pick<CompanySettings, 'defaultVat'> | null | undefined): string => String(company?.defaultVat || DEFAULT_VAT_RATE);

/** Tiền thuế nằm trong số tiền đã gồm VAT. */
export function vatIncluded(gross: number, rate: string): number {
  const r = /^\d+$/.test(rate) ? Number(rate) : 0;
  return r ? gross - Math.round((gross * 100) / (100 + r)) : 0;
}

export interface CashTxInput {
  /** ID gốc, ổn định khi gửi lại (hàng đợi offline): các dòng sinh ra dùng ID suy từ đây → không ghi trùng. */
  id: string;
  flow: CashFlow;
  kind: CashKind;
  /** yyyymmdd */
  date: string;
  /** Đã gồm VAT */
  amount: number;
  memo: string;
  party?: string;
  /** 1111 / 1121 / 3388 — suy ra từ `accountId` nếu có */
  cashAccount?: string;
  /** Tài khoản tiền (task6.md §3): 'tk_cash' hoặc ID trong bảng cashAccounts. Ghi vào trường ledgerAccountId. */
  accountId?: string;
  /** Chỉ với kind 'inv' — mặc định theo Thiết lập */
  vatRate?: string;
  docUrl?: string;
  /** Ghi đè phân loại hoá đơn (web gợi ý theo đối tác cũ) */
  category?: Invoice['category'];
  expenseType?: string;
  /** Chỉ với kind 'inv': ký hiệu, số hoá đơn, MST đối tác */
  invoiceSeries?: string;
  invoiceNumber?: string;
  partyTaxCode?: string;
  /** Tiền thuế in trên hoá đơn — dùng khi chỉ lệch làm tròn so với số tính từ thuế suất */
  vatAmount?: number;
  /** Tag (an_uong, vat_tu…). Bỏ trống = giữ nguyên khi sửa; '' = bỏ tag. */
  tag?: string;
}

/** Tag trùng một loại chi phí thì điền luôn loại chi phí đó (vật tư nằm trong nhóm văn phòng phẩm, vật dụng). */
export function expenseTypeForTag(tag: string | undefined): string | undefined {
  if (tag === 'vat_tu') return 'van_phong';
  return tag && tag !== TYPE_FALLBACK && EXPENSE_CATEGORIES.some((c) => c.id === tag) ? tag : undefined;
}

/**
 * Tag của một khoản: tag đã lưu → tag trong tên file đính kèm (khoản ghi trước khi có trường tag) → loại chi phí của
 * hoá đơn. '' = chưa gắn tag.
 */
export function cashTagOf(rec: { tag?: string; expenseType?: string } | undefined, files: readonly Pick<CashFile, 'name'>[] = []): string {
  if (rec?.tag) return rec.tag === TYPE_FALLBACK ? '' : rec.tag;
  for (const f of files) {
    const type = f.name ? parseFileName(f.name)?.type : undefined;
    if (type && type !== TYPE_FALLBACK) return type;
  }
  return rec?.expenseType && rec.expenseType !== TYPE_FALLBACK ? rec.expenseType : '';
}

/** Tên hiển thị của tag: theo danh sách của người dùng, rồi tag mặc định, rồi loại chi phí, không có thì chính mã. */
export function cashTagLabel(id: string, tags: readonly Tag[] = [], lang: 'vi' | 'en' = 'vi'): string {
  if (!id || id === TYPE_FALLBACK) return '';
  const tag = tags.find((t) => t.id === id) ?? DEFAULT_TAGS.hop_dong_va_hoa_don.find((t) => t.id === id);
  return tag?.label[lang] ?? EXPENSE_CATEGORIES.find((c) => c.id === id)?.label ?? id.replace(/_/g, ' ');
}

/** Chênh lệch làm tròn tối đa giữa thuế in trên hoá đơn và thuế tính từ tổng (đồng) */
export const VAT_ROUNDING = 100;

export interface CashTxRecords {
  purchases: Record<string, unknown>[];
  sales: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  others: OtherTx[];
  /** ID dòng chính (hoá đơn hoặc thu chi khác) */
  mainId: string;
}

/** TK kế toán + ID tài khoản tiền của khoản thu / chi. */
function resolveCash(input: CashTxInput, accounts: readonly CashAccount[]): { code: string; accountId?: string } {
  if (!input.accountId) return { code: input.cashAccount || '1111' };
  if (input.accountId === CASH_ACCOUNT_ID) return { code: '1111', accountId: CASH_ACCOUNT_ID };
  const acc = accounts.find((a) => a.id === input.accountId);
  if (!acc) throw new Error('Không tìm thấy tài khoản tiền đã chọn — có thể chưa đồng bộ. Chọn lại tài khoản.');
  return { code: cashCodeOf(acc), accountId: acc.id };
}

/** Khoản thu / chi → các dòng ghi vào sổ. Ném lỗi nếu dữ liệu không ghi được. */
export function cashTxRecords(company: CompanySettings, input: CashTxInput, accounts: readonly CashAccount[] = []): CashTxRecords {
  const out: CashTxRecords = { purchases: [], sales: [], payments: [], others: [], mainId: '' };
  if (!(input.amount > 0)) throw new Error('Số tiền phải lớn hơn 0.');
  if (!input.memo.trim()) throw new Error('Nhập nội dung.');
  const cash = resolveCash(input, accounts);
  if (input.kind === 'inv') {
    const dir = input.flow === 'Chi' ? 'in' : 'out';
    const rate = input.vatRate || defaultVatOf(company);
    const computed = vatIncluded(input.amount, rate);
    const vat = input.vatAmount !== undefined && computed > 0 && Math.abs(input.vatAmount - computed) <= VAT_ROUNDING ? input.vatAmount : computed;
    const inv: Invoice = {
      id: `${dir === 'in' ? 'hdv_' : 'hdr_'}${input.id}`,
      direction: dir,
      series: input.invoiceSeries?.trim() || '',
      number: input.invoiceNumber?.trim() || '',
      date: input.date,
      partyTaxCode: input.partyTaxCode?.trim() || '',
      partyName: input.party?.trim() || '',
      net: input.amount - vat,
      vat,
      total: input.amount,
      rate: rate as VatRate,
      category: input.category || (dir === 'in' ? 'expense' : company.trade && !company.service ? 'goods' : 'service'),
      expenseType: dir === 'in' ? (input.expenseType && input.expenseType !== 'khac' ? input.expenseType : expenseTypeForTag(input.tag) || 'khac') : undefined,
      deductible: dir === 'in',
      citNonDeductible: false,
      status: 'ok',
      lines: [],
      note: input.memo.trim(),
      pdfUrl: input.docUrl,
    };
    if (input.tag !== undefined) inv.tag = input.tag || TYPE_FALLBACK;
    const p = invoiceProblem(inv);
    if (p) throw new Error(p);
    (dir === 'in' ? out.purchases : out.sales).push(invoiceRow(inv));
    const pay: Record<string, unknown> = { id: `pt_${input.id}`, date: input.date, invoiceId: inv.id, amount: input.amount, cashAccount: cash.code };
    if (cash.accountId) pay.ledgerAccountId = cash.accountId;
    out.payments.push(pay);
    out.mainId = inv.id;
    return out;
  }
  const tx: OtherTx = {
    id: `tck_${input.id}`,
    date: input.date,
    type: input.kind === 'luong' ? 'chi_phi' : input.kind,
    amount: input.amount,
    memo: input.memo.trim(),
    cashAccount: cash.code,
  };
  if (cash.accountId) tx.ledgerAccountId = cash.accountId;
  if (input.party?.trim()) tx.party = input.party.trim();
  // Lương trả thẳng vào chi phí quản lý (6422), được trừ khi tính thuế TNDN.
  if (input.kind === 'luong') Object.assign(tx, { account: '6422', citNonDeductible: false });
  if (input.docUrl) tx.docUrl = input.docUrl;
  if (input.tag !== undefined) tx.tag = input.tag || TYPE_FALLBACK;
  postOther(tx, { company }); // kiểm tra định khoản được
  out.others.push(tx);
  out.mainId = tx.id;
  return out;
}

/** Ghi khoản thu / chi vào sổ (JsonStore: một commit). Gọi lại với cùng input.id không ghi trùng (theo ID). */
export async function appendCashTx(
  acc: Pick<AccountingStore, 'append'>,
  spreadsheetId: string,
  company: CompanySettings,
  input: CashTxInput,
  source = 'web',
  accounts: readonly CashAccount[] = [],
): Promise<CashTxRecords> {
  const r = cashTxRecords(company, input, accounts);
  if (r.purchases.length) await acc.append(spreadsheetId, 'purchases', r.purchases, source);
  if (r.sales.length) await acc.append(spreadsheetId, 'sales', r.sales, source);
  if (r.payments.length) await acc.append(spreadsheetId, 'payments', r.payments, source);
  if (r.others.length) await acc.append(spreadsheetId, 'others', r.others as unknown as Record<string, unknown>[], source);
  return r;
}

/** Hồ sơ chứng từ của khoản thu / chi — cùng chỗ với "Lưu tài liệu": Hop_dong_va_hoa_don/<năm>/Q<n>/. */
export function cashDocMeta(input: Pick<CashTxInput, 'kind' | 'date' | 'memo' | 'party'>, opts: { tag?: string; docName?: string } = {}): DocMeta {
  return {
    category: 'hop_dong_va_hoa_don',
    docType: input.kind === 'inv' ? 'hoa_don' : 'bien_lai',
    type: opts.tag || '',
    name: opts.docName?.trim() || input.memo.trim() || input.party?.trim() || '',
    date: input.date,
  };
}

export interface CashJournalRow extends TxLogRow {
  flow: CashFlow;
  /** Hoá đơn chưa thanh toán / chờ nhập số tiền: hiện nhưng không cộng vào tổng */
  open?: string;
  /** Tài khoản tiền: 'tk_cash', ID tài khoản, hoặc '' = ngân hàng chưa gán (task6.md 3.5) */
  accountId?: string;
  /** ID gốc nếu sửa / xoá được ở chế độ đơn giản (task6.md 2.1) */
  base?: string;
  /** Tag của khoản ('' = chưa gắn) — xem cashTagOf */
  tag?: string;
  /** File đính kèm (hoá đơn trước, hợp đồng sau) — chỉ khoản có `base` */
  files?: CashFile[];
}

/**
 * Nhật ký thu chi: mỗi giao dịch tiền một dòng, mới nhất trước. Hoá đơn đã thanh toán hiện qua dòng thanh toán
 * (không lặp 2 dòng); hoá đơn chưa thanh toán vẫn hiện (open). Bỏ các bút toán không qua tiền.
 */
export function cashJournal(book: Book): CashJournalRow[] {
  const paid = new Set(book.payments.map((p) => p.invoiceId));
  const known = new Set((book.cashAccounts ?? []).map((a) => a.id));
  const invById = new Map(book.invoices.map((i) => [i.id, i]));
  const src = new Map<string, { ledgerAccountId?: string; cashAccount?: string }>();
  for (const p of book.payments) src.set(`${TAB.payments}/${p.id}`, p);
  for (const o of book.others) src.set(`${TAB.others}/${o.id}`, o);
  for (const c of book.contributions) src.set(`${TAB.contributions}/${c.id}`, c);
  const payById = new Map(book.payments.map((p) => [p.id, p]));
  const otherById = new Map(book.others.map((o) => [o.id, o]));
  const baseOf = (r: TxLogRow): string | undefined => {
    if (r.sourceTab === TAB.payments && r.sourceId.startsWith('pt_')) {
      const base = r.sourceId.slice(3);
      const p = payById.get(r.sourceId);
      const inv = p && invById.get(p.invoiceId);
      return inv && (inv.id === `hdv_${base}` || inv.id === `hdr_${base}`) && !inv.lines.length ? base : undefined;
    }
    if (r.sourceTab === TAB.others && r.sourceId.startsWith('tck_')) {
      const o = otherById.get(r.sourceId);
      return o && EDITABLE_OTHER.has(o.type) ? r.sourceId.slice(4) : undefined;
    }
    return undefined;
  };
  const out: CashJournalRow[] = [];
  for (const r of transactionLog(book)) {
    const isInv = r.sourceTab === TAB.purchases || r.sourceTab === TAB.sales;
    if (isInv) {
      if (paid.has(r.sourceId)) continue;
      const isIn = r.sourceTab === TAB.purchases;
      out.push({ ...r, flow: isIn ? 'Chi' : 'Thu', open: r.status === 'Chờ xử lý' ? 'Chờ nhập số tiền' : isIn ? 'Chưa trả' : 'Chưa thu' });
    } else if (r.flow) {
      const s = src.get(`${r.sourceTab}/${r.sourceId}`);
      out.push({ ...r, flow: r.flow, accountId: s ? accountIdOf(s, known) : '', base: baseOf(r) });
    }
  }
  // File đính kèm (hoá đơn, hợp đồng…) của từng khoản: link cũ trên bản ghi + bảng cashFiles
  const links = new Map<string, string | undefined>();
  for (const r of out) if (r.base) links.set(r.base, r.docUrl);
  const files = cashFilesByTx(book, links);
  for (const r of out) {
    const f = r.base ? files.get(r.base) : undefined;
    if (f) r.files = f;
    const pay = r.sourceTab === TAB.payments ? payById.get(r.sourceId) : undefined;
    const rec = r.sourceTab === TAB.others ? otherById.get(r.sourceId) : invById.get(pay ? pay.invoiceId : r.sourceId);
    r.tag = cashTagOf(rec, f);
  }
  return out.reverse();
}

// ---------- tài khoản tiền (task6.md §3) ----------
/** Tiền mặt của công ty: luôn có, không lưu thành bản ghi. */
export const CASH_ACCOUNT_ID = 'tk_cash';
export const CASH_ACCOUNT: CashAccount = { id: CASH_ACCOUNT_ID, owner: 'company', kind: 'cash', label: 'Tiền mặt' };

/** Tài khoản để chọn / xem: Tiền mặt, rồi TK công ty, rồi TK cá nhân. */
export function cashAccountList(book: Pick<Book, 'cashAccounts'>, opts: { archived?: boolean } = {}): CashAccount[] {
  const list = (book.cashAccounts ?? []).filter((a) => opts.archived || !a.archived);
  return [CASH_ACCOUNT, ...list.filter((a) => a.owner === 'company'), ...list.filter((a) => a.owner === 'personal')];
}

/** TK kế toán của tài khoản tiền: 1111 / 1121 / 3388 (cá nhân). */
export function cashCodeOf(acc: Pick<CashAccount, 'owner' | 'kind'>): string {
  if (acc.owner === 'personal') return PERSONAL_CASH_CODE;
  return acc.kind === 'cash' ? '1111' : '1121';
}

/** Tên ngắn: "VCB •3456" / "Tiền mặt" / "Chưa gán". */
export function cashAccountLabel(acc: CashAccount | undefined | null): string {
  if (!acc) return 'Ngân hàng (chưa gán)';
  if (acc.label?.trim()) return acc.label.trim();
  if (acc.kind === 'cash') return acc.owner === 'personal' ? 'Tiền mặt cá nhân' : 'Tiền mặt';
  const tail = (acc.number || '').replace(/\s/g, '').slice(-4);
  return `${bankShort(acc.bank) || 'Ngân hàng'}${tail ? ` •${tail}` : ''}`;
}

/** ID tài khoản tiền của một khoản: theo ledgerAccountId; không có thì 1111 → Tiền mặt, còn lại '' (chưa gán). */
export function accountIdOf(rec: { ledgerAccountId?: string; cashAccount?: string }, known: ReadonlySet<string>): string {
  const id = rec.ledgerAccountId;
  if (id && (id === CASH_ACCOUNT_ID || known.has(id))) return id;
  return String(rec.cashAccount || '').startsWith('111') ? CASH_ACCOUNT_ID : '';
}

/** Tài khoản chọn sẵn: lần dùng trước (nếu còn), không thì TK công ty đầu tiên, không nữa thì Tiền mặt. */
export function defaultAccountId(book: Pick<Book, 'cashAccounts'>, last?: string | null): string {
  const list = cashAccountList(book);
  if (last && list.some((a) => a.id === last)) return last;
  return list.find((a) => a.owner === 'company' && a.kind === 'bank')?.id ?? CASH_ACCOUNT_ID;
}

/** Cảnh báo khi nhập (không chặn): trả hoá đơn lớn từ tài khoản cá nhân. */
export function cashTxWarnings(input: Pick<CashTxInput, 'flow' | 'kind' | 'amount' | 'date' | 'accountId'>, accounts: readonly CashAccount[]): string[] {
  const acc = accounts.find((a) => a.id === input.accountId);
  if (!acc || acc.owner !== 'personal') return [];
  const limit = rulesFor(Number(String(input.date).slice(0, 4)) || new Date().getFullYear()).cashVatLimit;
  if (input.flow === 'Chi' && input.kind === 'inv' && input.amount >= limit) return [PERSONAL_PAY_WARNING(limit)];
  return [];
}

export interface CashStore extends Pick<AccountingStore, 'append' | 'update' | 'remove'> {
  rows(t: 'purchases' | 'sales' | 'payments' | 'others' | 'cashAccounts' | 'cashFiles'): Record<string, unknown>[];
  transaction<T>(action: string, detail: string, fn: () => T | Promise<T>): Promise<T>;
}

/** Kiểm tra + chuẩn hoá tài khoản tiền trước khi lưu. */
export function normalizeCashAccount(x: Partial<CashAccount>): CashAccount {
  const owner = x.owner === 'personal' ? 'personal' : 'company';
  const kind = x.kind === 'cash' ? 'cash' : 'bank';
  const number = (x.number || '').replace(/[\s.-]/g, '');
  if (kind === 'bank') {
    if (!x.bank?.trim()) throw new Error('Chọn ngân hàng.');
    if (!/^[0-9A-Za-z]{4,25}$/.test(number)) throw new Error('Số tài khoản không hợp lệ (4–25 chữ số).');
  }
  const acc: CashAccount = { id: x.id || newId('tk_'), owner, kind };
  if (x.bank?.trim()) acc.bank = x.bank.trim();
  if (number) acc.number = number;
  if (x.holder?.trim()) acc.holder = x.holder.trim();
  acc.label = x.label?.trim() || cashAccountLabel({ ...acc, label: '' });
  if (x.openingBalance) acc.openingBalance = Math.round(Number(x.openingBalance) || 0);
  if (x.openingDate) acc.openingDate = x.openingDate;
  if (x.archived) acc.archived = true;
  return acc;
}

/** Thêm / sửa tài khoản tiền (đồng bộ cho mọi máy). Thêm trùng ngân hàng + số TK thì trả về TK đã có. */
export async function saveCashAccount(store: CashStore, x: Partial<CashAccount>): Promise<CashAccount> {
  const acc = normalizeCashAccount(x);
  const rows = store.rows('cashAccounts');
  const cur = rows.find((r) => r.id === acc.id);
  if (!cur && acc.number) {
    const dup = rows.find((r) => !r.archived && String(r.number) === acc.number && String(r.bank ?? '') === String(acc.bank ?? ''));
    if (dup) return normalizeCashAccount(dup as Partial<CashAccount>);
  }
  await store.transaction(cur ? 'Sửa tài khoản tiền' : 'Thêm tài khoản tiền', `${acc.label}${acc.owner === 'personal' ? ' (cá nhân)' : ''}`, async () => {
    const data = { ...(cur ?? {}), ...acc } as Record<string, unknown>;
    // Trường để trống / về 0 khi sửa thì xoá hẳn (không giữ giá trị cũ)
    for (const k of ['bank', 'number', 'holder', 'openingBalance', 'openingDate', 'archived'] as const) if (acc[k] === undefined) delete data[k];
    if (cur) await store.update('', 'cashAccounts', data);
    else await store.append('', 'cashAccounts', [data]);
  });
  return acc;
}

/** Gán mọi khoản ngân hàng chưa gán (task6.md 3.5) cho một tài khoản — một commit. */
export async function assignUnassigned(store: CashStore, book: Book, accountId: string): Promise<number> {
  const acc = (book.cashAccounts ?? []).find((a) => a.id === accountId);
  if (!acc) throw new Error('Không tìm thấy tài khoản.');
  const known = new Set((book.cashAccounts ?? []).map((a) => a.id));
  const lock = book.company.lockedThrough;
  let n = 0;
  await store.transaction('Gán tài khoản tiền', cashAccountLabel(acc), async () => {
    for (const t of ['payments', 'others'] as const) {
      for (const r of store.rows(t)) {
        if (accountIdOf(r as { ledgerAccountId?: string; cashAccount?: string }, known) !== '' || !String(r.cashAccount ?? '').startsWith('112')) continue;
        if (lock && String(r.date ?? '') <= lock) continue;
        await store.update('', t, { ...r, ledgerAccountId: acc.id, cashAccount: cashCodeOf(acc) });
        n++;
      }
    }
  });
  return n;
}

export interface CashAccountSummary {
  /** '' = ngân hàng chưa gán */
  id: string;
  account?: CashAccount;
  label: string;
  thu: number;
  chi: number;
  /** Số dư đầu + thu − chi mọi khoản tới `to` */
  balance: number;
  n: number;
}

/**
 * Tổng theo tài khoản: thu / chi của các dòng đang xem (`shown`, đã lọc kỳ), số dư tính trên toàn bộ nhật ký (`all`)
 * tới ngày `to`. Chỉ trả tài khoản còn dùng hoặc có giao dịch; thêm mục "chưa gán" nếu có.
 */
export function cashAccountSummary(book: Pick<Book, 'cashAccounts'>, all: CashJournalRow[], shown: CashJournalRow[], to = '99991231'): CashAccountSummary[] {
  const accounts = cashAccountList(book, { archived: true });
  const map = new Map<string, CashAccountSummary>();
  const get = (id: string) => {
    let s = map.get(id);
    if (!s) {
      const account = accounts.find((a) => a.id === id);
      s = { id, account, label: cashAccountLabel(account), thu: 0, chi: 0, balance: 0, n: 0 };
      if (account?.openingBalance && (!account.openingDate || account.openingDate <= to)) s.balance = account.openingBalance;
      map.set(id, s);
    }
    return s;
  };
  for (const a of accounts) if (!a.archived) get(a.id);
  for (const r of all) {
    if (r.open || r.accountId === undefined || r.date > to) continue;
    get(r.accountId).balance += r.flow === 'Thu' ? r.amount : -r.amount;
  }
  for (const r of shown) {
    if (r.open || r.accountId === undefined) continue;
    const s = get(r.accountId);
    s.n++;
    if (r.flow === 'Thu') s.thu += r.amount;
    else s.chi += r.amount;
  }
  const order = (s: CashAccountSummary) => (s.id === '' ? 1e6 : accounts.findIndex((a) => a.id === s.id));
  return [...map.values()].sort((a, b) => order(a) - order(b));
}

// ---------- sửa / xoá khoản thu chi (task6.md §2) ----------
/** Loại thu chi khác sửa được ở chế độ đơn giản (khớp CASH_KINDS; lương = chi_phi + TK 6422). */
const EDITABLE_OTHER = new Set(['chi_phi', 'nop_thue', 'tra_no_vay', 'vay', 'lai_tien_gui', 'thu_khac']);
const THU_KINDS = new Set<CashKind>(['vay', 'lai_tien_gui', 'thu_khac']);
type CashTable = 'purchases' | 'sales' | 'payments' | 'others';
type Rec = Record<string, unknown>;

/** Trường do form thu chi quản lý; trường khác của bản ghi cũ (do chế độ đầy đủ / bản app mới hơn ghi) được giữ nguyên khi sửa. */
const MANAGED = new Set([
  'id', 'date', 'type', 'amount', 'memo', 'cashAccount', 'party', 'account', 'citNonDeductible', 'docUrl', 'ledgerAccountId',
  'invoiceId', 'series', 'number', 'partyTaxCode', 'partyName', 'net', 'vat', 'total', 'rate', 'category', 'expenseType', 'deductible',
  'status', 'note', 'pdfUrl', 'direction', 'lines', 'tag',
]);

export interface CashTxCurrent {
  input: CashTxInput;
  records: { t: CashTable; data: Rec }[];
}

const str = (x: unknown) => (x === undefined || x === null ? '' : String(x));
const opt = (x: unknown) => (x === undefined || x === null || x === '' ? undefined : String(x));

/** Đọc lại khoản thu / chi từ bản ghi gốc (để điền form sửa). null = không sửa được ở chế độ đơn giản. */
export function cashTxCurrent(store: Pick<CashStore, 'rows'>, base: string): CashTxCurrent | null {
  const find = (t: CashTable, id: string) => store.rows(t).find((r) => str(r.id) === id);
  const o = find('others', `tck_${base}`);
  if (o) {
    const type = str(o.type);
    if (!EDITABLE_OTHER.has(type)) return null;
    const kind = (type === 'chi_phi' && str(o.account) === '6422' ? 'luong' : type) as CashKind;
    const input: CashTxInput = {
      id: base,
      flow: THU_KINDS.has(kind) ? 'Thu' : 'Chi',
      kind,
      date: str(o.date),
      amount: Number(o.amount) || 0,
      memo: str(o.memo),
      party: opt(o.party),
      cashAccount: str(o.cashAccount),
      accountId: opt(o.ledgerAccountId) ?? (str(o.cashAccount).startsWith('111') ? CASH_ACCOUNT_ID : undefined),
      docUrl: opt(o.docUrl),
      tag: opt(o.tag),
    };
    return { input, records: [{ t: 'others', data: o }] };
  }
  for (const [t, pre, flow] of [['purchases', 'hdv_', 'Chi'], ['sales', 'hdr_', 'Thu']] as const) {
    const inv = find(t, `${pre}${base}`);
    if (!inv) continue;
    if (Array.isArray(inv.lines) && inv.lines.length) return null;
    const pays = store.rows('payments').filter((p) => str(p.invoiceId) === str(inv.id));
    if (pays.length !== 1 || str(pays[0].id) !== `pt_${base}`) return null;
    const p = pays[0];
    const input: CashTxInput = {
      id: base,
      flow,
      kind: 'inv',
      date: str(p.date) || str(inv.date),
      amount: Number(p.amount) || 0,
      memo: str(inv.note),
      party: opt(inv.partyName),
      cashAccount: str(p.cashAccount),
      accountId: opt(p.ledgerAccountId) ?? (str(p.cashAccount).startsWith('111') ? CASH_ACCOUNT_ID : undefined),
      vatRate: opt(inv.rate),
      docUrl: opt(inv.pdfUrl),
      category: opt(inv.category) as CashTxInput['category'],
      expenseType: opt(inv.expenseType),
      tag: opt(inv.tag),
      invoiceSeries: opt(inv.series),
      invoiceNumber: opt(inv.number),
      partyTaxCode: opt(inv.partyTaxCode),
      // chỉ giữ khi khác số tính từ thuế suất (lấy từ hoá đơn in)
      vatAmount: Number(inv.vat) && Number(inv.vat) !== vatIncluded(Number(p.amount) || 0, str(inv.rate)) ? Number(inv.vat) : undefined,
    };
    return { input, records: [{ t, data: inv }, { t: 'payments', data: p }] };
  }
  return null;
}

function assertOpen(company: Pick<CompanySettings, 'lockedThrough'>, ...dates: string[]): void {
  const lock = company.lockedThrough;
  if (lock && dates.some((d) => d && d <= lock)) throw new Error(`Sổ đã khoá tới ${formatYmd(lock)} — không sửa / xoá được khoản trong kỳ đã khoá.`);
}

function recordsOf(r: CashTxRecords): { t: CashTable; data: Rec }[] {
  return [
    ...r.purchases.map((data) => ({ t: 'purchases' as const, data })),
    ...r.sales.map((data) => ({ t: 'sales' as const, data })),
    ...r.payments.map((data) => ({ t: 'payments' as const, data })),
    ...r.others.map((data) => ({ t: 'others' as const, data: data as unknown as Rec })),
  ];
}

/**
 * Sửa khoản thu / chi (số tiền, ngày, nội dung, đối tác, tài khoản, thuế suất, cả loại). Ghi trong MỘT commit: hoá đơn
 * và thanh toán cùng HLC → máy nào sửa sau thắng trọn khoản, không lệch (task6.md 1.2-D). Đọc từ bản ghi gốc và giữ
 * trường lạ (1.2-C).
 */
export async function editCashTx(
  store: CashStore,
  company: CompanySettings,
  base: string,
  patch: Partial<CashTxInput>,
  accounts: readonly CashAccount[] = [],
): Promise<CashTxRecords> {
  const cur = cashTxCurrent(store, base);
  if (!cur) throw new Error('Khoản này không sửa được ở đây — sửa ở chế độ kế toán đầy đủ.');
  const next: CashTxInput = { ...cur.input, ...patch, id: base };
  if (next.flow !== cur.input.flow || next.kind !== cur.input.kind) {
    if (patch.category === undefined) delete next.category;
    if (patch.expenseType === undefined) delete next.expenseType;
    if (patch.vatRate === undefined && cur.input.kind !== 'inv') delete next.vatRate;
  }
  // Đổi tag thì loại chi phí đổi theo, trừ khi kế toán đã chọn loại khác với tag cũ
  if (patch.tag !== undefined && patch.tag !== cur.input.tag && patch.expenseType === undefined) {
    const old = cur.input.expenseType;
    if (!old || old === 'khac' || old === expenseTypeForTag(cur.input.tag)) delete next.expenseType;
  }
  if (patch.vatAmount === undefined && (next.amount !== cur.input.amount || next.vatRate !== cur.input.vatRate)) delete next.vatAmount;
  if (patch.accountId === undefined && !next.accountId) next.cashAccount = cur.input.cashAccount; // khoản cũ chưa gán: giữ 1121
  assertOpen(company, cur.input.date, next.date);
  const r = cashTxRecords(company, next, accounts);
  const fresh = recordsOf(r);
  const same = (a: { t: string; data: Rec }, b: { t: string; data: Rec }) => a.t === b.t && str(a.data.id) === str(b.data.id);
  const changes: string[] = [];
  if (cur.input.amount !== next.amount) changes.push(`${formatVnd(cur.input.amount)} → ${formatVnd(next.amount)}`);
  if (cur.input.date !== next.date) changes.push(`ngày ${formatYmd(cur.input.date)} → ${formatYmd(next.date)}`);
  if ((cur.input.accountId ?? '') !== (next.accountId ?? '')) changes.push('đổi tài khoản');
  if (cur.input.flow !== next.flow || cur.input.kind !== next.kind) changes.push('đổi loại');
  await store.transaction('Sửa khoản thu/chi', `${next.memo.trim()}${changes.length ? `: ${changes.join(', ')}` : ''}`, async () => {
    for (const old of cur.records) if (!fresh.some((n) => same(n, old))) await store.remove('', old.t, (v) => str(v.id) === str(old.data.id));
    for (const n of fresh) {
      const old = cur.records.find((o) => same(o, n));
      if (!old) {
        // đổi loại (vd. có hoá đơn → không hoá đơn): bản ghi mới vẫn là dữ liệu mẫu nếu khoản cũ là mẫu
        await store.append('', n.t, [cur.records.some((o) => o.data.demo) ? { ...n.data, demo: true } : n.data]);
        continue;
      }
      const extra: Rec = {};
      for (const [k, v] of Object.entries(old.data)) if (!MANAGED.has(k)) extra[k] = v;
      if (Array.isArray(old.data.lines)) extra.lines = old.data.lines;
      await store.update('', n.t, { ...extra, ...n.data });
    }
  });
  return r;
}

/** Xoá khoản thu / chi (hoá đơn + thanh toán, hoặc thu chi khác) — một commit. */
export async function deleteCashTx(store: CashStore, company: CompanySettings, base: string): Promise<void> {
  const cur = cashTxCurrent(store, base);
  if (!cur) throw new Error('Khoản này không xoá được ở đây — xoá ở chế độ kế toán đầy đủ.');
  assertOpen(company, cur.input.date);
  await store.transaction('Xoá khoản thu/chi', `${cur.input.memo}: ${formatVnd(cur.input.amount)}`, async () => {
    for (const old of cur.records) await store.remove('', old.t, (v) => str(v.id) === str(old.data.id));
    await removeCashFilesOf(store, base);
  });
}

const foldText = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/**
 * Tìm trong sổ thu chi theo tên (nội dung, đối tác, loại, số hoá đơn — không cần dấu) hoặc số tiền.
 * Số tiền khớp từ chữ số đầu, có hay không có dấu ngăn nghìn: "1000", "1.000.000", "1 000 000đ" đều ra 1.000.000.
 * Nhiều từ: khoản phải khớp mọi từ, vd. "xang 900".
 */
export function searchCash<T extends Pick<CashJournalRow, 'memo' | 'party' | 'type' | 'docNo' | 'amount'>>(rows: T[], query: string): T[] {
  const q = foldText(query).trim();
  if (!q) return rows;
  const digits = (s: string) => s.replace(/\D/g, '');
  const isMoney = (s: string) => /^\d[\d.,\s]*[d₫]?$/.test(s);
  const whole = isMoney(q) ? digits(q) : '';
  const words = q.split(/\s+/);
  return rows.filter((r) => {
    const amount = String(Math.round(Math.abs(r.amount)));
    if (whole && amount.startsWith(whole)) return true;
    const text = foldText([r.memo, r.party, r.type, r.docNo].filter(Boolean).join(' '));
    return words.every((w) => text.includes(w) || (isMoney(w) && amount.startsWith(digits(w))));
  });
}

/** Lọc theo tag: 'all' = mọi khoản, '' = chưa gắn tag. */
export function filterByTag<T extends Pick<CashJournalRow, 'tag'>>(rows: T[], tag: string): T[] {
  return tag === 'all' ? rows : rows.filter((r) => (r.tag ?? '') === tag);
}

export interface CashRange {
  /** 'all' | 'month' | 'q<năm><quý>' */
  id: string;
  kind: 'all' | 'month' | 'quarter';
  year?: number;
  quarter?: number;
  from: string;
  to: string;
}

/** Kỳ để chọn ở sổ thu chi: Tất cả, Tháng này, Quý này, rồi các quý trước có dữ liệu (mới nhất trước). */
export function cashRanges(rows: readonly Pick<CashJournalRow, 'date'>[], today: string): CashRange[] {
  const month = today.slice(0, 6);
  const now = quarterOfDate(today);
  const current = now.year * 10 + now.quarter;
  const keys = new Set<number>([current]);
  for (const r of rows) {
    if (r.date.length !== 8) continue;
    const q = quarterOfDate(r.date);
    if (q.year * 10 + q.quarter < current) keys.add(q.year * 10 + q.quarter);
  }
  const quarters = [...keys].sort((a, b) => b - a).map((k): CashRange => {
    const year = Math.floor(k / 10);
    const quarter = k % 10;
    const p = quarterPeriod(year, quarter);
    return { id: `q${k}`, kind: 'quarter', year, quarter, from: p.from, to: p.to };
  });
  return [{ id: 'all', kind: 'all', from: '', to: '99991231' }, { id: 'month', kind: 'month', from: `${month}01`, to: `${month}31` }, ...quarters];
}

export function cashTotals(rows: CashJournalRow[]): { thu: number; chi: number } {
  let thu = 0;
  let chi = 0;
  for (const r of rows) if (!r.open) r.flow === 'Thu' ? (thu += r.amount) : (chi += r.amount);
  return { thu, chi };
}

/**
 * Sổ thu chi của người dùng Google này: theo _docvault_config.json → tìm file sổ do app tạo → chưa có thì tạo
 * PSI_DOCS/So_thu_chi (thông tin công ty mẫu) và ghi vào cấu hình chung để máy khác dùng theo.
 */
/**
 * Sổ dựng dở (file đã tạo trên Drive nhưng bước dựng tab lỗi — vd. lúc đó Google Sheets API chưa bật):
 * dựng lại các tab còn thiếu và ghi thông tin công ty mặc định nếu tab _Cong_ty chưa có.
 */
async function repairBook(acc: AccountingClient, id: string, company: Partial<CompanySettings>): Promise<void> {
  const tabs = new Set((await acc.sheets.getSheets(id)).map((t) => t.title));
  const missing = Object.values(TABLES).some((t) => !tabs.has(t.tab));
  if (!missing && tabs.has(TAB.company)) return;
  await acc.setupBook(id);
  if (!tabs.has(TAB.company)) await acc.saveCompany(id, defaultCompany(company));
}

export async function ensureCashBook(
  acc: AccountingClient,
  drive: DriveClient,
  rootId: string,
  opts: { company?: Partial<CompanySettings>; folderId?: string; name?: string } = {},
): Promise<AccountingSettings & { created: boolean }> {
  const y = new Date().getFullYear();
  const company: Partial<CompanySettings> = { name: CASHBOOK_SAMPLE_NAME, regime: 'tt133', entity: 'tnhh', service: true, trade: true, status: 'new', startDate: `${y}0101`, foundedDate: `${y}0101`, ...opts.company };
  const fromConfig = accountingSettingsOf(await loadConfig(drive, rootId).catch(() => null));
  if (fromConfig && (await drive.alive(fromConfig.spreadsheetId).catch(() => false))) {
    await repairBook(acc, fromConfig.spreadsheetId, company);
    return { ...fromConfig, created: false };
  }
  const found = await acc.findBook();
  if (found) {
    const s: AccountingSettings = { spreadsheetId: found.id, folderId: found.parents?.[0] ?? '', url: found.webViewLink };
    await repairBook(acc, found.id, company);
    await saveAccountingSettings(drive, rootId, s);
    return { ...s, created: false };
  }
  const folderId = opts.folderId || rootId;
  const file = await acc.createBook(folderId, company, opts.name || CASHBOOK_FILE_NAME);
  const s: AccountingSettings = { spreadsheetId: file.id, folderId, url: file.webViewLink };
  await saveAccountingSettings(drive, rootId, s);
  return { ...s, created: true };
}

/**
 * Làm lại sổ thu chi từ đầu: chuyển file sổ đang dùng vào Thùng rác Google Drive (khôi phục được trong 30 ngày),
 * tạo file So_thu_chi mới trống ở cùng thư mục và trỏ cấu hình sang file mới (web và điện thoại cùng theo).
 * Giữ thông tin công ty (tên, MST, thuế suất mặc định…) nếu đọc được từ sổ cũ. Chứng từ đã lưu trên Drive không bị xoá.
 */
export async function resetCashBook(
  acc: AccountingClient,
  drive: DriveClient,
  rootId: string,
  opts: { keepCompany?: boolean; name?: string } = {},
): Promise<AccountingSettings & { created: boolean; trashedId?: string }> {
  const current = accountingSettingsOf(await loadConfig(drive, rootId).catch(() => null));
  let company: Partial<CompanySettings> | undefined;
  let trashedId: string | undefined;
  if (current && (await drive.alive(current.spreadsheetId).catch(() => false))) {
    if (opts.keepCompany !== false) company = await acc.readCompany(current.spreadsheetId).catch(() => undefined);
    await drive.trash(current.spreadsheetId);
    trashedId = current.spreadsheetId;
  }
  const y = new Date().getFullYear();
  const folderId = current?.folderId || rootId;
  const file = await acc.createBook(
    folderId,
    { name: CASHBOOK_SAMPLE_NAME, regime: 'tt133', entity: 'tnhh', service: true, trade: true, status: 'new', startDate: `${y}0101`, foundedDate: `${y}0101`, ...company },
    opts.name || CASHBOOK_FILE_NAME,
  );
  const s: AccountingSettings = { spreadsheetId: file.id, folderId, url: file.webViewLink };
  await saveAccountingSettings(drive, rootId, s);
  return { ...s, created: true, trashedId };
}
