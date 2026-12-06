import { useEffect, useRef, useState } from "react";
import { Button } from "./Button";
import { PatchThumbnail } from "./PatchThumbnail";
import { MAX_SLOTS, suggestSlotName, type PatchSlot, type SlotSummary } from "../../graph/library";
import { formatSavedAt } from "../lib/format";

interface PatchLibraryProps {
  slots: readonly SlotSummary[];
  /** Full bodies, needed for thumbnails: summaries intentionally drop them. */
  bodies: ReadonlyMap<string, PatchSlot>;
  onSaveNew: (name: string) => void;
  onReplace: (id: string, name: string) => void;
  onLoad: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  /** Message from the last library operation (errors, quota). */
  error?: string | null;
}

/**
 * Patch library popover: save the current patch under a name, then load, rename
 * or delete saved ones.
 *
 * The autosaved working document is *not* one of these slots — the library is a
 * shelf of deliberate saves, so loading a slot never means losing the current
 * edit to a single click (the working document keeps autosaving as usual).
 */
export function PatchLibrary({
  slots,
  bodies,
  onSaveNew,
  onReplace,
  onLoad,
  onRename,
  onDelete,
  onClose,
  error = null,
}: PatchLibraryProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const renameRef = useRef<HTMLInputElement>(null);
  const [draftName, setDraftName] = useState(() => suggestSlotName(slots));
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  // Focus the rename field when editing starts. An explicit ref (not `autoFocus`)
  // keeps the browser's focus policy intact and satisfies jsx-a11y.
  useEffect(() => {
    if (!editing) return;
    const timer = window.setTimeout(() => renameRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [editing]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (editing) setEditing(null);
        else onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (panelRef.current && target instanceof Node && !panelRef.current.contains(target)) {
        if (target instanceof Element && target.closest("[data-library-toggle]")) return;
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [editing, onClose]);

  const full = slots.length >= MAX_SLOTS;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Библиотека патчей"
      className="absolute right-0 top-[calc(100%+6px)] z-40 w-[340px] border border-[#2a2a31] bg-[#0d0d10] py-3 text-[10px] shadow-[0_18px_40px_rgba(0,0,0,0.6)]"
    >
      <div className="flex items-center justify-between px-3 pb-2">
        <span className="uppercase tracking-[0.22em] text-[#5d5d66]">
          Библиотека · {slots.length}/{MAX_SLOTS}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть библиотеку"
          className="text-[#5d5d66] transition-colors hover:text-white"
        >
          ✕
        </button>
      </div>

      <form
        className="flex items-center gap-1.5 px-3 pb-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSaveNew(draftName);
          setDraftName(suggestSlotName(slots));
        }}
      >
        <input
          value={draftName}
          onChange={(event) => setDraftName(event.target.value)}
          aria-label="Имя нового слота"
          placeholder="Имя патча"
          disabled={full}
          className="min-w-0 flex-1 border border-[#26262c] bg-transparent px-2 py-1.5 text-[11px] normal-case tracking-normal text-white outline-none placeholder:text-[#55555e] focus:border-[#55555e] disabled:opacity-40"
        />
        <Button
          variant="solid"
          type="submit"
          disabled={full || draftName.trim() === ""}
          className="px-3 py-1.5 text-[10px] uppercase tracking-[0.16em]"
        >
          Сохранить
        </Button>
      </form>

      {full && (
        <p className="px-3 pb-2 normal-case tracking-normal text-[#b98a5a]">
          Достигнут предел — удалите слот, чтобы сохранить новый.
        </p>
      )}
      {error && (
        <p role="alert" className="px-3 pb-2 normal-case tracking-normal text-[#c96a6a]">
          {error}
        </p>
      )}

      {slots.length === 0 ? (
        <p className="px-3 py-2 normal-case tracking-normal text-[#6a6a73]">
          Пока пусто. Сохраните текущий патч — автосохранение продолжит работать отдельно.
        </p>
      ) : (
        <ul className="flex max-h-[300px] flex-col overflow-y-auto">
          {slots.map((slot) => {
            const body = bodies.get(slot.id);
            const isEditing = editing === slot.id;
            const isConfirming = confirmDelete === slot.id;
            return (
              <li key={slot.id} className="border-t border-[#18181e] px-3 py-2">
                <div className="flex items-start gap-2">
                  <span className="shrink-0 border border-[#22222a] bg-[#0a0a0d] p-0.5">
                    {body ? (
                      <PatchThumbnail graph={body.graph} label={`Схема «${slot.name}»`} />
                    ) : (
                      <span className="block h-11 w-[72px]" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <form
                        className="flex items-center gap-1"
                        onSubmit={(event) => {
                          event.preventDefault();
                          onRename(slot.id, editName);
                          setEditing(null);
                        }}
                      >
                        <input
                          ref={renameRef}
                          value={editName}
                          aria-label={`Новое имя для «${slot.name}»`}
                          onChange={(event) => setEditName(event.target.value)}
                          className="min-w-0 flex-1 border border-[#55555e] bg-transparent px-1.5 py-1 text-[11px] normal-case tracking-normal text-white outline-none"
                        />
                        <Button type="submit" className="px-1.5 py-1 text-[10px]">
                          ✓
                        </Button>
                      </form>
                    ) : (
                      <span className="block truncate normal-case tracking-normal text-[#e2e2e8]">
                        {slot.name}
                      </span>
                    )}
                    <span className="block text-[9px] text-[#5d5d66]">
                      {formatSavedAt(slot.savedAt)} · {slot.stats.nodes} уз. · {slot.stats.edges}{" "}
                      св.
                    </span>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <Button
                        className="border border-[#26262c] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em]"
                        onClick={() => onLoad(slot.id)}
                      >
                        Открыть
                      </Button>
                      <Button
                        className="border border-[#26262c] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em]"
                        onClick={() => onReplace(slot.id, slot.name)}
                        title="Записать текущий патч поверх этого слота"
                      >
                        Заменить
                      </Button>
                      <Button
                        className="border border-[#26262c] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em]"
                        aria-label={`Переименовать «${slot.name}»`}
                        onClick={() => {
                          setEditing(slot.id);
                          setEditName(slot.name);
                        }}
                      >
                        Имя
                      </Button>
                      {isConfirming ? (
                        <>
                          <Button
                            className="border border-[#7a3a3a] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-[#e08a8a]"
                            onClick={() => {
                              onDelete(slot.id);
                              setConfirmDelete(null);
                            }}
                          >
                            Точно удалить
                          </Button>
                          <Button
                            className="px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em]"
                            onClick={() => setConfirmDelete(null)}
                          >
                            Отмена
                          </Button>
                        </>
                      ) : (
                        <Button
                          className="border border-[#26262c] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em]"
                          aria-label={`Удалить «${slot.name}»`}
                          onClick={() => setConfirmDelete(slot.id)}
                        >
                          Удалить
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <p className="px-3 pt-2 text-[9px] normal-case tracking-normal text-[#44444c]">
        Слоты живут в этом браузере. Автосохранение рабочего патча идёт отдельно.
      </p>
    </div>
  );
}
