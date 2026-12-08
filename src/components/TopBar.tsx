import { Search, Bell, ExternalLink } from "lucide-react";
import { MODULE_BY_ID, SETTINGS_PAGE } from "../data/modules";
import { useAppStore } from "../store/useAppStore";

export default function TopBar() {
  const { view, selectedModule, showMap } = useAppStore();
  const mod = view !== "map" && view !== "guide" && view !== "settings" ? MODULE_BY_ID[view] : null;
  const current =
    view === "guide"
      ? { label: "Hướng dẫn sử dụng" }
      : view === "settings"
        ? SETTINGS_PAGE
        : mod ?? (selectedModule ? MODULE_BY_ID[selectedModule] : null);
  const app = view === "settings" ? SETTINGS_PAGE.app : mod?.app;

  return (
    <div className="h-12 shrink-0 flex items-center justify-between px-5 border-b border-black/10 bg-bg/80 backdrop-blur">
      <div className="flex items-center gap-2 text-[12px] font-mono text-black/60">
        <button
          onClick={showMap}
          className={current ? "tracking-tight hover:text-black" : "text-black tracking-tight"}
        >
          Sơ đồ
        </button>
        {current && (
          <>
            <span className="text-black/30">/</span>
            <span className="text-black tracking-tight">{current.label}</span>
          </>
        )}
        {app && (
          <a
            href={app}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-2 flex items-center gap-1 px-2 py-0.5 rounded border border-black/15 text-[11px] text-black/60 hover:text-black hover:border-black/30"
          >
            <ExternalLink size={11} />
            Mở tab mới
          </a>
        )}
      </div>

      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-black/5 text-[12px] text-black/60 w-72">
          <Search size={13} />
          <input
            placeholder="Tìm trong PSI…"
            className="bg-transparent outline-none flex-1 placeholder:text-black/40 text-black"
          />
          <span className="text-[10px] font-mono text-black/40 px-1 py-0.5 border border-black/15 rounded">
            ⌘K
          </span>
        </div>
        <button className="p-1.5 rounded-md hover:bg-black/5 text-black/60" title="Thông báo">
          <Bell size={15} />
        </button>
        <div className="flex items-center gap-2 text-[11px] font-mono text-black/60">
          <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse-soft" />
          PSI · TRỰC TIẾP
        </div>
      </div>
    </div>
  );
}
