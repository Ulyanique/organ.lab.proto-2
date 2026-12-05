import { describe, expect, it } from "vitest";
import {
  EMPTY_SELECTION,
  boxFromDrag,
  extend,
  fromIds,
  has,
  idsInBox,
  isEmpty,
  prune,
  select,
  shiftClick,
  toggle,
  type NodeBox,
} from "../../src/ui/lib/selection";

describe("selection primitives", () => {
  it("selects a single node and clears on null", () => {
    expect(select("a")).toEqual({ ids: ["a"], primary: "a" });
    expect(select(null)).toBe(EMPTY_SELECTION);
    expect(isEmpty(EMPTY_SELECTION)).toBe(true);
    expect(has(select("a"), "a")).toBe(true);
    expect(has(select("a"), "b")).toBe(false);
  });

  it("toggles a node in and out while keeping a valid primary", () => {
    const two = toggle(select("a"), "b");
    expect(two).toEqual({ ids: ["a", "b"], primary: "b" });

    const back = toggle(two, "b");
    expect(back).toEqual({ ids: ["a"], primary: "a" });

    expect(toggle(select("a"), "a")).toEqual({ ids: [], primary: null });
  });

  it("promotes the last remaining node when the primary is deselected", () => {
    const three = fromIds(["a", "b", "c"], "c");
    expect(toggle(three, "c")).toEqual({ ids: ["a", "b"], primary: "b" });
  });

  it("extends without duplicating and is idempotent", () => {
    const once = extend(select("a"), "b");
    expect(once).toEqual({ ids: ["a", "b"], primary: "b" });
    expect(extend(once, "b")).toBe(once);
  });

  it("shift-click adds then removes", () => {
    const added = shiftClick(select("a"), "b");
    expect(added.ids).toEqual(["a", "b"]);
    expect(shiftClick(added, "b").ids).toEqual(["a"]);
  });

  it("builds from ids, de-duplicating and honouring the primary", () => {
    expect(fromIds(["a", "a", "b"], "b")).toEqual({ ids: ["a", "b"], primary: "b" });
    expect(fromIds(["a"], "zzz")).toEqual({ ids: ["a"], primary: "a" });
    expect(fromIds([])).toBe(EMPTY_SELECTION);
  });

  it("prunes vanished nodes and repairs the primary", () => {
    const selection = { ids: ["a", "b", "c"], primary: "b" };
    expect(prune(selection, ["a", "c"])).toEqual({ ids: ["a", "c"], primary: "a" });
    expect(prune(selection, ["a", "b", "c"])).toBe(selection);
    expect(prune(selection, [])).toEqual({ ids: [], primary: null });
  });
});

describe("marquee", () => {
  it("normalises a drag in any direction", () => {
    expect(boxFromDrag({ x: 10, y: 10 }, { x: 30, y: 40 })).toEqual({
      x: 10,
      y: 10,
      width: 20,
      height: 30,
    });
    expect(boxFromDrag({ x: 30, y: 40 }, { x: 10, y: 10 })).toEqual({
      x: 10,
      y: 10,
      width: 20,
      height: 30,
    });
  });

  it("selects intersecting nodes, including touching ones", () => {
    const nodes: NodeBox[] = [
      { id: "inside", x: 20, y: 20, width: 50, height: 40 },
      { id: "touching", x: 100, y: 20, width: 40, height: 40 },
      { id: "outside", x: 400, y: 400, width: 40, height: 40 },
    ];
    const box = { x: 0, y: 0, width: 100, height: 100 };
    expect(idsInBox(nodes, box)).toEqual(["inside", "touching"]);
    // A box entirely inside a node still intersects it (marquee inside a node).
    expect(idsInBox(nodes, { x: 401, y: 401, width: 1, height: 1 })).toEqual(["outside"]);
    expect(idsInBox(nodes, { x: 200, y: 200, width: 10, height: 10 })).toEqual([]);
    expect(idsInBox(nodes, { x: 0, y: 0, width: 1000, height: 1000 })).toHaveLength(3);
  });
});
