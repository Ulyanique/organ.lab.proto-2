import { describe, expect, it } from "vitest";
import { formatClock, formatSavedAt, formatSliderValue } from "../../src/ui/lib/format";

describe("formatSavedAt", () => {
  const now = new Date("2026-12-05T14:00:00.000Z");

  it("describes the recent past in words", () => {
    expect(formatSavedAt("2026-12-05T13:59:45.000Z", now)).toBe("только что");
    expect(formatSavedAt("2026-12-05T13:55:00.000Z", now)).toBe("5 мин назад");
    expect(formatSavedAt("2026-12-05T12:00:00.000Z", now)).toBe("2 ч назад");
    expect(formatSavedAt("2026-12-04T14:00:00.000Z", now)).toBe("вчера");
    expect(formatSavedAt("2026-12-02T14:00:00.000Z", now)).toBe("3 дн назад");
  });

  it("falls back to a date once the slot is a week old", () => {
    expect(formatSavedAt("2026-11-20T10:00:00.000Z", now)).toBe("20.11.2026");
  });

  it("treats a future timestamp (clock skew) as fresh", () => {
    expect(formatSavedAt("2026-12-06T14:00:00.000Z", now)).toBe("только что");
  });

  it("survives an unparseable timestamp", () => {
    expect(formatSavedAt("not a date", now)).toBe("—");
  });

  it("is stable for a fixed clock, so tests never flake", () => {
    const once = formatSavedAt("2026-12-05T10:00:00.000Z", now);
    expect(formatSavedAt("2026-12-05T10:00:00.000Z", now)).toBe(once);
  });
});

describe("existing formatters", () => {
  it("formats a clock and clamps negatives", () => {
    expect(formatClock(3725)).toBe("01:02:05");
    expect(formatClock(-10)).toBe("00:00:00");
  });

  it("formats slider values with unit, percent and decimals", () => {
    expect(formatSliderValue(0.78, { pct: true })).toBe("78%");
    expect(formatSliderValue(2.5, { dec: 2, unit: " с" })).toBe("2.50 с");
  });
});
