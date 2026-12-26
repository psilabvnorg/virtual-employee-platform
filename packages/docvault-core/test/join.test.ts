import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DriveClient, FOLDER_MIME, JoinError, ROOT_PROP, joinUrl, openSharedRoot, parseJoinUrl } from '../src/index.ts';
import { createFakeDrive } from './fake-drive.ts';

const client = (fake: ReturnType<typeof createFakeDrive>) =>
  new DriveClient({ getToken: () => 'good', apiBase: 'https://fake.test', fetch: fake.fetch, retries: 0 });

const ID = '1AbCdEfGhIjKlMnOpQ';

test('link mời: tạo rồi đọc lại', () => {
  const url = joinUrl('https://virtual-employee-platform.vercel.app', { id: ID, name: 'PSI_DOCS Cty A & B' }, 'Chủ A');
  assert.equal(url, `https://virtual-employee-platform.vercel.app/online-contract/?join=${ID}&n=PSI_DOCS+Cty+A+%26+B&from=Ch%E1%BB%A7+A`);
  assert.deepEqual(parseJoinUrl(url), { rootId: ID, name: 'PSI_DOCS Cty A & B', from: 'Chủ A' });
  // có khoảng trắng / xuống dòng khi dán từ Zalo
  assert.equal(parseJoinUrl(`  ${url}\n`)?.rootId, ID);
});

test('link mời: nhận cả link thư mục Drive và ID trần; còn lại là null', () => {
  assert.deepEqual(parseJoinUrl(`https://drive.google.com/drive/folders/${ID}?usp=sharing`), { rootId: ID });
  assert.deepEqual(parseJoinUrl(`https://drive.google.com/open?id=${ID}`), { rootId: ID });
  assert.deepEqual(parseJoinUrl(ID), { rootId: ID });
  assert.equal(parseJoinUrl(''), null);
  assert.equal(parseJoinUrl('xin chào'), null);
  assert.equal(parseJoinUrl('https://example.com/'), null);
  assert.equal(parseJoinUrl('https://x.vn/?join=<script>'), null);
});

test('mở thư mục theo link: có quyền / chỉ xem / chưa được mời / không phải thư mục', async () => {
  const fake = createFakeDrive();
  const d = client(fake);
  const t = new Date().toISOString();
  fake.files.set('co1', {
    id: 'co1', name: 'PSI_DOCS Cty A', mimeType: FOLDER_MIME, parents: ['root'], trashed: false, appProperties: { [ROOT_PROP]: '1' },
    createdTime: t, modifiedTime: t, ownedByMe: false, owners: [{ emailAddress: 'Chu@ctya.vn', displayName: 'Chủ A' }],
  });
  const r = await openSharedRoot(d, 'co1');
  assert.deepEqual([r.id, r.name, r.ownerEmail, r.ownerName, r.canEdit, r.owner], ['co1', 'PSI_DOCS Cty A', 'chu@ctya.vn', 'Chủ A', true, false]);

  fake.files.get('co1')!.readOnly = true;
  assert.equal((await openSharedRoot(d, 'co1')).canEdit, false);

  await assert.rejects(openSharedRoot(d, 'khong_co_quyen_1'), (e: unknown) => e instanceof JoinError && e.kind === 'not_invited');

  const mine = await d.createRoot('PSI_DOCS');
  assert.equal((await openSharedRoot(d, mine.id)).owner, true);

  fake.files.set('file1', { id: 'file1', name: 'a.pdf', mimeType: 'application/pdf', parents: ['root'], trashed: false, createdTime: t, modifiedTime: t });
  await assert.rejects(openSharedRoot(d, 'file1'), (e: unknown) => e instanceof JoinError && e.kind === 'not_root');
});
