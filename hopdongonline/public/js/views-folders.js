'use strict';
/* Thư mục: xem thư mục lưu trữ trên Google Drive, bắt đầu từ thư mục gốc (PSI_DOCS, dùng chung với app Doc Vault).
   Chỉ xem: bấm thư mục để vào, bấm tệp để mở trên Drive. Đường dẫn nằm trên URL (#/folders?p=id1.id2…) nên nút
   Back của trình duyệt lùi đúng một cấp. Quyền drive.file: chỉ thấy tệp / thư mục do phần mềm và app Doc Vault tạo. */

const FOLDER_NAMES_KEY = 'hdo-folder-names';
const folderNames = (() => {
  try {
    return new Map(Object.entries(JSON.parse(sessionStorage.getItem(FOLDER_NAMES_KEY) || '{}')));
  } catch {
    return new Map();
  }
})();
const rememberFolder = (id, name) => {
  folderNames.set(id, name);
  try { sessionStorage.setItem(FOLDER_NAMES_KEY, JSON.stringify(Object.fromEntries(folderNames))); } catch {}
};

async function viewFolders(root, params, query) {
  const d = await api('GET', '/gdrive').catch(() => null);
  const page = (body) => {
    root.innerHTML = `<div class="page-h"><div><h1>Thư mục</h1>
      <div class="sub">Thư mục lưu trữ trên Google Drive, dùng chung với app Doc Vault trên điện thoại.</div></div>
      <div class="actions" data-el="actions"></div></div>${body}`;
  };

  // Chưa kết nối Drive, hoặc (bản lite) phiên Google đã hết hạn: cần bấm để đăng nhập lại.
  const needConnect = (msg) => {
    page(`<div class="card" style="max-width:560px">
      <p style="margin-top:0">${esc(msg)}</p>
      ${
        HDO.lite && d && d.configured
          ? '<button class="btn google" data-act="connect"><span class="g-logo">G</span>Đăng nhập với Google</button>'
          : HDO.lite
            ? '<p class="small muted" style="margin:0">Trang này chưa được cấu hình đăng nhập Google (<code>googleClientId</code> trong <code>public/js/config.js</code>).</p>'
            : '<a class="btn primary" href="#/settings">Kết nối ở Thiết lập</a>'
      }</div>`);
    const b = $('[data-act=connect]', root);
    if (b) b.onclick = () => busy(b, async () => { await dvSession(true); viewFolders(root, params, query); });
  };
  if (!d || !d.connected) return needConnect('Chưa kết nối Google Drive.');
  let drive, rootId, rootName;
  try {
    ({ drive, rootId, rootName } = await dvDrive(false));
  } catch (err) {
    return needConnect(HDO.lite ? 'Phiên đăng nhập Google đã hết hạn. Đăng nhập lại để xem thư mục.' : err.message);
  }
  rememberFolder(rootId, rootName);

  // Đường dẫn từ thư mục gốc tới thư mục đang xem.
  const ids = [rootId, ...String(query.p || '').split('.').filter((x) => /^[\w-]+$/.test(x) && x !== rootId)];
  const current = ids[ids.length - 1];
  await Promise.all(
    ids.filter((id) => !folderNames.has(id)).map(async (id) => rememberFolder(id, (await drive.getFile(id, 'id,name')).name))
  ).catch(() => {});
  const href = (path) => withQuery('#/folders', { p: path.slice(1).join('.') });

  page(`<div class="card">
      <nav class="crumbs">${ids
        .map((id, i) =>
          i === ids.length - 1
            ? `<b>${esc(folderNames.get(id) || '…')}</b>`
            : `<a href="${esc(href(ids.slice(0, i + 1)))}">${esc(folderNames.get(id) || '…')}</a>`
        )
        .join('<span class="sep">/</span>')}</nav>
      <div data-el="list"><div class="muted small" style="padding:12px 0">Đang tải…</div></div>
    </div>`);
  $('[data-el=actions]', root).innerHTML = `${ids.length > 1 ? `<a class="btn" href="${esc(href(ids.slice(0, -1)))}">← Lên một cấp</a>` : ''}
    <a class="btn" href="https://drive.google.com/drive/folders/${esc(current)}" target="_blank" rel="noopener"><span class="dt-ico drive"></span>Mở trên Drive</a>`;

  let files;
  try {
    files = await drive.listAll(`${DocVault.qstr(current)} in parents and trashed=false`, { fields: 'id,name,mimeType,webViewLink,modifiedTime,size' });
  } catch (err) {
    $('[data-el=list]', root).innerHTML = `<div class="banner warn small">${esc(err.message)}</div>`;
    return;
  }
  const isFolder = (f) => f.mimeType === DocVault.FOLDER_MIME;
  // Thư mục trước; năm / quý / tệp (tên bắt đầu bằng ngày) mới nhất trước.
  files.sort((a, b) => isFolder(b) - isFolder(a) || b.name.localeCompare(a.name, 'vi', { numeric: true }));
  files.filter(isFolder).forEach((f) => rememberFolder(f.id, f.name));
  $('[data-el=list]', root).innerHTML = files.length
    ? `<table class="t folder-list"><thead><tr><th>Tên</th><th class="nowrap">Sửa lần cuối</th><th class="right">Dung lượng</th></tr></thead><tbody>${files
        .map((f) => {
          const link = isFolder(f) ? href([...ids, f.id]) : f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`;
          return `<tr><td><a href="${esc(link)}" ${isFolder(f) ? '' : 'target="_blank" rel="noopener"'} class="fl-name">
              <span class="dt-ico ${isFolder(f) ? 'folder' : f.mimeType === 'application/pdf' ? 'pdf' : 'doc'}"></span>${esc(f.name)}</a></td>
            <td class="nowrap muted small">${esc(fmtDateTime(f.modifiedTime))}</td>
            <td class="right nowrap muted small">${isFolder(f) || !f.size ? '—' : fmtSize(Number(f.size))}</td></tr>`;
        })
        .join('')}</tbody></table>`
    : '<div class="muted small" style="padding:12px 0">Thư mục trống.</div>';
}
