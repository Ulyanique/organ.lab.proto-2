import { describe, expect, it } from "vitest";
import { createFakeStorage } from "../fakes/storage";
import { buildDefaultGraph } from "../../src/graph/presets";
import { createNode } from "../../src/graph/mutations";
import type { Graph } from "../../src/graph/types";
import {
  LIBRARY_STORAGE_KEY,
  LIBRARY_VERSION,
  MAX_SLOTS,
  MAX_SLOT_BYTES,
  MAX_SLOT_NAME,
  findSlot,
  makeSlotId,
  normalizeName,
  parseLibraryDocument,
  readLibrary,
  removeSlot,
  renameSlot,
  saveSlot,
  slotSize,
  suggestSlotName,
  summarize,
  toLibraryDocument,
  writeLibrary,
  type PatchSlot,
} from "../../src/graph/library";

const base = buildDefaultGraph();
const now = new Date("2026-12-05T14:32:10.123Z");

/** Build a shelf directly, bypassing validation, for read/write concerns. */
function slot(id: string, name: string, savedAt: string, graph: Graph = base): PatchSlot {
  return {
    id,
    name,
    savedAt,
    graph,
    stats: { nodes: graph.nodes.length, edges: graph.edges.length },
  };
}

describe("normalizeName", () => {
  it("collapses whitespace and trims", () => {
    expect(normalizeName("  Ночная   служба \n")).toBe("Ночная служба");
    expect(normalizeName("\t\t")).toBe("");
  });
});

describe("saveSlot", () => {
  it("stores a slot with stats and a sortable id", () => {
    const result = saveSlot([], { name: "  Мой патч  ", graph: base, now });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [saved] = result.value;
    expect(saved?.name).toBe("Мой патч");
    expect(saved?.savedAt).toBe(now.toISOString());
    expect(saved?.stats).toEqual({ nodes: base.nodes.length, edges: base.edges.length });
    expect(saved?.id).toBe(`slot-2026-12-05T14-32-10-123Z-1`);
  });

  it("rejects a blank name, an over-long name and an empty patch", () => {
    expect(saveSlot([], { name: "   ", graph: base, now })).toMatchObject({ code: "empty-name" });
    expect(saveSlot([], { name: "x".repeat(MAX_SLOT_NAME + 1), graph: base, now })).toMatchObject({
      code: "name-too-long",
    });
    expect(saveSlot([], { name: "Пусто", graph: { nodes: [], edges: [] }, now })).toMatchObject({
      code: "empty-graph",
    });
  });

  it("refuses a patch larger than one slot may hold", () => {
    const huge: Graph = {
      nodes: Array.from({ length: 400 }, (_, index) =>
        createNode("organ", index, index, {}, `n${index}`),
      ),
      edges: [],
    };
    expect(slotSize(huge)).toBeGreaterThan(MAX_SLOT_BYTES);
    expect(saveSlot([], { name: "Гигант", graph: huge, now })).toMatchObject({ code: "too-large" });
  });

  it("stops at the slot cap and says how to proceed", () => {
    const full = Array.from({ length: MAX_SLOTS }, (_, index) =>
      slot(`slot-${index}`, `Слот ${index}`, now.toISOString()),
    );
    const result = saveSlot(full, { name: "Ещё", graph: base, now });
    expect(result).toMatchObject({ ok: false, code: "full" });
    if (!result.ok) expect(result.message).toContain(String(MAX_SLOTS));
  });

  it("overwrites an existing slot when asked to replace it", () => {
    const first = saveSlot([], { name: "Первый", graph: base, now });
    if (!first.ok) throw new Error("save failed");
    const [existing] = first.value;
    const replaced = saveSlot(first.value, {
      name: "Первый (правленый)",
      // Fewer nodes *and* no cables, so the stats assertion is meaningful.
      graph: { nodes: base.nodes.slice(0, 2), edges: [] },
      now: new Date("2026-12-05T15:00:00Z"),
      replaceId: existing!.id,
    });
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    expect(replaced.value).toHaveLength(1);
    expect(replaced.value[0]).toMatchObject({
      id: existing!.id,
      name: "Первый (правленый)",
      stats: { nodes: 2, edges: 0 },
    });
  });

  it("reports a replace target that no longer exists", () => {
    expect(saveSlot([], { name: "X", graph: base, replaceId: "ghost" })).toMatchObject({
      code: "not-found",
    });
  });

  it("keeps duplicate names instead of silently renaming", () => {
    const once = saveSlot([], { name: "Одинаково", graph: base, now });
    if (!once.ok) throw new Error("save failed");
    const twice = saveSlot(once.value, {
      name: "Одинаково",
      graph: base,
      now: new Date("2026-12-06T00:00:00Z"),
    });
    expect(twice.ok).toBe(true);
    if (!twice.ok) return;
    expect(twice.value.map((entry) => entry.name)).toEqual(["Одинаково", "Одинаково"]);
    expect(twice.value[0]!.id).not.toBe(twice.value[1]!.id);
  });
});

describe("makeSlotId", () => {
  it("never collides, even within the same millisecond", () => {
    const ids = new Set<string>();
    let slots: PatchSlot[] = [];
    for (let index = 0; index < 5; index += 1) {
      const id = makeSlotId(now, slots);
      expect(ids.has(id)).toBe(false);
      ids.add(id);
      slots = [...slots, slot(id, `Слот ${index}`, now.toISOString())];
    }
  });
});

describe("removeSlot / renameSlot / findSlot", () => {
  const shelf = [
    slot("a", "Альфа", "2026-12-05T10:00:00.000Z"),
    slot("b", "Бета", "2026-12-05T11:00:00.000Z"),
  ];

  it("removes by id and reports a miss", () => {
    const result = removeSlot(shelf, "a");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.map((entry) => entry.id)).toEqual(["b"]);
    expect(removeSlot(shelf, "ghost")).toMatchObject({ code: "not-found" });
  });

  it("renames without touching the graph or the timestamp", () => {
    const result = renameSlot(shelf, "b", "  Бета   II  ");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value[1]).toMatchObject({ id: "b", name: "Бета II", savedAt: shelf[1]!.savedAt });
    expect(result.value[1]!.graph).toBe(shelf[1]!.graph);
  });

  it("validates the new name and the target", () => {
    expect(renameSlot(shelf, "a", "  ")).toMatchObject({ code: "empty-name" });
    expect(renameSlot(shelf, "a", "я".repeat(MAX_SLOT_NAME + 1))).toMatchObject({
      code: "name-too-long",
    });
    expect(renameSlot(shelf, "ghost", "Имя")).toMatchObject({ code: "not-found" });
  });

  it("finds a slot body by id", () => {
    expect(findSlot(shelf, "a")?.name).toBe("Альфа");
    expect(findSlot(shelf, "ghost")).toBeNull();
  });
});

describe("summarize", () => {
  it("returns newest first and drops the graph bodies", () => {
    const summaries = summarize([
      slot("old", "Старый", "2026-12-05T10:00:00.000Z"),
      slot("new", "Новый", "2026-12-05T12:00:00.000Z"),
    ]);
    expect(summaries.map((entry) => entry.id)).toEqual(["new", "old"]);
    expect(summaries[0]).not.toHaveProperty("graph");
  });

  it("breaks ties on identical timestamps by id, deterministically", () => {
    const same = "2026-12-05T10:00:00.000Z";
    const first = summarize([slot("b", "B", same), slot("a", "A", same)]).map((entry) => entry.id);
    const second = summarize([slot("a", "A", same), slot("b", "B", same)]).map((entry) => entry.id);
    expect(first).toEqual(second);
    expect(first).toEqual(["b", "a"]);
  });
});

describe("storage round-trip", () => {
  it("writes and reads a shelf, re-validating each graph", () => {
    const store = createFakeStorage();
    const saved = saveSlot([], { name: "Крипта", graph: base, now });
    if (!saved.ok) throw new Error("save failed");

    expect(writeLibrary(store, saved.value)).toEqual({ ok: true, value: undefined });
    const raw = store.data.get(LIBRARY_STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!)).toMatchObject({ version: LIBRARY_VERSION });

    const read = readLibrary(store);
    expect(read).toHaveLength(1);
    expect(read[0]?.name).toBe("Крипта");
    expect(read[0]?.graph.nodes).toHaveLength(base.nodes.length);
    expect(read[0]?.stats).toEqual({ nodes: base.nodes.length, edges: base.edges.length });
  });

  it("returns an empty shelf for missing, corrupt or foreign documents", () => {
    expect(readLibrary(createFakeStorage())).toEqual([]);
    expect(readLibrary(createFakeStorage({ [LIBRARY_STORAGE_KEY]: "{not json" }))).toEqual([]);
    expect(
      readLibrary(
        createFakeStorage({ [LIBRARY_STORAGE_KEY]: JSON.stringify({ version: 99, slots: [] }) }),
      ),
    ).toEqual([]);
    expect(
      readLibrary(createFakeStorage({ [LIBRARY_STORAGE_KEY]: JSON.stringify({ slots: [] }) })),
    ).toEqual([]);
  });

  it("drops one bad slot but keeps the rest", () => {
    const good = slot("good", "Целый", "2026-12-05T10:00:00.000Z");
    const document = {
      version: LIBRARY_VERSION,
      slots: [
        good,
        { id: "broken", name: "Битый", savedAt: "x", graph: { nodes: "nope" } },
        { id: "", name: "Без id", savedAt: "x", graph: base },
        { name: "Без id вообще", graph: base },
        null,
      ],
    };
    const parsed = parseLibraryDocument(document);
    expect(parsed.map((entry) => entry.id)).toEqual(["good"]);
  });

  it("survives a storage read that throws", () => {
    const hostile = {
      getItem() {
        throw new Error("SecurityError");
      },
      setItem() {},
      removeItem() {},
    };
    expect(readLibrary(hostile)).toEqual([]);
  });

  it("reports a quota failure instead of throwing", () => {
    const store = createFakeStorage();
    store.breakWrites();
    const result = writeLibrary(store, [slot("a", "А", now.toISOString())]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("места");
  });

  it("serialises the container version, not a bare array", () => {
    const document = toLibraryDocument([slot("a", "А", now.toISOString())]);
    expect(document.version).toBe(LIBRARY_VERSION);
    expect(Array.isArray(document.slots)).toBe(true);
  });
});

describe("suggestSlotName", () => {
  it("returns the base name when free and numbers afterwards", () => {
    expect(suggestSlotName([])).toBe("Мой патч");
    expect(suggestSlotName([slot("a", "Мой патч", now.toISOString())])).toBe("Мой патч 2");
    expect(
      suggestSlotName([
        slot("a", "Мой патч", now.toISOString()),
        slot("b", "Мой патч 2", now.toISOString()),
      ]),
    ).toBe("Мой патч 3");
  });

  it("respects a custom base", () => {
    expect(suggestSlotName([], "Крипта")).toBe("Крипта");
  });
});
