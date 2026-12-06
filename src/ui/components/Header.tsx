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
  onTestAudio?: () => void;
  onInspectAudio?: () => void;
  onAudioReport?: () => void;
  /** Patch interchange controls (export / link / import). */
  transfer?: ReactNode;
  /** Undo/redo affordances; rendered as a pair with the history popover. */
  history?: ReactNode;
  /** Patch library affordances (save / open named slots). */
  library?: ReactNode;
  /**
   * Compact layout: drop the clock, the brand wordmark and the interchange group,
   * which all live behind the palette and the context menu on small screens.
   */
  compact?: boolean;
  /** Opens the node catalogue drawer. Rendered as a leading trigger when present. */
  onOpenNodes?: () => void;
}

/**
 * Top bar: brand, preset switcher, transport and the patch actions.
 *
 * Deliberately bare. Group labels ("ПАПТЧ", "ОБМЕН") were removed: the buttons they
 * labelled sit together and already say what they do, and every label cost a row
 * of width that compact screens do not have.
 */
export function Header({
  presets,
  activePreset,
  elapsed,
  running,
  onSelectPreset,
  onToggleTransport,
  onTestAudio,
  onInspectAudio,
  onAudioReport,
  transfer,
  history,
  library,
  compact = false,
  onOpenNodes,
}: HeaderProps) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-[#222228] px-2 sm:gap-5 sm:px-4">
      {onOpenNodes && (
        <button
          type="button"
          aria-label="Каталог узлов"
          aria-haspopup="dialog"
          className="flex h-8 w-8 shrink-0 items-center justify-center border border-[#2a2a31] text-[13px] text-[#9a9aa4] hover:border-[#55555e] hover:text-white"
          onClick={onOpenNodes}
        >
          ≡
        </button>
      )}

      <div className="flex min-w-0 items-center gap-2.5">
        <span className="block h-[9px] w-[9px] shrink-0 border border-white" />
        <h1 className="truncate text-[11px] font-medium uppercase tracking-[0.3em] text-white">
          {/* On compact screens the brand collapses to its mark; the full name is
              still the accessible heading. */}
          <span className={compact ? "sr-only" : undefined}>Organum Infinitum</span>
        </h1>
      </div>

      <nav aria-label="Патчи" className="flex items-center gap-1.5">
        {presets.map((preset) => (
          <Button
            key={preset.id}
            variant="outline"
            active={activePreset === preset.id}
            aria-pressed={activePreset === preset.id}
            className="px-2.5 py-1.5 text-[10px] uppercase tracking-[0.14em] sm:px-3 sm:tracking-[0.18em]"
            onClick={() => onSelectPreset(preset.id)}
          >
            {preset.name}
          </Button>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-3 sm:gap-5">
        {!compact && transfer}
        {library}
        {history}
        {!compact && (
          <span className="hidden text-[11px] tabular-nums tracking-[0.1em] text-[#80808a] md:inline">
            {formatClock(elapsed)}
          </span>
        )}
        {(onInspectAudio || onTestAudio || onAudioReport) && (
          <details className="relative">
            <summary className="cursor-pointer list-none border border-[#2a2a31] px-2.5 py-1.5 text-[10px] uppercase tracking-[0.14em] hover:border-[#55555e]">
              Звук
            </summary>
            <div className="absolute right-0 top-full z-50 mt-1 flex min-w-40 flex-col gap-1 border border-[#2a2a31] bg-[#101014] p-2">
              {onInspectAudio && (
                <Button variant="outline" onClick={onInspectAudio}>
                  Диагностика
                </Button>
              )}
              {onAudioReport && (
                <Button variant="outline" onClick={onAudioReport}>
                  Отчёт о звуке
                </Button>
              )}
              {onTestAudio && (
                <Button variant="outline" onClick={onTestAudio}>
                  {running ? "Тест движка" : "Тест звука"}
                </Button>
              )}
            </div>
          </details>
        )}
        <Button
          variant="solid"
          className="w-[104px] shrink-0 py-1.5 text-[10px] uppercase tracking-[0.2em] sm:w-[132px] sm:tracking-[0.3em]"
          aria-pressed={running}
          onClick={onToggleTransport}
        >
          {running ? "■ Стоп" : "▶ Запуск"}
        </Button>
      </div>
    </header>
  );
}
