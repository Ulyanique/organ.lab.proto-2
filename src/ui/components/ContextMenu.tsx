import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  actionableIndexes,
  placeMenu,
  stepActionable,
  type MenuItem,
  type MenuRequest,
} from "../lib/menu";
import { hitTarget } from "../lib/device";
import { normalize } from "../lib/commands";
import { SPECS } from "../../graph/spec";
import type { NodeType } from "../../core/schema";

export interface ContextMenuProps {
  request: MenuRequest;
  items: readonly MenuItem[];
  /** Pointer kind, so hit targets match the device. */
  pointer: "fine" | "coarse";
  onAction: (id: string) => void;
  onClose: () => void;
}

function filterNodeItems(items: readonly MenuItem[], term: string): readonly MenuItem[] {
  if (!term) return items;
  return items.filter((item) => {
    if (item.kind !== "action" || !item.id.startsWith("node-add:")) return true;
    const type = item.id.slice("node-add:".length) as NodeType;
    return normalize(`${item.label} ${type} ${SPECS[type]?.category ?? ""}`).includes(term);
  });
}

/**
 * Floating menu for the canvas, nodes, ports and cables.
 *
 * A context menu has to look like part of the surface, not a dialog: no backdrop,
 * no shadow theatre, a single hairline border. It is still a real `menu` widget —
 * focus moves into it, arrows walk the actionable items, Escape closes it,
 * and clicking anywhere else dismisses it. Right-click also *opens* it on
 * touch (long press) through the same `contextmenu` event, which is why nothing
 * here depends on which mouse button was used.
 */
export function ContextMenu({ request, items, pointer, onAction, onClose }: ContextMenuProps) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const searchable = request.target === null;
  const term = normalize(query);
  const visibleItems = searchable ? filterNodeItems(items, term) : items;
  const noMatches =
    searchable &&
    !!term &&
    !visibleItems.some((item) => item.kind === "action" && item.id.startsWith("node-add:"));
  const [position, setPosition] = useState({ x: request.x, y: request.y });
  const [active, setActive] = useState(() => actionableIndexes(items)[0] ?? -1);

  // Measure then place: the menu must never render off-screen, not even for a frame
  // in the corner. `useLayoutEffect` keeps that off the paint path.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const size = { width: element.offsetWidth, height: element.offsetHeight };
    setPosition(
      placeMenu({ x: request.x, y: request.y }, size, {
        width: window.innerWidth,
        height: window.innerHeight,
      }),
    );
  }, [request.x, request.y, items, query]);

  useEffect(() => {
    if (searchable && pointer === "fine") searchRef.current?.focus();
    else menuRef.current?.focus();
  }, [searchable, pointer]);

  useEffect(() => {
    // Dismiss on any pointer *outside* the menu. `pointerdown` (not `click`) so the
    // menu disappears before the canvas starts a marquee under it.
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    // A resize invalidates the placement; closing beats showing a stale position.
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  useEffect(() => {
    if (active < 0) return;
    document.getElementById(`${id}-item-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [active, id, query]);

  const run = (item: MenuItem) => {
    if (item.kind !== "action" || item.disabled) return;
    onAction(item.id);
    onClose();
  };

  return (
    // Search and menu share arrow-key navigation; their native controls remain focusable.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      ref={ref}
      data-context-menu
      className="fixed z-50 max-h-[calc(100vh-16px)] min-w-[196px] overflow-y-auto border border-[#33333c] bg-[#0b0b0e]/98 py-1 text-[11px] outline-none backdrop-blur-[2px]"
      style={{ left: position.x, top: position.y }}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          event.stopPropagation();
          if (event.target instanceof HTMLButtonElement) menuRef.current?.focus();
          setActive((current) =>
            stepActionable(visibleItems, current, event.key === "ArrowDown" ? 1 : -1),
          );
          return;
        }
        if (event.key === " " && event.target instanceof HTMLButtonElement) {
          // Let the native button activate, but do not toggle transport globally.
          event.stopPropagation();
          return;
        }
        if (event.key === "Enter" || (event.key === " " && event.target === menuRef.current)) {
          if (event.nativeEvent.isComposing || event.target instanceof HTMLButtonElement) return;
          event.preventDefault();
          event.stopPropagation();
          const item = visibleItems[active];
          if (item) run(item);
        }
      }}
    >
      {searchable && (
        <div className="sticky top-0 z-10 bg-[#0b0b0e] px-2 pb-1">
          <input
            ref={searchRef}
            type="search"
            aria-label="Поиск узлов"
            aria-controls={`${id}-menu`}
            aria-activedescendant={active >= 0 ? `${id}-item-${active}` : undefined}
            placeholder="Поиск узлов…"
            value={query}
            className="h-8 w-full border border-[#44444f] bg-[#14141a] px-2 text-[12px] text-white outline-none focus:border-white"
            onChange={(event) => {
              const next = event.target.value;
              const normalized = normalize(next);
              const filtered = filterNodeItems(items, normalized);
              setQuery(next);
              const hasNode = filtered.some(
                (item) => item.kind === "action" && item.id.startsWith("node-add:"),
              );
              setActive(normalized && !hasNode ? -1 : (actionableIndexes(filtered)[0] ?? -1));
            }}
          />
        </div>
      )}
      {noMatches && (
        <div role="status" className="px-3 py-2 text-[#9999a4]">
          Узлы не найдены
        </div>
      )}
      <div id={`${id}-menu`} ref={menuRef} role="menu" aria-label="Действия" tabIndex={-1}>
        {visibleItems.map((item, index) => {
          if (item.kind === "separator") {
            return <div key={`separator-${index}`} className="my-1 h-px bg-[#24242b]" />;
          }
          if (item.kind === "heading") {
            return (
              <div
                key={item.id}
                className="px-3 pb-1 pt-1.5 text-[9px] uppercase tracking-[0.24em] text-[#5d5d66]"
              >
                {item.label}
              </div>
            );
          }
          const disabled = item.disabled ?? false;
          return (
            <button
              key={item.id}
              id={`${id}-item-${index}`}
              type="button"
              role="menuitem"
              aria-disabled={disabled || undefined}
              disabled={disabled}
              className={`flex w-full items-center gap-3 px-3 text-left ${
                disabled
                  ? "cursor-default text-[#44444c]"
                  : item.danger
                    ? "text-[#c98a8a] hover:bg-[#c98a8a] hover:text-black focus-visible:bg-[#c98a8a] focus-visible:text-black"
                    : "text-[#cfcfd6] hover:bg-white hover:text-black focus-visible:bg-white focus-visible:text-black"
              } ${index === active ? (item.danger ? "bg-[#c98a8a] text-black" : "bg-white text-black") : ""}`}
              style={{ height: hitTarget(pointer) }}
              onPointerEnter={() => setActive(index)}
              onClick={() => run(item)}
            >
              <span className="truncate">{item.label}</span>
              <span className="ml-auto shrink-0 text-[9px] uppercase tracking-[0.14em] opacity-55">
                {disabled ? (item.reason ?? "") : (item.shortcut ?? "")}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
