import { LZ_PREFIX } from "../../src/graph/lz";
import { describe, expect, it } from "vitest";
import {
  EXCHANGE_FORMAT,
  EXCHANGE_VERSION,
  LINK_PREFIX,
  encodeLinkPayload,
  envelopeToJson,
  graphStats,
  normalizeLink,
  parseEnvelope,
  parseLink,
  toEnvelope,
  toLink,
} from "../../src/graph/interchange";
import { buildDefaultGraph } from "../../src/graph/presets";
import { CURRENT_DOCUMENT_VERSION } from "../../src/graph/migrations";
import { PATCH_DOC_VERSION, toDocument } from "../../src/graph/persistence";
import { goldenEnvelope, goldenJson, minimalStats } from "../fixtures/labs-patch-golden";

const graph = buildDefaultGraph();

describe("toEnvelope", () => {
  it("wraps the graph with the LABS exchange header", () => {
    const envelope = toEnvelope(graph, { savedAt: "2026-12-05T13:00:00.000Z" });
    expect(envelope.format).toBe(EXCHANGE_FORMAT);
    expect(envelope.version).toBe(EXCHANGE_VERSION);
    expect(envelope.app).toBe("organum-infinitum");
    expect(envelope.savedAt).toBe("2026-12-05T13:00:00.000Z");
    expect(envelope.graph).toEqual(graph);
    expect(envelope.view).toBeUndefined();
  });

  it("keeps the viewport when one is supplied", () => {
    const envelope = toEnvelope(graph, { view: { x: 1, y: 2, z: 0.5 } });
    expect(envelope.view).toEqual({ x: 1, y: 2, z: 0.5 });
  });

  it("never leaks the storage document into the wire format", () => {
    const envelope = toEnvelope(graph);
    expect(Object.keys(envelope).sort()).toEqual(["app", "format", "graph", "savedAt", "version"]);
    // The *storage* document version moves; the *wire* envelope version does not.
    expect(PATCH_DOC_VERSION).toBe(CURRENT_DOCUMENT_VERSION);
    expect(envelope.version).toBe(1);
    expect(envelope.format).toBe("labs.patch/1");
  });
});

describe("envelopeToJson", () => {
  it("is pretty-printed and newline-terminated for diff-friendly files", () => {
    const json = envelopeToJson(toEnvelope(graph, { savedAt: "2026-12-05T00:00:00.000Z" }));
    expect(json.endsWith("}\n")).toBe(true);
    expect(json).toContain('\n  "format": "labs.patch/1"');
  });

  it("round-trips through parseEnvelope", () => {
    const json = envelopeToJson(toEnvelope(graph, { savedAt: "2026-12-05T00:00:00.000Z" }));
    const result = parseEnvelope(json);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.graph).toEqual(graph);
      expect(result.legacy).toBe(false);
      expect(result.stats).toEqual(graphStats(graph));
    }
  });
});

describe("parseEnvelope — accepted payloads", () => {
  it("accepts the exchange envelope", () => {
    const result = parseEnvelope(toEnvelope(graph));
    expect(result.ok).toBe(true);
  });

  it("accepts a versioned storage document (interop with localStorage dumps)", () => {
    const result = parseEnvelope(toDocument(graph));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.legacy).toBe(true);
  });

  it("accepts a bare graph (legacy payloads)", () => {
    const result = parseEnvelope({ nodes: graph.nodes, edges: graph.edges });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.legacy).toBe(true);
  });

  it("accepts a JSON string with surrounding whitespace", () => {
    const json = `\n  ${JSON.stringify({ nodes: graph.nodes, edges: graph.edges })}\n`;
    expect(parseEnvelope(json).ok).toBe(true);
  });
});

describe("parseEnvelope — rejected payloads", () => {
  it.each([null, undefined, "", "   "])("reports an empty payload (%s)", (value) => {
    const result = parseEnvelope(value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("empty");
  });

  it("rejects broken JSON", () => {
    const result = parseEnvelope("{ nope");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not-json");
  });

  it("rejects a foreign format tag", () => {
    const result = parseEnvelope({ format: "labs.material/1", version: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("not-a-patch");
      expect(result.message).toContain("labs.material/1");
    }
  });

  it("refuses an envelope from a newer major version", () => {
    const result = parseEnvelope({ format: EXCHANGE_FORMAT, version: 99, nodes: [], edges: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("unknown-major");
      expect(result.message).toContain("99");
    }
  });

  it("reports an empty graph when every node is invalid", () => {
    const result = parseEnvelope({
      nodes: [{ id: "x", type: "nope", x: 0, y: 0, params: {} }],
      edges: [],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("empty-graph");
  });

  it("rejects scalars that are not patches", () => {
    const result = parseEnvelope(42 as unknown);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not-a-patch");
  });
});

describe("share links", () => {
  it("normalises a URL to origin + pathname", () => {
    expect(normalizeLink("https://lab.example/app?x=1#patch=abc")).toBe(
      "https://lab.example/app?x=1",
    );
    expect(normalizeLink("https://lab.example/app")).toBe("https://lab.example/app");
  });

  it("builds and parses a link round-trip", () => {
    const envelope = toEnvelope(graph, { view: { x: 0, y: 0, z: 1 } });
    const link = toLink("https://lab.example/app", envelope);
    expect(link.startsWith("https://lab.example/app#patch=")).toBe(true);
    const result = parseLink(link);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.graph.nodes.length).toBe(graph.nodes.length);
  });

  it("replaces an existing hash instead of stacking fragments", () => {
    const envelope = toEnvelope(graph);
    const link = toLink("https://lab.example/app#patch=old", envelope);
    expect(link.split("#")).toHaveLength(2);
  });

  it("fails clearly when the link has no payload", () => {
    const result = parseLink("https://lab.example/app");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not-a-patch");
  });

  it("encodes the payload as a compressed token", () => {
    const payload = encodeLinkPayload(toEnvelope(graph));
    expect(payload.startsWith(LZ_PREFIX)).toBe(true);
    // URL-safe: nothing that a hash would need to escape.
    expect(payload).toMatch(/^lz:[A-Za-z0-9_-]*$/);
  });

  it("keeps links much shorter than the percent-encoded JSON", () => {
    const envelope = toEnvelope(graph);
    const plain = encodeURIComponent(JSON.stringify(envelope));
    const payload = encodeLinkPayload(envelope);
    expect(payload.length).toBeLessThan(plain.length * 0.5);
  });

  it("still opens links written before compression existed", () => {
    const envelope = toEnvelope(graph);
    const legacy = `https://lab.example/app${LINK_PREFIX}${encodeURIComponent(JSON.stringify(envelope))}`;
    const result = parseLink(legacy);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.stats.nodes).toBe(graph.nodes.length);
  });

  it("reports a damaged token instead of throwing", () => {
    const result = parseLink(`https://lab.example/app${LINK_PREFIX}lz:@@@@`);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not-json");
  });
});

describe("golden fixtures (shared with LABS neighbours)", () => {
  it("parses the frozen hand-written envelope", () => {
    const result = parseEnvelope(goldenJson);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stats).toEqual(minimalStats);
      expect(result.graph.nodes.map((n) => n.type)).toEqual([
        "clock",
        "harmony",
        "organ",
        "output",
      ]);
      expect(result.legacy).toBe(false);
    }
  });

  it("re-serialises the fixture without losing the contract", () => {
    const reparsed = parseEnvelope(goldenJson);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    const again = toEnvelope(reparsed.graph, { savedAt: goldenEnvelope.savedAt });
    expect(again).toEqual(toEnvelope(reparsed.graph, { savedAt: goldenEnvelope.savedAt }));
    expect(again.format).toBe(goldenEnvelope.format);
  });

  it("accepts the fixture through a share link", () => {
    const link = toLink("https://lab.example/app", toEnvelope(goldenEnvelope.graph));
    const result = parseLink(link);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.stats).toEqual(minimalStats);
  });
});
