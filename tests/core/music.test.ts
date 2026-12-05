import { describe, expect, it } from "vitest";
import {
  MODES,
  Transport,
  buildKeyCtx,
  chordName,
  degToSemi,
  freqToMidi,
  midiToFreq,
  toMidi,
} from "../../src/core/music";

describe("pitch", () => {
  it("converts MIDI 69 to 440 Hz and back", () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(freqToMidi(440)).toBeCloseTo(69, 6);
  });

  it("places middle C at MIDI 60", () => {
    expect(toMidi(0, 0, 4)).toBe(60);
  });

  it("maps scale degrees across octaves", () => {
    const scale = MODES[0].intervals;
    expect(degToSemi(scale, 0)).toBe(0);
    expect(degToSemi(scale, 7)).toBe(12);
    expect(degToSemi(scale, 8)).toBe(13);
    expect(degToSemi(scale, -1)).toBe(-2);
  });
});

describe("chordName", () => {
  it("names triads and sevenths", () => {
    expect(chordName(0, [0, 4, 7])).toBe("C");
    expect(chordName(0, [0, 3, 7])).toBe("Cm");
    expect(chordName(0, [0, 4, 7, 10])).toBe("C7");
    expect(chordName(0, [0, 3, 6])).toBe("C°");
    expect(chordName(0, [0, 4, 8])).toBe("C+");
    expect(chordName(0, [0, 5, 7])).toBe("Csus4");
    expect(chordName(0, [0, 7])).toBe("C5");
  });
});

describe("buildKeyCtx", () => {
  it("exposes the tonic triad and mode name", () => {
    const ctx = buildKeyCtx(2, 0);
    expect(ctx.root).toBe(2);
    expect(ctx.modeName).toBe("Фригийский");
    expect(ctx.chordAt(4).name).toBe("Dm");
    expect(ctx.chordAt(9).start).toBe(8);
  });

  it("clamps out-of-range mode indices", () => {
    expect(buildKeyCtx(0, 999).modeName).toBe(MODES[MODES.length - 1].name);
    expect(buildKeyCtx(0, -5).modeName).toBe(MODES[0].name);
  });
});

describe("Transport", () => {
  it("returns the first window after the look-ahead offset", () => {
    const transport = new Transport();
    transport.bpm = 60;
    const window = transport.step(10, 1);
    expect(window).not.toBeNull();
    expect(window!.t0).toBeCloseTo(10.15, 6);
    expect(window!.b0).toBe(0);
    // 1s look-ahead at 60bpm minus the 0.15s start offset.
    expect(window!.b1 - window!.b0).toBeCloseTo(0.85, 6);
  });

  it("returns null when no new window is due", () => {
    const transport = new Transport();
    transport.bpm = 60;
    transport.step(10, 1);
    expect(transport.step(10, 1)).toBeNull();
  });

  it("advances beats monotonically", () => {
    const transport = new Transport();
    transport.bpm = 120;
    const first = transport.step(1, 1)!;
    const second = transport.step(1, 2)!;
    expect(second.b0).toBeCloseTo(first.b1, 6);
    expect(second.b1).toBeGreaterThan(second.b0);
  });
});
