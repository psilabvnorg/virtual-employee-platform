// Kho file cho chế độ offline trên Chrome / Edge máy tính: File System Access API (thư mục người dùng chọn).
import { LocalLockedError, type LocalBackend, type LocalEntry } from './google.ts';

// Kiểu tối giản (lib DOM của TypeScript chưa có đủ phần lặp / quyền của API này).
interface FsFile {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: BlobPart): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>;
}
interface FsDir {
  readonly kind: 'directory';
  readonly name: string;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<FsDir>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FsFile>;
  removeEntry(name: string, opts?: { recursive?: boolean }): Promise<void>;
  values(): AsyncIterable<FsFile | FsDir>;
}

const MAX_ENTRIES = 20000;
const DATA_DIR = '.data';
const MAX_DEPTH = 8;
/** File ẩn / tạm không đưa vào kho — trừ `.data`, nơi app lưu sổ JSON (task5.md). */
const hidden = (name: string) => (name.startsWith('.') && name !== DATA_DIR) || name.startsWith('~$') || name === 'node_modules' || name === '$RECYCLE.BIN';

export function isFsAccessSupported(): boolean {
  return typeof globalThis !== 'undefined' && typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

export function fsAccessBackend(rootHandle: unknown): LocalBackend {
  const root = rootHandle as FsDir;
  const split = (path: string) => path.split('/').filter(Boolean);

  async function dirAt(segments: string[], create: boolean): Promise<FsDir | null> {
    let d = root;
    for (const s of segments) {
      try {
        d = await d.getDirectoryHandle(s, { create });
      } catch {
        return null;
      }
    }
    return d;
  }
  async function fileAt(path: string, create = false): Promise<FsFile | null> {
    const segs = split(path);
    const name = segs.pop();
    if (!name) return null;
    const d = await dirAt(segs, create);
    if (!d) return null;
    try {
      return await d.getFileHandle(name, { create });
    } catch {
      return null;
    }
  }

  return {
    name: root.name,
    async scan() {
      const out: LocalEntry[] = [];
      const walk = async (d: FsDir, prefix: string, depth: number) => {
        for await (const h of d.values()) {
          if (out.length >= MAX_ENTRIES || hidden(h.name)) continue;
          const path = prefix ? `${prefix}/${h.name}` : h.name;
          if (h.kind === 'directory') {
            out.push({ path, kind: 'dir', modified: 0 });
            if (depth < MAX_DEPTH) await walk(h, path, depth + 1);
          } else {
            const f = await h.getFile().catch(() => null);
            out.push({ path, kind: 'file', modified: f?.lastModified ?? 0, size: f?.size });
          }
        }
      };
      await walk(root, '', 0);
      return out;
    },
    async read(path) {
      const h = await fileAt(path);
      if (!h) return null;
      try {
        return new Uint8Array(await (await h.getFile()).arrayBuffer());
      } catch {
        return null;
      }
    },
    async stat(path) {
      const h = await fileAt(path);
      if (!h) return null;
      try {
        return (await h.getFile()).lastModified;
      } catch {
        return null;
      }
    },
    async write(path, data) {
      const h = await fileAt(path, true);
      if (!h) throw new Error(`Không tạo được file ${path}`);
      let w;
      try {
        w = await h.createWritable();
        await w.write(data as BlobPart);
        await w.close();
      } catch (e) {
        await w?.abort?.().catch(() => undefined);
        // Windows: Excel giữ file → đổi tên file tạm .crswap thất bại
        throw new LocalLockedError((e as Error).message || 'locked');
      }
      return (await h.getFile()).lastModified;
    },
    async mkdir(path) {
      await dirAt(split(path), true);
    },
    async remove(path) {
      const segs = split(path);
      const name = segs.pop();
      const d = await dirAt(segs, false);
      if (d && name) await d.removeEntry(name).catch(() => undefined);
    },
  };
}
