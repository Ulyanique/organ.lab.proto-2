import { useState } from "react";
import { Button } from "./Button";
import { PatchLibrary } from "./PatchLibrary";
import type { PatchSlot, SlotSummary } from "../../graph/library";

interface LibraryControlsProps {
  slots: readonly SlotSummary[];
  bodies: ReadonlyMap<string, PatchSlot>;
  error: string | null;
  onSaveNew: (name: string) => void;
  onReplace: (id: string, name: string) => void;
  onLoad: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}

/**
 * Header entry point for the patch library.
 *
 * The popover is mounted only while open, so its draft name and inline rename
 * state start fresh without a reset effect.
 */
export function LibraryControls({
  slots,
  bodies,
  error,
  onSaveNew,
  onReplace,
  onLoad,
  onRename,
  onDelete,
}: LibraryControlsProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative flex items-center">
      <Button
        variant="outline"
        active={open}
        className="px-3 py-1.5 text-[10px] uppercase tracking-[0.18em]"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Библиотека патчей"
        data-library-toggle=""
        onClick={() => setOpen((current) => !current)}
      >
        Библиотека{slots.length > 0 ? ` · ${slots.length}` : ""}
      </Button>
      {open && (
        <PatchLibrary
          slots={slots}
          bodies={bodies}
          error={error}
          onSaveNew={onSaveNew}
          onReplace={onReplace}
          onLoad={onLoad}
          onRename={onRename}
          onDelete={onDelete}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
