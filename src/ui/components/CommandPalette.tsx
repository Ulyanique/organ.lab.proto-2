import { useEffect, useMemo, useRef, useState } from "react";
import type { NodeData } from "../../graph/types";
import {
  buildCommands,
  clampIndex,
  filterCommands,
  stepIndex,
  type Command,
} from "../lib/commands";

interface CommandPaletteProps {
  nodes: readonly NodeData[];
  presets: readonly { id: string; name: string }[];
  hasSelection: boolean;
  hasClipboard: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  onClose: () => void;
  onRun: (command: Command) => void;
}

/**
 * Command palette (`Ctrl/Cmd+K`).
 *
 * Implemented as a modal dialog with a listbox: focus stays in the search field
 * while the highlighted option is tracked through `aria-activedescendant`, which
 * is the pattern screen readers expect for a filtering list.
 */
export function CommandPalette({
  nodes,
  presets,
  hasSelection,
  hasClipboard,
  undoLabel,
  redoLabel,
  onClose,
  onRun,
}: CommandPaletteProps) {
  // Mounted only while open (the parent gates on `paletteOpen`), so query and
  // highlight start fresh without a reset effect.
  const [query, setQuery] = useState("");
  const [rawIndex, setRawIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(
    () =>
      filterCommands(
        buildCommands({ nodes, presets }, { hasSelection, hasClipboard, undoLabel, redoLabel }),
        query,
      ),
    [nodes, presets, hasSelection, hasClipboard, undoLabel, redoLabel, query],
  );

  // Clamp during render instead of in an effect: the list can shrink as the
  // user types, and the highlight must never point past the end.
  const index = clampIndex(rawIndex, results.length);

  useEffect(() => {
    // Focus after the dialog paints so the caret lands in the field.
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const option = listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    // `scrollIntoView` is missing in jsdom and some embedded webviews.
    if (typeof option?.scrollIntoView === "function") {
      option.scrollIntoView({ block: "nearest" });
    }
  }, [index]);

  const run = (command: Command | undefined) => {
    if (!command) return;
    onRun(command);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-[12vh]">
      {/* Backdrop as a real button: click-outside closes without hijacking the
          dialog's keyboard handling. */}
      <button
        type="button"
        aria-label="Закрыть палитру"
        tabIndex={-1}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Команды"
        className="relative w-[520px] max-w-[92vw] border border-[#2a2a31] bg-[#0b0b0e] shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
      >
        <input
          ref={inputRef}
          role="combobox"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onClose();
              return;
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setRawIndex(stepIndex(index, 1, results.length));
              return;
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setRawIndex(stepIndex(index, -1, results.length));
              return;
            }
            if (event.key === "Enter") {
              event.preventDefault();
              run(results[index]);
            }
          }}
          aria-expanded="true"
          aria-controls="command-list"
          aria-activedescendant={results[index] ? `command-${results[index].id}` : undefined}
          aria-label="Поиск команды"
          placeholder="Узел, патч, действие…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setRawIndex(0);
          }}
          className="w-full border-b border-[#2a2a31] bg-transparent px-4 py-3 text-[12px] text-white outline-none placeholder:text-[#55555e]"
        />

        <ul
          ref={listRef}
          id="command-list"
          role="listbox"
          aria-label="Команды"
          className="max-h-[46vh] overflow-y-auto py-1"
          // Delegated pointer handling keeps the options plain (no listeners on
          // `li`), which also keeps the a11y lint rules happy.
          onPointerMove={(event) => {
            const option = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
            if (option) setRawIndex(Number(option.dataset.index));
          }}
          onPointerDown={(event) => {
            const option = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
            if (!option) return;
            event.preventDefault();
            run(results[Number(option.dataset.index)]);
          }}
        >
          {results.map((command, row) => (
            <li
              key={command.id}
              id={`command-${command.id}`}
              data-index={row}
              role="option"
              aria-selected={row === index}
              className={`flex cursor-pointer items-center justify-between px-4 py-[7px] text-[11px] ${
                row === index ? "bg-[#17171c] text-white" : "text-[#9a9aa4]"
              }`}
            >
              <span className="uppercase tracking-[0.12em]">{command.label}</span>
              <span className="ml-4 shrink-0 text-[9px] uppercase tracking-[0.2em] text-[#55555e]">
                {command.hint}
              </span>
            </li>
          ))}
          {results.length === 0 && (
            <li className="px-4 py-3 text-[11px] text-[#55555e]">Ничего не найдено</li>
          )}
        </ul>

        <div className="flex items-center gap-4 border-t border-[#2a2a31] px-4 py-2 text-[9px] uppercase tracking-[0.2em] text-[#55555e]">
          <span>↑↓ — выбор</span>
          <span>Enter — выполнить</span>
          <span>Esc — закрыть</span>
        </div>
      </div>
    </div>
  );
}
