import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DriveClient, FOLDER_MIME, MemoryPersist, ROOT_PROP, addMember, openJsonBook, driveUser, listMembers, removeMember, rootAccess, setMemberRole, sharedRoots } from '../src/index.ts';
import { createFakeDrive } from './fake-drive.ts';

const client = (fake: ReturnType<typeof createFakeDrive>) =>
  new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: fake.fetch, retries: 0 });

test('chủ mời / đổi quyền / thu hồi quyền nhân viên trên thư mục gốc', async () => {
  const fake = createFakeDrive();
  const d = client(fake);
  const root = await d.createRoot('PSI_DOCS');

  const a = await addMember(d, root.id, ' NV1@Gmail.com ', 'writer', { message: 'Mời vào sổ' });
  assert.equal(a.email, 'nv1@gmail.com');
  assert.equal(fake.files.get(root.id)!.writersCanShare, false, 'nhân viên không chia sẻ tiếp được');
  await addMember(d, root.id, 'sep@gmail.com', 'reader');
  // mời lại cùng email → chỉ đổi quyền, không tạo permission mới
  await addMember(d, root.id, 'nv1@gmail.com', 'reader');
  let ms = await listMembers(d, root.id);
  assert.deepEqual(ms.map((m) => [m.email, m.role]), [['me@example.com', 'owner'], ['nv1@gmail.com', 'reader'], ['sep@gmail.com', 'reader']]);
  assert.equal(fake.files.get(root.id)!.permissions!.length, 2);

  const nv1 = ms.find((m) => m.email === 'nv1@gmail.com')!;
  await setMemberRole(d, root.id, nv1, 'writer');
  await assert.rejects(setMemberRole(d, root.id, ms[0], 'reader'), /chủ sở hữu/);
  await removeMember(d, root.id, ms.find((m) => m.email === 'sep@gmail.com')!);
  ms = await listMembers(d, root.id);
  assert.deepEqual(ms.map((m) => [m.email, m.role]), [['me@example.com', 'owner'], ['nv1@gmail.com', 'writer']]);
  await assert.rejects(addMember(d, root.id, 'khong-phai-email', 'writer'), /Email không hợp lệ/);

  assert.deepEqual(await driveUser(d), { email: 'me@example.com', name: 'Tôi', photo: undefined });
  const acc = await rootAccess(d, root.id);
  assert.equal(acc.owner && acc.canEdit && acc.canShare, true);
});

test('nhân viên: thấy thư mục công ty được chia sẻ, thư mục của mình vẫn đứng trước', async () => {
  const fake = createFakeDrive();
  const d = client(fake);
  const t = new Date().toISOString();
  fake.files.set('co1', {
    id: 'co1', name: 'PSI_DOCS', mimeType: FOLDER_MIME, parents: ['root'], trashed: false, appProperties: { [ROOT_PROP]: '1' },
    createdTime: t, modifiedTime: '2099-01-01T00:00:00.000Z', ownedByMe: false, owners: [{ emailAddress: 'Chu@Cty.vn', displayName: 'Chủ' }],
  });
  const mine = await d.createRoot('PSI_DOCS');
  assert.deepEqual((await d.findRoots()).map((f) => f.id), [mine.id, 'co1']);
  assert.equal((await d.ensureRoot()).id, mine.id);
  const shared = await sharedRoots(d);
  assert.deepEqual(shared.map((s) => [s.id, s.ownerEmail, s.canEdit]), [['co1', 'chu@cty.vn', true]]);
  const acc = await rootAccess(d, 'co1');
  assert.equal(acc.owner, false);
  assert.equal(acc.canShare, false);
  fake.files.get('co1')!.readOnly = true;
  assert.equal((await rootAccess(d, 'co1')).canEdit, false);
});

test('mở sổ trong thư mục công ty: không lấy nhầm sổ trong thư mục riêng của nhân viên', async () => {
  const fake = createFakeDrive();
  const d = client(fake);
  const mine = await d.createRoot('PSI_DOCS');
  const own = await openJsonBook(d, mine.id, { persistFor: () => new MemoryPersist(), today: '20261219', demo: false });
  const t = new Date().toISOString();
  fake.files.set('co1', {
    id: 'co1', name: 'PSI_DOCS Cty', mimeType: FOLDER_MIME, parents: ['root'], trashed: false, appProperties: { [ROOT_PROP]: '1' },
    createdTime: t, modifiedTime: t, ownedByMe: false,
  });
  const co = await openJsonBook(d, 'co1', { persistFor: () => new MemoryPersist(), today: '20261219', demo: false });
  assert.notEqual(co.settings.bookId, own.settings.bookId);
  assert.equal(co.created, true);
  assert.match(fake.pathOf(co.settings.spreadsheetId), /^PSI_DOCS Cty\/\.data\/book-/);
  // mở lại thư mục riêng: vẫn là sổ cũ của mình
  const again = await openJsonBook(d, mine.id, { persistFor: () => new MemoryPersist(), today: '20261219' });
  assert.equal(again.settings.bookId, own.settings.bookId);
});
