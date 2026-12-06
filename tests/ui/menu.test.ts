import { describe, expect, it } from "vitest";
import {
  actionableIndexes,
  addNodeItems,
  canvasMenu,
  edgeMenu,
  nodeMenu,
  placeMenu,
  portMenu,
  stepActionable,
  type MenuItem,
} from "../../src/ui/lib/menu";
import { SPECS } from "../../src/graph/spec";
import { createNode } from "../../src/graph/mutations";
import { menuLabels, enabledLabels } from "../helpers/menu";

const flags = { hasClipboard: false, canUndo: false, canRedo: false, nodeCount: 3 };

describe("canvas menu", () => {
  it("offers adding nodes, editing and view actions", () => {
    const items = canvasMenu(flags);
    expect(menuLabels(items)).toContain("Вписать патч");
    expect(menuLabels(items)).toContain("Вставить");
    // Every node type is reachable, so the menu can replace the left rail.
    for (const spec of Object.values(SPECS)) {
      expect(menuLabels(items)).toContain(spec.title);
    }
  });

  it("disables what cannot run, and says why", () => {
    const items = canvasMenu({ ...flags, hasClipboard: false });
    const paste = items.find((item) => item.kind === "action" && item.id === "selection:paste");
    expect(paste).toMatchObject({ disabled: true, reason: "буфер пуст" });
  });

  it("enables the same item once the clipboard has something", () => {
    const items = canvasMenu({ ...flags, hasClipboard: true });
    expect(enabledLabels(items)).toContain("Вставить");
  });

  it("keeps undo and redo tied to history, not to the graph", () => {
    expect(enabledLabels(canvasMenu(flags))).not.toContain("Отменить");
    expect(enabledLabels(canvasMenu({ ...flags, canUndo: true }))).toContain("Отменить");
  });

  it("does not offer 'select all' on an empty patch", () => {
    const items = canvasMenu({ ...flags, nodeCount: 0 });
    expect(enabledLabels(items)).not.toContain("Выбрать всё");
  });
});

describe("node menu", () => {
  const node = createNode("filter", 0, 0);

  it("names the node it acts on, straight from its spec", () => {
    const items = nodeMenu({ node, selectionSize: 1, hasClipboard: false });
    expect(menuLabels(items)[0]).toBe(SPECS.filter.title);
  });

  it("switches to plural wording for a multi-selection", () => {
    const one = menuLabels(nodeMenu({ node, selectionSize: 1, hasClipboard: false }));
    const many = menuLabels(nodeMenu({ node, selectionSize: 3, hasClipboard: false }));
    expect(one).toContain("Удалить узел");
    expect(many).toContain("Удалить 3 узла");
    expect(many).toContain("3 узла"); // heading counts the selection
  });

  it("marks delete as destructive", () => {
    const items = nodeMenu({ node, selectionSize: 1, hasClipboard: false });
    const remove = items.find((item) => item.kind === "action" && item.id === "selection:delete");
    expect(remove).toMatchObject({ danger: true });
  });

  it("offers duplication and disconnection", () => {
    const labels = menuLabels(nodeMenu({ node, selectionSize: 1, hasClipboard: false }));
    expect(labels).toContain("Дублировать");
    expect(labels).toContain("Отсоединить связи");
  });
});

describe("port and edge menus", () => {
  it("describes the port being right-clicked", () => {
    const items = portMenu({ direction: "in", type: "audio" });
    expect(menuLabels(items)[0]).toBe("вход · звук");
  });

  it("titles the cable by its endpoints, not by an opaque id", () => {
    const items = edgeMenu({ from: "Гармония", to: "Орган" });
    expect(menuLabels(items)[0]).toBe("Гармония → Орган");
  });

  it("falls back to a plain title when the ends are unknown", () => {
    expect(menuLabels(edgeMenu())[0]).toBe("Связь");
  });
});

describe("menu placement", () => {
  const viewport = { width: 1000, height: 800 };
  const size = { width: 200, height: 300 };

  it("opens down-right when there is room", () => {
    expect(placeMenu({ x: 100, y: 100 }, size, viewport)).toEqual({ x: 100, y: 100 });
  });

  it("flips left near the right edge", () => {
    expect(placeMenu({ x: 950, y: 100 }, size, viewport).x).toBe(750);
  });

  it("flips up near the bottom edge", () => {
    expect(placeMenu({ x: 100, y: 700 }, size, viewport).y).toBe(400);
  });

  it("clamps a menu that is larger than the screen", () => {
    const placed = placeMenu({ x: 500, y: 500 }, { width: 900, height: 900 }, viewport);
    expect(placed.x).toBe(8);
    expect(placed.y).toBe(8);
  });

  it("never leaves the viewport on tiny screens", () => {
    const tiny = { width: 320, height: 480 };
    const placed = placeMenu({ x: 310, y: 470 }, size, tiny);
    expect(placed.x).toBeGreaterThanOrEqual(8);
    expect(placed.y).toBeGreaterThanOrEqual(8);
    expect(placed.x + size.width).toBeLessThanOrEqual(tiny.width);
  });
});

describe("keyboard walk", () => {
  const items: MenuItem[] = [
    { kind: "heading", id: "h", label: "Head" },
    { kind: "action", id: "a", label: "A" },
    { kind: "separator", id: "s" },
    { kind: "action", id: "b", label: "B", disabled: true },
    { kind: "action", id: "c", label: "C" },
  ];

  it("skips headings, separators and disabled items", () => {
    expect(actionableIndexes(items)).toEqual([1, 4]);
  });

  it("wraps in both directions", () => {
    expect(stepActionable(items, 1, 1)).toBe(4);
    expect(stepActionable(items, 4, 1)).toBe(1);
    expect(stepActionable(items, 1, -1)).toBe(4);
  });

  it("enters the list from either end when nothing is highlighted", () => {
    expect(stepActionable(items, -1, 1)).toBe(1);
    expect(stepActionable(items, -1, -1)).toBe(4);
  });

  it("returns -1 when every item is unavailable", () => {
    const allDisabled: MenuItem[] = [{ kind: "action", id: "x", label: "X", disabled: true }];
    expect(stepActionable(allDisabled, -1, 1)).toBe(-1);
    expect(actionableIndexes(allDisabled)).toEqual([]);
  });
});

describe("add-node section", () => {
  it("covers the catalogue exactly once", () => {
    const ids = addNodeItems().map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(Object.keys(SPECS).length);
  });
});
