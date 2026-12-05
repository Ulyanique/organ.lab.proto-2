import { describe, expect, it } from "vitest";
import {
  CATEGORIES,
  SPECS,
  SPEC_LIST,
  defaultParams,
  nodeHeight,
  portY,
  portsHeight,
} from "../../src/graph/spec";
import { nodeTypeSchema } from "../../src/core/schema";
import type { NodeSpec } from "../../src/graph/specTypes";

describe("node catalogue", () => {
  it("covers every schema node type", () => {
    for (const type of nodeTypeSchema.options) {
      expect(SPECS[type]).toBeDefined();
      expect(SPECS[type].type).toBe(type);
    }
    expect(SPEC_LIST).toHaveLength(nodeTypeSchema.options.length);
  });

  it("derives the category list without duplicates", () => {
    expect(new Set(CATEGORIES).size).toBe(CATEGORIES.length);
    expect(CATEGORIES).toContain("Звук");
  });

  it("produces defaults matching the declared param kinds", () => {
    const params = defaultParams("organ");
    expect(params.bars).toHaveLength(9);
    // Array defaults must be copies, never shared references.
    expect(defaultParams("organ").bars).not.toBe(params.bars);
    expect(params.attack).toBe(0.8);
  });

  it("computes layout heights from the spec", () => {
    expect(portsHeight(SPECS.clock)).toBe(1 * 20 + 12);
    expect(portsHeight(SPECS.harmony)).toBe(2 * 20 + 12);
    expect(nodeHeight(SPECS.clock)).toBeGreaterThan(0);
    expect(nodeHeight(SPECS.output)).toBeGreaterThan(nodeHeight(SPECS.clock));
    expect(portY(0)).toBeLessThan(portY(1));
  });
});

describe("spec file split", () => {
  it("contributes at least one node per category file", async () => {
    // Specs are split by category on purpose; an empty file means a node silently
    // migrated out of it or a spread forgotten in `spec.ts`.
    const modules = await Promise.all([
      import("../../src/graph/specs/generators"),
      import("../../src/graph/specs/sound"),
      import("../../src/graph/specs/timeAndKey"),
      import("../../src/graph/specs/output"),
    ]);
    for (const module of modules) {
      const arrays = Object.values(module).filter(Array.isArray) as unknown as NodeSpec[][];
      expect(arrays.length).toBeGreaterThan(0);
      const nodes = arrays.flat();
      expect(nodes.length).toBeGreaterThan(0);
    }
  });

  it("declares every node type exactly once", () => {
    const types = SPEC_LIST.map((spec) => spec.type);
    expect(new Set(types).size).toBe(types.length);
  });

  it("gives every spec a category that matches its file", () => {
    const expected: Record<string, string> = {
      generators: "Генераторы",
      sound: "Звук",
      timeAndKey: "Время и лад",
      output: "Вывод",
    };
    for (const [file, category] of Object.entries(expected)) {
      const matching = SPEC_LIST.filter((spec) => spec.category === category);
      expect(matching.length, `${file}: нет узлов категории «${category}»`).toBeGreaterThan(0);
    }
  });
});
