import { describe, expect, it } from "vitest";
import { buildDefaultGraph } from "../../src/graph/presets";
import { createNode, moveNode, removeNode } from "../../src/graph/mutations";
import type { Graph } from "../../src/graph/types";
import {
  HISTORY_PREVIEW,
  buildHistoryPreview,
  describeTransition,
  pluralCables,
  pluralNodes,
} from "../../src/ui/lib/history";

const base = buildDefaultGraph();

/** Append a node so the graph stays a valid diff target. */
function withNode(graph: Graph, id: string, type: "filter" | "reverb" = "filter"): Graph {
  return { ...graph, nodes: [...graph.nodes, createNode(type, 0, 0, {}, id)] };
}

describe("pluralNodes / pluralCables", () => {
  it("follows Russian plural rules including the 11–14 exception", () => {
    expect(pluralNodes(1)).toBe("1 узел");
    expect(pluralNodes(2)).toBe("2 узла");
    expect(pluralNodes(4)).toBe("4 узла");
    expect(pluralNodes(5)).toBe("5 узлов");
    expect(pluralNodes(11)).toBe("11 узлов");
    expect(pluralNodes(12)).toBe("12 узлов");
    expect(pluralNodes(21)).toBe("21 узел");
    expect(pluralNodes(22)).toBe("22 узла");
    expect(pluralCables(1)).toBe("1 кабель");
    expect(pluralCables(3)).toBe("3 кабеля");
    expect(pluralCables(7)).toBe("7 кабелей");
    expect(pluralCables(11)).toBe("11 кабелей");
  });
});

describe("describeTransition", () => {
  it("names a single added node by its catalogue title", () => {
    const next = withNode(base, "newflt");
    expect(describeTransition(base, next).label).toBe("Добавлен «Фильтр»");
  });

  it("counts a multi-node paste and lists the titles", () => {
    const next = withNode(withNode(base, "a"), "b", "reverb");
    const step = describeTransition(base, next);
    expect(step.label).toBe("Вставлено 2 узла");
    expect(step.detail).toBe("Фильтр, Реверб");
  });

  it("caps a long detail list with «и ещё N»", () => {
    let next = base;
    for (const id of ["a", "b", "c", "d"]) next = withNode(next, id);
    expect(describeTransition(base, next).detail).toBe("Фильтр, Фильтр, Фильтр и ещё 1");
  });

  it("reports deletions with the titles that disappeared", () => {
    const next = removeNode(base, "out");
    const step = describeTransition(base, next);
    expect(step.label).toBe("Удалено 1 узел");
    expect(step.detail).toBe("Выход");
  });

  it("distinguishes one moved node from a whole dragged group", () => {
    const one = moveNode(base, "flt", 1, 1);
    expect(describeTransition(base, one)).toMatchObject({
      label: "Перемещён узел",
      detail: "Фильтр",
    });

    const many = moveNode(moveNode(base, "flt", 1, 1), "dly", 1, 1);
    expect(describeTransition(base, many).label).toBe("Перемещено 2 узла");
  });

  it("reports a parameter change with the node that owns it", () => {
    const next: Graph = {
      ...base,
      nodes: base.nodes.map((node) =>
        node.id === "flt" ? { ...node, params: { ...node.params, cutoff: 999 } } : node,
      ),
    };
    expect(describeTransition(base, next)).toMatchObject({
      label: "Изменён параметр",
      detail: "Фильтр",
    });
  });

  it("reports connecting and disconnecting cables", () => {
    const connected: Graph = {
      ...base,
      edges: [...base.edges, { id: "extra", from: "flt", to: "rev", fromPort: 0, toPort: 0 }],
    };
    expect(describeTransition(base, connected).label).toBe("Соединено: 1 кабель");
    expect(describeTransition(connected, base).label).toBe("Отсоединено: 1 кабель");
  });

  it("falls back to a generic label when nothing specific is detectable", () => {
    const same = { nodes: [...base.nodes], edges: [...base.edges] };
    expect(describeTransition(base, same).label).toBe("Изменён патч");
  });

  it("prefers the structural description over the cable count on a paste", () => {
    // Pasting a selection brings nodes *and* cables: the nodes are the headline.
    const pasted = withNode(
      {
        ...base,
        edges: [...base.edges, { id: "e-new", from: "flt", to: "dly2", fromPort: 0, toPort: 0 }],
      },
      "dly2",
    );
    expect(describeTransition(base, pasted).label).toBe("Добавлен «Фильтр»");
  });
});

describe("buildHistoryPreview", () => {
  const s0 = base;
  const s1 = moveNode(s0, "flt", 10, 10);
  const s2 = withNode(s1, "extra");

  it("returns nothing for a fresh patch", () => {
    expect(buildHistoryPreview([], s0, [])).toEqual({ entries: [], truncated: false });
  });

  it("lists the nearest undo step first with distance 0", () => {
    const snapshot = buildHistoryPreview([s0, s1], s2, []);
    expect(snapshot.entries[0]).toMatchObject({
      direction: "past",
      distance: 0,
      label: "Добавлен «Фильтр»",
    });
    expect(snapshot.entries[1]).toMatchObject({
      direction: "past",
      distance: 1,
      label: "Перемещён узел",
    });
  });

  it("appends redo steps after the undo steps", () => {
    const snapshot = buildHistoryPreview([s0], s1, [s2]);
    const directions = snapshot.entries.map((entry) => entry.direction);
    expect(directions).toEqual(["past", "future"]);
    expect(snapshot.entries[1]).toMatchObject({ label: "Добавлен «Фильтр»", distance: 0 });
  });

  it("truncates long stacks and says so", () => {
    const past = Array.from({ length: HISTORY_PREVIEW + 3 }, (_, index) =>
      moveNode(s0, "flt", index, index),
    );
    const present = moveNode(s0, "flt", 99, 99);
    const snapshot = buildHistoryPreview(past, present, []);
    expect(snapshot.entries).toHaveLength(HISTORY_PREVIEW);
    expect(snapshot.truncated).toBe(true);
    // The nearest step is still on top.
    expect(snapshot.entries[0]?.distance).toBe(0);
  });

  it("honours custom limits for the redo side", () => {
    const future = [withNode(s2, "a"), withNode(s2, "b")];
    const snapshot = buildHistoryPreview([], s0, future, { future: 1 });
    expect(snapshot.entries.filter((entry) => entry.direction === "future")).toHaveLength(1);
    expect(snapshot.truncated).toBe(true);
  });
});
