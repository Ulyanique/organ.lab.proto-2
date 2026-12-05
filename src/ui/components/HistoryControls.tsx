import { Button } from "./Button";
import { HistoryPanel } from "./HistoryPanel";
import type { HistorySnapshot } from "../lib/history";

interface HistoryControlsProps {
  snapshot: HistorySnapshot;
  undoLabel: string | null;
  redoLabel: string | null;
  canUndo: boolean;
  canRedo: boolean;
  open: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

/**
 * Header cluster: undo, redo and the history popover trigger.
 *
 * Undo and redo are ordinary buttons with real `disabled` state, so keyboard
 * users get the same information screen readers do — and the tooltip spells out
 * the step instead of leaving a bare arrow.
 */
export function HistoryControls({
  snapshot,
  undoLabel,
  redoLabel,
  canUndo,
  canRedo,
  open,
  onToggleOpen,
  onClose,
  onUndo,
  onRedo,
}: HistoryControlsProps) {
  return (
    <div className="relative flex items-center gap-1.5">
      <Button
        variant="outline"
        className="px-2 py-1.5 text-[10px] tracking-[0.1em]"
        aria-label={undoLabel ? `Отменить: ${undoLabel}` : "Отменить"}
        title={undoLabel ? `Отменить: ${undoLabel} (Ctrl+Z)` : "Нечего отменять"}
        disabled={!canUndo}
        onClick={onUndo}
      >
        ↶
      </Button>
      <Button
        variant="outline"
        className="px-2 py-1.5 text-[10px] tracking-[0.1em]"
        aria-label={redoLabel ? `Повторить: ${redoLabel}` : "Повторить"}
        title={redoLabel ? `Повторить: ${redoLabel} (Ctrl+Shift+Z)` : "Нечего повторять"}
        disabled={!canRedo}
        onClick={onRedo}
      >
        ↷
      </Button>
      <Button
        variant="outline"
        active={open}
        className="px-2 py-1.5 text-[10px] uppercase tracking-[0.16em]"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="История изменений"
        data-history-toggle=""
        onClick={onToggleOpen}
      >
        История
      </Button>
      {open && (
        <HistoryPanel
          snapshot={snapshot}
          undoLabel={undoLabel}
          redoLabel={redoLabel}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={onUndo}
          onRedo={onRedo}
          onClose={onClose}
        />
      )}
    </div>
  );
}
