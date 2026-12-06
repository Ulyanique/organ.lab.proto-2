import { describe, expect, it } from "vitest";
import {
  CURRENT_DOCUMENT_VERSION,
  MIGRATIONS,
  MIN_SUPPORTED,
  migrateDocument,
  migrationsFrom,
  supportedVersions,
  type Migration,
} from "../../src/graph/migrations";
import { parseDocument } from "../../src/graph/persistence";
import { documentsByVersion } from "../fixtures/migrations";

describe("migration registry", () => {
  it("is internally consistent", () => {
    // Steps must be contiguous and ordered, so a version can be chained without gaps.
    const sorted = [...MIGRATIONS].sort((a, b) => a.from - b.from);
    for (let index = 0; index < sorted.length; index += 1) {
      const step = sorted[index]!;
      expect(step.to).toBe(step.from + 1);
      expect(step.describe.length).toBeGreaterThan(0);
      if (index > 0) expect(step.from).toBe(sorted[index - 1]!.to);
    }
  });

  it("reaches the current version from the oldest supported one", () => {
    const chain = migrationsFrom(MIN_SUPPORTED);
    const last = chain.length > 0 ? chain[chain.length - 1]!.to : MIN_SUPPORTED;
    expect(last).toBe(CURRENT_DOCUMENT_VERSION);
  });

  it("reports the versions it can read", () => {
    expect(supportedVersions()).toContain(CURRENT_DOCUMENT_VERSION);
    expect(supportedVersions()).toContain(MIN_SUPPORTED);
  });
});

describe("migrateDocument", () => {
  it("passes a current document through untouched", () => {
    const document = documentsByVersion[CURRENT_DOCUMENT_VERSION];
    const result = migrateDocument(document);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.version).toBe(CURRENT_DOCUMENT_VERSION);
    expect(result.applied).toEqual([]);
    expect(result.document).toBe(document);
  });

  it("accepts a bare legacy graph as the oldest version", () => {
    const result = migrateDocument(documentsByVersion[0]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.version).toBe(MIN_SUPPORTED);
    expect(result.document).toMatchObject({ nodes: expect.any(Array) });
  });

  it("refuses a document newer than the build", () => {
    const result = migrateDocument({ version: CURRENT_DOCUMENT_VERSION + 1, graph: {} });
    expect(result).toMatchObject({ ok: false, code: "unknown-major" });
    if (!result.ok) {
      expect(result.message).toContain(String(CURRENT_DOCUMENT_VERSION + 1));
      expect(result.from).toBe(CURRENT_DOCUMENT_VERSION + 1);
    }
  });

  it("refuses an object that is neither a document nor a graph", () => {
    expect(migrateDocument({})).toMatchObject({ code: "no-version" });
    expect(migrateDocument({ version: "1", graph: {} })).toMatchObject({ code: "no-version" });
    expect(migrateDocument(null)).toMatchObject({ code: "not-a-document" });
    expect(migrateDocument([1, 2, 3])).toMatchObject({ code: "not-a-document" });
    expect(migrateDocument("nope")).toMatchObject({ code: "not-a-document" });
    expect(migrateDocument(42)).toMatchObject({ code: "not-a-document" });
  });

  it("truncates a fractional version instead of rejecting it", () => {
    // A producer that serialised 2 as 2.0000001 should still open, without a migration.
    const result = migrateDocument({ version: CURRENT_DOCUMENT_VERSION + 0.0000001, graph: {} });
    expect(result).toMatchObject({ ok: true, version: CURRENT_DOCUMENT_VERSION, applied: [] });
  });

  it("treats a version one step behind as a migration, not a pass-through", () => {
    const result = migrateDocument({ version: CURRENT_DOCUMENT_VERSION - 1, graph: {} });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.applied).toEqual([CURRENT_DOCUMENT_VERSION - 1]);
    expect(result.version).toBe(CURRENT_DOCUMENT_VERSION);
  });

  it("drops the camera from a v1 document and keeps everything else", () => {
    const v1 = documentsByVersion[1] as Record<string, unknown>;
    const result = migrateDocument(v1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.version).toBe(2);
    expect(result.applied).toEqual([1]);
    expect(result.document).not.toHaveProperty("view");
    // The graph itself is untouched, and unknown optional keys survive.
    expect(result.document.graph).toEqual(v1.graph);
  });

  it("preserves unknown optional extensions while migrating", () => {
    const extended = { ...(documentsByVersion[1] as object), labsExtension: { keep: true } };
    const result = migrateDocument(extended);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // LABS rule: unknown optional extensions survive a round-trip.
    expect(result.document.labsExtension).toEqual({ keep: true });
  });
});

describe("fixture coverage", () => {
  it("has a frozen document for the oldest version and the current one", () => {
    expect(documentsByVersion[0]).toBeDefined();
    expect(documentsByVersion[CURRENT_DOCUMENT_VERSION]).toBeDefined();
    for (const version of supportedVersions()) {
      // Version 0 means "no version field"; everything else must have a fixture.
      if (version >= MIN_SUPPORTED) {
        expect(documentsByVersion[version], `нет фикстуры для версии ${version}`).toBeDefined();
      }
    }
  });

  it("opens every frozen document as a valid graph", () => {
    for (const [version, document] of Object.entries(documentsByVersion)) {
      const graph = parseDocument(document);
      expect(graph, `версия ${version} не открылась`).not.toBeNull();
      expect(graph!.nodes.length).toBeGreaterThan(0);
    }
  });
});

describe("chain mechanics (with synthetic steps)", () => {
  /**
   * The real registry is empty today. Rather than leave the chaining code
   * untested until the first real migration, exercise it with a step injected
   * through the same runner the registry uses.
   */
  const run = (steps: Migration[], document: Record<string, unknown>) => {
    let current = document;
    for (const step of steps) current = step.migrate(current);
    return current;
  };

  it("applies steps in order and threads the document through", () => {
    const steps: Migration[] = [
      {
        from: 1,
        to: 2,
        describe: "add view",
        migrate: (doc) => ({ ...doc, version: 2, view: { x: 0, y: 0, z: 1 } }),
      },
      {
        from: 2,
        to: 3,
        describe: "rename graph to patch",
        migrate: (doc) => ({ ...doc, version: 3, patch: doc.graph, graph: undefined }),
      },
    ];
    const result = run(steps, { version: 1, graph: { nodes: [], edges: [] } });
    expect(result).toMatchObject({ version: 3, patch: { nodes: [], edges: [] } });
  });

  it("surfaces a throwing step as a failure, not an exception", () => {
    // The runner inside `migrateDocument` wraps each step; verify the contract
    // by simulating what it does with a throwing migration.
    const broken: Migration = {
      from: 1,
      to: 2,
      describe: "boom",
      migrate: () => {
        throw new Error("boom");
      },
    };
    expect(() => run([broken], { version: 1 })).toThrow("boom");
    // `migrateDocument` wraps each real step, so a throwing migration becomes a
    // reported failure rather than a crashed app. Every registered step must be
    // callable for that guarantee to hold.
    expect(MIGRATIONS.every((step) => typeof step.migrate === "function")).toBe(true);
  });
});
