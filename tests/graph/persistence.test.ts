import { describe, expect, it, vi } from "vitest";
import {
  CURRENT_STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  PATCH_DOC_VERSION,
  loadFromStorage,
  parseDocument,
  parseGraph,
  saveToStorage,
  toDocument,
} from "../../src/graph/persistence";
import { PRESETS, buildDefaultGraph } from "../../src/graph/presets";

describe("parseGraph", () => {
  it("defaults the contour in older melody patches and preserves an explicitly selected contour", () => {
    const raw = {
      nodes: [{ id: "m", type: "melody", x: 0, y: 0, params: { density: 0.4 } }],
      edges: [],
    };
    const old = parseGraph(raw)!;
    expect(old.nodes[0].params.contour).toBe(0);
    expect(old.nodes[0].params.rhythm).toBe(0);
    expect(old.nodes[0].params.phraseGaps).toBe(0.2);
    expect(old.nodes[0].params.chordTones).toBe(0.35);
    expect(old.nodes[0].params.expression).toBe(0);
    expect(old.nodes[0].params.articulation).toBe(0);
    expect(old.nodes[0].params.density).toBe(0.4);
    const updated = {
      ...old,
      nodes: [
        {
          ...old.nodes[0],
          params: {
            ...old.nodes[0].params,
            contour: 3,
            rhythm: 2,
            expression: 0.75,
            articulation: 0.8,
          },
        },
      ],
    };
    expect(parseDocument(toDocument(updated))?.nodes[0].params.contour).toBe(3);
    expect(parseDocument(toDocument(updated))?.nodes[0].params.rhythm).toBe(2);
    expect(parseDocument(toDocument(updated))?.nodes[0].params.expression).toBe(0.75);
    expect(parseDocument(toDocument(updated))?.nodes[0].params.articulation).toBe(0.8);
  });

  it("rejects payloads that are not objects with node/edge arrays", () => {
    expect(parseGraph(null)).toBeNull();
    expect(parseGraph({ nodes: [] })).toBeNull();
    expect(parseGraph({ nodes: [], edges: [] })).toBeNull();
  });

  it("drops invalid nodes and keeps valid ones", () => {
    const graph = parseGraph({
      nodes: [
        { id: "a", type: "clock", x: 0, y: 0, params: { bpm: 60 } },
        { id: "b", type: "not-a-node", x: 0, y: 0, params: {} },
        { id: "c", type: "key", x: Number.NaN, y: 0, params: {} },
      ],
      edges: [],
    });
    expect(graph?.nodes.map((n) => n.id)).toEqual(["a"]);
  });

  it("coerces params, filling gaps with defaults and clamping drawbars", () => {
    const graph = parseGraph({
      nodes: [
        {
          id: "o",
          type: "organ",
          x: 0,
          y: 0,
          params: { bars: [99, -5, 8, 8, 8, 8, 8, 8, 8], attack: 1.5, tone: "loud" },
        },
      ],
      edges: [],
    });
    const organ = graph!.nodes[0];
    expect(organ.params.bars).toEqual([8, 0, 8, 8, 8, 8, 8, 8, 8]);
    expect(organ.params.attack).toBe(1.5);
    expect(organ.params.tone).toBe(2200);
  });

  it("preserves polyphony and defaults it for older organ nodes", () => {
    const graph = parseGraph({
      nodes: [
        { id: "old", type: "organ", x: 0, y: 0, params: {} },
        { id: "new", type: "organ", x: 10, y: 0, params: { polyphony: 16 } },
      ],
      edges: [],
    });
    expect(graph!.nodes[0].params.polyphony).toBe(8);
    expect(graph!.nodes[1].params.polyphony).toBe(16);
    expect(parseDocument(toDocument(graph!))!.nodes[1].params.polyphony).toBe(16);
  });

  it("preserves spectrogram speed and defaults older visualization nodes", () => {
    const graph = parseGraph({
      nodes: [
        { id: "old", type: "spectrogram", x: 0, y: 0, params: {} },
        { id: "new", type: "spectrogram", x: 10, y: 0, params: { speed: 55 } },
      ],
      edges: [],
    });
    expect(graph!.nodes[0].params.speed).toBe(30);
    expect(parseDocument(toDocument(graph!))!.nodes[1].params.speed).toBe(55);
  });

  it("drops edges that reference missing nodes or mismatched ports", () => {
    const graph = parseGraph({
      nodes: [
        { id: "clock", type: "clock", x: 0, y: 0, params: {} },
        { id: "organ", type: "organ", x: 0, y: 0, params: {} },
      ],
      edges: [
        { id: "e1", from: "clock", fromPort: 0, to: "organ", toPort: 0 },
        { id: "e2", from: "ghost", fromPort: 0, to: "organ", toPort: 0 },
      ],
    });
    expect(graph!.edges.map((e) => e.id)).toEqual([]);
  });
});

describe("patch document", () => {
  it("round-trips through the versioned document", () => {
    const graph = buildDefaultGraph();
    const doc = toDocument(graph);
    expect(doc.version).toBe(PATCH_DOC_VERSION);
    const parsed = parseDocument(JSON.parse(JSON.stringify(doc)));
    expect(parsed?.nodes).toHaveLength(graph.nodes.length);
    expect(parsed?.edges).toHaveLength(graph.edges.length);
  });

  it("still reads legacy bare-graph payloads", () => {
    const legacy = JSON.stringify(buildDefaultGraph());
    expect(parseDocument(JSON.parse(legacy))?.nodes.length).toBeGreaterThan(0);
  });
});

describe("storage", () => {
  const memoryStorage = () => {
    const map = new Map<string, string>();
    return {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
      map,
    };
  };

  it("saves under the current key and reloads", () => {
    const storage = memoryStorage();
    const graph = PRESETS[1].build();
    expect(saveToStorage(storage, graph)).toBe(true);
    expect(storage.map.has(CURRENT_STORAGE_KEY)).toBe(true);
    expect(loadFromStorage(storage, () => buildDefaultGraph()).nodes).toHaveLength(
      graph.nodes.length,
    );
  });

  it("falls back to the legacy key", () => {
    const storage = memoryStorage();
    storage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(PRESETS[2].build()));
    const graph = loadFromStorage(storage, () => buildDefaultGraph());
    expect(graph.nodes).toHaveLength(PRESETS[2].build().nodes.length);
  });

  it("uses the fallback when storage is empty or corrupt", () => {
    const storage = memoryStorage();
    storage.setItem(CURRENT_STORAGE_KEY, "{ not json");
    const fallback = vi.fn(() => buildDefaultGraph());
    expect(loadFromStorage(storage, fallback)).toBe(fallback.mock.results[0].value);
    expect(fallback).toHaveBeenCalled();
  });

  it("reports a failed write instead of throwing", () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => undefined,
    };
    expect(saveToStorage(storage, buildDefaultGraph())).toBe(false);
  });
});
