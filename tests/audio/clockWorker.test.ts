import { afterEach, describe, expect, it, vi } from "vitest";
import { createTicker } from "../../src/audio/clockWorker";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("scheduler ticker", () => {
  it("falls back when a worker fails asynchronously and stops cleanly", () => {
    vi.useFakeTimers();
    const tick = vi.fn();
    const worker = {
      onmessage: null,
      onerror: null as ((event: { preventDefault: () => void }) => void) | null,
      postMessage: vi.fn(),
      terminate: vi.fn(),
    };
    vi.stubGlobal(
      "Worker",
      vi.fn(function () {
        return worker;
      }),
    );
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() });
    const ticker = createTicker(100, tick);
    ticker.start();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test");
    worker.onerror?.({ preventDefault: vi.fn() });
    expect(worker.terminate).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(300);
    expect(tick).toHaveBeenCalledTimes(3);
    ticker.stop();
    vi.advanceTimersByTime(200);
    expect(tick).toHaveBeenCalledTimes(3);
  });

  it("falls back when worker construction throws", () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "Worker",
      vi.fn(function () {
        throw new Error("blocked");
      }),
    );
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() });
    const tick = vi.fn();
    const ticker = createTicker(100, tick);
    ticker.start();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test");
    vi.advanceTimersByTime(100);
    expect(tick).toHaveBeenCalledOnce();
    ticker.stop();
  });
});
