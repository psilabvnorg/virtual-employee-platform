import { create } from "zustand";
import { MODULE_BY_ID, SETTINGS_PAGE, canEmbed, canEmbedUrl, moduleFromHash, type ModuleId } from "../data/modules";

// Trạng thái chọn theo id module (không theo nhãn) — đổi nhãn / thêm ngôn ngữ không làm hỏng logic.
// Đồng bộ với location.hash: "#/" = sơ đồ, "#/hop-dong" | "#/ke-toan" | "#/sales-marketing" = module,
// "#/huong-dan" = trang hướng dẫn sử dụng, "#/thiet-lap" = trang Thiết lập.
export type View = "map" | "guide" | "settings" | ModuleId;
export const GUIDE_HASH = "#/huong-dan";
const pathOf = (hash: string) => hash.replace(/[?].*$/, "").replace(/\/+$/, "");
const isGuideHash = (hash: string) => pathOf(hash) === GUIDE_HASH;
const isSettingsHash = (hash: string) => pathOf(hash) === SETTINGS_PAGE.route;

type State = {
  view: View;
  selectedModule: ModuleId | null;
  hoveredModule: ModuleId | null;
  panelOpen: boolean;
  /** App đã mở ít nhất một lần — iframe giữ lại (ẩn bằng CSS) để không tải lại khi quay lại. */
  mountedApps: ModuleId[];
  /** Iframe trang Thiết lập đã mở (giữ lại như app). */
  settingsMounted: boolean;
  openModule: (id: ModuleId) => void;
  /** Chỉ chọn (panel phải), không mở app. */
  selectModule: (id: ModuleId) => void;
  showMap: () => void;
  showGuide: () => void;
  showSettings: () => void;
  setHoveredModule: (id: ModuleId | null) => void;
  closePanel: () => void;
};

function stateFor(id: ModuleId | null, mounted: ModuleId[]): Partial<State> {
  if (!id) return { view: "map" };
  const m = MODULE_BY_ID[id];
  if (m.status === "live" && canEmbed(m)) {
    return {
      view: id,
      selectedModule: id,
      mountedApps: mounted.includes(id) ? mounted : [...mounted, id],
    };
  }
  return { view: "map", selectedModule: id, panelOpen: true };
}

function setHash(h: string) {
  if (window.location.hash !== h) window.history.pushState(null, "", h);
}

export const useAppStore = create<State>((set, get) => ({
  view: "map",
  selectedModule: null,
  panelOpen: true,
  mountedApps: [],
  settingsMounted: false,
  hoveredModule: null,
  ...initialView(window.location.hash),
  openModule: (id) => {
    const m = MODULE_BY_ID[id];
    // App ở domain khác (VITE_HOPDONGONLINE_URL) → iframe bị CSP chặn → mở tab mới như trước.
    if (m.status === "live" && m.app && !canEmbed(m)) {
      window.open(m.app, "_blank", "noopener,noreferrer");
      set({ selectedModule: id, panelOpen: true });
      return;
    }
    set(stateFor(id, get().mountedApps));
    setHash(m.route);
  },
  selectModule: (id) => set({ selectedModule: id, panelOpen: true }),
  showMap: () => {
    set({ view: "map" });
    setHash("#/");
  },
  showGuide: () => {
    set({ view: "guide" });
    setHash(GUIDE_HASH);
  },
  showSettings: () => {
    // App ở domain khác → không nhúng được → mở tab mới.
    if (!canEmbedUrl(SETTINGS_PAGE.app)) {
      window.open(SETTINGS_PAGE.app, "_blank", "noopener,noreferrer");
      return;
    }
    set({ view: "settings", settingsMounted: true });
    setHash(SETTINGS_PAGE.route);
  },
  setHoveredModule: (id) => set({ hoveredModule: id }),
  closePanel: () => set({ panelOpen: false, selectedModule: null }),
}));

// Back / forward hoặc sửa hash bằng tay.
window.addEventListener("popstate", syncFromHash);
window.addEventListener("hashchange", syncFromHash);
function initialView(hash: string): Partial<State> {
  if (isGuideHash(hash)) return { view: "guide" };
  if (isSettingsHash(hash) && canEmbedUrl(SETTINGS_PAGE.app)) return { view: "settings", settingsMounted: true };
  return stateFor(moduleFromHash(hash), []);
}

function syncFromHash() {
  if (isGuideHash(window.location.hash)) return useAppStore.setState({ view: "guide" });
  // Trang Thiết lập: cũng là đích của link "Thiết lập" trong các app nhúng (Hợp đồng online, Kế toán, Sản xuất).
  if (isSettingsHash(window.location.hash)) {
    if (canEmbedUrl(SETTINGS_PAGE.app)) return useAppStore.setState({ view: "settings", settingsMounted: true });
    window.open(SETTINGS_PAGE.app, "_blank", "noopener,noreferrer");
    return;
  }
  const id = moduleFromHash(window.location.hash);
  useAppStore.setState(stateFor(id, useAppStore.getState().mountedApps));
}
