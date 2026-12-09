/** Main-thread scheduler delivery samples, using wall-clock milliseconds. */
export interface SchedulerSample {
  readonly time: number;
  readonly delay: number;
}

export const SCHEDULER_WINDOW_MS = 5000;
const LATE_MS = 100;
const EPISODE_GAP_MS = 500;
const WARNING_EPISODES = 3;

/**
 * Group nearby delayed deliveries into one episode: a single blocked main thread
 * can release several queued worker messages at once. This is a heuristic, not
 * an audio-thread or CPU meter. A worker timer that itself stalls is not covered.
 */
export function summarizeScheduler(samples: readonly SchedulerSample[], now: number) {
  let max: number | null = null;
  let episodes = 0;
  let previousLate = -Infinity;
  for (const { time, delay } of samples) {
    if (time < now - SCHEDULER_WINDOW_MS || time > now || !Number.isFinite(delay)) continue;
    max = Math.max(max ?? 0, delay);
    if (delay >= LATE_MS) {
      if (time - previousLate >= EPISODE_GAP_MS) episodes++;
      previousLate = time;
    }
  }
  return { maxMs: max === null ? null : Math.round(max), warning: episodes >= WARNING_EPISODES };
}
