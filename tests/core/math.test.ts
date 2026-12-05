import { describe, expect, it } from "vitest";
import { clamp, deepFreeze, lerp, mod } from "../../src/core/math";

describe("math", () => {
  it("mod returns a positive remainder for negative inputs", () => {
    expect(mod(-1, 12)).toBe(11);
    expect(mod(13, 12)).toBe(1);
    expect(mod(0, 7)).toBe(0);
  });

  it("clamp bounds both sides", () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });

  it("lerp interpolates linearly", () => {
    expect(lerp(0, 10, 0.25)).toBe(2.5);
  });

  it("deepFreeze freezes nested objects", () => {
    const value = deepFreeze({ a: { b: 1 } });
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(value.a)).toBe(true);
  });
});
