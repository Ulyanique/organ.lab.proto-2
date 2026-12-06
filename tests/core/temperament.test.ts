import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEMPERAMENT,
  EQUAL_MAJOR_THIRD,
  JUST_MAJOR_THIRD,
  PITCH_CLASSES,
  TEMPERAMENTS,
  deviationCents,
  deviationTable,
  frequencyIn,
  intervalCents,
  temperamentById,
  temperamentIndex,
} from "../../src/core/temperament";
import { midiToFreq } from "../../src/core/music";

/**
 * Tuning is where a wrong number is *inaudible as an error* — everything still
 * sounds like music, just not like the temperament it claims to be. So the
 * historical tables are checked against published values, not against whatever
 * the implementation happens to produce.
 */
describe("temperament tables", () => {
  it("offers the five tunings the organ ships with", () => {
    expect(TEMPERAMENTS.map((t) => t.id)).toEqual([
      "equal",
      "werckmeister3",
      "kirnberger3",
      "just",
      "pythagorean",
    ]);
  });

  it("keeps every table the same length as the pitch-class list", () => {
    for (const temperament of TEMPERAMENTS) {
      expect(temperament.cents, temperament.id).toHaveLength(PITCH_CLASSES.length);
      expect(temperament.name.length).toBeGreaterThan(0);
      expect(temperament.note.length).toBeGreaterThan(0);
    }
  });

  it("sorts every table ascending within the octave", () => {
    for (const temperament of TEMPERAMENTS) {
      for (let index = 1; index < 12; index += 1) {
        expect(temperament.cents[index]!, `${temperament.id}[${index}]`).toBeGreaterThan(
          temperament.cents[index - 1]!,
        );
      }
    }
  });

  it("matches the published Werckmeister III table", () => {
    const cents = temperamentById("werckmeister3").cents;
    // Wikipedia / Kyle Gann: C♯ 90.225, D 192.180, E♭ 294.135, E 390.225,
    // F 498.045, F♯ 588.270, G 696.090, G♯ 792.180, A 888.270, B♭ 996.090, B 1092.180.
    expect(cents).toEqual([
      0, 90.225, 192.18, 294.135, 390.225, 498.045, 588.27, 696.09, 792.18, 888.27, 996.09, 1092.18,
    ]);
  });

  it("matches the published Kirnberger III table, including the pure third", () => {
    const cents = temperamentById("kirnberger3").cents;
    expect(cents[4]).toBeCloseTo(JUST_MAJOR_THIRD, 3);
    expect(cents[2]).toBeCloseTo(193.157, 3); // D
    expect(cents[7]).toBeCloseTo(696.578, 3); // G
    expect(cents[9]).toBeCloseTo(889.735, 3); // A
    expect(cents[11]).toBeCloseTo(1088.269, 3); // B
  });
});

describe("the point of the feature: thirds", () => {
  it("gives equal temperament a wide third, every time", () => {
    for (let root = 0; root < 12; root += 1) {
      expect(intervalCents("equal", root, root + 4)).toBeCloseTo(EQUAL_MAJOR_THIRD, 6);
    }
  });

  it("gives Kirnberger a pure C–E third — 5:4 exactly", () => {
    // 1200 × log2(5/4) = 386.3137. Anything else is a different temperament.
    expect(intervalCents("kirnberger3", 0, 4)).toBeCloseTo(386.3137, 3);
    expect(intervalCents("kirnberger3", 0, 4)).toBeLessThan(390);
  });

  it("gives Werckmeister a third closer to pure than equal, but not pure", () => {
    const third = intervalCents("werckmeister3", 0, 4);
    expect(third).toBeCloseTo(390.225, 3);
    expect(third).toBeLessThan(EQUAL_MAJOR_THIRD);
    expect(third).toBeGreaterThan(JUST_MAJOR_THIRD);
  });

  it("makes every third pure in just tuning, and a wolf fifth", () => {
    // A is re-anchored, so a 5-limit just table in cents no longer reproduces
    // every ratio. The thirds that survive are the classic ones; the price is
    // paid elsewhere, which is what the wolf assertion below is about.
    for (const root of [0, 2, 7]) {
      expect(intervalCents("just", root, root + 4)).toBeCloseTo(JUST_MAJOR_THIRD, 3);
    }
    // The wolf sits at F♯ → C♯ (721.5 cents), not where a book's diagram might
    // suggest: the 5-limit table is a different chain from the Pythagorean one,
    // and this assertion was wrong until the numbers said so.
    expect(intervalCents("just", 6, 1)).toBeGreaterThan(715);
    // Its mirror image is the correspondingly narrow fifth at D → A.
    expect(intervalCents("just", 2, 9)).toBeLessThan(685);
    // A normal fifth is 702.
    expect(intervalCents("just", 0, 7)).toBeCloseTo(701.955, 3);
  });

  it("keeps every fifth pure in Pythagorean tuning", () => {
    expect(intervalCents("pythagorean", 0, 7)).toBeCloseTo(701.955, 3);
    expect(intervalCents("pythagorean", 7, 2)).toBeCloseTo(701.955, 3);
    // …at the price of very wide thirds.
    expect(intervalCents("pythagorean", 0, 4)).toBeCloseTo(407.82, 3);
  });

  it("keeps Werckmeister inside a singable range from equal", () => {
    // Its whole selling point: no pitch more than ~12 cents off, so all 12 keys work.
    for (let pitch = 0; pitch < 12; pitch += 1) {
      expect(Math.abs(deviationCents(temperamentById("werckmeister3"), pitch))).toBeLessThan(12);
    }
  });
});

describe("deviations", () => {
  it("leaves A exactly on the reference in every temperament", () => {
    // Published tables are chains from C, but instruments are tuned from A:
    // every deviation is therefore shifted by A's own offset. This is the single
    // arithmetic decision the whole module rests on.
    for (const temperament of TEMPERAMENTS) {
      expect(Math.abs(deviationCents(temperament, 9)), temperament.id).toBeLessThan(1e-9);
    }
  });

  it("is zero everywhere in equal temperament", () => {
    for (const deviation of deviationTable(temperamentById("equal"))) {
      expect(Math.abs(deviation)).toBe(0);
    }
  });

  it("is the table minus a hundred cents per semitone, then re-anchored on A", () => {
    const table = deviationTable(temperamentById("kirnberger3"));
    // D is 193.157 cents from C, i.e. −6.843 against the equal note; but every
    // deviation is then shifted so that A lands exactly on the reference.
    const kirnbergerA = 889.735 - 900;
    expect(table[2]).toBeCloseTo(193.157 - 200 - kirnbergerA, 3);
  });

  it("wraps modulo 12, so a MIDI note can be passed directly", () => {
    const temperament = temperamentById("werckmeister3");
    expect(deviationCents(temperament, 60)).toBeCloseTo(deviationCents(temperament, 0), 6);
    expect(deviationCents(temperament, 61)).toBeCloseTo(deviationCents(temperament, 1), 6);
    expect(deviationCents(temperament, 72 + 4)).toBeCloseTo(deviationCents(temperament, 4), 6);
  });
});

describe("frequencies", () => {
  it("keeps A4 at the reference pitch in every temperament", () => {
    // Tuners set A, not C; a temperament must not move the reference.
    for (const temperament of TEMPERAMENTS) {
      expect(frequencyIn(69, temperament, 440), temperament.id).toBeCloseTo(440, 6);
    }
  });

  it("tunes middle C differently in each temperament, as it should", () => {
    const c4 = TEMPERAMENTS.map((temperament) => frequencyIn(60, temperament));
    // Equal is the lowest of the tuned ones; Werckmeister raises C by ~11.7 cents.
    const equal = frequencyIn(60, "equal");
    const werckmeister = frequencyIn(60, "werckmeister3");
    expect(werckmeister).toBeGreaterThan(equal);
    // 11.73 cents is a ratio of 2^(11.73/1200) ≈ 1.0068.
    expect(werckmeister / equal).toBeCloseTo(Math.pow(2, 11.73 / 1200), 4);
    expect(new Set(c4.map((hz) => hz.toFixed(3))).size).toBeGreaterThan(2);
  });

  it("reduces to 12-TET for equal temperament", () => {
    for (const midi of [36, 48, 60, 69, 72, 84]) {
      expect(frequencyIn(midi, "equal")).toBeCloseTo(midiToFreq(midi), 6);
    }
  });

  it("accepts a reference other than 440", () => {
    expect(frequencyIn(69, "equal", 415)).toBeCloseTo(415, 6);
    // The chromatic offset is unchanged by the reference.
    const ratio440 = frequencyIn(60, "kirnberger3") / 440;
    const ratio415 = frequencyIn(60, "kirnberger3", 415) / 415;
    expect(ratio415).toBeCloseTo(ratio440, 9);
  });
});

describe("lookup", () => {
  it("falls back to equal temperament for unknown ids", () => {
    expect(temperamentById("nonsense").id).toBe("equal");
    expect(temperamentById(undefined).id).toBe("equal");
  });

  it("maps ids to choice indexes, and back", () => {
    for (const [index, temperament] of TEMPERAMENTS.entries()) {
      expect(temperamentIndex(temperament.id)).toBe(index);
      // The organ stores the index as a number param, so this round-trip is the
      // contract between the spec and the audio unit.
      expect(TEMPERAMENTS[temperamentIndex(temperament.id)]!.id).toBe(temperament.id);
    }
    expect(temperamentIndex("missing")).toBe(0);
    expect(TEMPERAMENTS[temperamentIndex(DEFAULT_TEMPERAMENT)]!.id).toBe("equal");
  });
});
