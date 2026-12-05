import { CATEGORIES, SPECS } from "../../graph/spec";
import type { NodeType } from "../../core/schema";

interface NodePaletteProps {
  onAdd: (type: NodeType) => void;
}

const PORT_LEGEND = [
  { glyph: "◇", label: "темп" },
  { glyph: "□", label: "лад и аккорды" },
  { glyph: "●", label: "ноты" },
  { glyph: "○", label: "звук" },
] as const;

/** Left rail: add-node catalogue, port legend and interaction hints. */
export function NodePalette({ onAdd }: NodePaletteProps) {
  return (
    <aside className="flex w-[176px] shrink-0 flex-col justify-between overflow-y-auto border-r border-[#222228] py-3">
      <div>
        {CATEGORIES.map((category) => (
          <div key={category} className="mb-4">
            <div className="px-4 pb-1.5 text-[9px] uppercase tracking-[0.28em] text-[#5d5d66]">
              {category}
            </div>
            {Object.values(SPECS)
              .filter((spec) => spec.category === category)
              .map((spec) => (
                <button
                  key={spec.type}
                  type="button"
                  onClick={() => onAdd(spec.type)}
                  className="group flex w-full items-center justify-between px-4 py-[5px] text-left text-[11px] text-[#9a9aa4] hover:bg-[#121216] hover:text-white"
                >
                  <span>{spec.title}</span>
                  <span className="text-[#44444c] group-hover:text-white">+</span>
                </button>
              ))}
          </div>
        ))}
      </div>

      <div className="space-y-3 border-t border-[#222228] px-4 pt-3 text-[10px] leading-[1.55] text-[#6a6a73]">
        <div className="space-y-0.5">
          {PORT_LEGEND.map((item) => (
            <div key={item.label} className="flex gap-2">
              <span className="w-3 text-center text-[#a0a0aa]">{item.glyph}</span>
              {item.label}
            </div>
          ))}
        </div>
        <p>Тяните от порта к порту, чтобы соединить. Потяните занятый вход — связь отсоединится.</p>
        <p>Колесо — масштаб. Фон — перемещение. Двойной клик по ползунку — сброс.</p>
        <p className="text-[#8a8a93]">Пробел — запуск / стоп. Ctrl+Z — отмена.</p>
      </div>
    </aside>
  );
}
