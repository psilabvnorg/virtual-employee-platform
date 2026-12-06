import type { MenuSection } from "../types";

// Web phụ "Hợp Đồng Online" (hopdongonline/ trong repo): bản lite (web tĩnh) được chép vào platform lúc build
// (scripts/copy-hopdongonline.mjs) và chạy tại /online-contract/ trên cùng domain. Muốn tách ra host / subdomain
// riêng (vd. https://hopdongonline.psihub.me) thì đặt VITE_HOPDONGONLINE_URL, không phải sửa code.
export const HOPDONGONLINE_URL: string =
  import.meta.env.VITE_HOPDONGONLINE_URL || "/online-contract/";

// Menu cũ (demo 7 nhóm) — ĐANG ẨN: menu trái giờ đọc src/data/modules.ts. Giữ để bật lại khi cần.
export const MENU: MenuSection[] = [
  {
    label: "Department",
    icon: "Building2",
    children: [
      { label: "Engineering" },
      { label: "Customer Support" },
      { label: "Sales" },
      { label: "Marketing" },
      { label: "Supply Chain" },
      { label: "Human Resource" },
      { label: "Finance & Accounting" },
      { label: "Procurement" },
      { label: "Logistic" },
    ],
  },
  {
    label: "Employee Profile",
    icon: "UserCircle",
    children: [
      { label: "Experience" },
      { label: "Skill" },
      { label: "Performance Review" },
      { label: "Training" },
    ],
  },
  {
    label: "Integration",
    icon: "Plug",
    children: [
      { label: "ERP" },
      { label: "OpenClaw" },
      { label: "Database" },
      { label: "SaaS" },
    ],
  },
  {
    label: "Virtual Employees",
    icon: "Bot",
    children: [
      { label: "Accounting Assistant" },
    ],
  },
  {
    label: "Apps",
    icon: "AppWindow",
    children: [
      { label: "Hợp Đồng Online", href: HOPDONGONLINE_URL },
    ],
  },
  { label: "Platform Settings", icon: "Settings" },
  { label: "Monitoring", icon: "Activity" },
];

export const DEPARTMENT_LABEL_TO_ID: Record<string, string> = {
  Engineering: "engineering",
  "Customer Support": "customer-support",
  Sales: "sales",
  Marketing: "marketing",
  "Supply Chain": "supply-chain",
  "Human Resource": "human-resource",
  "Finance & Accounting": "finance",
  Procurement: "procurement",
  Logistic: "logistic",
};
