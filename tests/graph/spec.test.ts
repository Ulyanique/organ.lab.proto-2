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
