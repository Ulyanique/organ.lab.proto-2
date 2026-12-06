import { describe, expect, it } from "vitest";
import { createRng, mulberry32 } from "../../src/core/random";

describe("random", () => {
  it("is deterministic for a given seed", () => {
    const a = createRng(42);
    const b = createRng(42);
    const sequenceA = Array.from({ length: 8 }, () => a.next());
    const sequenceB = Array.from({ length: 8 }, () => b.next());
    expect(sequenceA).toEqual(sequenceB);
  });

  it("produces values in [0, 1)", () => {
    const next = mulberry32(7);
    for (let i = 0; i < 1000; i++) {
      const value = next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("int() is inclusive on both bounds", () => {
    const rng = createRng(3);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(rng.int(1, 3));
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });

  it("weighted() only returns positively weighted values", () => {
    const rng = createRng(9);
    for (let i = 0; i < 200; i++) {
      const value = rng.weighted<"a" | "b">([
        ["a", 1],
        ["b", 0],
      ]);
      expect(value).toBe("a");
    }
  });

  it("pick() throws on an empty array", () => {
    expect(() => createRng(1).pick([])).toThrow();
  });

  it("weighted() throws without positive weights", () => {
    expect(() => createRng(1).weighted([["a", 0]])).toThrow();
  });
});
