// Chế độ offline: Google Drive + Sheets "giả" chạy ngay trong trình duyệt, lưu vào một thư mục trên máy.
// DriveClient / AccountingClient không đổi gì — chỉ thay hàm fetch (createLocalGoogle().fetch).
//
//  - Thư mục / file Drive  ↔ thư mục / file thật trong thư mục đã chọn (id = "l:" + đường dẫn tương đối)
//  - File Google Sheets    ↔ file <tên>.xlsx — mở, sửa được bằng Excel; app đọc lại khi file đổi trên đĩa
//  - appProperties, mô tả, sheetId, định dạng cột ↔ file ẩn .docvault-local.json ở thư mục gốc
//
// Excel đang mở file thì không ghi được: trả lỗi 423 kèm hướng dẫn đóng file. File bị sửa ngoài app
// kể từ lần đọc gần nhất: trả 409 để người dùng tải lại (không ghi đè lên thay đổi trong Excel).
import { FOLDER_MIME } from '../drive.ts';
import { buildXlsx, XLSX_MIME, type XlsxCell, type XlsxSheet } from '../xlsx.ts';
import { readXlsx } from '../xlsx-read.ts';
import { apiError, applyBatch, jsonResponse, ModelError, newBook, parseA1, parseMultipart, parseQ, readRange, sheetsMeta, SPREADSHEET_MIME_G, type ModelBook, type ModelSheet, type NumberFormatKind } from './model.ts';

/** Kho file theo đường dẫn tương đối ("a/b/c.pdf"; thư mục gốc là ""). */
export interface LocalBackend {
  /** Tên thư mục gốc (hiển thị) */
  readonly name: string;
  /** Liệt kê đệ quy (bỏ file / thư mục ẩn bắt đầu bằng "." và file khoá "~$" của Office) */
  scan(): Promise<LocalEntry[]>;
  read(path: string): Promise<Uint8Array | null>;
  /** Thời điểm sửa (ms), null nếu không có */
  stat(path: string): Promise<number | null>;
  /** Ghi đè; trả thời điểm sửa mới. File đang bị chương trình khác khoá thì ném LocalLockedError. */
  write(path: string, data: Uint8Array): Promise<number>;
  mkdir(path: string): Promise<void>;
  remove(path: string): Promise<void>;
}
export interface LocalEntry {
  path: string;
  kind: 'file' | 'dir';
  modified: number;
  size?: number;
}
export class LocalLockedError extends Error {}

export const LOCAL_META_FILE = '.docvault-local.json';
export const LOCAL_API_BASE = 'https://local.docvault';
export const LOCAL_SHEETS_BASE = 'https://sheets.local.docvault';
/** Đường dẫn của file trong chế độ offline: link nội bộ của app, mở bằng route #/local-file/… */
export const localFileLink = (path: string) => `#/local-file/${encodeURI(path)}`;

interface MetaEntry {
  mimeType?: string;
  appProperties?: Record<string, string>;
  description?: string;
  trashed?: boolean;
  createdTime?: string;
  /** Sổ .xlsx: tên tab → sheetId (Excel không lưu sheetId của Google) */
  sheetIds?: Record<string, number>;
  /** Sổ .xlsx: tên tab → cột → định dạng số */
  formats?: Record<string, Record<number, NumberFormatKind>>;
}
interface Meta {
  version: 1;
  files: Record<string, MetaEntry>;
}

interface Node {
  id: string;
  path: string;
  name: string; // tên trên Drive (sổ: không có đuôi .xlsx)
  mimeType: string;
  parentId: string;
  modified: number;
  size?: number;
}

const ROOT = 'l:';
const idOf = (path: string) => ROOT + path;
const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
/** Tên file hợp lệ trên Windows */
const safeName = (name: string) => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || 'file';

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf', xml: 'application/xml', json: 'application/json', xlsx: XLSX_MIME, png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  txt: 'text/plain', csv: 'text/csv', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const mimeOfName = (name: string) => MIME_BY_EXT[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** Lỗi trả về cho DriveClient (thông báo hiện thẳng cho người dùng). */
const LOCKED_MSG = (name: string) => `File ${name} đang mở trong Excel nên app chưa ghi được. Đóng file trong Excel (lưu lại nếu có sửa) rồi làm lại.`;
const CHANGED_MSG = (name: string) => `File ${name} vừa được sửa bên ngoài app (Excel). Bấm "↻ Tải lại" để đọc bản mới rồi làm lại.`;

export interface LocalGoogle {
  fetch: typeof fetch;
  apiBase: string;
  sheetsApiBase: string;
  rootId: string;
  rootName: string;
  /** Đường dẫn tương đối của một file theo id (để hiển thị) */
  pathOf(id: string): string | null;
  /** Đọc nội dung file theo đường dẫn tương đối (route #/local-file/…) */
  readFile(path: string): Promise<{ data: Uint8Array; mimeType: string; name: string } | null>;
}

export async function createLocalGoogle(backend: LocalBackend): Promise<LocalGoogle> {
  const nodes = new Map<string, Node>();
  const byPath = new Map<string, Node>();
  const meta: Meta = await (async () => {
    try {
      const raw = await backend.read(LOCAL_META_FILE);
      const m = raw ? JSON.parse(new TextDecoder().decode(raw)) : null;
      if (m && m.version === 1 && m.files) return m as Meta;
    } catch {
      /* hỏng thì dựng lại */
    }
    return { version: 1, files: {} };
  })();
  const metaOf = (path: string) => (meta.files[path] ??= {});
  const saveMeta = async () => {
    // bỏ mục của file không còn
    for (const p of Object.keys(meta.files)) if (!nodeByPath(p)) delete meta.files[p];
    await backend.write(LOCAL_META_FILE, new TextEncoder().encode(JSON.stringify(meta, null, 1)));
  };

  const nodeByPath = (path: string) => byPath.get(path);
  const addNode = (path: string, kind: 'file' | 'dir', modified: number, size?: number): Node => {
    const name = baseOf(path);
    const m = meta.files[path];
    let mimeType = kind === 'dir' ? FOLDER_MIME : m?.mimeType ?? mimeOfName(name);
    let driveName = name;
    if (mimeType === SPREADSHEET_MIME_G) driveName = name.replace(/\.xlsx$/i, '');
    else if (kind === 'file' && /\.xlsx$/i.test(name) && m?.sheetIds) mimeType = SPREADSHEET_MIME_G;
    const n: Node = { id: idOf(path), path, name: driveName, mimeType, parentId: idOf(dirOf(path)), modified, size };
    nodes.set(n.id, n);
    byPath.set(path, n);
    return n;
  };

  const rootNode: Node = { id: ROOT, path: '', name: backend.name, mimeType: FOLDER_MIME, parentId: '', modified: Date.now() };
  nodes.set(ROOT, rootNode);
  byPath.set('', rootNode);
  for (const e of await backend.scan()) addNode(e.path, e.kind, e.modified, e.size);

  const view = (n: Node) => {
    const m = meta.files[n.path] ?? {};
    const iso = new Date(n.modified || Date.now()).toISOString();
    return {
      id: n.id,
      name: n.name,
      mimeType: n.mimeType,
      parents: n.parentId ? [n.parentId] : [],
      trashed: !!m.trashed,
      appProperties: m.appProperties,
      description: m.description,
      createdTime: m.createdTime ?? iso,
      modifiedTime: iso,
      size: n.size !== undefined ? String(n.size) : undefined,
      webViewLink: localFileLink(n.path),
      capabilities: { canEdit: true },
    };
  };
  const qview = (n: Node) => ({ ...view(n), parents: [n.parentId] });

  /** Mọi thao tác ghi chạy lần lượt. */
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = chain.then(fn, fn);
    chain = p.catch(() => undefined);
    return p;
  };

  const uniquePath = (dir: string, name: string) => {
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let p = join(dir, name);
    for (let k = 2; nodeByPath(p); k++) p = join(dir, `${stem} (${k})${ext}`);
    return p;
  };

  /** Ghi file; Excel đang mở (có file khoá ~$…) hoặc ghi lỗi → LocalLockedError. */
  const writeFile = async (path: string, data: Uint8Array): Promise<number> => {
    const name = baseOf(path);
    if (/\.xlsx?$/i.test(name)) {
      const dir = dirOf(path);
      const locks = [`~$${name}`, `~$${name.slice(2)}`];
      for (const l of locks) if ((await backend.stat(join(dir, l))) !== null) throw new LocalLockedError(LOCKED_MSG(name));
    }
    try {
      return await backend.write(path, data);
    } catch (e) {
      if (e instanceof LocalLockedError) throw e;
      throw new LocalLockedError(/\.xlsx?$/i.test(name) ? LOCKED_MSG(name) : `Không ghi được file ${name}: ${(e as Error).message}`);
    }
  };

  // ---------- sổ .xlsx ----------
  const books = new Map<string, { book: ModelBook; modified: number }>();

  function bookToXlsx(b: ModelBook): Uint8Array {
    const sheets: XlsxSheet[] = b.sheets.map((s) => {
      const widths: number[] = [];
      const rows: XlsxCell[][] = s.rows.map((row, r) =>
        Array.from({ length: row?.length ?? 0 }, (_, c) => {
          const cell = row[c];
          const v = cell ? (cell.f !== undefined ? `=${cell.f.replace(/^=/, '')}` : cell.v) : undefined;
          const len = v === undefined ? 0 : String(v).length;
          widths[c] = Math.min(50, Math.max(widths[c] ?? 8, len + 2));
          if (r === 0) return v === undefined ? null : { v, s: 'bold' as const };
          const fmt = s.numFormats?.[c];
          return fmt && typeof v === 'number' ? { v, s: fmt } : v;
        }),
      );
      for (const [c, f] of Object.entries(s.numFormats ?? {})) if (f === 'date' || f === 'datetime') widths[Number(c)] = Math.max(widths[Number(c)] ?? 0, f === 'date' ? 12 : 17);
      return { name: s.title, rows, widths: Array.from(widths, (w) => w ?? 8), freezeRows: s.rows.length ? 1 : 0 };
    });
    return buildXlsx(sheets.length ? sheets : [{ name: 'Sheet1', rows: [] }]);
  }

  async function xlsxToBook(n: Node, data: Uint8Array | null): Promise<ModelBook> {
    const m = metaOf(n.path);
    const ids = (m.sheetIds ??= {});
    const b = newBook(n.id);
    if (!data || !data.length) return b;
    const read = await readXlsx(data);
    if (!read.length) return b;
    const used = new Set(read.map((s) => ids[s.name]).filter((x) => x !== undefined));
    let next = 1000;
    b.sheets = read.map((rs, i): ModelSheet => {
      let id = ids[rs.name];
      if (id === undefined) {
        if (i === 0 && !used.has(0)) id = 0;
        else {
          while (used.has(next)) next++;
          id = next;
        }
        used.add(id);
        ids[rs.name] = id;
      }
      return {
        sheetId: id,
        title: rs.name,
        rows: rs.rows.map((row) => row.map((v) => (v === '' ? (undefined as never) : { v }))),
        protected: 0,
        validations: 0,
        formats: 0,
        numFormats: m.formats?.[rs.name] ? { ...m.formats[rs.name] } : undefined,
      };
    });
    return b;
  }

  /** Sổ hiện tại; đọc lại từ đĩa nếu file đổi (Excel vừa lưu). */
  async function loadBook(n: Node): Promise<{ book: ModelBook; modified: number }> {
    const disk = (await backend.stat(n.path)) ?? 0;
    const cached = books.get(n.id);
    if (cached && cached.modified === disk) return cached;
    const entry = { book: await xlsxToBook(n, await backend.read(n.path)), modified: disk };
    books.set(n.id, entry);
    return entry;
  }

  async function saveBook(n: Node, book: ModelBook): Promise<void> {
    const modified = await writeFile(n.path, bookToXlsx(book));
    n.modified = modified;
    books.set(n.id, { book, modified });
    const m = metaOf(n.path);
    m.sheetIds = Object.fromEntries(book.sheets.map((s) => [s.title, s.sheetId]));
    m.formats = Object.fromEntries(book.sheets.filter((s) => s.numFormats).map((s) => [s.title, s.numFormats!]));
    await saveMeta();
  }

  // ---------- Sheets API ----------
  const sheetsFetch = async (url: URL, method: string, body: string): Promise<Response> => {
    const m = /^\/v4\/spreadsheets\/([^/:]+)(?::batchUpdate|\/values\/(.+))?$/.exec(url.pathname);
    if (!m) return apiError(404, 'not found');
    const n = nodes.get(decodeURIComponent(m[1]));
    if (!n || n.mimeType !== SPREADSHEET_MIME_G || meta.files[n.path]?.trashed) return apiError(404, 'Requested entity was not found.');
    const fileName = baseOf(n.path);

    if (url.pathname.endsWith(':batchUpdate') && method === 'POST') {
      return serial(async () => {
        const cached = books.get(n.id);
        const disk = (await backend.stat(n.path)) ?? 0;
        if (cached && cached.modified !== disk) {
          books.delete(n.id);
          return apiError(409, CHANGED_MSG(fileName), 'conflict');
        }
        const { book } = await loadBook(n);
        const { requests } = JSON.parse(body);
        const { book: next, replies } = applyBatch(book, requests);
        await saveBook(n, next);
        return jsonResponse(200, { spreadsheetId: n.id, replies });
      });
    }
    const { book } = await loadBook(n);
    if (m[2] && method === 'GET') {
      const range = decodeURIComponent(m[2]);
      const r = parseA1(book, range);
      if (!r) return apiError(400, `Unable to parse range: ${range}`);
      const values = readRange(r, (_s, _i, c) => (c.f !== undefined ? `=${c.f.replace(/^=/, '')}` : c.v ?? ''));
      return jsonResponse(200, { range, majorDimension: 'ROWS', values });
    }
    if (method === 'GET') return jsonResponse(200, sheetsMeta(book));
    return apiError(404, 'not found');
  };

  // ---------- Drive API ----------
  async function createNode(metaIn: Record<string, any>, data?: Uint8Array): Promise<Node> {
    const parent = nodes.get(metaIn.parents?.[0] ?? ROOT);
    if (!parent || parent.mimeType !== FOLDER_MIME) throw new ModelError('Không tìm thấy thư mục cha.', 404);
    const mime = String(metaIn.mimeType || mimeOfName(metaIn.name || ''));
    const name = safeName(String(metaIn.name || 'Untitled'));
    let n: Node;
    if (mime === FOLDER_MIME) {
      const existing = nodeByPath(join(parent.path, name));
      const path = existing && existing.mimeType === FOLDER_MIME ? existing.path : uniquePath(parent.path, name);
      await backend.mkdir(path);
      n = nodeByPath(path) ?? addNode(path, 'dir', Date.now());
    } else if (mime === SPREADSHEET_MIME_G) {
      const path = uniquePath(parent.path, `${name}.xlsx`);
      metaOf(path).mimeType = SPREADSHEET_MIME_G;
      const book = newBook(idOf(path));
      n = addNode(path, 'file', 0);
      await saveBook(n, book);
    } else {
      const path = uniquePath(parent.path, name);
      const modified = await writeFile(path, data ?? new Uint8Array());
      n = addNode(path, 'file', modified, data?.length ?? 0);
      if (metaIn.mimeType) metaOf(path).mimeType = mime;
    }
    const m = metaOf(n.path);
    m.createdTime ??= new Date().toISOString();
    if (metaIn.appProperties) m.appProperties = { ...m.appProperties, ...metaIn.appProperties };
    if (metaIn.description) m.description = metaIn.description;
    await saveMeta();
    return n;
  }

  const driveFetch = async (url: URL, method: string, raw: Uint8Array, contentType: string): Promise<Response> => {
    const p = url.pathname;
    if (p === '/drive/v3/files' && method === 'GET') {
      const pred = parseQ(url.searchParams.get('q') || '');
      let list = [...nodes.values()].filter((n) => n.id !== ROOT).map(qview).filter(pred);
      const order = url.searchParams.get('orderBy') || '';
      if (/modifiedTime/.test(order)) list.sort((a, b) => a.modifiedTime.localeCompare(b.modifiedTime));
      else if (/name/.test(order)) list.sort((a, b) => a.name.localeCompare(b.name));
      if (/desc/.test(order)) list = list.reverse();
      return jsonResponse(200, { files: list });
    }
    if (p === '/drive/v3/files' && method === 'POST') {
      return serial(async () => jsonResponse(200, view(await createNode(JSON.parse(new TextDecoder().decode(raw))))));
    }
    if (p === '/upload/drive/v3/files' && method === 'POST') {
      const { meta: m, media } = parseMultipart(raw, contentType);
      return serial(async () => jsonResponse(200, view(await createNode(m, media))));
    }
    const up = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(p);
    if (up && method === 'PATCH') {
      const n = nodes.get(decodeURIComponent(up[1]));
      if (!n || n.mimeType === FOLDER_MIME) return apiError(404, 'File not found');
      return serial(async () => {
        n.modified = await writeFile(n.path, raw);
        n.size = raw.length;
        books.delete(n.id);
        return jsonResponse(200, view(n));
      });
    }
    if (/^\/drive\/v3\/files\/[^/]+\/permissions$/.test(p)) {
      return apiError(400, 'Bản offline không chia sẻ được: sổ nằm trên máy này. Hãy gửi file Excel hoặc dùng bản Google Drive để chia sẻ.', 'offline');
    }
    const m = /^\/drive\/v3\/files\/([^/]+)$/.exec(p);
    if (m) {
      const n = nodes.get(decodeURIComponent(m[1]));
      if (!n) return apiError(404, 'File not found');
      if (method === 'GET' && url.searchParams.get('alt') === 'media') {
        const data = await backend.read(n.path);
        return data ? new Response(data as BodyInit) : apiError(404, 'File not found');
      }
      if (method === 'GET') return jsonResponse(200, view(n));
      if (method === 'PATCH') {
        const patch = raw.length ? JSON.parse(new TextDecoder().decode(raw)) : {};
        return serial(async () => {
          const me = metaOf(n.path);
          if (patch.trashed !== undefined) me.trashed = !!patch.trashed;
          if (patch.appProperties) me.appProperties = { ...me.appProperties, ...patch.appProperties };
          if (patch.description !== undefined) me.description = patch.description;
          if (patch.name && patch.name !== n.name && n.mimeType !== FOLDER_MIME) {
            // đổi tên = chép sang tên mới rồi xoá file cũ (id giữ nguyên trong phiên này)
            const ext = n.mimeType === SPREADSHEET_MIME_G ? '.xlsx' : '';
            const to = uniquePath(dirOf(n.path), safeName(patch.name) + ext);
            const data = (await backend.read(n.path)) ?? new Uint8Array();
            n.modified = await writeFile(to, data);
            await backend.remove(n.path);
            meta.files[to] = me;
            delete meta.files[n.path];
            byPath.delete(n.path);
            byPath.set(to, n);
            n.path = to;
            n.name = patch.name;
            books.delete(n.id);
          }
          await saveMeta();
          return jsonResponse(200, view(n));
        });
      }
    }
    return apiError(404, `not found ${method} ${p}`);
  };

  const fetchImpl = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const method = (init.method || 'GET').toUpperCase();
    const b = init.body;
    const raw = b instanceof Blob ? new Uint8Array(await b.arrayBuffer()) : typeof b === 'string' ? new TextEncoder().encode(b) : b instanceof Uint8Array ? b : new Uint8Array();
    try {
      if (url.origin === LOCAL_SHEETS_BASE) return await sheetsFetch(url, method, new TextDecoder().decode(raw));
      return await driveFetch(url, method, raw, new Headers(init.headers).get('content-type') || '');
    } catch (e) {
      if (e instanceof LocalLockedError) return apiError(423, e.message, 'locked');
      if (e instanceof ModelError) return apiError(e.status, e.message);
      return apiError(400, (e as Error).message || 'Lỗi đọc / ghi file trên máy.');
    }
  };

  return {
    fetch: fetchImpl as typeof fetch,
    apiBase: LOCAL_API_BASE,
    sheetsApiBase: LOCAL_SHEETS_BASE,
    rootId: ROOT,
    rootName: backend.name,
    pathOf: (id) => nodes.get(id)?.path ?? null,
    async readFile(path) {
      const n = nodeByPath(path);
      const data = await backend.read(path);
      if (!data) return null;
      return { data, name: baseOf(path), mimeType: n && n.mimeType !== SPREADSHEET_MIME_G ? n.mimeType : mimeOfName(path) };
    },
  };
}

/** Kho đã có dữ liệu của app (file metadata .docvault-local.json)? */
export async function hasLocalStore(backend: LocalBackend): Promise<boolean> {
  return (await backend.stat(LOCAL_META_FILE)) !== null;
}

/** Chép toàn bộ kho (file, thư mục, metadata) sang kho khác — dùng khi chuyển sổ dùng thử ra thư mục trên máy. id giữ nguyên (theo đường dẫn). */
export async function copyLocalStore(from: LocalBackend, to: LocalBackend): Promise<number> {
  let n = 0;
  for (const e of await from.scan()) {
    if (e.kind === 'dir') {
      await to.mkdir(e.path);
      continue;
    }
    const data = await from.read(e.path);
    if (!data) continue;
    await to.write(e.path, data);
    n++;
  }
  const meta = await from.read(LOCAL_META_FILE);
  if (meta) await to.write(LOCAL_META_FILE, meta);
  return n;
}

// ---------- kho trong bộ nhớ (kiểm thử) ----------
export function createMemoryBackend(name = 'May_nay'): LocalBackend & { files: Map<string, { data: Uint8Array; modified: number }>; dirs: Set<string>; locked: Set<string> } {
  const files = new Map<string, { data: Uint8Array; modified: number }>();
  const dirs = new Set<string>();
  const locked = new Set<string>();
  let clock = Date.UTC(2026, 0, 1);
  const ensureDirs = (path: string) => {
    for (let d = dirOf(path); d; d = dirOf(d)) dirs.add(d);
  };
  return {
    name,
    files,
    dirs,
    locked,
    async scan() {
      const hidden = (p: string) => p.split('/').some((s) => (s.startsWith('.') && s !== '.data') || s.startsWith('~$'));
      return [
        ...[...dirs].filter((p) => !hidden(p)).map((path) => ({ path, kind: 'dir' as const, modified: 0 })),
        ...[...files].filter(([p]) => !hidden(p)).map(([path, f]) => ({ path, kind: 'file' as const, modified: f.modified, size: f.data.length })),
      ];
    },
    async read(path) {
      return files.get(path)?.data ?? null;
    },
    async stat(path) {
      return files.get(path)?.modified ?? null;
    },
    async write(path, data) {
      if (locked.has(path)) throw new LocalLockedError('locked');
      ensureDirs(path);
      const modified = (clock += 1000);
      files.set(path, { data: data.slice(), modified });
      return modified;
    },
    async mkdir(path) {
      dirs.add(path);
      ensureDirs(path);
    },
    async remove(path) {
      files.delete(path);
    },
  };
}
