// Sổ công ty dùng chung (docvault-core members.ts): chủ mời Gmail nhân viên, nhân viên chọn thư mục công ty làm nơi lưu.
// Quyền thật nằm trên Google Drive (permission của thư mục gốc PSI_DOCS) — web và điện thoại thấy như nhau.
import { useCallback, useEffect, useState } from 'react';
import {
  type Member,
  type MemberRole,
  type RootAccess,
  type SharedRoot,
  addMember,
  listMembers,
  ownRoots,
  removeMember,
  rootAccess,
  setMemberRole,
  sharedRoots,
} from 'docvault-core';
import { type RootFolder, createRoot, ensureRoot, getDrive, getStoredRoot, isSignedIn, storeRoot } from './drive';
import { clearFolderCache } from './upload';
import { getSettings, listPendingDocs } from './cashbook';

export const WEB_APP_URL = 'https://virtual-employee-platform.vercel.app/';

export interface TeamView {
  root: RootFolder | null;
  access: RootAccess | null;
  members: Member[];
  shared: SharedRoot[];
  loading: boolean;
  error: string;
  reload: () => void;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Thư mục đang dùng, quyền của mình, thành viên (nếu là chủ), sổ công ty khác chia sẻ cho mình. */
export function useTeam(enabled: boolean): TeamView {
  const [state, setState] = useState<Omit<TeamView, 'reload'>>({ root: getStoredRoot(), access: null, members: [], shared: [], loading: false, error: '' });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    if (!enabled || !isSignedIn() || !navigator.onLine) return;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    (async () => {
      const drive = getDrive();
      const root = await ensureRoot();
      const [access, shared] = await Promise.all([rootAccess(drive, root.id), sharedRoots(drive).catch(() => [] as SharedRoot[])]);
      const members = access.canShare ? await listMembers(drive, root.id) : [];
      return { root, access, shared: shared.filter((r) => r.id !== root.id), members };
    })()
      .then((v) => alive && setState({ ...v, loading: false, error: '' }))
      .catch((e) => alive && setState((s) => ({ ...s, loading: false, error: msg(e) })));
    return () => {
      alive = false;
    };
  }, [enabled, tick]);
  return { ...state, reload };
}

export async function inviteMember(rootId: string, email: string, role: Exclude<MemberRole, 'owner'>, message: string): Promise<Member> {
  return addMember(getDrive(), rootId, email, role, { message });
}
export const changeMemberRole = (rootId: string, m: Member, role: Exclude<MemberRole, 'owner'>) => setMemberRole(getDrive(), rootId, m, role);
export const revokeMember = (rootId: string, m: Member) => removeMember(getDrive(), rootId, m);

/**
 * Còn dữ liệu chưa gửi lên sổ đang dùng (commit chưa đồng bộ / chứng từ chờ tải) thì chưa cho đổi sổ:
 * chứng từ chờ sẽ gắn nhầm vào sổ mới.
 */
export async function unsentBeforeSwitch(pendingCommits: number): Promise<number> {
  return pendingCommits + (await listPendingDocs()).length;
}

/** Đổi nơi lưu: thư mục công ty được chia sẻ, hoặc null = về thư mục của mình (chưa có thì tạo). Sau đó tải lại app. */
export async function switchRoot(target: SharedRoot | null): Promise<void> {
  let root: RootFolder;
  if (target) root = { id: target.id, name: target.name, url: target.url };
  else {
    const [own] = await ownRoots(getDrive());
    root = own ? { id: own.id, name: own.name, url: own.webViewLink || `https://drive.google.com/drive/folders/${own.id}` } : await createRoot();
  }
  storeRoot(root);
  clearFolderCache();
  // vị trí sổ nhớ của thư mục cũ: bỏ để lần mở sau tìm sổ trong thư mục mới (dữ liệu sổ cũ vẫn ở trên máy, theo ID sổ)
  if (getSettings()) localStorage.removeItem('cashbook-json');
  localStorage.removeItem('cashbook-company');
  window.location.replace('/ledger');
}
