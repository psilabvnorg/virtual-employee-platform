import { useState } from "react";
import { BookOpen, Calculator, Factory, FileSignature, Megaphone, Pin, PinOff, Settings, type LucideIcon } from "lucide-react";
import { visibleModules } from "../data/modules";
import { useAppStore } from "../store/useAppStore";

// Menu trái: 3 mục phẳng lấy từ MODULES (src/data/modules.ts). Menu cũ (src/data/menu.ts) giữ trong code, đang ẩn.
// Khi đang mở một app (Hợp đồng online / Kế toán — app có menu riêng) menu tự thu gọn thành dải icon;
// rê chuột vào thì bung ra nổi đè lên app, rời chuột thì thu lại. Nút ghim (lưu localStorage) giữ menu luôn mở,
// chiếm chỗ cố định và đẩy app sang phải thay vì nổi đè.
const PIN_KEY = "psi.sidebar.pinned";
const readPinned = () => {
  try {
    return localStorage.getItem(PIN_KEY) === "1";
  } catch {
    return false;
  }
};

const ICONS: Record<string, LucideIcon> = { Calculator, Factory, FileSignature, Megaphone };

export default function Sidebar() {
  const { view, selectedModule, openModule, showMap, showGuide, showSettings } = useAppStore();
  const [pinned, setPinned] = useState(readPinned);
  const collapsed = !pinned && view !== "map" && view !== "guide";
  const [hover, setHover] = useState(false);
  const togglePin = () => {
    const next = !pinned;
    setPinned(next);
    setHover(false);
    try {
      localStorage.setItem(PIN_KEY, next ? "1" : "0");
    } catch {
      /* chế độ riêng tư: chỉ nhớ trong phiên */
    }
  };
  const wide = !collapsed || hover;

  return (
    <div className={`relative shrink-0 transition-[width] duration-200 ${collapsed ? "w-14" : "w-64"}`}>
      <aside
        onMouseEnter={() => collapsed && setHover(true)}
        onMouseLeave={() => setHover(false)}
        className={`absolute inset-y-0 left-0 z-40 bg-ink text-white/90 flex flex-col border-r border-black/40 thin-scroll overflow-y-auto overflow-x-hidden transition-[width] duration-200 ${
          wide ? "w-64" : "w-14"
        } ${collapsed && hover ? "shadow-2xl" : ""}`}
      >
        <div className="relative shrink-0">
        <button
          onClick={() => {
            setHover(false);
            showMap();
          }}
          className={`w-full border-b border-white/5 text-left hover:bg-white/[0.03] ${wide ? "px-4 pt-5 pb-4" : "py-3 flex justify-center"}`}
          title="Về sơ đồ"
        >
          {wide ? (
            <>
              <div className="text-[10px] tracking-[0.22em] text-white/40 font-mono whitespace-nowrap">NỀN TẢNG</div>
              <div className="text-base font-semibold tracking-tight mt-1 whitespace-nowrap">Quản trị doanh nghiệp</div>
              <div className="text-[11px] text-white/40 mt-0.5 font-mono">v0.2</div>
            </>
          ) : (
            <span className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center">
              <img src="/logo.png" alt="PSI" className="w-7 h-7" style={{ filter: "invert(1)" }} />
            </span>
          )}
        </button>
        {wide && (
          <button
            onClick={togglePin}
            title={pinned ? "Bỏ ghim menu (tự thu gọn khi mở app)" : "Ghim menu luôn mở"}
            aria-label={pinned ? "Bỏ ghim menu" : "Ghim menu"}
            aria-pressed={pinned}
            className={`absolute top-3 right-2 w-7 h-7 rounded-md flex items-center justify-center transition-colors hover:bg-white/10 ${
              pinned ? "text-accent" : "text-white/40 hover:text-white"
            }`}
          >
            {pinned ? <PinOff size={14} /> : <Pin size={14} />}
          </button>
        )}
        </div>

        <nav className="flex-1 py-2 px-2 space-y-0.5">
          {visibleModules().map((m) => {
            const Icon = ICONS[m.icon];
            const selected = view === m.id || (view === "map" && selectedModule === m.id);
            return (
              <button
                key={m.id}
                onClick={() => {
                  setHover(false);
                  openModule(m.id);
                }}
                title={wide ? undefined : m.label}
                className={`relative w-full group flex items-center gap-2.5 px-2.5 py-2 rounded-md text-[13px] tracking-tight transition-colors whitespace-nowrap ${
                  wide ? "" : "justify-center"
                } ${selected ? "bg-white/5 text-white" : "text-white/80 hover:bg-white/5 hover:text-white"}`}
              >
                {selected && <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-accent rounded-r" />}
                <Icon
                  size={wide ? 15 : 17}
                  className={`shrink-0 ${selected ? "text-accent" : "text-white/60"} group-hover:text-accent transition-colors`}
                />
                {wide && <span className="flex-1 text-left">{m.label}</span>}
                {wide && m.status === "soon" && (
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-white/50">Sắp có</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-2 pb-2 space-y-0.5">
          <button
            onClick={() => {
              setHover(false);
              showSettings();
            }}
            title={wide ? undefined : "Thiết lập"}
            className={`relative w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-[13px] tracking-tight whitespace-nowrap transition-colors ${
              wide ? "" : "justify-center"
            } ${view === "settings" ? "bg-white/5 text-white" : "text-white/70 hover:bg-white/5 hover:text-white"}`}
          >
            {view === "settings" && <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-accent rounded-r" />}
            <Settings size={wide ? 15 : 17} className={`shrink-0 ${view === "settings" ? "text-accent" : "text-white/60"}`} />
            {wide && <span className="flex-1 text-left">Thiết lập</span>}
          </button>
          <button
            onClick={() => {
              setHover(false);
              showGuide();
            }}
            title={wide ? undefined : "Hướng dẫn sử dụng"}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-[13px] tracking-tight whitespace-nowrap transition-colors ${
              wide ? "" : "justify-center"
            } ${view === "guide" ? "bg-white/5 text-white" : "text-white/70 hover:bg-white/5 hover:text-white"}`}
          >
            <BookOpen size={wide ? 15 : 17} className={`shrink-0 ${view === "guide" ? "text-accent" : "text-white/60"}`} />
            {wide && <span className="flex-1 text-left">Hướng dẫn sử dụng</span>}
          </button>
        </div>

        <div
          className={`py-3 border-t border-white/5 text-[11px] font-mono text-white/40 flex items-center ${
            wide ? "px-4 justify-between" : "justify-center"
          }`}
        >
          {wide && <span className="whitespace-nowrap">NGƯỜI VẬN HÀNH</span>}
          <span className="flex items-center gap-1.5" title="j.simmons">
            <span className="w-1.5 h-1.5 rounded-full bg-accent" />
            {wide && "j.simmons"}
          </span>
        </div>
      </aside>
    </div>
  );
}
