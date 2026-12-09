/**
 * Pipe-organ voice, built the way an organ is built: **one rank = one rank of
 * pipes**, not one oscillator carrying a stacked spectrum.
 *
 * `HARMONICS[i]` is the harmonic number a drawbar at 16′..1′ contributes, so a
 * drawbar set to 8 levels at 8′ adds a full-amplitude pipe, exactly as the
 * physical slider does.
 */
export const HARMONICS = [1, 3, 2, 4, 6, 8, 10, 12, 16] as const;

/** Drawbar levels, 0..8, as printed on the stop. */
export const MAX_DRAWBAR = 8;

/**
 * Weight of a drawbar at level `n`.
 *
 * Drawbars are not linear: position 8 is full and position 1 is a whisper. A
 * `n / 8` mapping makes the lower half of every slider indistinguishable, which
 * is why real instruments are voiced on a curve. This is the classic ~3 dB per
 * step curve, normalised so level 8 = 1.
 */
export function drawbarGain(level: number): number {
  const clamped = Math.max(0, Math.min(MAX_DRAWBAR, level));
  if (clamped === 0) return 0;
  return Math.pow(10, ((clamped - MAX_DRAWBAR) * 3) / 20);
}

/**
 * Detune per pipe, in cents, from its rank.
 *
 * Every pipe in a real organ is tuned by hand, and the errors are what make a
 * full organ shimmer instead of sounding like one fat oscillator. The offsets are
 * fixed per rank — deterministic, not random per note, so a chord does not
 * change character between repeats.
 */
export function pipeDetune(rank: number, ensemble: number): number {
  // A gentle fan: upper ranks drift sharp, lower ranks flat, by up to ±2.5 cents
  // at full ensemble. Tuned pipes (ensemble = 0) sit dead on pitch.
  const fan = ((rank - (HARMONICS.length - 1) / 2) / ((HARMONICS.length - 1) / 2)) * 2.5;
  return fan * ensemble;
}

/**
 * Phase offset per pipe, in radians.
 *
 * An `OscillatorNode` has no phase setting, so the offset is folded into the
 * oscillator's wave instead: a one-harmonic `PeriodicWave` with
 * `real = sin(φ)`, `imag = cos(φ)` starts at exactly phase φ. That is the only
 * exact way to do it, and it costs nothing at note time because the waves are
 * built once per rank.
 */
export function pipePhase(rank: number): number {
  return (rank * 2.399963) % (Math.PI * 2); // golden-angle spread, no alignment
}

/** One-harmonic wave whose single partial begins at phase `phi`. */
export function phasedWave(ctx: BaseAudioContext, phi: number): PeriodicWave {
  const real = new Float32Array(2);
  const imag = new Float32Array(2);
  real[1] = Math.sin(phi);
  imag[1] = Math.cos(phi);
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}
