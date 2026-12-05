// Drive API v3 giả lập trong bộ nhớ, dạng hàm fetch — đủ cho những gì DriveClient dùng.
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
  permissions?: { type: string; role: string; emailAddress?: string }[];
}

const STR = `'((?:\\\\.|[^'\\\\])*)'`;
const unq = (s: string) => s.replace(/\\(.)/g, '$1');

type Pred = (f: FakeFile) => boolean;
/** Bộ phân tích câu truy vấn q (chỉ các mệnh đề app dùng, nối bằng "and"). */
export function parseQ(q: string): Pred {
  const preds: Pred[] = [];
  let rest = q.trim();
  const clauses: [RegExp, (m: RegExpExecArray) => Pred][] = [
    [new RegExp(`^appProperties has \\{ key=${STR} and value=${STR} \\}`), (m) => (f) => f.appProperties?.[unq(m[1])] === unq(m[2])],
    [new RegExp(`^mimeType\\s*(!=|=)\\s*${STR}`), (m) => (f) => (m[1] === '=') === (f.mimeType === unq(m[2]))],
    [new RegExp(`^name\\s*=\\s*${STR}`), (m) => (f) => f.name === unq(m[1])],
    [new RegExp(`^${STR} in parents`), (m) => (f) => f.parents.includes(unq(m[1]))],
    [/^trashed\s*=\s*(true|false)/, (m) => (f) => f.trashed === (m[1] === 'true')],
  ];
  while (rest) {
    const hit = clauses.map(([re, mk]) => [re.exec(rest), mk] as const).find(([m]) => m);
    if (!hit || !hit[0]) throw new Error(`fake-drive: không hiểu truy vấn: ${rest}`);
    preds.push(hit[1](hit[0]));
    rest = rest.slice(hit[0][0].length).replace(/^\s+and\s+/, '').trim();
  }
  return (f) => preds.every((p) => p(f));
}

export function createFakeDrive() {
  const files = new Map<string, FakeFile>();
  let seq = 0;
  let clock = Date.UTC(2026, 0, 1);
  const calls: string[] = [];
  const now = () => new Date((clock += 1000)).toISOString();
  const view = (f: FakeFile) => {
    const { content, readOnly, ...rest } = f;
    return { ...rest, capabilities: { canEdit: !readOnly }, webViewLink: `https://drive.google.com/file/d/${f.id}/view`, size: content ? String(content.length) : undefined };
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
      const ct = new Headers(init.headers).get('content-type') || '';
      const boundary = /boundary=([^;]+)/.exec(ct)![1];
      const text = new TextDecoder('latin1').decode(raw);
      const parts = text.split(`--${boundary}`).slice(1, -1);
      const metaText = parts[0].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
      const meta = JSON.parse(new TextDecoder().decode(Uint8Array.from(metaText, (c) => c.charCodeAt(0))));
      const media = parts[1].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
      const t = now();
      const f: FakeFile = {
        id: `f${++seq}`, name: meta.name, mimeType: meta.mimeType, parents: meta.parents ?? ['root'], trashed: false,
        appProperties: meta.appProperties, description: meta.description, content: Uint8Array.from(media, (c) => c.charCodeAt(0)), createdTime: t, modifiedTime: t,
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
    const perm = /^\/drive\/v3\/files\/([^/]+)\/permissions$/.exec(p);
    if (perm && method === 'POST') {
      const f = files.get(decodeURIComponent(perm[1]));
      if (!f) return json(404, { error: { code: 404, message: 'File not found' } });
      if (f.readOnly) return json(403, { error: { code: 403, message: 'The user does not have sufficient permissions for this file.', errors: [{ reason: 'insufficientFilePermissions' }] } });
      const body = JSON.parse(new TextDecoder().decode(raw));
      (f.permissions ??= []).push(body);
      return json(200, { id: `p${f.permissions.length}`, ...body });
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
