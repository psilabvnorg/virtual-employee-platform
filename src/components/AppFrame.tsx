import { MODULE_BY_ID } from "../data/modules";
import { useAppStore } from "../store/useAppStore";

// Nhúng app (Hợp Đồng Online / Kế toán) vào vùng chính. Iframe đã mở được giữ lại, chỉ ẩn bằng CSS,
// để quay lại không tải lại sổ kế toán. Breadcrumb + "Mở tab mới" nằm ở TopBar.
export default function AppFrame() {
  const { view, mountedApps } = useAppStore();
  return (
    <>
      {mountedApps.map((id) => {
        const m = MODULE_BY_ID[id];
        return (
          <iframe
            key={id}
            title={m.label}
            src={m.app}
            data-module={id}
            className="absolute inset-0 w-full h-full border-0 bg-white"
            style={{ display: view === id ? "block" : "none" }}
            allow="clipboard-read; clipboard-write; fullscreen"
          />
        );
      })}
    </>
  );
}
