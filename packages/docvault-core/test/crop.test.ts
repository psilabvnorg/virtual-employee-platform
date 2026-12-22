import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FULL_QUAD, type Pixels, type Quad, cropSize, findPaper, isUsableQuad, orderQuad, rotateQuad, warpQuad } from '../src/index.ts';

const px = (width: number, height: number, at: (x: number, y: number) => number): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.fill(at(x, y), (y * width + x) * 4, (y * width + x) * 4 + 4);
  return { data, width, height };
};
const blank = (width: number, height: number): Pixels => ({ data: new Uint8ClampedArray(width * height * 4), width, height });
const Q: Quad = [{ x: 0.2, y: 0.1 }, { x: 0.8, y: 0.2 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.8 }];

test('orderQuad: thứ tự nào cũng về trên trái → trên phải → dưới phải → dưới trái', () => {
  assert.deepEqual(orderQuad([Q[2], Q[0], Q[3], Q[1]]), Q);
});

test('isUsableQuad: loại tứ giác bắt chéo, lõm, quá nhỏ', () => {
  assert.ok(isUsableQuad(Q));
  assert.ok(isUsableQuad(FULL_QUAD));
  assert.ok(!isUsableQuad([Q[1], Q[0], Q[2], Q[3]]));
  assert.ok(!isUsableQuad([Q[0], Q[1], { x: 0.3, y: 0.3 }, Q[3]]));
  assert.ok(!isUsableQuad([{ x: 0, y: 0 }, { x: 0.05, y: 0 }, { x: 0.05, y: 0.05 }, { x: 0, y: 0.05 }]));
});

test('rotateQuad: xoay 4 lần về như cũ và giữ đúng thứ tự góc', () => {
  assert.ok(isUsableQuad(rotateQuad(Q)));
  let r = Q;
  for (let i = 0; i < 4; i++) r = rotateQuad(r);
  r.forEach((p, i) => assert.ok(Math.hypot(p.x - Q[i].x, p.y - Q[i].y) < 1e-9));
});

test('warpQuad: cả ảnh thì giữ nguyên từng điểm', () => {
  const src = px(16, 12, (x, y) => x * 10 + y);
  const out = blank(16, 12);
  warpQuad(src, FULL_QUAD, out);
  assert.equal(out.data[(5 * 16 + 7) * 4], src.data[(5 * 16 + 7) * 4]);
});

test('warpQuad: tờ giấy trắng méo phối cảnh trên nền đen → chữ nhật toàn trắng', () => {
  const W = 200;
  const inside = (x: number, y: number) =>
    Q.every((a, i) => {
      const b = Q[(i + 1) % 4];
      return (b.x - a.x) * (y / W - a.y) - (b.y - a.y) * (x / W - a.x) >= 0;
    });
  const src = px(W, W, (x, y) => (inside(x + 0.5, y + 0.5) ? 255 : 0));
  const size = cropSize(Q, W, W);
  const out = blank(size.width, size.height);
  warpQuad(src, Q, out);
  let dark = 0;
  for (let y = 3; y < out.height - 3; y++) for (let x = 3; x < out.width - 3; x++) if (out.data[(y * out.width + x) * 4] < 250) dark++;
  assert.equal(dark, 0);
});

test('cropSize: không vượt maxDim, giữ tỉ lệ', () => {
  assert.deepEqual(cropSize(FULL_QUAD, 3000, 4000, 2000), { width: 1500, height: 2000 });
});

test('findPaper: nhận 4 góc tờ giấy nghiêng có chữ trên nền tối; không chắc thì trả null', () => {
  const W = 240;
  const H = 320;
  const inside = (x: number, y: number) =>
    Q.every((a, i) => {
      const b = Q[(i + 1) % 4];
      return (b.x - a.x) * (y / H - a.y) - (b.y - a.y) * (x / W - a.x) >= 0;
    });
  const paper = px(W, H, (x, y) => (!inside(x, y) ? 60 + ((x * 7 + y * 3) % 30) : y % 9 === 0 && x > 90 && x < 150 ? 60 : 215));
  const q = findPaper(paper)!;
  assert.ok(q);
  q.forEach((p, i) => assert.ok(Math.hypot(p.x - Q[i].x, p.y - Q[i].y) < 0.03, `góc ${i}`));
  assert.equal(findPaper(px(W, H, () => 200)), null); // không có mép
  assert.equal(findPaper(px(W, H, (x, y) => (Math.hypot(x - 120, y - 160) < 90 ? 230 : 50))), null); // cái đĩa tròn
});

test('findPaper: bàn trắng, bóng đổ nửa tờ, giấy kín khung', () => {
  const W = 240;
  const H = 320;
  const inside = (x: number, y: number) =>
    Q.every((a, i) => {
      const b = Q[(i + 1) % 4];
      return (b.x - a.x) * (y / H - a.y) - (b.y - a.y) * (x / W - a.x) >= 0;
    });
  const close = (q: Quad | null, label: string) => {
    assert.ok(q, label);
    q.forEach((p, i) => assert.ok(Math.hypot(p.x - Q[i].x, p.y - Q[i].y) < 0.04, `${label} góc ${i}: ${p.x},${p.y}`));
  };
  close(findPaper(px(W, H, (x, y) => (inside(x, y) ? 240 : 222))), 'bàn trắng');
  close(findPaper(px(W, H, (x, y) => (inside(x, y) ? 230 : 70) * (x > W / 2 ? 0.6 : 1))), 'bóng đổ');
  assert.equal(findPaper(px(W, H, (x, y) => (y % 12 < 2 && x > 30 && x < 200 ? 60 : 235))), null);
});
