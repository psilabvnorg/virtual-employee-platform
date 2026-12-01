// Quy tắc đặt tên và đường dẫn thư mục trên Drive.
//
//   yyyymmdd_name-type-<segment cuối>.pdf
//   - các phần cách nhau bằng "-", trong mỗi phần các từ nối bằng "_" (không dấu, viết thường)
//   - segment cuối: loại giấy tờ (HĐ & HĐ) hoặc id category (các category còn lại)
//   - thiếu type → "khac", thiếu name → "xxx"
//
//   Thư mục: <Category>/<năm>/<Qn>/ cho HĐ & HĐ, <Category>/ cho các category khác.
import {
  type CategoryId,
  type DocTypeId,
  NAME_FALLBACK,
  TYPE_FALLBACK,
  getCategory,
  isCategoryId,
  isDocTypeId,
} from './taxonomy.ts';

export interface DocMeta {
  category: CategoryId;
  /** Chỉ dùng với category có loại giấy tờ (HĐ & HĐ). */
  docType?: DocTypeId | null;
  /** Type tag: slug hoặc chữ tự do (sẽ được slugify). */
  type?: string | null;
  /** Tên gợi nhớ, chữ tự do (sẽ được slugify). */
  name?: string | null;
  /** yyyymmdd */
  date: string;
}

/** Meta đã chuẩn hoá: mọi trường đều là slug, đã điền giá trị mặc định. */
export interface NormalizedMeta {
  category: CategoryId;
  docType: DocTypeId | null;
  type: string;
  name: string;
  date: string;
}

const NAME_MAX = 60;

/** Bỏ dấu tiếng Việt, viết thường, mọi ký tự không phải chữ/số thành "_". */
export function slugify(text: unknown, maxLength = NAME_MAX): string {
  if (text === null || text === undefined) return '';
  return String(text)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLength)
    .replace(/_+$/g, '');
}

const pad = (n: number) => String(n).padStart(2, '0');

export function isValidYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{8}$/.test(v)) return false;
  const y = Number(v.slice(0, 4));
  const m = Number(v.slice(4, 6));
  const d = Number(v.slice(6, 8));
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Date → "yyyymmdd". Không truyền timeZone thì dùng giờ máy (điện thoại / trình duyệt);
 * máy chủ nên truyền "Asia/Ho_Chi_Minh".
 * Chuỗi "yyyy-mm-dd", "yyyymmdd" hoặc ISO cũng được nhận.
 */
export function toYmd(input: Date | string | number, timeZone?: string): string {
  if (typeof input === 'string') {
    const s = input.trim();
    if (/^\d{8}$/.test(s)) return s;
    const m = /^(\d{4})[-:/](\d{2})[-:/](\d{2})(?:$|[T ])/.exec(s);
    if (m && !/[T ].*(Z|[+-]\d{2}:?\d{2})$/.test(s)) return `${m[1]}${m[2]}${m[3]}`;
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${String(input)}`);
  if (timeZone) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('year')}${get('month')}${get('day')}`;
  }
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

/** "20261124" → "2026-11-24" (cho <input type="date">). */
export function ymdToIso(ymd: string): string {
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

export function quarterOf(ymd: string): 1 | 2 | 3 | 4 {
  const month = Number(ymd.slice(4, 6));
  return Math.min(4, Math.max(1, Math.ceil(month / 3))) as 1 | 2 | 3 | 4;
}

export function normalizeMeta(meta: DocMeta): NormalizedMeta {
  if (!isCategoryId(meta.category)) throw new Error(`Unknown category: ${String(meta.category)}`);
  if (!isValidYmd(meta.date)) throw new Error(`Invalid date (yyyymmdd): ${String(meta.date)}`);
  const cat = getCategory(meta.category);
  const docType = cat.hasDocType ? (isDocTypeId(meta.docType) ? meta.docType : 'khac') : null;
  return {
    category: meta.category,
    docType,
    type: slugify(meta.type) || TYPE_FALLBACK,
    name: slugify(meta.name) || NAME_FALLBACK,
    date: meta.date,
  };
}

/** Segment cuối của tên file: loại giấy tờ (HĐ & HĐ) hoặc id category. */
export function lastSegment(meta: DocMeta): string {
  const n = normalizeMeta(meta);
  return n.docType ?? n.category;
}

export function buildFileName(meta: DocMeta): string {
  const n = normalizeMeta(meta);
  return `${n.date}_${n.name}-${n.type}-${n.docType ?? n.category}.pdf`;
}

/** Các thư mục con tính từ thư mục gốc, ví dụ ["Hop_dong_va_hoa_don", "2026", "Q4"]. */
export function folderPath(meta: Pick<DocMeta, 'category' | 'date'>): string[] {
  const cat = getCategory(meta.category);
  if (!cat.byQuarter) return [cat.folder];
  if (!isValidYmd(meta.date)) throw new Error(`Invalid date (yyyymmdd): ${String(meta.date)}`);
  return [cat.folder, meta.date.slice(0, 4), `Q${quarterOf(meta.date)}`];
}

/** Trùng tên trong cùng thư mục: thêm _2, _3… trước phần mở rộng. */
export function uniqueName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(name)) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) {
    const candidate = `${base}_${i}${ext}`;
    if (!used.has(candidate)) return candidate;
  }
}

const FILE_RE = /^(\d{8})_([a-z0-9_]+)-([a-z0-9_]+)-([a-z0-9_]+?)(?:_(\d+))?\.pdf$/;

/** Đọc ngược meta từ tên file đúng quy tắc (file chưa có appProperties). */
export function parseFileName(fileName: string): NormalizedMeta | null {
  const m = FILE_RE.exec(fileName);
  if (!m || !isValidYmd(m[1])) return null;
  const [, date, name, type, last] = m;
  if (isCategoryId(last) && !getCategory(last).hasDocType) return { category: last, docType: null, type, name, date };
  if (isDocTypeId(last)) return { category: 'hop_dong_va_hoa_don', docType: last, type, name, date };
  return null;
}

// ---------- appProperties ----------
// Drive giới hạn 124 byte cho mỗi cặp key+value; mọi giá trị ở đây đều là slug ASCII ≤ 60 ký tự.
export const APP_PROP = {
  marker: 'docvault',
  category: 'dvCategory',
  docType: 'dvDocType',
  type: 'dvType',
  name: 'dvName',
  date: 'dvDate',
  year: 'dvYear',
  quarter: 'dvQuarter',
} as const;

export function toAppProperties(meta: DocMeta): Record<string, string> {
  const n = normalizeMeta(meta);
  const props: Record<string, string> = {
    [APP_PROP.marker]: '1',
    [APP_PROP.category]: n.category,
    [APP_PROP.type]: n.type,
    [APP_PROP.name]: n.name,
    [APP_PROP.date]: n.date,
    [APP_PROP.year]: n.date.slice(0, 4),
    [APP_PROP.quarter]: `Q${quarterOf(n.date)}`,
  };
  if (n.docType) props[APP_PROP.docType] = n.docType;
  return props;
}

export function fromAppProperties(props: Record<string, string> | undefined | null): NormalizedMeta | null {
  if (!props || props[APP_PROP.marker] !== '1') return null;
  const category = props[APP_PROP.category];
  const date = props[APP_PROP.date];
  if (!isCategoryId(category) || !isValidYmd(date)) return null;
  const docType = props[APP_PROP.docType];
  return {
    category,
    docType: isDocTypeId(docType) ? docType : null,
    type: props[APP_PROP.type] || TYPE_FALLBACK,
    name: props[APP_PROP.name] || NAME_FALLBACK,
    date,
  };
}
