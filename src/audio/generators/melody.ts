import { degToSemi, toMidi, type Win } from "../../core/music";
import { clamp } from "../../core/math";
import { globalRng, type Rng } from "../../core/random";
import type { UnitHost } from "../unit";
import type { Params } from "../../graph/specTypes";
import { Generator } from "./generator";
import { freshMotif, mutateMotif, type Step } from "./melodyMotif";
import { queuePhrase, shapeRhythm, type QueuedNote } from "./melodyPhrase";
import { resolveDegree, type PhraseEnding } from "./melodyPitch";

interface Motif {
  steps: Step[];
  start: number;
}

const MOTIF_LIMIT = 4;

/** Melodic memory unit: mutates a repeating contour between rests. */
export class MelodyUnit extends Generator {
  private motifs: Motif[] = [];
  private queue: QueuedNote[] = [];
  private previousEnding: PhraseEnding | null = null;
  private readonly rng: Rng;
  private contour: number;
  private rhythm: number;

  constructor(host: UnitHost, id: string, params: Params, deps: { rng?: Rng } = {}) {
    super(host, id, params);
    this.rng = deps.rng ?? globalRng;
    this.contour = this.num("contour");
    this.rhythm = this.num("rhythm");
  }

  protected override onParams(): void {
    const contour = this.num("contour");
    const rhythm = this.num("rhythm");
    if (contour !== this.contour || rhythm !== this.rhythm) {
      // Finish the queued phrase, then create a fresh motif with the new settings.
      this.motifs = [];
      this.contour = contour;
      this.rhythm = rhythm;
    }
  }

  override reset(): void {
    super.reset();
    this.queue = [];
    this.previousEnding = null;
  }

  run(win: Win): void {
    const upstream = this.upstream();
    if (!upstream) return;
    const spb = this.secondsPerBeat(win);
    if (this.nextBeat < win.b0) this.nextBeat = win.b0;

    let guard = 0;
    while (this.nextBeat < win.b1 && guard++ < 64) {
      if (this.queue.length === 0) this.compose(this.nextBeat);
      const note = this.queue.shift();
      if (!note) break;
      const beat = this.nextBeat;
      if (!note.rest) {
        const degree = resolveDegree(
          note,
          beat,
          note.harmonic ? upstream.chordAt(beat) : null,
          upstream.scale,
          this.previousEnding,
        );
        if (note.last) this.previousEnding = { degree, end: beat + note.duration };
        const midi = toMidi(upstream.root, degToSemi(upstream.scale, degree), 0);
        const naturalVelocity = this.rng.range(0.55, 0.95);
        const velocity =
          naturalVelocity * (1 - note.expressionAmount) + note.expression * note.expressionAmount;
        this.emit(midi, win.t0 + (beat - win.b0) * spb, note.duration * spb * note.gate, velocity);
      }
      this.nextBeat += note.duration;
      if (this.queue.length === 0) this.nextBeat += this.restLength(beat);
    }
  }

  private restLength(beat: number): number {
    const evolve = this.num("evolve");
    const factor = 1 + Math.sin(beat * 0.013 + 1) * 0.6 * evolve;
    if (this.rng.next() < 0.15) return 0;
    return Math.round((1 + this.rng.range(0, 9) * this.num("rest") * factor) * 2) / 2;
  }

  private compose(beat: number): void {
    const evolve = this.num("evolve");
    const range = this.num("range");
    const center = 7 * this.num("octave") + Math.round(Math.sin(beat * 0.021) * 3 * evolve);
    const density = clamp(this.num("density") + Math.sin(beat * 0.017 + 2) * 0.25 * evolve, 0, 1);
    const target = 3.6 - (3.6 - 0.8) * density;
    const low = center - Math.floor(range / 2);
    const high = low + range;

    let steps: Step[];
    let start: number;
    if (this.motifs.length > 0 && this.rng.next() < this.num("memory")) {
      // Recent phrases are favoured, but older motifs can return in a new form.
      const source =
        this.motifs.length === 1
          ? this.motifs[0]
          : this.rng.weighted(this.motifs.map((motif, index) => [motif, index + 1] as const));
      steps = mutateMotif(source.steps, target, this.rng);
      start =
        source.start +
        this.rng.weighted<number>([
          [0, 4],
          [2, 1.5],
          [-2, 1.5],
          [1, 1],
          [-1, 1],
          [4, 0.6],
          [-4, 0.6],
        ]);
    } else {
      steps = freshMotif(target, this.num("contour"), this.rng);
      const spread = Math.max(1, Math.floor(range / 3));
      start = center + this.rng.int(-spread, spread);
    }
    steps = shapeRhythm(steps, target, this.num("rhythm"));
    start = clamp(start, low, high);
    this.motifs.push({ steps, start });
    if (this.motifs.length > MOTIF_LIMIT) this.motifs.shift();

    this.queue = queuePhrase(
      steps,
      start,
      low,
      high,
      {
        phraseGaps: this.num("phraseGaps"),
        chordTones: this.num("chordTones"),
        expression: this.num("expression"),
        articulation: this.num("articulation"),
      },
      this.rng,
    );
  }
}
