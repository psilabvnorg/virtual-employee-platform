// Kho đơn giản theo mặt hàng (chế độ thương mại, task3.md mục 4.7).
//   - Nhập kho: dòng hàng của hoá đơn đầu vào phân loại "hàng hoá" (giá trị = thành tiền chưa thuế, cộng thuế GTGT nếu
//     không được khấu trừ; chiết khấu thương mại trên hoá đơn trừ dần theo tỉ lệ giá trị).
//   - Xuất kho: dòng hàng của hoá đơn đầu ra phân loại "hàng hoá".
//   - Giá xuất: bình quân gia quyền cuối tháng = (giá trị tồn đầu + nhập) / (lượng tồn đầu + nhập), làm tròn tới đồng
//     cho mỗi mặt hàng × tháng; xuất hết tồn thì giá trị xuất = đúng giá trị tồn (không để lại số lẻ).
//   - Không đoán: dòng bán không nhận ra mặt hàng, hoặc bán vượt tồn, được đưa vào danh sách "cần xử lý" và không tính giá vốn.
import { slugify } from '../naming.ts';
import { addMonths, monthEnd, monthStart } from './period.ts';
import type { Book, Invoice, Item } from './types.ts';

export interface StockLine {
  date: string;
  itemId: string;
  dir: 'in' | 'out';
  qty: number;
  /** Giá trị nhập (xuất: 0, tính khi khoá tháng) */
  value: number;
  source: { tab: string; id: string };
  label: string;
}

export interface StockIssue {
  kind: 'unknown_item' | 'oversold' | 'no_lines' | 'unsupported';
  date: string;
  message: string;
  source: { tab: string; id: string };
}

export interface ItemMonth {
  itemId: string;
  name: string;
  unit: string;
  /** Ngày 01 của tháng */
  month: string;
  openQty: number;
  openValue: number;
  inQty: number;
  inValue: number;
  outQty: number;
  outValue: number;
  closeQty: number;
  closeValue: number;
  /** Giá bình quân tháng (làm tròn để hiển thị) */
  avgPrice: number;
  /** Bán vượt tồn → chưa tính giá vốn tháng này */
  blocked: boolean;
}

export const normName = (s: string) => slugify(s, 200);

/** Mặt hàng theo tên / tên gọi khác. */
export function resolveItem(items: readonly Item[], name: string): Item | undefined {
  const n = normName(name);
  if (!n) return undefined;
  return items.find((it) => normName(it.name) === n || it.aliases.some((a) => normName(a) === n));
}

const autoId = (name: string) => `auto:${normName(name)}`;

/** Danh mục mặt hàng đầy đủ: mặt hàng đã khai báo + mặt hàng tự sinh từ dòng hàng hoá đơn đầu vào. */
export function itemCatalog(book: Book): Item[] {
  const items = [...book.items];
  for (const inv of book.invoices) {
    if (inv.direction !== 'in' || inv.category !== 'goods' || inv.status !== 'ok') continue;
    for (const l of inv.lines) {
      if (l.itemId || l.net <= 0 || l.qty <= 0) continue;
      if (!resolveItem(items, l.name)) items.push({ id: autoId(l.name), name: l.name, unit: l.unit, aliases: [] });
    }
  }
  return items;
}

function goodsLines(inv: Invoice) {
  return inv.lines.filter((l) => l.qty > 0 && l.net > 0);
}

/** Phát sinh nhập / xuất kho lấy từ hoá đơn và tab Kho_phat_sinh (tồn đầu kỳ). */
export function stockMovements(book: Book): { items: Item[]; lines: StockLine[]; issues: StockIssue[] } {
  const items = itemCatalog(book);
  const lines: StockLine[] = [];
  const issues: StockIssue[] = [];
  const itemOf = (l: { itemId?: string; name: string }) => (l.itemId ? items.find((i) => i.id === l.itemId) : resolveItem(items, l.name));

  for (const m of book.stockMoves) {
    if (m.kind !== 'opening') {
      issues.push({ kind: 'unsupported', date: m.date, message: `Điều chỉnh kho "${m.note || m.id}" chưa được hỗ trợ — hãy dùng hoá đơn hoặc bút toán tay.`, source: { tab: 'Kho_phat_sinh', id: m.id } });
      continue;
    }
    lines.push({ date: m.date, itemId: m.itemId, dir: 'in', qty: m.qty, value: m.value, source: { tab: 'Kho_phat_sinh', id: m.id }, label: 'Tồn đầu kỳ' });
  }

  for (const inv of book.invoices) {
    if (inv.status !== 'ok' || inv.category !== 'goods') continue;
    const src = { tab: inv.direction === 'in' ? 'Hoa_don_vao' : 'Hoa_don_ra', id: inv.id };
    const label = `HĐ ${inv.series}-${inv.number}`;
    const goods = goodsLines(inv);
    if (!goods.length) {
      issues.push({ kind: 'no_lines', date: inv.date, message: `${label}: hoá đơn hàng hoá chưa có dòng hàng (số lượng) — không nhập/xuất kho được.`, source: src });
      continue;
    }
    if (inv.direction === 'in') {
      // Giá trị nhập kho = giá trị ghi Nợ 156 của hoá đơn, chia theo tỉ lệ thành tiền từng dòng; dòng cuối nhận phần lẻ.
      const debit156 = inv.net + (inv.deductible ? 0 : inv.vat);
      const base = goods.reduce((s, l) => s + l.net, 0);
      let left = debit156;
      goods.forEach((l, i) => {
        const v = i === goods.length - 1 ? left : Math.round((debit156 * l.net) / base);
        left -= v;
        const it = itemOf(l)!;
        lines.push({ date: inv.date, itemId: it.id, dir: 'in', qty: l.qty, value: v, source: src, label });
      });
    } else {
      for (const l of goods) {
        const it = itemOf(l);
        if (!it) {
          issues.push({ kind: 'unknown_item', date: inv.date, message: `${label}: không nhận ra mặt hàng "${l.name}". Gộp tên này vào một mặt hàng trong kho.`, source: src });
          continue;
        }
        lines.push({ date: inv.date, itemId: it.id, dir: 'out', qty: l.qty, value: 0, source: src, label });
      }
    }
  }
  lines.sort((a, b) => a.date.localeCompare(b.date));
  return { items, lines, issues };
}

/**
 * Nhập – xuất – tồn theo mặt hàng và tháng, tới hết tháng chứa `through`.
 * Tồn đầu kỳ ghi trước ngày bắt đầu sổ được tính vào tháng đầu tiên.
 */
export function inventoryCosting(book: Book, through: string): { months: ItemMonth[]; issues: StockIssue[]; items: Item[] } {
  const { items, lines, issues } = stockMovements(book);
  if (!lines.length) return { months: [], issues, items };
  const first = monthStart(lines[0].date < book.company.startDate || !book.company.startDate ? lines[0].date : book.company.startDate);
  const state = new Map<string, { qty: number; value: number }>();
  const months: ItemMonth[] = [];
  for (let mo = first; mo <= through; mo = addMonths(mo, 1)) {
    const end = monthEnd(mo);
    const inMonth = lines.filter((l) => (mo === first ? l.date <= end : l.date >= mo && l.date <= end));
    const ids = new Set([...state.keys(), ...inMonth.map((l) => l.itemId)]);
    for (const id of ids) {
      const s = state.get(id) ?? { qty: 0, value: 0 };
      const ins = inMonth.filter((l) => l.itemId === id && l.dir === 'in');
      const outs = inMonth.filter((l) => l.itemId === id && l.dir === 'out');
      const inQty = ins.reduce((t, l) => t + l.qty, 0);
      const inValue = ins.reduce((t, l) => t + l.value, 0);
      const outQty = outs.reduce((t, l) => t + l.qty, 0);
      const availQty = s.qty + inQty;
      const availValue = s.value + inValue;
      const it = items.find((x) => x.id === id);
      let outValue = 0;
      let blocked = false;
      if (outQty > availQty + 1e-9) {
        blocked = true;
        issues.push({
          kind: 'oversold',
          date: end,
          message: `${it?.name ?? id}: bán ${fmtQty(outQty)} nhưng chỉ có ${fmtQty(availQty)} trong tháng ${mo.slice(4, 6)}/${mo.slice(0, 4)} — kiểm tra hoá đơn đầu vào còn thiếu.`,
          source: outs[0]?.source ?? { tab: 'Kho_phat_sinh', id },
        });
      } else if (outQty > 0) {
        outValue = Math.abs(outQty - availQty) < 1e-9 ? availValue : Math.round((availValue * outQty) / availQty);
      }
      const closeQty = blocked ? availQty : availQty - outQty;
      const closeValue = availValue - outValue;
      if (s.qty || s.value || inQty || outQty) {
        months.push({
          itemId: id,
          name: it?.name ?? id,
          unit: it?.unit ?? '',
          month: mo,
          openQty: s.qty,
          openValue: s.value,
          inQty,
          inValue,
          outQty: blocked ? 0 : outQty,
          outValue,
          closeQty,
          closeValue,
          avgPrice: availQty ? Math.round(availValue / availQty) : 0,
          blocked,
        });
      }
      state.set(id, { qty: closeQty, value: closeValue });
    }
  }
  return { months, issues, items };
}

const fmtQty = (n: number) => String(+n.toFixed(3));
