// Drive API v3 giả lập trong bộ nhớ, dạng hàm fetch — đủ cho những gì DriveClient dùng.
import { parseMultipart, parseQ } from '../src/local/model.ts';
export interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  trashed: boolean;
  appProperties?: Record<string, string>;
  description?: string;
  content?: Uint8Array;
  createdTime: string;
  modifiedTime: string;
  /** Người dùng hiện tại chỉ có quyền xem (giả lập file người khác chia sẻ) */
  readOnly?: boolean;
  permissions?: { id?: string; type: string; role: string; emailAddress?: string }[];
  /** false = thư mục / file người khác tạo rồi chia sẻ cho mình */
  ownedByMe?: boolean;
  owners?: { emailAddress?: string; displayName?: string }[];
  writersCanShare?: boolean;
}

export { parseQ };

export function createFakeDrive() {
  const files = new Map<string, FakeFile>();
  let seq = 0;
  let clock = Date.UTC(2026, 0, 1);
  const calls: string[] = [];
  const now = () => new Date((clock += 1000)).toISOString();
  const view = (f: FakeFile) => {
    const { content, readOnly, ...rest } = f;
    return { ...rest, ownedByMe: f.ownedByMe ?? !readOnly, capabilities: { canEdit: !readOnly }, webViewLink: `https://drive.google.com/file/d/${f.id}/view`, size: content ? String(content.length) : undefined };
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  const fetchImpl = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const method = (init.method || 'GET').toUpperCase();
    calls.push(`${method} ${url.pathname}`);
    const auth = new Headers(init.headers).get('authorization');
    if (auth !== 'Bearer good') return json(401, { error: { code: 401, message: 'Invalid Credentials' } });
    const p = url.pathname;
    const raw = init.body instanceof Blob ? new Uint8Array(await init.body.arrayBuffer()) : typeof init.body === 'string' ? new TextEncoder().encode(init.body) : new Uint8Array();

    if (p === '/drive/v3/files' && method === 'GET') {
      const pred = parseQ(url.searchParams.get('q') || '');
      let list = [...files.values()].filter(pred);
      const order = url.searchParams.get('orderBy') || '';
      if (/desc/.test(order)) list = list.reverse();
      return json(200, { files: list.map(view) });
    }
    if (p === '/drive/v3/files' && method === 'POST') {
      const meta = JSON.parse(new TextDecoder().decode(raw));
      const t = now();
      const f: FakeFile = { id: `f${++seq}`, name: meta.name, mimeType: meta.mimeType, parents: meta.parents ?? ['root'], trashed: false, appProperties: meta.appProperties, createdTime: t, modifiedTime: t };
      files.set(f.id, f);
      return json(200, view(f));
    }
    if (p === '/upload/drive/v3/files' && method === 'POST') {
      const { meta, media } = parseMultipart(raw, new Headers(init.headers).get('content-type') || '');
      const t = now();
      const f: FakeFile = {
        id: `f${++seq}`, name: meta.name, mimeType: meta.mimeType, parents: meta.parents ?? ['root'], trashed: false,
        appProperties: meta.appProperties, description: meta.description, content: media, createdTime: t, modifiedTime: t,
      };
      files.set(f.id, f);
      return json(200, view(f));
    }
    const up = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(p);
    if (up && method === 'PATCH') {
      const f = files.get(decodeURIComponent(up[1]));
      if (!f) return json(404, { error: { code: 404, message: 'File not found' } });
      f.content = raw;
      f.modifiedTime = now();
      return json(200, view(f));
    }
    if (p === '/drive/v3/about' && method === 'GET') return json(200, { user: { emailAddress: 'Me@Example.com', displayName: 'Tôi' } });
    const perm = /^\/drive\/v3\/files\/([^/]+)\/permissions(?:\/([^/]+))?$/.exec(p);
    if (perm) {
      const f = files.get(decodeURIComponent(perm[1]));
      if (!f) return json(404, { error: { code: 404, message: 'File not found' } });
      const denied = () => json(403, { error: { code: 403, message: 'The user does not have sufficient permissions for this file.', errors: [{ reason: 'insufficientFilePermissions' }] } });
      const list = (f.permissions ??= []);
      if (!perm[2] && method === 'GET') return json(200, { permissions: [{ id: 'owner', type: 'user', role: 'owner', emailAddress: 'me@example.com', displayName: 'Tôi' }, ...list] });
      if (f.readOnly) return denied();
      if (!perm[2] && method === 'POST') {
        const body = JSON.parse(new TextDecoder().decode(raw));
        const row = { id: `p${list.length + 1}`, ...body };
        list.push(row);
        return json(200, row);
      }
      const i = list.findIndex((x) => x.id === decodeURIComponent(perm[2] ?? ''));
      if (i < 0) return json(404, { error: { code: 404, message: 'Permission not found' } });
      if (method === 'PATCH') {
        Object.assign(list[i], JSON.parse(new TextDecoder().decode(raw)));
        return json(200, list[i]);
      }
      if (method === 'DELETE') {
        list.splice(i, 1);
        return new Response(null, { status: 204 });
      }
    }
    const m = /^\/drive\/v3\/files\/([^/]+)$/.exec(p);
    if (m) {
      const f = files.get(decodeURIComponent(m[1]));
      if (!f) return json(404, { error: { code: 404, message: 'File not found' } });
      if (method === 'GET' && url.searchParams.get('alt') === 'media') return new Response((f.content ?? new Uint8Array()) as BodyInit);
      if (method === 'GET') return json(200, view(f));
      if (method === 'PATCH') {
        const meta = raw.length ? JSON.parse(new TextDecoder().decode(raw)) : {};
        Object.assign(f, meta, { modifiedTime: now() });
        return json(200, view(f));
      }
    }
    return json(404, { error: { code: 404, message: `not found ${method} ${p}` } });
  };

  return {
    files,
    calls,
    fetch: fetchImpl as typeof fetch,
    pathOf(id: string): string {
      const parts: string[] = [];
      for (let f = files.get(id); f; f = files.get(f.parents[0])) parts.unshift(f.name);
      return parts.join('/');
    },
  };
}
