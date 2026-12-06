/**
 * Byte-level LZSS + base64url, used to keep share links short.
 *
 * Why hand-rolled and not `CompressionStream`: the session reads a share link
 * **synchronously** while initialising state, and the platform compressor is
 * async-only. A sync codec also keeps the link format testable end-to-end in
 * jsdom without polyfills, and adding no dependency keeps the bundle honest.
 *
 * Format (before base64url):
 *
 *   [u32 little-endian uncompressed length][token stream]
 *
 * The token stream is a sequence of groups; each group starts with a flag byte
 * whose bits (MSB first) say whether the matching token is a literal (1) or a
 * back-reference (0):
 *
 *   literal:  8 bits — the byte
 *   reference: 12 bits offset (1…4095) + 4 bits (length − MIN_MATCH)
 *
 * Everything here is pure and byte-oriented; text is UTF-8 encoded by the caller
 * wrappers (`encodeText` / `decodeText`).
 */

/** Back-reference window in bytes. */
export const LZ_WINDOW = 4096;
/** Shortest profitable match. */
export const LZ_MIN_MATCH = 4;
/** Longest match: 4 encoded bits above `LZ_MIN_MATCH`. */
export const LZ_MAX_MATCH = LZ_MIN_MATCH + 15;
/** Marker prefix that tells a compressed share payload from a plain JSON one. */
export const LZ_PREFIX = "lz:";

class BitWriter {
  private bytes: number[] = [];
  private current = 0;
  private bits = 0;

  writeBit(bit: 0 | 1): void {
    this.current = (this.current << 1) | bit;
    this.bits += 1;
    if (this.bits === 8) {
      this.bytes.push(this.current);
      this.current = 0;
      this.bits = 0;
    }
  }

  writeBits(value: number, count: number): void {
    for (let shift = count - 1; shift >= 0; shift -= 1) {
      this.writeBit(((value >> shift) & 1) as 0 | 1);
    }
  }

  /** Pad the trailing partial byte with zeros; the length header bounds reading. */
  finish(): Uint8Array {
    if (this.bits > 0) {
      this.bytes.push(this.current << (8 - this.bits));
      this.current = 0;
      this.bits = 0;
    }
    return Uint8Array.from(this.bytes);
  }
}

class BitReader {
  private position = 0;
  constructor(private readonly bytes: Uint8Array) {}

  readBit(): 0 | 1 {
    const byte = this.bytes[this.position >> 3];
    if (byte === undefined) return 0;
    const bit = (byte >> (7 - (this.position & 7))) & 1;
    this.position += 1;
    return bit as 0 | 1;
  }

  readBits(count: number): number {
    let value = 0;
    for (let index = 0; index < count; index += 1) value = (value << 1) | this.readBit();
    return value;
  }
}

/**
 * Index every 3-byte prefix to its positions.
 *
 * Buckets keep *all* positions: trimming them from the front silently lost the
 * only matches inside the window once the stream grew past it (a 1.8 kB input of
 * `abcabcabc…` expanded instead of shrinking). The candidate loop below walks the
 * bucket backwards and stops at the window edge, so old entries cost nothing.
 */
function buildIndex(bytes: Uint8Array): Map<number, number[]> {
  const index = new Map<number, number[]>();
  for (let position = 0; position + 2 < bytes.length; position += 1) {
    const key = (bytes[position] << 16) | (bytes[position + 1] << 8) | bytes[position + 2];
    const bucket = index.get(key);
    if (bucket) bucket.push(position);
    else index.set(key, [position]);
  }
  return index;
}

function findMatch(
  bytes: Uint8Array,
  position: number,
  index: Map<number, number[]>,
): { offset: number; length: number } | null {
  if (position + LZ_MIN_MATCH > bytes.length) return null;
  const key = (bytes[position] << 16) | (bytes[position + 1] << 8) | bytes[position + 2];
  const candidates = index.get(key);
  if (!candidates) return null;

  let bestOffset = 0;
  let bestLength = 0;
  const limit = Math.min(LZ_MAX_MATCH, bytes.length - position);
  for (let index$ = candidates.length - 1; index$ >= 0; index$ -= 1) {
    const candidate = candidates[index$];
    if (candidate >= position) continue;
    const offset = position - candidate;
    if (offset > LZ_WINDOW) break;
    let length = 0;
    while (length < limit && bytes[candidate + length] === bytes[position + length]) {
      length += 1;
    }
    if (length > bestLength) {
      bestLength = length;
      bestOffset = offset;
      if (bestLength === limit) break;
    }
  }
  if (bestLength < LZ_MIN_MATCH) return null;
  return { offset: bestOffset, length: bestLength };
}

/**
 * Compress bytes. Small or incompressible input still produces valid output.
 *
 * Tokens are collected in groups of 8 so the flag byte can precede them; every
 * token is a whole number of bytes (8 or 16 bits), which keeps the bitstream
 * byte-aligned at each group boundary.
 */
export function compressBytes(bytes: Uint8Array): Uint8Array {
  const header = new Uint8Array(4);
  header[0] = bytes.length & 0xff;
  header[1] = (bytes.length >>> 8) & 0xff;
  header[2] = (bytes.length >>> 16) & 0xff;
  header[3] = (bytes.length >>> 24) & 0xff;
  if (bytes.length === 0) return header;

  const index = buildIndex(bytes);
  const writer = new BitWriter();

  type Token = { literal: number } | { offset: number; length: number };
  let group: Token[] = [];

  const flushGroup = () => {
    let flags = 0;
    for (let slot = 0; slot < 8; slot += 1) {
      const token = group[slot];
      flags = (flags << 1) | (token && "literal" in token ? 1 : 0);
    }
    writer.writeBits(flags, 8);
    for (const token of group) {
      if ("literal" in token) {
        writer.writeBits(token.literal, 8);
      } else {
        writer.writeBits(token.offset, 12);
        writer.writeBits(token.length - LZ_MIN_MATCH, 4);
      }
    }
    group = [];
  };

  let position = 0;
  while (position < bytes.length) {
    const match = findMatch(bytes, position, index);
    if (match) {
      group.push({ offset: match.offset, length: match.length });
      position += match.length;
    } else {
      group.push({ literal: bytes[position] });
      position += 1;
    }
    if (group.length === 8) flushGroup();
  }
  if (group.length > 0) flushGroup();

  const body = writer.finish();
  const out = new Uint8Array(4 + body.length);
  out.set(header, 0);
  out.set(body, 4);
  return out;
}

/** Decompress what `compressBytes` produced. Throws on a malformed stream. */
export function decompressBytes(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 4) throw new Error("lz: truncated header");
  const length = bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24);
  if (length === 0) return new Uint8Array(0);
  const reader = new BitReader(bytes.subarray(4));
  const out = new Uint8Array(length);
  let produced = 0;

  while (produced < length) {
    const flags = reader.readBits(8);
    for (let token = 7; token >= 0 && produced < length; token -= 1) {
      const isLiteral = ((flags >> token) & 1) === 1;
      if (isLiteral) {
        out[produced] = reader.readBits(8);
        produced += 1;
        continue;
      }
      const offset = reader.readBits(12);
      const matchLength = reader.readBits(4) + LZ_MIN_MATCH;
      if (offset === 0 || offset > produced) throw new Error("lz: bad back-reference");
      for (let copy = 0; copy < matchLength && produced < length; copy += 1) {
        out[produced] = out[produced - offset]!;
        produced += 1;
      }
    }
  }
  return out;
}

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const BASE64URL_LOOKUP = new Map<string, number>(
  [...BASE64URL].map((char, index) => [char, index]),
);

/** URL-safe base64 without padding — safe inside `location.hash`. */
export function toBase64Url(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    out += BASE64URL[a >> 2];
    out += BASE64URL[((a & 0x03) << 4) | ((b ?? 0) >> 4)];
    if (b === undefined) break;
    out += BASE64URL[((b & 0x0f) << 2) | ((c ?? 0) >> 6)];
    if (c === undefined) break;
    out += BASE64URL[c & 0x3f];
  }
  return out;
}

/** Inverse of `toBase64Url`. Throws on characters outside the alphabet. */
export function fromBase64Url(text: string): Uint8Array {
  if (text.length % 4 === 1) throw new Error("lz: bad base64 length");
  const bytes: number[] = [];
  for (let index = 0; index < text.length; index += 4) {
    const chunk = text.slice(index, index + 4);
    const values = [...chunk].map((char) => {
      const value = BASE64URL_LOOKUP.get(char);
      if (value === undefined) throw new Error(`lz: bad base64 character «${char}»`);
      return value;
    });
    const [a, b, c, d] = values;
    bytes.push(((a ?? 0) << 2) | ((b ?? 0) >> 4));
    if (chunk.length > 2) bytes.push((((b ?? 0) & 0x0f) << 4) | ((c ?? 0) >> 2));
    if (chunk.length > 3) bytes.push((((c ?? 0) & 0x03) << 6) | (d ?? 0));
  }
  return Uint8Array.from(bytes);
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Compress text into a `lz:`-prefixed, URL-safe token. */
export function compressText(text: string): string {
  return LZ_PREFIX + toBase64Url(compressBytes(encoder.encode(text)));
}

/** Inverse of `compressText`; returns `null` for anything unreadable. */
export function decompressText(token: string): string | null {
  if (!token.startsWith(LZ_PREFIX)) return null;
  try {
    return decoder.decode(decompressBytes(fromBase64Url(token.slice(LZ_PREFIX.length))));
  } catch {
    return null;
  }
}
