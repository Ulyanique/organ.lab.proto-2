import { describe, expect, it, vi } from "vitest";
import { createIdSource, newId } from "../../src/core/id";

describe("id source", () => {
  it("uses crypto.randomUUID when the runtime provides it", () => {
    const randomUUID = vi.fn(() => "uuid-1");
    vi.stubGlobal("crypto", { ...crypto, randomUUID });
    const source = createIdSource();
    expect(source()).toBe("uuid-1");
    expect(randomUUID).toHaveBeenCalledTimes(1);
  });

  it("falls back to a timestamped counter without crypto", () => {
    vi.stubGlobal("crypto", undefined);
    const source = createIdSource();
    const first = source();
    const second = source();
    expect(first).toMatch(/^id-[a-z0-9]+-[a-z0-9]+$/);
    expect(first).not.toBe(second);
  });

  it("ignores a crypto object without randomUUID", () => {
    vi.stubGlobal("crypto", { getRandomValues: () => new Uint8Array(1) });
    expect(createIdSource()()).toMatch(/^id-/);
  });

  it("exposes a module-level generator", () => {
    vi.stubGlobal("crypto", { ...crypto, randomUUID: () => "uuid-module" });
    expect(typeof newId()).toBe("string");
    expect(newId().length).toBeGreaterThan(0);
  });
});
