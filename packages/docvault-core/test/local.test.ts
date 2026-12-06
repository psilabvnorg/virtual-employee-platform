// Chế độ offline: Drive + Sheets lưu vào thư mục trên máy, sổ là file .xlsx (src/local).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AccountingClient,
  DriveClient,
  TAB,
  accountingSettingsOf,
  buildJournal,
  buildXlsx,
  crc32,
  createLocalGoogle,
  copyLocalStore,
  createMemoryBackend,
  hasLocalStore,
  financialStatements,
  fiscalYear,
  loadConfig,
  readXlsx,
  saveAccountingSettings,
  uploadInvoiceFile,
  unzip,
  type LocalBackend,
} from '../src/index.ts';
import { datasetA } from './accounting-fixtures.ts';

async function open(backend: LocalBackend) {
  const g = await createLocalGoogle(backend);
  const drive = new DriveClient({ getToken: () => 'local', apiBase: g.apiBase, fetch: g.fetch, retries: 0 });
  const acc = new AccountingClient(drive, { sheetsApiBase: g.sheetsApiBase });
  acc.user = 'offline';
  return { g, drive, acc };
}

/** ZIP nén deflate (như Excel lưu) — để thử bộ đọc với file không phải do app ghi. */
async function zipDeflate(files: [string, Uint8Array][]): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const comp = new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const n = new TextEncoder().encode(name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, 8, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, comp.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, n.length, true);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(10, 8, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, comp.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, n.length, true);
    cd.setUint32(42, offset, true);
    chunks.push(new Uint8Array(local.buffer), n, comp);
    central.push(new Uint8Array(cd.buffer), n);
    offset += 30 + n.length + comp.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Uint8Array(await new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[]).arrayBuffer());
}

test('đọc .xlsx kiểu Excel: deflate, sharedStrings, rich text, ô bỏ trống, boolean', async () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  const xlsx = await zipDeflate([
    ['xl/workbook.xml', enc(`<workbook xmlns:r="r"><sheets><sheet name="A &amp; B" sheetId="1" r:id="rId1"/></sheets></workbook>`)],
    ['xl/_rels/workbook.xml.rels', enc(`<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>`)],
    ['xl/sharedStrings.xml', enc(`<sst><si><t>Tên</t></si><si><r><t>Công </t></r><r><rPr/><t xml:space="preserve">ty A</t></r></si></sst>`)],
    [
      'xl/worksheets/sheet1.xml',
      enc(`<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="b"><v>1</v></c></row><row r="2" spans="1:3"/><row r="3"><c r="B3" t="s"><v>1</v></c><c r="C3" s="2"><v>46037</v></c></row></sheetData></worksheet>`),
    ],
  ]);
  const [s] = await readXlsx(xlsx);
  assert.equal(s.name, 'A & B');
  assert.deepEqual(s.rows, [['Tên', '', true], [], ['', 'Công ty A', 46037]]);
  // file do app ghi (ZIP store) đọc lại được
  const own = await readXlsx(buildXlsx([{ name: 'X', rows: [['a', 1, true, { v: 46037, s: 'date' }]] }]));
  assert.deepEqual(own[0].rows, [['a', 1, true, 46037]]);
});

test('offline: tạo sổ → file So_ke_toan.xlsx trên máy, ghi bộ dữ liệu A, mở lại cho cùng BCTC', async () => {
  const backend = createMemoryBackend('Cong_ty');
  const { drive, acc, g } = await open(backend);
  const folder = await drive.findOrCreateFolder('Ke_toan', g.rootId);
  const ds = datasetA();
  const file = await acc.createBook(folder, ds.company);
  assert.ok(backend.files.has('Ke_toan/So_ke_toan.xlsx'), [...backend.files.keys()].join(', '));
  assert.equal(file.name, 'So_ke_toan');
  await saveAccountingSettings(drive, g.rootId, { spreadsheetId: file.id, folderId: folder });

  await acc.append(file.id, 'shareholders', ds.shareholders as never);
  await acc.append(file.id, 'contributions', ds.contributions as never);
  for (const inv of ds.invoices) await acc.addInvoice(file.id, inv);
  await acc.append(file.id, 'payments', ds.payments as never);
  await acc.append(file.id, 'assets', ds.assets as never);
  await acc.append(file.id, 'prepaids', ds.prepaids as never);
  await acc.append(file.id, 'others', ds.others as never);
  const up = await uploadInvoiceFile(drive, g.rootId, ds.invoices[0], new TextEncoder().encode('<HDon/>'), 'xml');
  assert.match(g.pathOf(up.id)!, /^Ke_toan\/2026\/Q1\/Hoa_don_vao\/.+\.xml$/);
  assert.equal(up.webViewLink, `#/local-file/${encodeURI(g.pathOf(up.id)!)}`);

  // file .xlsx có đủ tab, cột ngày có định dạng ngày
  const sheets = await readXlsx(backend.files.get('Ke_toan/So_ke_toan.xlsx')!.data);
  for (const t of Object.values(TAB)) assert.ok(sheets.some((s) => s.name === t), `thiếu tab ${t}`);
  const files = await unzip(backend.files.get('Ke_toan/So_ke_toan.xlsx')!.data);
  assert.ok([...files.keys()].some((k) => k.startsWith('xl/worksheets/') && /s="9"/.test(new TextDecoder().decode(files.get(k)!))), 'không có ô định dạng ngày');

  // "tắt máy, mở lại": dựng lại từ đĩa
  const again = await open(backend);
  const settings = accountingSettingsOf(await loadConfig(again.drive, again.g.rootId))!;
  assert.equal(settings.spreadsheetId, file.id);
  assert.equal((await again.acc.findBook())!.id, file.id);
  const book = await again.acc.readBook(settings.spreadsheetId);
  assert.equal(book.invoices.length, ds.invoices.length);
  const y = fiscalYear(2026);
  const a = buildJournal({ ...ds, items: [], stockMoves: [], opening: [] }, { through: y.to });
  const b = buildJournal(book, { through: y.to });
  assert.equal(b.entries.length, a.entries.length);
  assert.deepEqual(
    financialStatements(book, b.index, y).balance.rows.map((r) => r.values),
    financialStatements({ ...ds, items: [], stockMoves: [], opening: [] }, a.index, y).balance.rows.map((r) => r.values),
  );
  assert.equal(await again.acc.role(file.id), 'accountant');
});

test('offline: sửa trong Excel thì app đọc bản mới; Excel đang mở thì báo đóng file; sửa ngoài giữa chừng thì báo tải lại', async () => {
  const backend = createMemoryBackend();
  const { drive, acc, g } = await open(backend);
  const ds = datasetA();
  const file = await acc.createBook(g.rootId, ds.company);
  const path = 'So_ke_toan.xlsx';

  // người dùng mở Excel, đổi tên công ty, lưu (Excel nén deflate)
  const sheets = await readXlsx(backend.files.get(path)!.data);
  const co = sheets.find((s) => s.name === TAB.company)!;
  const row = co.rows.findIndex((r) => r[0] === 'name');
  co.rows[row][1] = 'Công ty sửa trong Excel';
  const rebuilt = await unzip(buildXlsx(sheets.map((s) => ({ name: s.name, rows: s.rows }))));
  await backend.write(path, await zipDeflate([...rebuilt]));
  assert.equal((await acc.readCompany(file.id)).name, 'Công ty sửa trong Excel');
  // ghi tiếp vẫn được (đã đọc bản mới)
  await acc.append(file.id, 'shareholders', ds.shareholders as never);

  // Excel đang mở file (có file khoá ~$)
  await backend.write(`~$${path}`, new Uint8Array([1]));
  await assert.rejects(acc.append(file.id, 'contributions', ds.contributions as never), (e: Error & { status?: number }) => e.status === 423 && /đang mở trong Excel/.test(e.message));
  backend.files.delete(`~$${path}`);
  // ghi thất bại thì sổ không đổi
  assert.equal((await acc.readBook(file.id)).contributions.length, 0);

  // đọc xong, ai đó sửa file ngoài app, rồi app ghi → 409, không ghi đè
  await acc.readBook(file.id);
  const before = backend.files.get(path)!.data;
  await backend.write(path, before);
  await assert.rejects(
    drive.request('POST', `${g.sheetsApiBase}/v4/spreadsheets/${encodeURIComponent(file.id)}:batchUpdate`, { json: { requests: [] } }),
    (e: Error & { status?: number }) => e.status === 409,
  );
  await acc.append(file.id, 'contributions', ds.contributions as never);
  assert.equal((await acc.readBook(file.id)).contributions.length, ds.contributions.length);

  // chia sẻ không có ở bản offline
  await assert.rejects(acc.shareWith([file.id], 'gd@example.com'), /offline/);
});

test('offline: chép sổ dùng thử sang thư mục khác, mở lại đúng sổ', async () => {
  const trial = createMemoryBackend('dung_thu');
  const { drive, acc, g } = await open(trial);
  const folder = await drive.findOrCreateFolder('Ke_toan', g.rootId);
  const ds = datasetA();
  const file = await acc.createBook(folder, ds.company);
  await saveAccountingSettings(drive, g.rootId, { spreadsheetId: file.id, folderId: folder });
  await acc.append(file.id, 'shareholders', ds.shareholders as never);

  const desk = createMemoryBackend('HopDongOnline');
  assert.equal(await hasLocalStore(desk), false);
  await copyLocalStore(trial, desk);
  assert.equal(await hasLocalStore(desk), true);
  const moved = await open(desk);
  const settings = accountingSettingsOf(await loadConfig(moved.drive, moved.g.rootId))!;
  assert.equal(settings.spreadsheetId, file.id);
  const book = await moved.acc.readBook(settings.spreadsheetId);
  assert.equal(book.company.name, ds.company.name);
  assert.equal(book.shareholders.length, ds.shareholders.length);
});
