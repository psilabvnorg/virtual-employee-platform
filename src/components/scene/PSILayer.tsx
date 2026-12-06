import { useMemo } from "react";
import { Html, Line } from "@react-three/drei";
import Platform from "./Platform";
import DepartmentNode from "./DepartmentNode";
import { MODULE_BY_ID, moduleEdges, visibleModules } from "../../data/modules";
import { useAppStore } from "../../store/useAppStore";

// Lớp giữa (PSI): các module đang hiện (src/data/modules.ts) + quan hệ giữa chúng.
// 9 phòng ban cũ (data/departments.ts) và AssetCard giữ trong code, đang ẩn.
export default function PSILayer() {
  const { selectedModule, hoveredModule, openModule, setHoveredModule } = useAppStore();
  const modules = visibleModules();
  const edges = useMemo(() => moduleEdges(), []);

  return (
    <group position={[0, 0, 0]}>
      <Platform position={[0, 0, 0]} size={[13, 0.25, 6]} label="PSI" labelOffset={0.7} />

      {edges.map((e) => {
        const a = MODULE_BY_ID[e.a].position;
        const b = MODULE_BY_ID[e.b].position;
        const active =
          selectedModule === e.a || selectedModule === e.b || hoveredModule === e.a || hoveredModule === e.b;
        const mid: [number, number, number] = [(a[0] + b[0]) / 2, 0.18, (a[2] + b[2]) / 2];
        return (
          <group key={`${e.a}-${e.b}`}>
            <Line
              points={[
                [a[0], 0.18, a[2]],
                mid,
                [b[0], 0.18, b[2]],
              ]}
              color={active ? "#00d97e" : "#222"}
              transparent
              opacity={active ? 1 : 0.35}
              dashed
              dashSize={0.18}
              gapSize={0.12}
              lineWidth={active ? 1.6 : 1}
            />
            <Html position={[mid[0], 0.35, mid[2]]} center distanceFactor={10} style={{ pointerEvents: "none" }}>
              <div
                className={`px-1.5 py-0.5 text-[9px] font-mono rounded-full whitespace-nowrap ${
                  active ? "bg-accent text-black" : "bg-white/90 text-black/55 border border-black/10"
                }`}
              >
                {e.verb}
              </div>
            </Html>
          </group>
        );
      })}

      {modules.map((m) => (
        <DepartmentNode
          key={m.id}
          dept={{ id: m.id, name: m.label, position: m.position }}
          shape={m.shape ?? m.department}
          selected={selectedModule === m.id}
          badge={m.status === "soon" ? "Sắp có" : undefined}
          onSelect={() => openModule(m.id)}
          onHover={(on) => setHoveredModule(on ? m.id : null)}
        />
      ))}
    </group>
  );
}
