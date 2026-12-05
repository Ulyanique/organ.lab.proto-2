import { useEffect, useRef } from "react";
import type { HistorySnapshot } from "../lib/history";

interface HistoryPanelProps {
  snapshot: HistorySnapshot;
  undoLabel: string | null;
  redoLabel: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClose: () => void;
}

/**
 * Undo history popover.
 *
 * The list is read-only on purpose: rewinding to an arbitrary step would mean
 * truncating the redo stack, and a 100-step patch history is cheap to walk with
 * two shortcuts. What the panel adds is *legibility* — what the next undo will
 * do, and what is queued for redo.
 */
export function HistoryPanel({
  snapshot,
  undoLabel,
  redoLabel,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onClose,
}: HistoryPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (panelRef.current && target instanceof Node && !panelRef.current.contains(target)) {
        // A click on the trigger button is handled by the button itself.
        if (target instanceof Element && target.closest("[data-history-toggle]")) return;
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [onClose]);

  const empty = snapshot.entries.length === 0;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="История изменений"
      className="absolute right-0 top-[calc(100%+6px)] z-40 w-[268px] border border-[#2a2a31] bg-[#0d0d10] py-2 text-[10px] shadow-[0_18px_40px_rgba(0,0,0,0.6)]"
    >
      <div className="flex items-center justify-between px-3 pb-2">
        <span className="uppercase tracking-[0.22em] text-[#5d5d66]">История</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть историю"
          className="text-[#5d5d66] transition-colors hover:text-white"
        >
          ✕
        </button>
      </div>

      {empty ? (
        <p className="px-3 py-2 normal-case tracking-normal text-[#6a6a73]">
          Пока нечего отменять — патч в исходном состоянии.
        </p>
      ) : (
        <ol className="flex max-h-[240px] flex-col overflow-y-auto">
          {snapshot.entries.map((entry, index) => {
            const isNext = entry.direction === "past" && entry.distance === 0;
            return (
              <li
                key={`${entry.direction}-${entry.distance}-${index}`}
                className={`flex items-baseline gap-2 px-3 py-1 ${
                  entry.direction === "future" ? "opacity-45" : ""
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-[9px] shrink-0 text-center ${
                    isNext ? "text-white" : "text-[#44444c]"
                  }`}
                >
                  {entry.direction === "past" ? "←" : "→"}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={`block truncate normal-case tracking-normal ${
                      isNext ? "text-white" : "text-[#cfcfd6]"
                    }`}
                  >
                    {entry.label}
                  </span>
                  {entry.detail && (
                    <span className="block truncate text-[9px] text-[#5d5d66]">{entry.detail}</span>
                  )}
                </span>
                {entry.direction === "future" && (
                  <span className="shrink-0 text-[9px] uppercase tracking-[0.12em] text-[#5d5d66]">
                    повтор
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {snapshot.truncated && (
        <p className="px-3 pt-1 text-[9px] normal-case tracking-normal text-[#44444c]">
          Показаны последние шаги.
        </p>
      )}

      <div className="mt-2 flex items-center gap-2 border-t border-[#1c1c22] px-3 pt-2">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title={undoLabel ? `Отменить: ${undoLabel}` : "Нечего отменять"}
          className="flex-1 border border-[#26262c] px-2 py-1 uppercase tracking-[0.16em] text-[#80808a] transition-colors hover:border-[#55555e] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#26262c] disabled:hover:text-[#80808a]"
        >
          ← Отменить
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title={redoLabel ? `Повторить: ${redoLabel}` : "Нечего повторять"}
          className="flex-1 border border-[#26262c] px-2 py-1 uppercase tracking-[0.16em] text-[#80808a] transition-colors hover:border-[#55555e] hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#26262c] disabled:hover:text-[#80808a]"
        >
          Повторить →
        </button>
      </div>
      <p className="px-3 pt-2 text-[9px] normal-case tracking-normal text-[#44444c]">
        Ctrl+Z / Ctrl+Shift+Z · список не перематывает, только показывает
      </p>
      <span aria-live="polite" className="sr-only">
        {canUndo ? `Можно отменить: ${undoLabel ?? "изменение"}` : "Отменять нечего"}
      </span>
    </div>
  );
}
