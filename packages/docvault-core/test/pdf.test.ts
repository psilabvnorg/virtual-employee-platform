import assert from 'node:assert/strict';
import { test } from 'node:test';
import { A4, buildPdf, countPdfPages, isPdfBytes, readExifDate } from '../src/index.ts';

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
// "JPEG" giả: buildPdf chỉ nhúng nguyên byte, không giải mã.
const fakeJpeg = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 7) & 0xff);

test('buildPdf: cấu trúc PDF hợp lệ, bảng xref trỏ đúng vị trí từng đối tượng', () => {
  const pages = [
    { bytes: fakeJpeg(300), width: 1200, height: 1700 },
    { bytes: fakeJpeg(150), width: 1700, height: 1200 },
  ];
  const pdf = buildPdf(pages);
  const text = latin1(pdf);
  assert.ok(isPdfBytes(pdf));
  assert.ok(text.endsWith('%%EOF\n'));
  assert.equal(countPdfPages(pdf), 2);
  assert.match(text, /\/Type \/Pages \/Count 2 \/Kids \[3 0 R 6 0 R\]/);
  // trang dọc A4 cho ảnh dọc, A4 ngang cho ảnh ngang
  assert.ok(text.includes(`/MediaBox [0 0 ${A4[0]} ${A4[1]}]`));
  assert.ok(text.includes(`/MediaBox [0 0 ${A4[1]} ${A4[0]}]`));

  const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)![1]);
  assert.equal(text.slice(startxref, startxref + 4), 'xref');
  const rows = text.slice(startxref).split('\n').slice(2, 2 + 9);
  rows.slice(1).forEach((row, i) => {
    const off = Number(row.slice(0, 10));
    assert.equal(text.slice(off, off + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`, `xref của đối tượng ${i + 1}`);
  });
  // Byte ảnh được nhúng nguyên vẹn, /Length khớp
  const m = /\/Length 300 >>\nstream\n/.exec(text)!;
  const at = m.index + m[0].length;
  assert.deepEqual(pdf.slice(at, at + 300), pages[0].bytes);
});

test('buildPdf: khổ "vừa khít ảnh" coi ảnh là 150 dpi', () => {
  const text = latin1(buildPdf([{ bytes: fakeJpeg(10), width: 1500, height: 3000 }], { pageSize: 'image' }));
  assert.ok(text.includes('/MediaBox [0 0 720 1440]'));
  assert.throws(() => buildPdf([]));
});

// Dựng một JPEG tối thiểu có đoạn APP1/EXIF chứa DateTime (IFD0) và DateTimeOriginal (Exif IFD).
function jpegWithExif({ little, dateTime, original }: { little: boolean; dateTime?: string; original?: string }): Uint8Array {
  const tiff: number[] = [];
  const u16 = (v: number) => (little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
  const u32 = (v: number) => (little ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24] : [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);
  const ifd0Entries = (dateTime ? 1 : 0) + (original ? 1 : 0);
  const ifd0 = 8;
  const ifd0Size = 2 + ifd0Entries * 12 + 4;
  const exifIfd = ifd0 + ifd0Size;
  const exifSize = original ? 2 + 12 + 4 : 0;
  let data = exifIfd + exifSize;
  tiff.push(...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(ifd0));
  tiff.push(...u16(ifd0Entries));
  const blobs: number[][] = [];
  if (dateTime) {
    tiff.push(...u16(0x0132), ...u16(2), ...u32(20), ...u32(data));
    blobs.push(ascii(dateTime));
    data += 20;
  }
  if (original) tiff.push(...u16(0x8769), ...u16(4), ...u32(1), ...u32(exifIfd));
  tiff.push(...u32(0));
  if (original) {
    tiff.push(...u16(1), ...u16(0x9003), ...u16(2), ...u32(20), ...u32(data), ...u32(0));
    blobs.push(ascii(original));
  }
  for (const b of blobs) tiff.push(...b);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
}

test('readExifDate: ưu tiên DateTimeOriginal, cả hai thứ tự byte', () => {
  for (const little of [true, false]) {
    assert.equal(readExifDate(jpegWithExif({ little, dateTime: '2025:01:02 03:04:05', original: '2026:11:24 08:15:00' })), '20261124');
    assert.equal(readExifDate(jpegWithExif({ little, dateTime: '2025:01:02 03:04:05' })), '20250102');
    assert.equal(readExifDate(jpegWithExif({ little, original: '0000:00:00 00:00:00' })), null);
  }
});

test('readExifDate: không phải JPEG hoặc không có EXIF thì trả null', () => {
  assert.equal(readExifDate(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
  assert.equal(readExifDate(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2])), null);
  assert.equal(readExifDate(new Uint8Array()), null);
});

test('buildPdf: pageSize image theo dpi của từng trang (giữ khổ giấy khi nén)', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const text = new TextDecoder('latin1').decode(
    buildPdf([{ bytes: jpeg, width: 600, height: 300, dpi: 300 }, { bytes: jpeg, width: 300, height: 150 }], { pageSize: 'image' }),
  );
  assert.match(text, /\/MediaBox \[0 0 144 72\]/); // 600 px / 300 dpi = 2 inch = 144 pt
  assert.match(text, /\/MediaBox \[0 0 144 72\][\s\S]*\/MediaBox \[0 0 144 72\]/); // mặc định 150 dpi: 300 px = 2 inch
});
