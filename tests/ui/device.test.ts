import { describe, expect, it } from "vitest";
import {
  MEDIUM_MIN,
  TOUCH_TARGET,
  WIDE_MIN,
  hitTarget,
  railIsDrawer,
  sizeFromWidth,
  traitsFrom,
} from "../../src/ui/lib/device";

const matchFrom = (features: Record<string, boolean>) => (query: string) => {
  for (const [key, value] of Object.entries(features)) {
    if (query.includes(key)) return value;
  }
  return false;
};

describe("layout buckets", () => {
  it("splits at the documented thresholds", () => {
    expect(sizeFromWidth(WIDE_MIN)).toBe("wide");
    expect(sizeFromWidth(WIDE_MIN - 1)).toBe("medium");
    expect(sizeFromWidth(MEDIUM_MIN)).toBe("medium");
    expect(sizeFromWidth(MEDIUM_MIN - 1)).toBe("compact");
  });

  it("covers phone-sized viewports", () => {
    for (const width of [320, 360, 390, 414, 480]) {
      expect(sizeFromWidth(width)).toBe("compact");
    }
  });

  it("covers tablet-sized viewports", () => {
    for (const width of [768, 820, 834, 1024]) {
      expect(["medium", "wide"]).toContain(sizeFromWidth(width));
    }
  });
});

describe("traits", () => {
  it("reads a mouse as fine with hover", () => {
    const traits = traitsFrom(matchFrom({ "pointer: coarse": false, "hover: hover": true }), 1440);
    expect(traits).toMatchObject({ pointer: "fine", hover: true, size: "wide" });
  });

  it("reads a finger as coarse without hover", () => {
    const traits = traitsFrom(matchFrom({ "pointer: coarse": true, "hover: hover": false }), 390);
    expect(traits).toMatchObject({ pointer: "coarse", hover: false, size: "compact" });
  });

  it("honours reduce-motion", () => {
    const traits = traitsFrom(matchFrom({ "prefers-reduced-motion: reduce": true }), 800);
    expect(traits.reducedMotion).toBe(true);
  });
});

describe("hit targets", () => {
  it("grows for a coarse pointer", () => {
    expect(hitTarget("coarse")).toBeGreaterThan(hitTarget("fine"));
    // 44 px is the platform minimum for a finger (Apple HIG / Material).
    expect(TOUCH_TARGET.coarse).toBeGreaterThanOrEqual(44);
  });

  it("keeps desktop density unchanged", () => {
    expect(hitTarget("fine")).toBe(24);
  });
});

describe("rail behaviour", () => {
  it("becomes a drawer only on compact screens", () => {
    const base = { pointer: "fine" as const, hover: true, reducedMotion: false };
    expect(railIsDrawer({ ...base, size: "compact" })).toBe(true);
    expect(railIsDrawer({ ...base, size: "medium" })).toBe(false);
    expect(railIsDrawer({ ...base, size: "wide" })).toBe(false);
  });
});
