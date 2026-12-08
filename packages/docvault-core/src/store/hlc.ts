// Đồng hồ HLC (hybrid logical clock) cho sổ JSON (task5.md mục 3.4).
// Chuỗi "<ms hex 12>-<bộ đếm hex 3>-<thiết bị>" — so sánh chuỗi = so thời gian, nên tên file commit tự sắp đúng thứ tự.
// Đồng hồ luôn tăng, kể cả khi giờ máy lùi hay lệch vài phút so với máy khác.

export interface HlcParts {
  ms: number;
  counter: number;
  device: string;
}

export function hlcString(ms: number, counter: number, device: string): string {
  return `${Math.max(0, Math.floor(ms)).toString(16).padStart(12, '0')}-${counter.toString(16).padStart(3, '0')}-${device}`;
}

export function parseHlc(s: string): HlcParts | null {
  const m = /^([0-9a-f]{12})-([0-9a-f]{3,})-(.+)$/.exec(s || '');
  return m ? { ms: parseInt(m[1], 16), counter: parseInt(m[2], 16), device: m[3] } : null;
}

/** Thời điểm (ms) của một HLC, 0 nếu không đọc được. */
export const hlcTime = (s: string): number => parseHlc(s)?.ms ?? 0;

export function compareHlc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Mã thiết bị ngẫu nhiên: tiền tố (web / mob) + 6 ký tự. */
export function newDeviceId(prefix = 'dev'): string {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}${Array.from(bytes, (b) => abc[b % abc.length]).join('')}`;
}

export class HlcClock {
  readonly device: string;
  private ms = 0;
  private counter = 0;
  private readonly wall: () => number;

  constructor(device: string, last = '', wall: () => number = Date.now) {
    this.device = device;
    this.wall = wall;
    this.observe(last);
  }

  /** HLC lớn nhất đã phát ra / đã thấy. */
  get last(): string {
    return hlcString(this.ms, this.counter, this.device);
  }

  /** Mốc mới cho một lần ghi trên máy này. */
  now(): string {
    const t = this.wall();
    if (t > this.ms) {
      this.ms = t;
      this.counter = 0;
    } else this.counter++;
    return hlcString(this.ms, this.counter, this.device);
  }

  /** Thấy HLC của máy khác: đồng hồ của máy này không bao giờ lùi sau nó. */
  observe(remote: string): void {
    const p = parseHlc(remote);
    if (!p) return;
    if (p.ms > this.ms) {
      this.ms = p.ms;
      this.counter = p.counter;
    } else if (p.ms === this.ms && p.counter > this.counter) this.counter = p.counter;
  }
}
