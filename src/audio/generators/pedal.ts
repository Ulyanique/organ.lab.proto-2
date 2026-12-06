import { toMidi, type Win } from "../../core/music";
import { mod } from "../../core/math";
import { Generator } from "./generator";

const PEDAL_MODES = { bass: 0, tonic: 1, pulse: 2 } as const;

/** Sustained pedal point generator: bass, pedal tonic, or pulsing fifth. */
export class PedalUnit extends Generator {
  run(win: Win): void {
    const upstream = this.upstream();
    if (!upstream) return;
    const spb = this.secondsPerBeat(win);
    const mode = Math.round(this.num("mode"));
    const octave = this.num("octave");
    const withFifth = this.num("fifth") === 1;
    if (this.nextBeat < win.b0) this.nextBeat = win.b0;

    let guard = 0;
    while (this.nextBeat < win.b1 && guard++ < 32) {
      const beat = this.nextBeat;
      const chord = upstream.chordAt(beat);
      let hold: number;
      let semi: number;
      let duration: number;

      if (mode === PEDAL_MODES.tonic) {
        hold = 16 - mod(beat, 16);
        if (hold < 2) hold += 16;
        semi = 0;
        duration = hold + 0.2;
      } else if (mode === PEDAL_MODES.pulse) {
        hold = 2;
        semi = chord.semis[0];
        duration = 1.7;
      } else {
        hold = Math.max(1, chord.end - beat);
        semi = chord.semis[0];
        duration = hold + 0.2;
      }

      if (semi > 6) semi -= 12;
      const time = this.timeOf(win, beat);
      const midi = toMidi(upstream.root, semi, octave);
      this.emit(midi, time, duration * spb, 0.9);

      if (withFifth) {
        const rootSemi = chord.semis[0];
        const fifth = chord.semis.find((s) => [6, 7, 8].includes(mod(s - rootSemi, 12)));
        const interval =
          mode === PEDAL_MODES.tonic ? 7 : fifth !== undefined ? mod(fifth - rootSemi, 12) : 7;
        this.emit(midi + interval, time, duration * spb, 0.55);
      }
      this.nextBeat += hold;
    }
  }
}
