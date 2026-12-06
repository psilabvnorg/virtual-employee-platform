import BrandStrip from "./components/BrandStrip";
import Sidebar from "./components/Sidebar";
import TopBar from "./components/TopBar";
import DetailPanel from "./components/DetailPanel";
import AppFrame from "./components/AppFrame";
import GuidePage from "./components/GuidePage";
import Scene from "./components/scene/Scene";
import { moduleEdges, visibleModules } from "./data/modules";
import { useAppStore } from "./store/useAppStore";

export default function App() {
  const panelOpen = useAppStore((s) => s.panelOpen);
  const view = useAppStore((s) => s.view);
  const onMap = view === "map";

  return (
    <div className="h-full w-full flex bg-bg text-ink">
      {/* Đang mở app: bỏ dải logo dọc, menu thu gọn (logo nằm ở đầu dải icon) để chỉ còn menu của app. */}
      {onMap && <BrandStrip />}
      <Sidebar />
      <main className="flex-1 flex flex-col min-w-0">
        <TopBar />
        <div className="flex-1 flex min-h-0">
          <div className="flex-1 relative dot-grid">
            {/* Sơ đồ giữ mount (ẩn khi mở app) để quay lại không dựng lại canvas. */}
            <div className="absolute inset-0" style={{ display: onMap ? "block" : "none" }}>
              <Scene />
              <SceneOverlay />
            </div>
            <AppFrame />
            {view === "guide" && <GuidePage />}
          </div>
          {onMap && panelOpen && <DetailPanel />}
        </div>
      </main>
    </div>
  );
}

function SceneOverlay() {
  const nodes = visibleModules().length;
  const edges = moduleEdges().length;
  return (
    <div className="pointer-events-none absolute inset-0">
      <CornerTicks />
      <div className="absolute top-3 left-4 text-[10px] font-mono tracking-[0.22em] text-black/45">
        GÓC NHÌN · ĐẲNG CỰ · 30°
      </div>
      <div className="absolute top-3 right-4 text-[10px] font-mono tracking-[0.22em] text-black/45 flex items-center gap-2">
        <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse-soft" />
        LUỒNG · 1.0×
      </div>
      <div className="absolute bottom-3 left-4 text-[10px] font-mono text-black/45">
        kéo để xoay · bấm một mục để xem
      </div>
      <div className="absolute bottom-3 right-4 text-[10px] font-mono text-black/45 tracking-[0.18em]">
        ĐỒ THỊ · {nodes} NÚT · {edges} CẠNH
      </div>
    </div>
  );
}

function CornerTicks() {
  const tickStyle = "absolute w-3 h-3 border-black/30";
  return (
    <>
      <div className={`${tickStyle} top-2 left-2 border-t border-l`} />
      <div className={`${tickStyle} top-2 right-2 border-t border-r`} />
      <div className={`${tickStyle} bottom-2 left-2 border-b border-l`} />
      <div className={`${tickStyle} bottom-2 right-2 border-b border-r`} />
    </>
  );
}
