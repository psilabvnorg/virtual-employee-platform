// Commit, op và quy tắc gộp của sổ JSON (task5.md mục 3.1, 5.1, 6.8).
//
// Trạng thái sổ = tập bản ghi {t, id, hlc, data | deleted}. Mỗi op mang HLC của commit chứa nó; bản ghi có HLC lớn
// hơn thắng (last-writer-wins). Áp các commit theo thứ tự bất kỳ đều ra cùng một kết quả.
//   - company: mỗi trường là một bản ghi riêng (id = tên trường) → hai máy sửa hai trường khác nhau giữ được cả hai.
//   - opening: cả bảng là một bản ghi (id "_all"), thay cả bảng.
//   - truncate: xoá mọi bản ghi (trừ company) có HLC nhỏ hơn HLC của commit và nhớ mốc; op đến muộn có HLC nhỏ hơn
//     mốc bị bỏ qua → dữ liệu cũ không "sống lại".

export const STORE_FORMAT = 1;

/** Bảng của sổ JSON. Hoá đơn (purchases / sales) chứa luôn các dòng hàng trong trường `lines`. */
export const STORE_TABLES = [
  'company',
  'shareholders',
  'contributions',
  'purchases',
  'sales',
  'payments',
  'assets',
  'prepaids',
  'others',
  'items',
  'stock',
  'opening',
  'manualEntries',
  'reports',
  /** Tài khoản tiền: tiền mặt / ngân hàng công ty / ngân hàng cá nhân (task6.md §3) */
  'cashAccounts',
  /**
   * File đính kèm khoản thu chi (hoá đơn, hợp đồng…): mỗi file một bản ghi {id, tx, kind, url, name…} → hai máy thêm /
   * xoá file của cùng một khoản không đè nhau. Link chứng từ cũ (docUrl / pdfUrl) vẫn là file hoá đơn đầu tiên.
   * Máy bản cũ không biết bảng này: vẫn giữ và đồng bộ bản ghi, chỉ không hiện.
   */
  'cashFiles',
] as const;
export type StoreTable = (typeof STORE_TABLES)[number];

export type Rec = Record<string, unknown>;

export type Op =
  | { t: StoreTable; op: 'put'; id: string; data: Rec }
  | { t: StoreTable; op: 'del'; id: string }
  /** Ghi một số trường (chỉ dùng cho company) */
  | { t: StoreTable; op: 'patch'; id?: string; data: Rec }
  /** Thay cả bảng không có ID (opening) */
  | { t: StoreTable; op: 'replace'; data: Rec[] }
  | { t: '*'; op: 'truncate' };

export interface LogRow {
  /** ISO */
  at: string;
  user: string;
  action: string;
  detail: string;
}

export interface Commit {
  v: number;
  /** = tên file (không đuôi): c-<hlc>-<seq> */
  id: string;
  hlc: string;
  device: string;
  /** Số thứ tự commit của thiết bị (1, 2, 3…) */
  seq: number;
  user: string;
  source: string;
  /** ISO, giờ máy lúc ghi (chỉ để hiển thị) */
  at: string;
  action: string;
  detail: string;
  ops: Op[];
  /** Nhật ký nhập kèm (chuyển từ Sheets) */
  log?: LogRow[];
}

/** Ghi chứng từ có ngày trong kỳ đã khoá, đến từ máy khác chưa biết là đã khoá (task5.md 5.1). */
export interface LateFlag {
  commitId: string;
  t: StoreTable;
  id: string;
  date: string;
  lockedThrough: string;
  user: string;
  at: string;
  action: string;
}

/** Trạng thái đầy đủ tại một thời điểm (thư mục snapshots/). */
export interface Snapshot {
  v: number;
  hlc: string;
  device: string;
  at: string;
  /** seq lớn nhất (liền mạch từ 1) đã gộp, theo từng thiết bị */
  covers: Record<string, number>;
  truncatedAt: string;
  /**
   * createdTime của file commit mới nhất máy tạo snapshot đã đọc. Máy mới tải snapshot xong chỉ liệt kê commit từ
   * mốc này (trừ độ lệch), không phải liệt kê lại mọi commit từ ngày lập sổ (task6.md 1.2-A). Snapshot cũ: không có.
   */
  cursor?: string;
  /** Commit đã gộp nhưng nằm sau chỗ hổng của `covers` ("<thiết bị>:<seq>") */
  seen?: string[];
  /** Mọi bản ghi, kể cả bia mộ (deleted) */
  records: RecordRow[];
  /** Nhật ký sổ gần nhất */
  log: LogRow[];
}

export interface RecordRow {
  t: StoreTable;
  id: string;
  hlc: string;
  data?: Rec;
  deleted?: boolean;
  /** Người ghi bản ghi này lần cuối (Commit.user — Gmail). Bản ghi cũ / do app bản cũ ghi: không có. */
  by?: string;
}

export interface State {
  /** khoá `${t}/${id}` */
  records: Map<string, RecordRow>;
  truncatedAt: string;
}

export const OPENING_ID = '_all';
export const recKey = (t: string, id: string) => `${t}/${id}`;

export function emptyState(): State {
  return { records: new Map(), truncatedAt: '' };
}

export function commitId(hlc: string, seq: number): string {
  return `c-${hlc}-${seq}`;
}

/** Tên file commit → thiết bị, số thứ tự, HLC. */
export function parseCommitName(name: string): { id: string; hlc: string; device: string; seq: number } | null {
  const m = /^c-([0-9a-f]{12}-[0-9a-f]{3,}-([A-Za-z0-9_]+))-(\d+)(?:\.json)?$/.exec(name);
  return m ? { id: `c-${m[1]}-${m[3]}`, hlc: m[1], device: m[2], seq: Number(m[3]) } : null;
}

export interface ApplyResult {
  /** Bản ghi đã đổi (để ghi xuống máy) */
  changed: RecordRow[];
  /** Khoá bản ghi bị xoá hẳn (truncate) */
  dropped: string[];
  truncated: boolean;
}

function lww(state: State, row: RecordRow, out: ApplyResult): void {
  if (row.t !== 'company' && state.truncatedAt && row.hlc < state.truncatedAt) return;
  const k = recKey(row.t, row.id);
  const cur = state.records.get(k);
  if (cur && cur.hlc > row.hlc) return;
  state.records.set(k, row);
  out.changed.push(row);
}

/** Áp một commit vào trạng thái (sửa tại chỗ). */
export function applyCommit(state: State, commit: Pick<Commit, 'hlc' | 'ops'> & { user?: string }): ApplyResult {
  const out: ApplyResult = { changed: [], dropped: [], truncated: false };
  const hlc = commit.hlc;
  const by = commit.user ? { by: commit.user } : {};
  for (const op of commit.ops) {
    switch (op.op) {
      case 'put':
        lww(state, { t: op.t, id: op.id, hlc, data: op.data, ...by }, out);
        break;
      case 'del':
        lww(state, { t: op.t, id: op.id, hlc, deleted: true, ...by }, out);
        break;
      case 'patch':
        for (const [field, v] of Object.entries(op.data)) {
          if (v === undefined) continue;
          lww(state, op.t === 'company' ? { t: 'company', id: field, hlc, data: { v } } : { t: op.t, id: `${op.id ?? 'main'}.${field}`, hlc, data: { v } }, out);
        }
        break;
      case 'replace':
        lww(state, { t: op.t, id: OPENING_ID, hlc, data: { rows: op.data } }, out);
        break;
      case 'truncate':
        if (hlc <= state.truncatedAt) break;
        state.truncatedAt = hlc;
        out.truncated = true;
        for (const [k, r] of state.records) {
          if (r.t === 'company' || r.hlc >= hlc) continue;
          state.records.delete(k);
          out.dropped.push(k);
        }
        break;
    }
  }
  return out;
}

/** Gộp bản ghi từ snapshot (cũng theo LWW, nên gộp vào máy đã có dữ liệu vẫn đúng). */
export function mergeRecords(state: State, rows: RecordRow[], truncatedAt = ''): ApplyResult {
  const out: ApplyResult = { changed: [], dropped: [], truncated: false };
  if (truncatedAt > state.truncatedAt) {
    state.truncatedAt = truncatedAt;
    out.truncated = true;
    for (const [k, r] of state.records) {
      if (r.t === 'company' || r.hlc >= truncatedAt) continue;
      state.records.delete(k);
      out.dropped.push(k);
    }
  }
  for (const r of rows) lww(state, r, out);
  return out;
}

/** Bản ghi còn sống của một bảng. */
export function liveRows(state: State, t: StoreTable): RecordRow[] {
  const out: RecordRow[] = [];
  for (const r of state.records.values()) if (r.t === t && !r.deleted && r.data) out.push(r);
  return out;
}

export function liveData(state: State, t: StoreTable, id: string): Rec | undefined {
  const r = state.records.get(recKey(t, id));
  return r && !r.deleted ? r.data : undefined;
}

/** JSON với khoá đã sắp xếp — so sánh hai bản ghi không phụ thuộc thứ tự trường. */
function canon(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canon).join(',')}]`;
  if (x && typeof x === 'object')
    return `{${Object.keys(x as Rec)
      .filter((k) => (x as Rec)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon((x as Rec)[k])}`)
      .join(',')}}`;
  return JSON.stringify(x) ?? 'null';
}

export interface RestoreDiff {
  ops: Op[];
  /** Theo bảng: added = dòng lấy lại (hiện không có), removed = dòng bỏ đi (bản sao không có), changed = trả về như cũ */
  tables: Record<string, { added: number; removed: number; changed: number }>;
}

/**
 * Các op đưa trạng thái hiện tại về đúng tập bản ghi `target` (bản sao đầu ngày). Ghi thành commit mới với HLC mới
 * nên thắng mọi bản ghi hiện có (LWW), kể cả bản ghi đã bị truncate; lịch sử commit cũ không bị sửa.
 */
export function restoreDiff(state: State, target: RecordRow[]): RestoreDiff {
  const want = new Map<string, RecordRow>();
  for (const r of target) if (!r.deleted && r.data) want.set(recKey(r.t, r.id), r);
  const ops: Op[] = [];
  const tables: RestoreDiff['tables'] = {};
  const bump = (t: string, k: 'added' | 'removed' | 'changed') => ((tables[t] ??= { added: 0, removed: 0, changed: 0 })[k] += 1);
  for (const [k, r] of want) {
    const cur = state.records.get(k);
    const live = cur && !cur.deleted && cur.data ? cur.data : undefined;
    if (live && canon(live) === canon(r.data)) continue;
    ops.push({ t: r.t, op: 'put', id: r.id, data: r.data! });
    bump(r.t, live ? 'changed' : 'added');
  }
  for (const [k, cur] of state.records) {
    if (cur.deleted || !cur.data || want.has(k)) continue;
    ops.push({ t: cur.t, op: 'del', id: cur.id });
    bump(cur.t, 'removed');
  }
  return { ops, tables };
}

/** Bỏ các trường undefined (JSON không giữ, và để so sánh ổn định). */
export function clean<T extends Rec>(x: T): T {
  const out: Rec = {};
  for (const [k, v] of Object.entries(x)) if (v !== undefined) out[k] = v;
  return out as T;
}
