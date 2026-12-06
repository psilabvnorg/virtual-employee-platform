// Đọc file Excel .xlsx (chỉ giá trị ô) — không thư viện ngoài, chạy trong trình duyệt và Node ≥ 18.
// Đọc được file do buildXlsx() ghi (ZIP "store") lẫn file Excel / LibreOffice lưu lại (ZIP deflate, sharedStrings).
// Giải nén deflate bằng DecompressionStream('deflate-raw') có sẵn trong Chrome / Edge / Firefox / Safari mới và Node.

export type XlsxReadValue = string | number | boolean;
export interface XlsxReadSheet {
  name: string;
  /** rows[r][c]; ô trống là '' (cuối dòng không có ô trống thừa) */
  rows: XlsxReadValue[][];
}

export class XlsxReadError extends Error {}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new XlsxReadError('Trình duyệt này không giải nén được file Excel (cần Chrome / Edge mới).');
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Đọc các file trong ZIP theo central directory. */
export async function unzip(data: Uint8Array): Promise<Map<string, Uint8Array>> {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new XlsxReadError('File không phải Excel .xlsx (không đọc được ZIP).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new XlsxReadError('File Excel bị hỏng (ZIP).');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(data.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = data.subarray(start, start + csize);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, await inflateRaw(raw));
    // phương thức khác: bỏ qua (không gặp trong .xlsx)
  }
  return out;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export function xmlDecode(s: string): string {
  return s
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
      e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? _,
    )
    .replace(/_x([0-9A-F]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? xmlDecode(m[1]) : undefined;
};

/** Ghép mọi <t>…</t> (kể cả rich text <r><t>…</t></r>), bỏ phiên âm <rPh>. */
function textOf(xml: string): string {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let s = '';
  for (const m of clean.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) s += m[1] ? xmlDecode(m[1]) : '';
  return s;
}

function colOf(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

export async function readXlsx(data: Uint8Array): Promise<XlsxReadSheet[]> {
  const files = await unzip(data);
  const text = (name: string) => {
    const f = files.get(name);
    return f ? new TextDecoder().decode(f) : '';
  };
  const wb = text('xl/workbook.xml');
  if (!wb) throw new XlsxReadError('File Excel thiếu xl/workbook.xml.');
  const rels = new Map<string, string>();
  for (const m of text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id');
    const target = attr(m[0], 'Target');
    if (id && target) rels.set(id, resolvePath('xl/workbook.xml', target));
  }
  const shared: string[] = [];
  for (const m of text('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) shared.push(m[1] ? textOf(m[1]) : '');

  const sheets: XlsxReadSheet[] = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name') ?? '';
    const rid = attr(m[0], 'r:id') ?? attr(m[0], 'id');
    const path = rid ? rels.get(rid) : undefined;
    const xml = path ? text(path) : '';
    const rows: XlsxReadValue[][] = [];
    let nextRow = 0;
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rAttr = attr(rm[0].slice(0, rm[0].indexOf('>') + 1), 'r');
      const r = rAttr ? Number(rAttr) - 1 : nextRow;
      nextRow = r + 1;
      const row: XlsxReadValue[] = [];
      let nextCol = 0;
      for (const cm of (rm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const open = `<c${cm[1]}>`;
        const ref = attr(open, 'r');
        const c = ref ? colOf(ref) : nextCol;
        nextCol = c + 1;
        const inner = cm[2] ?? '';
        const t = attr(open, 't') ?? 'n';
        const vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        const v = vm ? xmlDecode(vm[1]) : '';
        let val: XlsxReadValue = '';
        if (t === 's') val = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') val = textOf(/<is>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? '');
        else if (t === 'b') val = v === '1' || v.toLowerCase() === 'true';
        else if (t === 'str' || t === 'e') val = v;
        else if (v !== '') val = Number.isFinite(Number(v)) ? Number(v) : v;
        if (val === '') continue;
        while (row.length < c) row.push('');
        row[c] = val;
      }
      if (!row.length) continue;
      while (rows.length < r) rows.push([]);
      rows[r] = row;
    }
    sheets.push({ name, rows });
  }
  return sheets;
}
