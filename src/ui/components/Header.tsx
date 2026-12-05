import type { ReactNode } from "react";
import { Button } from "./Button";
import { formatClock } from "../lib/format";

interface HeaderProps {
  presets: readonly { id: string; name: string }[];
  activePreset: string | null;
  elapsed: number;
  running: boolean;
  onSelectPreset: (id: string) => void;
  onToggleTransport: () => void;
  /** Patch interchange controls (export / link / import). */
  transfer?: ReactNode;
  /** Undo/redo affordances; rendered as a pair with the history popover. */
  history?: ReactNode;
  /** Patch library affordances (save / open named slots). */
  library?: ReactNode;
}

/** Top bar: brand, preset switcher, transport clock and play/stop. */
export function Header({
  presets,
  activePreset,
  elapsed,
  running,
  onSelectPreset,
  onToggleTransport,
  transfer,
  history,
  library,
}: HeaderProps) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-7 border-b border-[#222228] px-4">
      <div className="flex items-center gap-3">
        <span className="block h-[9px] w-[9px] border border-white" />
        <h1 className="text-[11px] font-medium uppercase tracking-[0.38em] text-white">
          Organum Infinitum
        </h1>
      </div>

      <nav aria-label="Патчи" className="flex items-center gap-2">
        <span className="mr-1 text-[9px] uppercase tracking-[0.25em] text-[#5d5d66]">Патч</span>
        {presets.map((preset) => (
          <Button
            key={preset.id}
            variant="outline"
            active={activePreset === preset.id}
            aria-pressed={activePreset === preset.id}
            className="px-3 py-1.5 text-[10px] uppercase tracking-[0.18em]"
            onClick={() => onSelectPreset(preset.id)}
          >
            {preset.name}
          </Button>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-5">
        {history}
        {library}
        {transfer}
        <span className="text-[11px] tabular-nums tracking-[0.1em] text-[#80808a]">
          {formatClock(elapsed)}
        </span>
        <Button
          variant="solid"
          className="w-[132px] py-1.5 text-[10px] uppercase tracking-[0.3em]"
          aria-pressed={running}
          onClick={onToggleTransport}
        >
          {running ? "■ Стоп" : "▶ Запуск"}
        </Button>
      </div>
    </header>
  );
}
