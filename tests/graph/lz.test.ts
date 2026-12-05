import { describe, expect, it } from "vitest";
import { toEnvelope } from "../../src/graph/interchange";
import { buildDefaultGraph } from "../../src/graph/presets";
import {
  LZ_MAX_MATCH,
  LZ_MIN_MATCH,
  LZ_PREFIX,
  compressBytes,
  compressText,
  decompressBytes,
  decompressText,
  fromBase64Url,
  toBase64Url,
} from "../../src/graph/lz";

const encoder = new TextEncoder();

function roundTrip(text: string): string {
  const token = compressText(text);
  expect(token.startsWith(LZ_PREFIX)).toBe(true);
  const restored = decompressText(token);
  expect(restored).toBe(text);
  return token;
}

describe("bit plumbing", () => {
  it("round-trips bytes of every length through the base64url alphabet", () => {
    for (let length = 0; length <= 40; length += 1) {
      const bytes = Uint8Array.from({ length }, (_, index) => (index * 37) % 256);
      expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
    }
  });

  it("emits only URL-safe characters and no padding", () => {
    const bytes = Uint8Array.from({ length: 64 }, (_, index) => index);
    expect(toBase64Url(bytes)).toMatch(/^[A-Za-z0-9_-]*$/);
    expect(toBase64Url(bytes)).not.toContain("=");
  });

  it("rejects characters outside the alphabet", () => {
    expect(() => fromBase64Url("ab$d")).toThrow();
    expect(() => fromBase64Url("abcde")).toThrow();
  });
});

describe("compressBytes", () => {
  it("round-trips empty, single-byte and binary payloads", () => {
    for (const bytes of [
      new Uint8Array(0),
      Uint8Array.from([0]),
      Uint8Array.from([0, 255]),
      Uint8Array.from({ length: 300 }, (_, index) => (index * 91) % 256),
    ]) {
      expect(decompressBytes(compressBytes(bytes))).toEqual(bytes);
    }
  });

  it("shrinks highly repetitive input, even once it outgrows the window", () => {
    // Regression: buckets used to be trimmed to their 64 most recent positions,
    // which dropped every match inside the 4 KB window for longer streams and made
    // the output grow. Each of these must now compress to roughly its token count.
    for (const repeats of [20, 60, 200, 1000]) {
      const bytes = encoder.encode("abcabcabc".repeat(repeats));
      expect(compressBytes(bytes).length).toBeLessThan(bytes.length / 3);
    }
  });

  it("never grows incompressible input catastrophically", () => {
    // Pseudo-random bytes: no matches, so every byte costs one literal token.
    const bytes = Uint8Array.from({ length: 512 }, (_, index) => (index * 7919) % 251);
    const packed = compressBytes(bytes);
    expect(packed.length).toBeLessThan(bytes.length * 1.5 + 16);
  });

  it("matches the documented window and length limits", () => {
    // A run longer than LZ_MAX_MATCH must be split into several references and
    // still decode exactly.
    const long = "x".repeat(LZ_MAX_MATCH * 3 + LZ_MIN_MATCH);
    expect(decompressText(compressText(long))).toBe(long);
  });

  it("finds references across a long buffer", () => {
    const block = "0123456789abcdef".repeat(4);
    const text = `${block}${"y".repeat(1000)}${block}`;
    const token = roundTrip(text);
    expect(decompressText(token)).toBe(text);
  });

  it("throws on a truncated header", () => {
    expect(() => decompressBytes(Uint8Array.from([1, 2]))).toThrow(/truncated/);
  });

  it("throws on a back-reference that points before the start", () => {
    // Header claims 4 bytes; first token is a reference with offset 1 at position 0.
    const stream = Uint8Array.from([4, 0, 0, 0, 0b01111111, 0x00, 0x10, 0x00]);
    expect(() => decompressBytes(stream)).toThrow(/back-reference/);
  });
});

describe("compressText / decompressText", () => {
  it("round-trips JSON with Cyrillic, escapes and numbers", () => {
    roundTrip(JSON.stringify({ name: "Ночная служба «Ёж»", lines: ["a\\b", 'quo"te'] }));
  });

  it("round-trips text with characters outside the BMP", () => {
    roundTrip("орган 🎹 ∞ ünïcode");
  });

  it("returns null for foreign and damaged tokens", () => {
    expect(decompressText("not-a-token")).toBeNull();
    expect(decompressText(`${LZ_PREFIX}@@@@`)).toBeNull();
    expect(decompressText(`${LZ_PREFIX}AAAA`)).toBeNull();
    expect(decompressText(LZ_PREFIX)).toBeNull();
  });

  it("is deterministic for the same input", () => {
    const text = JSON.stringify({ nodes: Array.from({ length: 20 }, () => "clock") });
    expect(compressText(text)).toBe(compressText(text));
  });

  it("stays fast enough to run on a click (600 nodes, ~66 kB)", () => {
    const nodes = Array.from({ length: 50 }, (_, copy) =>
      buildDefaultGraph().nodes.map((node) => ({ ...node, id: `${node.id}-${copy}` })),
    ).flat();
    const json = JSON.stringify(toEnvelope({ ...buildDefaultGraph(), nodes }));
    expect(json.length).toBeGreaterThan(60_000);

    const started = performance.now();
    const token = compressText(json);
    const compressedIn = performance.now() - started;
    expect(decompressText(token)).toBe(json);

    // Generous ceiling: this runs once per «Ссылка» click, not per frame.
    expect(compressedIn).toBeLessThan(250);
    expect(token.length).toBeLessThan(json.length * 0.35);
  });

  it("decodes what it encodes for every text length up to 64", () => {
    for (let length = 0; length <= 64; length += 1) {
      roundTrip("a".repeat(length));
    }
  });
});
