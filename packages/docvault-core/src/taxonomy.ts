// Phân loại tài liệu dùng chung cho mobile (Doc Vault) và web (Hợp Đồng Online).
// Mọi id đều là slug không dấu, viết thường, nối bằng "_" — chính là chuỗi xuất hiện trong tên file.

export type Lang = 'vi' | 'en';
export interface Label {
  vi: string;
  en: string;
}

export type CategoryId = 'hop_dong_va_hoa_don' | 'chung_chi' | 'giay_to_tuy_than' | 'khac';

export interface Category {
  id: CategoryId;
  /** Tên thư mục trên Drive (không dấu). */
  folder: string;
  label: Label;
  hint: Label;
  icon: string;
  /** true: xếp vào <folder>/<năm>/<Qn>/; false: để phẳng trong <folder>/. */
  byQuarter: boolean;
  /** true: phải chọn loại giấy tờ trước khi chụp; segment cuối tên file là loại giấy tờ. */
  hasDocType: boolean;
}

export const CATEGORIES: readonly Category[] = [
  {
    id: 'hop_dong_va_hoa_don',
    folder: 'Hop_dong_va_hoa_don',
    label: { vi: 'Hợp đồng & Hoá đơn', en: 'Contracts & Invoices' },
    hint: { vi: 'Hợp đồng, phụ lục, hoá đơn, biên lai, CO-CQ', en: 'Contracts, annexes, invoices, receipts, CO-CQ' },
    icon: '📝',
    byQuarter: true,
    hasDocType: true,
  },
  {
    id: 'chung_chi',
    folder: 'Chung_chi',
    label: { vi: 'Chứng chỉ', en: 'Certificates' },
    hint: { vi: 'Bằng cấp, bảng điểm, sáng chế', en: 'Degrees, transcripts, patents' },
    icon: '🏅',
    byQuarter: false,
    hasDocType: false,
  },
  {
    id: 'giay_to_tuy_than',
    folder: 'Giay_to_tuy_than',
    label: { vi: 'Giấy tờ tuỳ thân', en: 'Personal ID' },
    hint: { vi: 'CCCD, hộ chiếu, visa, bằng lái', en: 'ID card, passport, visa, licence' },
    icon: '🪪',
    byQuarter: false,
    hasDocType: false,
  },
  {
    id: 'khac',
    folder: 'Khac',
    label: { vi: 'Khác', en: 'Other' },
    hint: { vi: 'Tài liệu khác', en: 'Any other document' },
    icon: '📄',
    byQuarter: false,
    hasDocType: false,
  },
];

export type DocTypeId = 'hop_dong' | 'phu_luc_hop_dong' | 'hoa_don' | 'bien_lai' | 'co_cq' | 'cccd' | 'khac';

export interface DocType {
  id: DocTypeId;
  label: Label;
  icon: string;
}

/** Loại giấy tờ — chỉ dùng cho category Hợp đồng & Hoá đơn. */
export const DOC_TYPES: readonly DocType[] = [
  { id: 'hop_dong', label: { vi: 'Hợp đồng', en: 'Contract' }, icon: '📝' },
  { id: 'phu_luc_hop_dong', label: { vi: 'Phụ lục hợp đồng', en: 'Contract annex' }, icon: '📎' },
  { id: 'hoa_don', label: { vi: 'Hoá đơn', en: 'Invoice' }, icon: '🧾' },
  { id: 'bien_lai', label: { vi: 'Biên lai', en: 'Receipt' }, icon: '🛒' },
  { id: 'co_cq', label: { vi: 'CO-CQ', en: 'CO-CQ' }, icon: '📦' },
  { id: 'cccd', label: { vi: 'CCCD', en: 'ID card' }, icon: '🪪' },
  { id: 'khac', label: { vi: 'Khác', en: 'Other' }, icon: '📄' },
];

export interface Tag {
  /** slug — phần "type" trong tên file */
  id: string;
  label: Label;
  /** true: người dùng tự thêm (lưu trong _docvault_config.json) */
  custom?: boolean;
}

const t = (id: string, vi: string, en: string): Tag => ({ id, label: { vi, en } });

/** Type tag mặc định theo category. Người dùng thêm được tag mới (xem tags.ts). */
export const DEFAULT_TAGS: Readonly<Record<CategoryId, readonly Tag[]>> = {
  hop_dong_va_hoa_don: [
    t('an_uong', 'Ăn uống', 'Food & drink'),
    t('xang', 'Xăng', 'Fuel'),
    t('thue_tai_san', 'Thuê tài sản', 'Rental'),
    t('lao_dong', 'Lao động', 'Employment'),
    t('dich_vu', 'Dịch vụ', 'Services'),
    t('vat_tu', 'Vật tư', 'Supplies'),
  ],
  chung_chi: [
    t('bang_diem', 'Bảng điểm', 'Transcript'),
    t('bang_dai_hoc', 'Bằng đại học', 'University degree'),
    t('bang_sang_che', 'Bằng sáng chế', 'Patent'),
    t('kieu_dang_cong_nghiep', 'Kiểu dáng công nghiệp', 'Industrial design'),
  ],
  giay_to_tuy_than: [
    t('cccd', 'CCCD', 'ID card'),
    t('ho_chieu', 'Hộ chiếu', 'Passport'),
    t('visa', 'Visa', 'Visa'),
    t('giay_phep_lai_xe', 'Giấy phép lái xe', 'Driving licence'),
  ],
  khac: [],
};

/** Giá trị điền vào khi người dùng không chọn type / không nhập name. */
export const TYPE_FALLBACK = 'khac';
export const NAME_FALLBACK = 'xxx';
export const DEFAULT_ROOT_NAME = 'PSI_DOCS';

export function isCategoryId(v: unknown): v is CategoryId {
  return typeof v === 'string' && CATEGORIES.some((c) => c.id === v);
}
export function isDocTypeId(v: unknown): v is DocTypeId {
  return typeof v === 'string' && DOC_TYPES.some((d) => d.id === v);
}
export function getCategory(id: CategoryId): Category {
  const c = CATEGORIES.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown category: ${id}`);
  return c;
}
export function getDocType(id: DocTypeId): DocType {
  const d = DOC_TYPES.find((x) => x.id === id);
  if (!d) throw new Error(`Unknown doc type: ${id}`);
  return d;
}
export function labelOf(l: Label, lang: Lang = 'vi'): string {
  return l[lang] || l.vi;
}

/**
 * Category cũ của app mobile v1 → category/loại giấy tờ mới (dùng khi migrate hàng đợi offline).
 */
export const LEGACY_CATEGORY_MAP: Readonly<Record<string, { category: CategoryId; docType?: DocTypeId }>> = {
  invoice: { category: 'hop_dong_va_hoa_don', docType: 'hoa_don' },
  contract: { category: 'hop_dong_va_hoa_don', docType: 'hop_dong' },
  receipt: { category: 'hop_dong_va_hoa_don', docType: 'bien_lai' },
  certificate: { category: 'chung_chi' },
  'government-id': { category: 'giay_to_tuy_than' },
  other: { category: 'khac' },
};
