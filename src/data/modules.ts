import type { DepartmentId } from "../types";
import { HOPDONGONLINE_URL } from "./menu";

// Danh mục module của platform — MỘT nguồn cho menu trái, sơ đồ 3D, thanh tiêu đề và panel phải.
// Các phòng ban / menu cũ (departments.ts, menu.ts) vẫn giữ trong code; muốn bật lại một mục thì thêm vào
// MODULES (và VISIBLE_MODULES) thay vì viết lại component.
export type ModuleId = "contracts" | "accounting" | "production" | "sales-marketing";

export type AppModule = {
  id: ModuleId;
  label: string;
  /** Tên icon lucide (xem ICONS trong Sidebar). */
  icon: "FileSignature" | "Calculator" | "Factory" | "Megaphone";
  /** Hash trên platform. */
  route: string;
  /** URL nhúng (iframe). Không có → module chưa có app. */
  app?: string;
  status: "live" | "soon";
  description: string;
  /** Node 3D cũ tương ứng (để dùng lại hình node). */
  department?: DepartmentId;
  /** Hình node riêng (không có trong phòng ban cũ). */
  shape?: "factory";
  /** Vị trí node trên lớp PSI. */
  position: [number, number, number];
  relations: { to: ModuleId; verb: string }[];
};

const base = HOPDONGONLINE_URL.endsWith("/") ? HOPDONGONLINE_URL : HOPDONGONLINE_URL + "/";

export const MODULES: AppModule[] = [
  {
    id: "contracts",
    label: "Hợp đồng online",
    icon: "FileSignature",
    route: "#/hop-dong",
    app: `${base}?embed=contracts#/templates`,
    status: "live",
    description:
      "Soạn hợp đồng từ mẫu, lưu và sắp xếp tài liệu trên Google Drive, nén PDF, ký và gửi khách hàng.",
    department: "procurement",
    position: [-4.0, 0.4, -0.4],
    relations: [
      { to: "accounting", verb: "Xuất hoá đơn" },
      { to: "production", verb: "HĐ mua linh kiện" },
    ],
  },
  {
    id: "accounting",
    label: "Kế toán",
    icon: "Calculator",
    route: "#/ke-toan",
    app: `${base}?embed=acc#/acc`,
    status: "live",
    description:
      "Sổ kế toán theo Thông tư 133: hoá đơn đầu vào / đầu ra (ảnh, PDF hoặc XML), thu chi, công nợ, tài sản, kho, báo cáo tài chính và tờ khai thuế. Dùng thử ngay trên trình duyệt, lưu ra máy hoặc Google Drive.",
    department: "finance",
    position: [4.0, 0.4, -0.4],
    relations: [],
  },
  {
    id: "production",
    label: "Quản lý sản xuất",
    icon: "Factory",
    route: "#/san-xuat",
    app: `${base}?embed=mfg#/mfg`,
    status: "live",
    description:
      "Sản phẩm kỹ thuật (sạc xe điện, xe điện, pin): BOM linh kiện, nhà cung cấp, lead time, giá, bản vẽ kỹ thuật và tài liệu — lưu trên Google Drive. Có sẵn dữ liệu mẫu để xem thử.",
    shape: "factory",
    position: [2.2, 0.4, 2.4],
    relations: [{ to: "accounting", verb: "Giá vốn" }],
  },
  {
    id: "sales-marketing",
    label: "Sales & Marketing",
    icon: "Megaphone",
    route: "#/sales-marketing",
    status: "soon",
    description:
      "Bán hàng và marketing: quản lý khách hàng tiềm năng, chăm sóc, báo giá và chiến dịch. Hợp đồng chốt được chuyển sang Hợp đồng online, doanh thu vào Kế toán.",
    department: "marketing",
    position: [-1.2, 0.4, -2.2],
    relations: [
      { to: "contracts", verb: "Chốt hợp đồng" },
      { to: "accounting", verb: "Doanh thu" },
    ],
  },
];

/** Các module đang hiện. Bớt / thêm id ở đây để ẩn / bật lại, không phải sửa component. */
export const VISIBLE_MODULES: ModuleId[] = ["contracts", "accounting", "production", "sales-marketing"];

export const visibleModules = (): AppModule[] =>
  MODULES.filter((m) => VISIBLE_MODULES.includes(m.id));

export const MODULE_BY_ID = Object.fromEntries(MODULES.map((m) => [m.id, m])) as Record<
  ModuleId,
  AppModule
>;

/** Quan hệ (cạnh) giữa các module đang hiện, mỗi cặp một lần. */
export function moduleEdges(): { a: ModuleId; b: ModuleId; verb: string }[] {
  const visible = new Set(VISIBLE_MODULES);
  const seen = new Set<string>();
  const out: { a: ModuleId; b: ModuleId; verb: string }[] = [];
  for (const m of visibleModules()) {
    for (const r of m.relations) {
      if (!visible.has(r.to)) continue;
      const key = [m.id, r.to].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ a: m.id, b: r.to, verb: r.verb });
    }
  }
  return out;
}

/**
 * Trang Thiết lập chung của platform (#/thiet-lap): hồ sơ công ty, kết nối Google Drive, nơi lưu sổ thu chi / kế toán /
 * sản xuất, API key AI. Là trang Thiết lập của Hợp Đồng Online ở chế độ nhúng ?embed=settings — dùng chung cho mọi
 * module (trước đây nằm trong menu của Hợp đồng online). Không phải node trên sơ đồ.
 */
export const SETTINGS_PAGE = {
  label: "Thiết lập",
  route: "#/thiet-lap",
  app: `${base}?embed=settings#/settings`,
};

/** URL nhúng được bằng iframe không (CSP frame-ancestors 'self' → chỉ cùng domain). */
export function canEmbedUrl(url: string): boolean {
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

/** App có nhúng được bằng iframe không. */
export function canEmbed(m: AppModule): boolean {
  return !!m.app && canEmbedUrl(m.app);
}

/** Module theo hash hiện tại ("#/ke-toan" → accounting), hoặc null = sơ đồ. */
export function moduleFromHash(hash: string): ModuleId | null {
  const h = hash.replace(/[?].*$/, "").replace(/\/+$/, "");
  const m = visibleModules().find((x) => x.route === h);
  return m ? m.id : null;
}
