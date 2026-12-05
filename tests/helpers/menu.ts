import type { MenuItem } from "../../src/ui/lib/menu";

/** Visible labels, in order (headings included). */
export function menuLabels(items: readonly MenuItem[]): string[] {
  return items.flatMap((item) =>
    item.kind === "action" || item.kind === "heading" ? [item.label] : [],
  );
}

/** Labels of items that can actually be triggered. */
export function enabledLabels(items: readonly MenuItem[]): string[] {
  return items.flatMap((item) => (item.kind === "action" && !item.disabled ? [item.label] : []));
}
