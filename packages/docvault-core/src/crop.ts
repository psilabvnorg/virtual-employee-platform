// Cắt trang giấy khỏi ảnh chụp: toán hình học thuần (chạy được trong Node, có unit test).
// Toạ độ góc chuẩn hoá 0..1 theo ảnh, gốc ở góc trên trái.

export interface Pt {
  x: number;
  y: number;
}
/** 4 góc tờ giấy, theo chiều kim đồng hồ: trên trái, trên phải, dưới phải, dưới trái. */
export type Quad = [Pt, Pt, Pt, Pt];

export const FULL_QUAD: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** Xếp 4 điểm bất kỳ thành theo chiều kim đồng hồ, bắt đầu từ góc trên trái. */
export function orderQuad(pts: readonly Pt[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4;
  const cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  const ring = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let first = 0;
  ring.forEach((p, i) => {
    if (p.x + p.y < ring[first].x + ring[first].y) first = i;
  });
  return [0, 1, 2, 3].map((i) => ring[(first + i) % 4]) as Quad;
}

/** Tứ giác lồi, đúng chiều và đủ lớn (diện tích so với cả ảnh) để cắt được. */
export function isUsableQuad(q: Quad, minArea = 0.01): boolean {
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) <= 1e-6) return false;
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2 >= minArea;
}

/** Góc sau khi xoay ảnh 90° theo chiều kim đồng hồ. */
export function rotateQuad(q: Quad): Quad {
  const r = q.map((p) => ({ x: 1 - p.y, y: p.x }));
  return [r[3], r[0], r[1], r[2]];
}

/** Khổ ảnh sau khi cắt: theo cạnh dài hơn của mỗi cặp cạnh đối, cạnh lớn nhất không quá `maxDim`. */
export function cropSize(q: Quad, width: number, height: number, maxDim = 2400): { width: number; height: number } {
  const len = (a: Pt, b: Pt) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  const w = Math.max(len(q[0], q[1]), len(q[3], q[2]));
  const h = Math.max(len(q[0], q[3]), len(q[1], q[2]));
  const s = Math.min(1, maxDim / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Làm phẳng vùng trong 4 góc thành hình chữ nhật `out` (phép chiếu phối cảnh, nội suy song tuyến tính), ghi vào out.data. */
export function warpQuad(src: Pixels, q: Quad, out: Pixels): void {
  const [p0, p1, p2, p3] = q.map((p) => ({ x: p.x * src.width - 0.5, y: p.y * src.height - 0.5 }));
  // Hình vuông đơn vị → tứ giác (Heckbert)
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + h * p3.y;

  const { data: s, width: sw } = src;
  const mx = src.width - 1;
  const my = src.height - 1;
  let at = 0;
  for (let j = 0; j < out.height; j++) {
    const v = (j + 0.5) / out.height;
    for (let i = 0; i < out.width; i++, at += 4) {
      const u = (i + 0.5) / out.width;
      const w = g * u + h * v + 1;
      const x = Math.min(mx, Math.max(0, (a * u + b * v + p0.x) / w));
      const y = Math.min(my, Math.max(0, (d * u + e * v + p0.y) / w));
      const x0 = x | 0;
      const y0 = y | 0;
      const fx = x - x0;
      const fy = y - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = x0 < mx ? i00 + 4 : i00;
      const down = y0 < my ? sw * 4 : 0;
      for (let c = 0; c < 3; c++) {
        const top = s[i00 + c] + (s[i10 + c] - s[i00 + c]) * fx;
        const bot = s[i00 + down + c] + (s[i10 + down + c] - s[i00 + down + c]) * fx;
        out.data[at + c] = top + (bot - top) * fy;
      }
      out.data[at + 3] = 255;
    }
  }
}

/**
 * Tìm tờ giấy trong ảnh đã thu nhỏ (cạnh dài ~320 px). Hai cách: theo độ sáng (giấy sáng hơn nền rõ rệt) và theo mép
 * giấy (4 đường thẳng — được cả bàn trắng, bóng đổ). Trả về null khi không chắc để người dùng tự kéo góc.
 */
export function findPaper(img: Pixels): Quad | null {
  const bright = findByBrightness(img);
  const edged = findByEdges(img);
  if (!edged) return bright;
  if (!bright) return edged;
  // Khung theo mép lớn hơn hẳn và bao lấy vùng sáng: vùng sáng chỉ là một phần tờ giấy (nửa kia bị bóng)
  return quadArea(edged) > quadArea(bright) * 1.25 && bright.every((p) => insideQuad(edged, p, 0.04)) ? edged : bright;
}

const quadArea = (q: Quad) => q.reduce((s, a, i) => s + a.x * q[(i + 1) % 4].y - q[(i + 1) % 4].x * a.y, 0) / 2;

function insideQuad(q: Quad, p: Pt, slack: number): boolean {
  return q.every((a, i) => {
    const b = q[(i + 1) % 4];
    return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1) >= -slack;
  });
}

function findByBrightness({ data, width: W, height: H }: Pixels): Quad | null {
  const n = W * H;
  const gray = new Uint8Array(n);
  // Làm mờ 3×3 để chữ và nhiễu không cắt vụn tờ giấy. Kênh nhỏ nhất: giấy trắng cao, gỗ / da màu ấm thấp.
  const raw = new Uint8Array(n);
  for (let i = 0; i < n; i++) raw[i] = Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let sum = 0;
      let cnt = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(H - 1, y + 1); j++)
        for (let i = Math.max(0, x - 1); i <= Math.min(W - 1, x + 1); i++) {
          sum += raw[j * W + i];
          cnt++;
        }
      gray[y * W + x] = sum / cnt;
    }

  const hist = new Array<number>(256).fill(0);
  let total = 0;
  for (let i = 0; i < n; i++) {
    hist[gray[i]]++;
    total += gray[i];
  }
  let best = -1;
  let cut = 0;
  let gap = 0;
  let nLow = 0;
  let sumLow = 0;
  for (let v = 0; v < 255; v++) {
    nLow += hist[v];
    sumLow += v * hist[v];
    if (!nLow || nLow === n) continue;
    const d = (total - sumLow) / (n - nLow) - sumLow / nLow;
    const between = nLow * (n - nLow) * d * d;
    if (between > best) [best, cut, gap] = [between, v, d];
  }
  if (gap < 35) return null; // giấy và nền gần như cùng độ sáng

  // Vùng sáng liền nhau lớn nhất
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  let id = 0;
  let big = 0;
  let bigSize = 0;
  for (let s = 0; s < n; s++) {
    if (label[s] || gray[s] <= cut) continue;
    id++;
    let size = 0;
    let sp = 0;
    stack[sp++] = s;
    label[s] = id;
    const visit = (k: number) => {
      if (label[k] || gray[k] <= cut) return;
      label[k] = id;
      stack[sp++] = k;
    };
    while (sp) {
      const k = stack[--sp];
      size++;
      const x = k % W;
      if (x > 0) visit(k - 1);
      if (x < W - 1) visit(k + 1);
      if (k >= W) visit(k - W);
      if (k < n - W) visit(k + W);
    }
    if (size > bigSize) [big, bigSize] = [id, size];
  }
  if (bigSize < n * 0.08) return null;

  // Góc = điểm xa nhất theo hai đường chéo; diện tích tính theo khoảng trái–phải từng dòng (bỏ qua lỗ do chữ, con dấu)
  const ext = [Infinity, -Infinity, -Infinity, Infinity];
  const at: Pt[] = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }];
  let filled = 0;
  for (let y = 0; y < H; y++) {
    let lo = -1;
    let hi = -1;
    for (let x = 0; x < W; x++) if (label[y * W + x] === big) [lo, hi] = [lo < 0 ? x : lo, x];
    if (lo < 0) continue;
    filled += hi - lo + 1;
    for (const px of [lo, hi + 1]) {
      const top = y;
      const bot = y + 1;
      if (px + top < ext[0]) [ext[0], at[0]] = [px + top, { x: px / W, y: top / H }];
      if (px - top > ext[1]) [ext[1], at[1]] = [px - top, { x: px / W, y: top / H }];
      if (px + bot > ext[2]) [ext[2], at[2]] = [px + bot, { x: px / W, y: bot / H }];
      if (px - bot < ext[3]) [ext[3], at[3]] = [px - bot, { x: px / W, y: bot / H }];
    }
  }
  const q = at as Quad;
  if (!isUsableQuad(q, 0.08)) return null;
  const area = quadArea(q);
  if (area > 0.97) return null; // trùng cả khung hình: không phải mép giấy
  const ratio = filled / n / area;
  return ratio > 0.88 && ratio < 1.12 ? q : null;
}

interface Line {
  /** Pháp tuyến (độ, 0..179) và khoảng cách: x·cos + y·sin = rho */
  deg: number;
  rho: number;
}

/** Tìm 4 mép giấy: cạnh (Sobel) → đường thẳng (Hough) → tứ giác lớn nhất mà cả 4 cạnh đều nằm trên mép thật. */
function findByEdges({ data, width: W, height: H }: Pixels): Quad | null {
  if (W < 32 || H < 32) return null;
  const n = W * H;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) gray[i] = (data[i * 4] * 2 + data[i * 4 + 1] * 5 + data[i * 4 + 2]) / 8;
  const soft = new Float32Array(n);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      let s = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += gray[(y + j) * W + x + i];
      soft[y * W + x] = s / 9;
    }
  const mag = new Float32Array(n);
  const dir = new Int16Array(n).fill(-1);
  for (let y = 3; y < H - 3; y++)
    for (let x = 3; x < W - 3; x++) {
      const at = (dx: number, dy: number) => soft[(y + dy) * W + x + dx];
      const gx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1);
      const gy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1);
      const m = Math.hypot(gx, gy);
      if (m < 24) continue;
      mag[y * W + x] = m;
      dir[y * W + x] = (Math.round((Math.atan2(gy, gx) * 180) / Math.PI) + 360) % 180;
    }

  const diag = Math.ceil(Math.hypot(W, H));
  const R = 2 * diag + 1;
  const acc = new Uint32Array(180 * R);
  const cos = Array.from({ length: 180 }, (_, d) => Math.cos((d * Math.PI) / 180));
  const sin = Array.from({ length: 180 }, (_, d) => Math.sin((d * Math.PI) / 180));
  for (let k = 0; k < n; k++) {
    if (dir[k] < 0) continue;
    const x = k % W;
    const y = (k / W) | 0;
    for (let o = -3; o <= 3; o++) {
      const d = (dir[k] + o + 180) % 180;
      acc[d * R + Math.round((x * cos[d] + y * sin[d]) / 2) + diag]++;
    }
  }

  // Đỉnh mạnh nhất, mỗi nhóm "gần đứng" / "gần ngang" tối đa 16 đường (chữ in thành hàng cũng tạo đường thẳng) cách nhau đủ xa
  const peaks: { v: number; line: Line }[] = [];
  const minVotes = Math.round(Math.min(W, H) * 0.14);
  for (let k = 0; k < acc.length; k++) if (acc[k] >= minVotes) peaks.push({ v: acc[k], line: { deg: (k / R) | 0, rho: ((k % R) - diag) * 2 } });
  peaks.sort((a, b) => b.v - a.v);
  const upright: Line[] = [];
  const level: Line[] = [];
  const near = (a: Line, b: Line) => {
    const dd = Math.abs(a.deg - b.deg);
    return dd <= 12 ? Math.abs(a.rho - b.rho) < 10 : dd >= 168 && Math.abs(a.rho + b.rho) < 10;
  };
  for (const { line } of peaks) {
    const list = line.deg < 45 || line.deg >= 135 ? upright : level;
    if (list.length < 16 && !list.some((x) => near(x, line))) list.push(line);
  }

  const cross = (a: Line, b: Line): Pt | null => {
    const det = cos[a.deg] * sin[b.deg] - sin[a.deg] * cos[b.deg];
    if (Math.abs(det) < 0.3) return null;
    return { x: (a.rho * sin[b.deg] - b.rho * sin[a.deg]) / det, y: (b.rho * cos[a.deg] - a.rho * cos[b.deg]) / det };
  };
  /** Tỉ lệ điểm trên đoạn pq có mép cùng hướng ở ngay đó */
  const support = (p: Pt, q: Pt, line: Line): number => {
    const steps = Math.max(8, Math.round(Math.hypot(q.x - p.x, q.y - p.y) / 2));
    let hit = 0;
    for (let s = 0; s < steps; s++) {
      const t = 0.04 + (0.92 * (s + 0.5)) / steps;
      const x = p.x + (q.x - p.x) * t;
      const y = p.y + (q.y - p.y) * t;
      for (let o = -2; o <= 2; o++) {
        const xi = Math.round(x + o * cos[line.deg]);
        const yi = Math.round(y + o * sin[line.deg]);
        if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue;
        const d = dir[yi * W + xi];
        const off = Math.abs(d - line.deg);
        if (d >= 0 && Math.min(off, 180 - off) <= 15) {
          hit++;
          break;
        }
      }
    }
    return hit / steps;
  };

  /** Bên trong cạnh pq phải sáng hơn bên ngoài (giấy sáng hơn bàn): loại vân gỗ, đường kẻ trên mặt bàn */
  const step = (p: Pt, q: Pt): number => {
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    // 4 điểm theo chiều kim đồng hồ (trục y hướng xuống): pháp tuyến hướng vào trong là (−dy, dx)
    const nx = -(q.y - p.y) / len;
    const ny = (q.x - p.x) / len;
    const diffs: number[] = [];
    for (let s = 0; s < 24; s++) {
      const t = (s + 0.5) / 24;
      const x = p.x + (q.x - p.x) * t;
      const y = p.y + (q.y - p.y) * t;
      const ix = Math.round(x + 6 * nx);
      const iy = Math.round(y + 6 * ny);
      const ox = Math.round(x - 6 * nx);
      const oy = Math.round(y - 6 * ny);
      if (ix < 0 || iy < 0 || ox < 0 || oy < 0 || ix >= W || ox >= W || iy >= H || oy >= H) continue;
      diffs.push(gray[iy * W + ix] - gray[oy * W + ox]);
    }
    if (diffs.length < 6) return Infinity; // cạnh sát mép ảnh: không kiểm được
    return diffs.sort((a, b) => a - b)[diffs.length >> 1];
  };

  let best: Quad | null = null;
  let bestScore = 0;
  for (let i = 0; i < level.length; i++)
    for (let j = 0; j < level.length; j++)
      for (let k = 0; k < upright.length; k++)
        for (let l = 0; l < upright.length; l++) {
          if (i === j || k === l) continue;
          const lines = [level[i], upright[l], level[j], upright[k]]; // trên, phải, dưới, trái
          const pts = [cross(lines[0], lines[3]), cross(lines[0], lines[1]), cross(lines[2], lines[1]), cross(lines[2], lines[3])];
          if (pts.some((p) => !p || p.x < -0.03 * W || p.x > 1.03 * W || p.y < -0.03 * H || p.y > 1.03 * H)) continue;
          const px = pts as Pt[];
          const q = px.map((p) => ({ x: Math.min(1, Math.max(0, p.x / W)), y: Math.min(1, Math.max(0, p.y / H)) })) as Quad;
          // đúng thứ tự: cạnh trên ở trên cạnh dưới, cạnh trái ở bên trái
          if (q[0].y >= q[3].y || q[1].y >= q[2].y || q[0].x >= q[1].x || q[3].x >= q[2].x) continue;
          if (!isUsableQuad(q, 0.15)) continue;
          const area = quadArea(q);
          if (area > 0.97 || area <= bestScore) continue; // điểm ≤ diện tích: không thể hơn khung đang có
          const s = [support(px[0], px[1], lines[0]), support(px[1], px[2], lines[1]), support(px[2], px[3], lines[2]), support(px[3], px[0], lines[3])];
          if (Math.min(...s) < 0.55) continue;
          if (px.some((p, c) => step(p, px[(c + 1) % 4]) < 5)) continue;
          const score = area * ((s[0] + s[1] + s[2] + s[3]) / 4) ** 3;
          if (score > bestScore) [best, bestScore] = [q, score];
        }
  return best;
}
