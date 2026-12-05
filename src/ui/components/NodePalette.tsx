import { CATEGORIES, SPECS } from "../../graph/spec";
import type { NodeType } from "../../core/schema";
import { PORT_TYPE_LABEL } from "../../graph/specTypes";
import { hitTarget } from "../lib/device";

interface NodePaletteProps {
  onAdd: (type: NodeType) => void;
  /**
   * `rail` is the permanent column on wide screens; `drawer` is the same catalogue
   * in an overlay on compact ones. The markup is shared, only the framing differs —
   * two copies of the catalogue would drift apart.
   */
  variant?: "rail" | "drawer";
  pointer?: "fine" | "coarse";
  /** Closes the drawer (header button). Unused by the rail. */
  onClose?: () => void;
}

const PORT_LEGEND = [
  { glyph: "◇", label: PORT_TYPE_LABEL.clock },
  { glyph: "□", label: PORT_TYPE_LABEL.ctx },
  { glyph: "●", label: PORT_TYPE_LABEL.note },
  { glyph: "○", label: PORT_TYPE_LABEL.audio },
] as const;

/** Left rail / drawer: add-node catalogue, port legend and interaction hints. */
export function NodePalette({
  onAdd,
  variant = "rail",
  pointer = "fine",
  onClose,
}: NodePaletteProps) {
  const drawer = variant === "drawer";
  const target = hitTarget(pointer);

  return (
    <aside
      aria-label={drawer ? "Каталог узлов" : undefined}
      className={
        drawer
          ? "flex h-full w-[248px] flex-col justify-between overflow-y-auto border-r border-[#222228] bg-[#0b0b0e] pb-3"
          : "flex w-[176px] shrink-0 flex-col justify-between overflow-y-auto border-r border-[#222228] py-3"
      }
    >
      {drawer && (
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#222228] px-4">
          <span className="text-[9px] uppercase tracking-[0.28em] text-[#5d5d66]">Узлы</span>
          <button
            type="button"
            aria-label="Закрыть каталог"
            className="px-1 text-[13px] leading-none text-[#6a6a73] hover:text-white"
            onClick={onClose}
            style={{ minHeight: target, minWidth: target }}
          >
            ×
          </button>
        </div>
      )}

      <div className={drawer ? "py-2" : undefined}>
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
                  className="group flex w-full items-center justify-between px-4 text-left text-[11px] text-[#9a9aa4] hover:bg-[#121216] hover:text-white"
                  // On touch the row must be reachable with a thumb; the visual
                  // density stays the same, only the hit area grows.
                  style={{ minHeight: drawer ? target : undefined, paddingBlock: drawer ? 0 : 5 }}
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
        {/* Mouse-only hints are noise on a touch screen. */}
        {pointer === "fine" ? (
          <p>Колесо — масштаб. Фон — перемещение. Двойной клик по ползунку — сброс.</p>
        ) : (
          <p>Пальцем — перемещение. Щипок — масштаб. Долгое нажатие — меню.</p>
        )}
        <p className="text-[#8a8a93]">
          {pointer === "fine" ? "Пробел — запуск / стоп. Ctrl+Z — отмена." : "Меню — все действия."}
        </p>
      </div>
    </aside>
  );
}
