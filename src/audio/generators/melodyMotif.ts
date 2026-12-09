/** Seeded melody motif construction. The RNG is injected and consumed in order. */
import type { Rng } from "../../core/random";

export interface Step {
  delta: number;
  duration: number;
}

const DURATION_CHOICES = [0.5, 1, 1.5, 2, 3, 4] as const;

function duration(target: number, rng: Rng): number {
  const spread = 0.6 * target + 0.3;
  return rng.weighted(
    DURATION_CHOICES.map(
      (option) => [option, Math.exp(-(((option - target) / spread) ** 2)) + 0.02] as const,
    ),
  );
}

export function freshMotif(target: number, selectedContour: number, rng: Rng): Step[] {
  const count = rng.int(3, 7);
  const selected = Math.round(selectedContour);
  const contour = selected >= 1 && selected <= 3 ? selected : rng.int(1, 3);
  const direction = rng.pick([-1, 1]);
  const peak = rng.int(Math.max(1, Math.floor(count / 3)), count - 2);
  const steps: Step[] = [];
  for (let i = 0; i < count; i++) {
    let delta = 0;
    if (i > 0) {
      if (contour === 1) {
        // Mostly stepwise, with small turns so phrases do not become scales.
        delta = rng.weighted([
          [-1, 4],
          [1, 4],
          [-2, 1],
          [2, 1],
          [0, 0.5],
        ]);
      } else if (contour === 2) {
        // A direction change around an apex creates a recognisable phrase arc.
        const sign = i <= peak ? direction : -direction;
        delta =
          sign *
          rng.weighted([
            [1, 5],
            [2, 2],
            [-1, 0.7],
            [0, 0.5],
          ]);
      } else {
        // Larger intervals are followed by a step back toward the previous note.
        const previous = steps[i - 1].delta;
        delta =
          Math.abs(previous) >= 3
            ? -Math.sign(previous) * rng.pick([1, 1, 2])
            : direction *
              rng.weighted([
                [3, 3],
                [4, 2],
                [-3, 3],
                [-4, 2],
                [1, 2],
                [-1, 2],
              ]);
      }
    }
    steps.push({ delta, duration: duration(target, rng) });
  }
  steps[count - 1].duration *= rng.pick([1.5, 2, 2]);
  return steps;
}

export function mutateMotif(source: Step[], target: number, rng: Rng): Step[] {
  const steps = source.map((step) => ({ ...step }));
  const roll = rng.next();
  if (roll < 0.32) {
    steps[rng.int(1, steps.length - 1)].delta = rng.pick([-2, -1, 1, 2]);
  } else if (roll < 0.52) {
    steps[rng.int(0, steps.length - 1)].duration = duration(target, rng);
  } else if (roll < 0.67) {
    // Inversion preserves the rhythm but mirrors the melodic intervals.
    for (let i = 1; i < steps.length; i++) steps[i].delta *= -1;
  } else if (roll < 0.8) {
    // Reverse the contour and its rhythm while preserving the initial zero delta.
    return steps.map((_, i) => ({
      delta: i === 0 ? 0 : -source[source.length - i].delta,
      duration: source[source.length - 1 - i].duration,
    }));
  } else if (roll < 0.9 && steps.length > 3) {
    steps.splice(rng.int(1, steps.length - 2), 1);
  } else if (steps.length < 8) {
    steps.splice(rng.int(1, steps.length), 0, {
      delta: rng.pick([-1, 1, -2, 2]),
      duration: duration(target, rng),
    });
  }
  return steps;
}
