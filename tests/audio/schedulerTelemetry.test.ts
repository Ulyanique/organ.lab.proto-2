import { describe, expect, it } from "vitest";
import { summarizeScheduler } from "../../src/audio/schedulerTelemetry";

describe("scheduler delay summary", () => {
  it("treats queued messages from one stall as one episode", () => {
    const samples = [
      { time: 1000, delay: 420 },
      { time: 1000, delay: 320 },
      { time: 1001, delay: 220 },
      { time: 1001, delay: 120 },
    ];
    expect(summarizeScheduler(samples, 1100)).toEqual({ maxMs: 420, warning: false });
  });

  it("warns on three separated late episodes and clears after the window", () => {
    const samples = [
      { time: 1000, delay: 110 },
      { time: 1600, delay: 105 },
      { time: 2200, delay: 130 },
      { time: 2400, delay: 1 },
    ];
    expect(summarizeScheduler(samples, 2500)).toEqual({ maxMs: 130, warning: true });
    expect(summarizeScheduler(samples, 6100)).toEqual({ maxMs: 130, warning: false });
    expect(summarizeScheduler(samples, 7500)).toEqual({ maxMs: null, warning: false });
  });

  it("ignores expired, future and invalid samples", () => {
    expect(
      summarizeScheduler(
        [
          { time: 0, delay: 300 },
          { time: 9999, delay: 500 },
          { time: 5000, delay: NaN },
        ],
        6000,
      ),
    ).toEqual({ maxMs: null, warning: false });
    expect(summarizeScheduler([{ time: 1000, delay: 99.6 }], 6000)).toEqual({
      maxMs: 100,
      warning: false,
    });
  });
});
