// Tìm tài liệu chỉ bằng Drive API: lọc theo appProperties (category, năm, quý, loại giấy tờ, type)
// rồi lọc tiếp theo tên ngay trên máy. Không cần backend.
import { type DriveClient, type DriveFile, FOLDER_MIME, qstr } from './drive.ts';
import { APP_PROP, type NormalizedMeta, fromAppProperties, parseFileName, slugify } from './naming.ts';
import type { CategoryId, DocTypeId } from './taxonomy.ts';

export interface SearchFilters {
  category?: CategoryId | '';
  year?: string | number | '';
  quarter?: 1 | 2 | 3 | 4 | '' | string;
  docType?: DocTypeId | '';
  type?: string;
  /** Tìm theo tên (không phân biệt dấu, hoa thường). */
  text?: string;
}

export interface SearchHit {
  id: string;
  name: string;
  webViewLink: string;
  createdTime?: string;
  size?: number;
  meta: NormalizedMeta | null;
}

const prop = (key: string, value: string) => `appProperties has { key=${qstr(key)} and value=${qstr(value)} }`;

/** Câu truy vấn Drive (q) cho bộ lọc. Tên không đưa vào q vì Drive chỉ khớp tiền tố từ. */
export function buildSearchQuery(f: SearchFilters): string {
  const parts = [prop(APP_PROP.marker, '1'), 'trashed=false', `mimeType != ${qstr(FOLDER_MIME)}`];
  if (f.category) parts.push(prop(APP_PROP.category, f.category));
  if (f.year) parts.push(prop(APP_PROP.year, String(f.year)));
  if (f.quarter) parts.push(prop(APP_PROP.quarter, `Q${String(f.quarter).replace(/^Q/i, '')}`));
  if (f.docType) parts.push(prop(APP_PROP.docType, f.docType));
  const type = slugify(f.type);
  if (type) parts.push(prop(APP_PROP.type, type));
  return parts.join(' and ');
}

/** Tên file / meta có khớp chuỗi tìm kiếm không (mọi từ đều phải xuất hiện). */
export function matchesText(hit: Pick<SearchHit, 'name' | 'meta'>, text?: string): boolean {
  const words = slugify(text, 200).split('_').filter(Boolean);
  if (!words.length) return true;
  const hay = `${slugify(hit.name, 300)}_${hit.meta ? `${hit.meta.name}_${hit.meta.type}` : ''}`;
  return words.every((w) => hay.includes(w));
}

export function toHit(f: DriveFile): SearchHit {
  return {
    id: f.id,
    name: f.name,
    webViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
    createdTime: f.createdTime,
    size: f.size ? Number(f.size) : undefined,
    meta: fromAppProperties(f.appProperties) ?? parseFileName(f.name),
  };
}

/** Mới nhất trước theo ngày trong tên (yyyymmdd), rồi theo thời điểm tải lên. */
export function sortHits(hits: SearchHit[]): SearchHit[] {
  return hits.sort((a, b) => (b.meta?.date ?? '').localeCompare(a.meta?.date ?? '') || (b.createdTime ?? '').localeCompare(a.createdTime ?? ''));
}

export async function searchDocs(drive: DriveClient, filters: SearchFilters, { max = 500 }: { max?: number } = {}): Promise<SearchHit[]> {
  const files = await drive.listAll(buildSearchQuery(filters), {
    fields: 'id,name,webViewLink,createdTime,size,appProperties',
    orderBy: 'createdTime desc',
    max,
  });
  return sortHits(files.map(toHit).filter((h) => matchesText(h, filters.text)));
}
