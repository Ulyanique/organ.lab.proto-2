/**
 * Historical tuning temperaments.
 *
 * Equal temperament is a compromise everyone now accepts as "in tune". On an
 * organ it is not neutral: a pipe organ's whole personality in the Baroque
 * repertoire comes from temperaments where some thirds are pure and others are
 * wide. This module holds the cent tables so the organ can be switched between
 * them, and it is pure arithmetic — no Web Audio, no React.
 *
 * Cents are measured **within the octave starting at C** (C = 0), which is how
 * tuning treatises print them. Deviations are taken from equal temperament, so a
 * temperament is a 12-number table of `cents − index × 100`.
 */
import { mod } from "./math";

/** Semitone names, C first, matching the `cents` tables below. */
export const PITCH_CLASSES = "C C# D D# E F F# G G# A A# B".split(" ");

/** Syntonic comma (81/80) in cents — the "comma" most temperaments distribute. */
export const SYNTONIC_COMMA = 21.506;
/** Pythagorean comma (531441/524288) in cents. */
export const PYTHAGOREAN_COMMA = 23.46;
/** A pure (just) major third, 5:4. */
export const JUST_MAJOR_THIRD = 386.314;
/** Equal-tempered major third. */
export const EQUAL_MAJOR_THIRD = 400;

export type TemperamentId = "equal" | "werckmeister3" | "kirnberger3" | "just" | "pythagorean";

export interface Temperament {
  readonly id: TemperamentId;
  readonly name: string;
  /** Cents above C for each of the 12 pitch classes, within one octave. */
  readonly cents: readonly number[];
  /** One line on what this tuning does, shown in the UI. */
  readonly note: string;
}

/**
 * 12-TET: every semitone is exactly 100 cents. Every key sounds the same, and
 * every major third is 13.7 cents wider than pure.
 */
const EQUAL: readonly number[] = Array.from({ length: 12 }, (_, index) => index * 100);

/**
 * Werckmeister III (1691).
 *
 * The Pythagorean comma is distributed over four fifths (C–G, G–D, D–A,
 * B–F♯); the other eight are pure. All twelve keys are usable, none of them is
 * neutral. Values from the standard table (C 0, C♯ 90.225, D 192.180, …).
 */
const WERCKMEISTER_III: readonly number[] = [
  0, 90.225, 192.18, 294.135, 390.225, 498.045, 588.27, 696.09, 792.18, 888.27, 996.09, 1092.18,
];

/**
 * Kirnberger III.
 *
 * Four fifths narrowed by a quarter of the syntonic comma gives the one thing
 * Werckmeister cannot: a **pure** C–E third (386.314 cents). That is why it is
 * the temperament many Baroque organ builders settled on.
 */
const KIRNBERGER_III: readonly number[] = [
  0, 90.225, 193.157, 294.135, 386.314, 498.045, 590.224, 696.578, 792.18, 889.735, 996.09,
  1088.269,
];

/**
 * Just intonation on C (5-limit).
 *
 * Every interval to the tonic is a simple ratio, so the tonic chord beats not at
 * all. The price is a wolf fifth between G♯ and E♭ — usable only near C, which is
 * exactly the trade a drone-based patch wants.
 */
const JUST: readonly number[] = [
  0, 111.731, 203.91, 315.641, 386.314, 498.045, 590.224, 701.955, 813.686, 884.359, 1017.596,
  1088.269,
];

/**
 * Pythagorean tuning: pure fifths (3:2) stacked from C.
 *
 * The purest fifths of all and very wide thirds (407.82). The historic sound of
 * medieval and early-Renaissance organ music.
 */
const PYTHAGOREAN: readonly number[] = [
  0, 90.225, 203.91, 294.135, 407.82, 498.045, 611.73, 701.955, 792.18, 905.865, 996.09, 1101.955,
];

export const TEMPERAMENTS: readonly Temperament[] = [
  {
    id: "equal",
    name: "Равномерный",
    cents: EQUAL,
    note: "Современный стандарт: все тональности одинаковы, терции шире чистых на 13.7 цента.",
  },
  {
    id: "werckmeister3",
    name: "Веркмайстер III",
    cents: WERCKMEISTER_III,
    note: "1691: четыре квинты сужены, восемь чистых. Все тональности пригодны, у каждой свой характер.",
  },
  {
    id: "kirnberger3",
    name: "Кирнбергер III",
    cents: KIRNBERGER_III,
    note: "Чистая терция C–E — то, чего у Веркмайстера нет. Любимый строй барочных органов.",
  },
  {
    id: "just",
    name: "Чистый (C)",
    cents: JUST,
    note: "Все интервалы к тонике — простые отношения, тонический аккорд не бьётся. «Волчья квинта» вдали от C.",
  },
  {
    id: "pythagorean",
    name: "Пифагорейский",
    cents: PYTHAGOREAN,
    note: "Чистые квинты 3:2, широкие терции. Звук средневековья и раннего Возрождения.",
  },
];

export const DEFAULT_TEMPERAMENT: TemperamentId = "equal";

const BY_ID = new Map(TEMPERAMENTS.map((temperament) => [temperament.id, temperament]));

/** Look a temperament up; unknown ids fall back to equal temperament. */
export function temperamentById(id: string | undefined): Temperament {
  return BY_ID.get(id as TemperamentId) ?? BY_ID.get("equal")!;
}

/** Index of a temperament id in `TEMPERAMENTS`, for a `<choice>` param. */
export function temperamentIndex(id: string | undefined): number {
  const at = TEMPERAMENTS.findIndex((temperament) => temperament.id === id);
  return at === -1 ? 0 : at;
}

/** Pitch class of A — the note a tuner sets from the reference pitch. */
const A_PITCH_CLASS = 9;

/**
 * Deviation in cents of one pitch class from equal temperament.
 *
 * The published tables are *chains from C*, but an instrument is tuned from **A**:
 * a temperament must leave A at the reference pitch, and every other note is
 * measured against it. Subtracting A's own offset is therefore not cosmetic — without
 * it Werckmeister III puts A at 437.03 Hz instead of 440 and the whole organ sits
 * 11.7 cents flat of its own published table. (A test caught exactly that.)
 *
 * `pitchClass` is modulo 12, so callers can pass a MIDI note directly.
 */
export function deviationCents(temperament: Temperament, pitchClass: number): number {
  const pitch = mod(Math.round(pitchClass), 12);
  const raw = (index: number) => temperament.cents[index] - index * 100;
  return raw(pitch) - raw(A_PITCH_CLASS);
}

/**
 * Fold a deviation table into one octave's worth of table entries.
 *
 * Returns whole octaves out of the picture: the deviation for C♯ applies to every
 * C♯, so callers only ever need the pitch class.
 */
export function deviationTable(temperament: Temperament): readonly number[] {
  return temperament.cents.map((_, index) => deviationCents(temperament, index));
}

/**
 * Frequency of a MIDI note in a temperament.
 *
 * Tuning tables are written relative to C, but instruments are tuned from A.
 * The deviation is therefore taken against the note's own pitch class and
 * applied on top of the equal-tempered frequency — which keeps A4 at exactly the
 * reference pitch for every temperament, as a tuner would.
 */
export function frequencyIn(
  midi: number,
  temperament: Temperament | TemperamentId,
  reference = 440,
): number {
  const table = typeof temperament === "string" ? temperamentById(temperament) : temperament;
  const equal = reference * Math.pow(2, (midi - 69) / 12);
  const cents = deviationCents(table, midi % 12);
  return equal * Math.pow(2, cents / 1200);
}

/**
 * Size of an interval in cents, as the temperament actually plays it.
 *
 * Useful for tests and for the UI: `intervalCents("kirnberger3", 0, 4)` is
 * 386.314 — a pure major third — while equal temperament gives exactly 400.
 */
export function intervalCents(
  id: TemperamentId,
  fromPitchClass: number,
  toPitchClass: number,
): number {
  const temperament = temperamentById(id);
  const from = temperament.cents[mod(fromPitchClass, 12)];
  const to = temperament.cents[mod(toPitchClass, 12)];
  const span = mod(to - from, 1200);
  return span;
}
