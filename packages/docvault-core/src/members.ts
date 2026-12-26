// Nhân viên dùng chung sổ công ty (chia sẻ thư mục gốc PSI_DOCS qua quyền Google Drive):
//   - Chủ (người tạo thư mục) mời Gmail nhân viên ngay trong app: quyền "Nhập liệu" (Drive: writer) hoặc "Chỉ xem" (reader).
//   - Nhân viên đăng nhập Gmail của họ, chọn "Sổ công ty được chia sẻ cho bạn" → app dùng thư mục gốc của công ty làm nơi lưu
//     (sổ JSON, chứng từ, hợp đồng đều nằm trong đó) — mọi chức năng chạy như của chủ, không cần đường đi riêng.
//   - Quyền thật nằm ở Google Drive: đổi / thu hồi trong app = đổi / xoá permission của thư mục gốc (con thừa kế).
// Dùng được với quyền drive.file vì thư mục gốc do chính app tạo.
import { type DriveClient, DriveError, type DriveFile, FOLDER_MIME, ROOT_PROP, qstr } from './drive.ts';

export type MemberRole = 'owner' | 'writer' | 'reader';

export interface Member {
  /** ID permission trên Drive */
  id: string;
  email: string;
  name?: string;
  photo?: string;
  role: MemberRole;
}

export interface DriveUser {
  email: string;
  name?: string;
  photo?: string;
}

export interface RootAccess {
  /** Mình là chủ thư mục */
  owner: boolean;
  /** Ghi được (chủ hoặc "Nhập liệu") */
  canEdit: boolean;
  /** Quản lý được thành viên (chỉ chủ: nhân viên không được chia sẻ tiếp) */
  canShare: boolean;
  ownerEmail?: string;
  ownerName?: string;
}

export interface SharedRoot {
  id: string;
  name: string;
  url: string;
  ownerEmail?: string;
  ownerName?: string;
  canEdit: boolean;
}

export const MEMBER_ROLE_LABEL: Record<MemberRole, string> = {
  owner: 'Chủ sở hữu',
  writer: 'Nhập liệu',
  reader: 'Chỉ xem',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const enc = encodeURIComponent;

export function normalizeEmail(email: string): string {
  const e = String(email ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(e)) throw new DriveError('Email không hợp lệ.', 400, 'invalid');
  return e;
}

/** Tài khoản Google đang đăng nhập (đọc được với quyền drive.file — dùng ghi "người nhập" vào nhật ký sổ). */
export async function driveUser(drive: DriveClient): Promise<DriveUser | null> {
  const r = await drive.request<{ user?: { emailAddress?: string; displayName?: string; photoLink?: string } }>('GET', '/drive/v3/about?fields=user(emailAddress,displayName,photoLink)');
  const u = r.user;
  return u?.emailAddress ? { email: u.emailAddress.toLowerCase(), name: u.displayName, photo: u.photoLink } : null;
}

type RawPerm = { id: string; type?: string; role?: string; emailAddress?: string; displayName?: string; photoLink?: string; deleted?: boolean };
const roleOf = (r: string | undefined): MemberRole => (r === 'owner' ? 'owner' : r === 'reader' || r === 'commenter' ? 'reader' : 'writer');

/** Những người có quyền vào thư mục gốc (chủ trước, rồi nhập liệu, rồi chỉ xem). */
export async function listMembers(drive: DriveClient, rootId: string): Promise<Member[]> {
  const r = await drive.request<{ permissions?: RawPerm[] }>(
    'GET',
    `/drive/v3/files/${enc(rootId)}/permissions?fields=${enc('permissions(id,type,role,emailAddress,displayName,photoLink,deleted)')}&supportsAllDrives=true&pageSize=100`,
  );
  const order: Record<MemberRole, number> = { owner: 0, writer: 1, reader: 2 };
  return (r.permissions ?? [])
    .filter((p) => p.type === 'user' && p.emailAddress && !p.deleted)
    .map((p) => ({ id: p.id, email: p.emailAddress!.toLowerCase(), name: p.displayName || undefined, photo: p.photoLink || undefined, role: roleOf(p.role) }))
    .sort((a, b) => order[a.role] - order[b.role] || a.email.localeCompare(b.email));
}

/**
 * Mời / đổi quyền một Gmail. Đã có trong danh sách thì chỉ đổi quyền (không gửi lại email mời).
 * Lần mời đầu tiên: tắt "người được sửa chia sẻ tiếp" để nhân viên không tự mời người khác.
 */
export async function addMember(
  drive: DriveClient,
  rootId: string,
  email: string,
  role: Exclude<MemberRole, 'owner'>,
  opts: { message?: string; notify?: boolean } = {},
): Promise<Member> {
  const e = normalizeEmail(email);
  const existing = (await listMembers(drive, rootId)).find((m) => m.email === e);
  if (existing) {
    if (existing.role === 'owner') throw new DriveError('Đây là chủ sở hữu thư mục.', 400, 'invalid');
    return existing.role === role ? existing : setMemberRole(drive, rootId, existing, role);
  }
  await drive.updateMetadata(rootId, { writersCanShare: false }).catch(() => undefined);
  const notify = opts.notify !== false;
  const q = new URLSearchParams({ sendNotificationEmail: String(notify), supportsAllDrives: 'true', fields: 'id,type,role,emailAddress,displayName,photoLink' });
  if (notify && opts.message) q.set('emailMessage', opts.message.slice(0, 1000));
  const p = await drive.request<RawPerm>('POST', `/drive/v3/files/${enc(rootId)}/permissions?${q}`, { json: { type: 'user', role, emailAddress: e } });
  return { id: p.id, email: e, name: p.displayName || undefined, photo: p.photoLink || undefined, role };
}

export async function setMemberRole(drive: DriveClient, rootId: string, member: Pick<Member, 'id' | 'email' | 'role'>, role: Exclude<MemberRole, 'owner'>): Promise<Member> {
  if (member.role === 'owner') throw new DriveError('Không đổi quyền chủ sở hữu được.', 400, 'invalid');
  const p = await drive.request<RawPerm>('PATCH', `/drive/v3/files/${enc(rootId)}/permissions/${enc(member.id)}?supportsAllDrives=true&fields=id,role,emailAddress,displayName`, {
    json: { role },
  });
  return { id: member.id, email: member.email, name: p.displayName || undefined, role: roleOf(p.role ?? role) };
}

/** Thu hồi quyền: nhân viên không mở được sổ / chứng từ của công ty nữa (dữ liệu họ đã nhập vẫn ở lại). */
export async function removeMember(drive: DriveClient, rootId: string, member: Pick<Member, 'id' | 'role'>): Promise<void> {
  if (member.role === 'owner') throw new DriveError('Không xoá chủ sở hữu được.', 400, 'invalid');
  try {
    await drive.request('DELETE', `/drive/v3/files/${enc(rootId)}/permissions/${enc(member.id)}?supportsAllDrives=true`);
  } catch (err) {
    if (!(err instanceof DriveError && err.status === 404)) throw err;
  }
}

type RawRoot = DriveFile & {
  ownedByMe?: boolean;
  owners?: { emailAddress?: string; displayName?: string }[];
  capabilities?: { canEdit?: boolean; canShare?: boolean; canAddChildren?: boolean };
};
const ROOT_FIELDS = 'id,name,webViewLink,modifiedTime,ownedByMe,owners(emailAddress,displayName),capabilities(canEdit,canShare,canAddChildren)';

/** Quyền của mình trên thư mục gốc đang dùng. Bộ giả lập / Drive không trả ownedByMe → coi như của mình. */
export async function rootAccess(drive: DriveClient, rootId: string): Promise<RootAccess> {
  const f = await drive.getFile(rootId, ROOT_FIELDS) as RawRoot;
  const owner = f.ownedByMe !== false;
  const c = f.capabilities ?? {};
  const canEdit = owner || (c.canAddChildren ?? c.canEdit ?? false);
  return { owner, canEdit, canShare: owner, ownerEmail: f.owners?.[0]?.emailAddress?.toLowerCase(), ownerName: f.owners?.[0]?.displayName };
}

/** Thư mục gốc của công ty khác (người khác tạo) đã chia sẻ cho mình. */
export async function sharedRoots(drive: DriveClient): Promise<SharedRoot[]> {
  const { files } = await drive.listFiles(`mimeType=${qstr(FOLDER_MIME)} and appProperties has { key=${qstr(ROOT_PROP)} and value='1' } and trashed=false`, {
    fields: ROOT_FIELDS,
    pageSize: 50,
    orderBy: 'modifiedTime desc',
  });
  return ((files ?? []) as RawRoot[])
    .filter((f) => f.ownedByMe === false)
    .map((f) => ({
      id: f.id,
      name: f.name,
      url: f.webViewLink || `https://drive.google.com/drive/folders/${f.id}`,
      ownerEmail: f.owners?.[0]?.emailAddress?.toLowerCase(),
      ownerName: f.owners?.[0]?.displayName,
      canEdit: f.capabilities?.canAddChildren ?? f.capabilities?.canEdit ?? false,
    }));
}

// ---------------------------------------------------------------------------
// Link mời: chủ gửi link (Zalo, email…) → người nhận bấm, đăng nhập Gmail đã được mời → vào thẳng sổ công ty.
// Link chỉ mang ID thư mục gốc + tên để hiển thị; quyền thật vẫn là permission trên Drive, nên ai cầm link mà
// Gmail chưa được mời thì không mở được gì.
// ---------------------------------------------------------------------------

/** Đường dẫn web (bản lite) nhận link mời: <WEB_APP_URL>online-contract/?join=<id>&n=<tên> */
export const JOIN_PATH = 'online-contract/';

export interface JoinInfo {
  rootId: string;
  /** Tên công ty / thư mục để hiện trước khi đăng nhập (không tin cậy: chỉ để hiển thị) */
  name?: string;
  /** Người mời (để hiển thị) */
  from?: string;
}

// ID Drive: chữ, số, - _. Dán ID trần thì đòi đủ dài (tránh nhận nhầm một từ); trong link thì chỉ cần đúng ký tự.
const ID_RE = /^[A-Za-z0-9_-]{10,128}$/;
const LINK_ID_RE = /^[A-Za-z0-9_-]{2,128}$/;

/** Link mời vào sổ công ty. base: địa chỉ web, ví dụ https://virtual-employee-platform.vercel.app/ */
export function joinUrl(base: string, root: { id: string; name?: string }, from?: string): string {
  const b = base.endsWith('/') ? base : `${base}/`;
  const q = new URLSearchParams({ join: root.id });
  if (root.name) q.set('n', root.name.slice(0, 80));
  if (from) q.set('from', from.slice(0, 80));
  return `${b}${JOIN_PATH}?${q}`;
}

/**
 * Đọc link mời (dán nguyên link, link thư mục Google Drive, hoặc chỉ ID). Không phải link mời → null.
 * Chấp nhận cả link thư mục Drive (drive.google.com/drive/folders/<id>) vì email mời của Google chứa link đó.
 */
export function parseJoinUrl(text: string): JoinInfo | null {
  const s = String(text ?? '').trim();
  if (!s) return null;
  if (ID_RE.test(s)) return { rootId: s };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const join = u.searchParams.get('join') || new URLSearchParams(u.hash.split('?')[1] ?? '').get('join');
  if (join && LINK_ID_RE.test(join)) {
    const name = u.searchParams.get('n') || undefined;
    const from = u.searchParams.get('from') || undefined;
    return { rootId: join, name, from };
  }
  if (!/(^|\.)google\.com$/.test(u.hostname)) return null;
  const folder = /\/folders\/([A-Za-z0-9_-]+)/.exec(u.pathname)?.[1] || (u.searchParams.get('id') ?? '');
  return LINK_ID_RE.test(folder) ? { rootId: folder } : null;
}

/** Lỗi khi mở link mời: Gmail đang đăng nhập không có quyền / link không phải sổ công ty. */
export class JoinError extends DriveError {
  readonly kind: 'not_invited' | 'not_root';
  constructor(message: string, kind: 'not_invited' | 'not_root') {
    super(message, kind === 'not_invited' ? 404 : 400, kind);
    this.name = 'JoinError';
    this.kind = kind;
  }
}

/**
 * Mở thư mục gốc theo ID trong link mời, kiểm tra Gmail đang đăng nhập có quyền.
 * 404 / 403 → JoinError('not_invited'); thư mục không phải thư mục gốc của app → JoinError('not_root').
 */
export async function openSharedRoot(drive: DriveClient, rootId: string): Promise<SharedRoot & { owner: boolean }> {
  let f: RawRoot & { mimeType?: string; trashed?: boolean; appProperties?: Record<string, string> };
  try {
    f = (await drive.getFile(rootId, `${ROOT_FIELDS},mimeType,trashed,appProperties`)) as typeof f;
  } catch (err) {
    if (err instanceof DriveError && (err.status === 404 || err.status === 403)) {
      throw new JoinError('Gmail này chưa được mời vào sổ công ty (hoặc quyền đã bị thu hồi).', 'not_invited');
    }
    throw err;
  }
  if (f.trashed) throw new JoinError('Sổ công ty này đã bị xoá trên Google Drive.', 'not_invited');
  if (f.mimeType && f.mimeType !== FOLDER_MIME) throw new JoinError('Link này không phải link mời vào sổ công ty.', 'not_root');
  const c = f.capabilities ?? {};
  const owner = f.ownedByMe !== false;
  return {
    id: f.id,
    name: f.name,
    url: f.webViewLink || `https://drive.google.com/drive/folders/${f.id}`,
    ownerEmail: f.owners?.[0]?.emailAddress?.toLowerCase(),
    ownerName: f.owners?.[0]?.displayName,
    canEdit: owner || (c.canAddChildren ?? c.canEdit ?? false),
    owner,
  };
}

/** Thư mục gốc của chính mình (không tính thư mục được chia sẻ). */
export async function ownRoots(drive: DriveClient): Promise<DriveFile[]> {
  const { files } = await drive.listFiles(`mimeType=${qstr(FOLDER_MIME)} and appProperties has { key=${qstr(ROOT_PROP)} and value='1' } and trashed=false`, {
    fields: ROOT_FIELDS,
    pageSize: 50,
    orderBy: 'modifiedTime desc',
  });
  return ((files ?? []) as RawRoot[]).filter((f) => f.ownedByMe !== false);
}
