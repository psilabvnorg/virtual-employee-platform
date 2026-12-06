import { X, ArrowUpRight, ExternalLink } from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { MODULE_BY_ID, MODULES, visibleModules, type AppModule } from "../data/modules";

// Panel phải theo module đang chọn. Panel phòng ban cũ (headcount / roles…) và "Accounting Assistant"
// (components/virtualEmployee) giữ trong code, đang ẩn cùng menu cũ.
export default function DetailPanel() {
  const { selectedModule, closePanel, openModule, selectModule } = useAppStore();
  const m = selectedModule ? MODULE_BY_ID[selectedModule] : null;

  return (
    <div className="w-[380px] shrink-0 border-l border-black/10 bg-white flex flex-col thin-scroll-dark overflow-y-auto">
      <div className="px-5 pt-5 pb-3 border-b border-black/10 flex items-start justify-between">
        <div>
          <div className="text-[10px] tracking-[0.22em] font-mono text-black/40">
            {m ? "MỤC" : "NỀN TẢNG"}
          </div>
          <div className="text-lg font-semibold tracking-tight mt-0.5">{m ? m.label : "Quản trị doanh nghiệp"}</div>
          {m && <StatusBadge m={m} />}
        </div>
        <button onClick={closePanel} className="p-1.5 rounded-md hover:bg-black/5 text-black/50" title="Đóng">
          <X size={15} />
        </button>
      </div>

      {m ? (
        <div className="px-5 py-4 space-y-5">
          <p className="text-[13px] text-black/70 leading-relaxed">{m.description}</p>

          {m.status === "live" ? (
            <button
              onClick={() => openModule(m.id)}
              className="w-full flex items-center justify-center gap-2 py-2 rounded-md bg-ink text-white text-[13px] hover:bg-black"
            >
              <ExternalLink size={13} />
              Mở {m.label}
            </button>
          ) : (
            <div className="border border-dashed border-black/15 rounded-md p-4 text-[12px] text-black/55">
              Mục này <span className="font-medium text-black/75">sắp có</span>. Trong lúc chờ, bạn có thể dùng
              Hợp đồng online và Kế toán.
            </div>
          )}

          <Relations m={m} onPick={selectModule} />
        </div>
      ) : (
        <div className="px-5 py-4 space-y-2">
          <p className="text-[13px] text-black/70 leading-relaxed">Chọn một mục trên sơ đồ hoặc ở menu trái.</p>
          <ul className="space-y-1">
            {visibleModules().map((x) => (
              <li key={x.id}>
                <button
                  onClick={() => openModule(x.id)}
                  className="w-full flex items-center justify-between py-1.5 px-2 rounded hover:bg-black/5 text-[13px] group"
                >
                  <span>{x.label}</span>
                  <StatusBadge m={x} small />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ m, small }: { m: AppModule; small?: boolean }) {
  const live = m.status === "live";
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-mono ${small ? "" : "mt-1"} ${
        live ? "text-emerald-700" : "text-black/50"
      }`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${live ? "bg-accent" : "bg-black/25"}`} />
      {live ? "Đang chạy" : "Sắp có"}
    </span>
  );
}

function Relations({ m, onPick }: { m: AppModule; onPick: (id: AppModule["id"]) => void }) {
  // Quan hệ cả hai chiều: m → x và x → m.
  const rels = [
    ...m.relations.map((r) => ({ id: r.to, verb: r.verb, out: true })),
    ...MODULES.flatMap((x) =>
      x.relations.filter((r) => r.to === m.id).map((r) => ({ id: x.id, verb: r.verb, out: false }))
    ),
  ].filter((r) => visibleModules().some((v) => v.id === r.id));
  if (!rels.length) return null;
  return (
    <div>
      <div className="text-[10px] tracking-[0.22em] font-mono text-black/40 border-b border-black/10 pb-1.5">
        QUAN HỆ
      </div>
      <ul className="mt-2 space-y-1">
        {rels.map((r) => (
          <li key={`${r.id}-${r.verb}`}>
            <button
              onClick={() => onPick(r.id)}
              className="w-full flex items-center justify-between py-1.5 px-2 rounded hover:bg-black/5 text-[13px] group"
            >
              <span className="flex items-center gap-2">
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-accent/15 text-emerald-700">
                  {r.out ? r.verb : `${r.verb} ←`}
                </span>
                <span>{MODULE_BY_ID[r.id].label}</span>
              </span>
              <ArrowUpRight size={13} className="text-black/30 group-hover:text-accent transition-colors" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
