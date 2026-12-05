import { describe, expect, it } from "vitest";
import {
  CLIPBOARD_FORMAT,
  PASTE_OFFSET,
  copySelection,
  offsetPayload,
  parseSelection,
  pasteSelection,
  selectionToJson,
} from "../../src/graph/clipboard";
import { buildDefaultGraph } from "../../src/graph/presets";
import { createNode } from "../../src/graph/mutations";
import type { Graph } from "../../src/graph/types";

/** Deterministic id source: `n1`, `n2`, … */
function idSource() {
  let next = 0;
  return () => `n${++next}`;
}

const graph: Graph = buildDefaultGraph();

describe("copySelection", () => {
  it("takes the selected nodes and only the cables fully inside the selection", () => {
    const payload = copySelection(graph, ["flt", "dly"]);
    expect(payload?.nodes.map((node) => node.id)).toEqual(["flt", "dly"]);
    // flt→dly stays; orgL→flt and dly→rev leave the selection.
    expect(payload?.edges).toHaveLength(1);
    expect(payload?.edges[0]).toMatchObject({ from: "flt", to: "dly" });
  });

  it("drops dangling cable ends instead of exporting half a cable", () => {
    const payload = copySelection(graph, ["flt"]);
    expect(payload?.nodes).toHaveLength(1);
    expect(payload?.edges).toHaveLength(0);
  });

  it("returns null for an empty or unknown selection", () => {
    expect(copySelection(graph, [])).toBeNull();
    expect(copySelection(graph, ["nope"])).toBeNull();
  });
});

describe("serialisation", () => {
  it("round-trips through JSON", () => {
    const payload = copySelection(graph, ["flt", "dly"])!;
    const parsed = parseSelection(selectionToJson(payload));
    expect(parsed?.nodes).toEqual(payload.nodes);
    expect(parsed?.edges).toEqual(payload.edges);
    expect(JSON.parse(selectionToJson(payload)).format).toBe(CLIPBOARD_FORMAT);
  });

  it("rejects foreign, broken and wrong-shape payloads", () => {
    expect(parseSelection(null)).toBeNull();
    expect(parseSelection(42)).toBeNull();
    expect(parseSelection("{not json")).toBeNull();
    expect(parseSelection(JSON.stringify({ nodes: [], edges: [] }))).toBeNull();
    expect(
      parseSelection(JSON.stringify({ format: "labs.patch/2", nodes: [], edges: [] })),
    ).toBeNull();
    expect(
      parseSelection(JSON.stringify({ format: CLIPBOARD_FORMAT, nodes: [{ id: "x" }], edges: [] })),
    ).toBeNull();
    expect(
      parseSelection(
        JSON.stringify({
          format: CLIPBOARD_FORMAT,
          nodes: [{ id: "x", type: "unknown-unit", x: 0, y: 0, params: {} }],
          edges: [],
        }),
      ),
    ).toBeNull();
  });

  it("drops cables that reference nodes missing from the payload", () => {
    const payload = {
      format: CLIPBOARD_FORMAT,
      nodes: [createNode("organ", 0, 0, {}, "a")],
      edges: [
        { id: "e1", from: "a", to: "ghost", fromPort: 0, toPort: 0 },
        { id: "e2", from: "ghost", to: "a", fromPort: 0, toPort: 0 },
      ],
    };
    expect(parseSelection(JSON.stringify(payload))?.edges).toEqual([]);
  });
});

describe("offsetPayload", () => {
  it("moves nodes and keeps cables untouched", () => {
    const payload = copySelection(graph, ["flt", "dly"])!;
    const moved = offsetPayload(payload, 16, 8);
    const dx = moved.nodes[0]!.x - payload.nodes[0]!.x;
    const dy = moved.nodes[0]!.y - payload.nodes[0]!.y;
    expect(dx).toBeGreaterThan(0);
    expect(dy).toBeGreaterThan(0);
    expect(moved.nodes[1]!.x - payload.nodes[1]!.x).toBe(dx);
    expect(moved.edges).toEqual(payload.edges);
  });

  it("lands the group anchor on the 8 px grid", () => {
    const payload = { nodes: [createNode("organ", 3, 5, {}, "a")], edges: [] };
    const moved = offsetPayload(payload, 1, 1);
    expect(moved.nodes[0]!.x % 8).toBe(0);
    expect(moved.nodes[0]!.y % 8).toBe(0);
  });

  it("preserves relative offsets inside the block", () => {
    const payload = {
      nodes: [createNode("organ", 5, 5, {}, "a"), createNode("filter", 33, 21, {}, "b")],
      edges: [],
    };
    const moved = offsetPayload(payload, 7, 7);
    const gapBefore = payload.nodes[1]!.x - payload.nodes[0]!.x;
    const gapAfter = moved.nodes[1]!.x - moved.nodes[0]!.x;
    expect(gapAfter).toBe(gapBefore);
    expect(moved.nodes[1]!.y - moved.nodes[0]!.y).toBe(16);
  });

  it("is a no-op for an empty payload", () => {
    const empty = { nodes: [], edges: [] };
    expect(offsetPayload(empty, 10, 10)).toBe(empty);
  });
});

describe("pasteSelection", () => {
  it("inserts copies with fresh ids and rewires the internal cables", () => {
    const payload = copySelection(graph, ["flt", "dly"])!;
    const result = pasteSelection(graph, payload, { nextId: idSource() });

    expect(graph.nodes).toHaveLength(12);
    expect(result.graph.nodes).toHaveLength(14);
    expect(result.ids).toEqual(["n1", "n2"]);

    const pasted = result.graph.nodes.slice(12);
    expect(pasted.map((node) => node.type)).toEqual(["filter", "delay"]);
    // Parameters survive the copy.
    expect(pasted[0]!.params).toEqual(payload.nodes[0]!.params);
    expect(pasted[0]!.params).not.toBe(payload.nodes[0]!.params);

    const addedEdges = result.graph.edges.slice(graph.edges.length);
    expect(addedEdges).toHaveLength(1);
    expect(addedEdges[0]).toMatchObject({ from: "n1", to: "n2", id: "n3" });
  });

  it("offsets the copy so it does not sit exactly on the original", () => {
    const payload = copySelection(graph, ["flt"])!;
    const result = pasteSelection(graph, payload, { nextId: idSource() });
    const source = payload.nodes[0]!;
    const pasted = result.graph.nodes.at(-1)!;
    expect(pasted.x).not.toBe(source.x);
    expect(pasted.y).not.toBe(source.y);
    // The displacement is the requested one, rounded to the grid by the anchor.
    expect(Math.abs(pasted.x - source.x)).toBeGreaterThanOrEqual(PASTE_OFFSET - 8);
    expect(pasted.x % 8).toBe(0);
    expect(pasted.y % 8).toBe(0);
  });

  it("keeps the block's internal layout after pasting", () => {
    const payload = copySelection(graph, ["flt", "dly"])!;
    const result = pasteSelection(graph, payload, { nextId: idSource() });
    const [a, b] = result.graph.nodes.slice(-2);
    expect(b!.x - a!.x).toBe(payload.nodes[1]!.x - payload.nodes[0]!.x);
    expect(b!.y - a!.y).toBe(payload.nodes[1]!.y - payload.nodes[0]!.y);
  });

  it("clones array parameters instead of aliasing them", () => {
    const payload = { nodes: [createNode("organ", 0, 0, { drawbars: [1, 2, 3] }, "a")], edges: [] };
    const result = pasteSelection(graph, payload, { nextId: idSource() });
    const pasted = result.graph.nodes.at(-1)!;
    expect(pasted.params.drawbars).toEqual([1, 2, 3]);
    expect(pasted.params.drawbars).not.toBe(payload.nodes[0]!.params.drawbars);
  });

  it("returns the same graph for an empty payload", () => {
    const result = pasteSelection(graph, { nodes: [], edges: [] }, { nextId: idSource() });
    expect(result.graph).toBe(graph);
    expect(result.ids).toEqual([]);
  });

  it("keeps the original graph untouched", () => {
    const payload = copySelection(graph, ["flt", "dly"])!;
    const before = JSON.stringify(graph);
    pasteSelection(graph, payload, { nextId: idSource() });
    expect(JSON.stringify(graph)).toBe(before);
  });
});
