/**
 * A single requestAnimationFrame loop shared by every animated widget.
 *
 * One loop for all subscribers keeps the main thread quiet when many node
 * indicators, cables and the spectrum are on screen at once.
 */
export type FrameFn = () => void;

const subscribers = new Set<FrameFn>();
let rafId = 0;

function loop(): void {
  for (const fn of subscribers) {
    try {
      fn();
    } catch (error) {
      // Never let one broken widget kill the shared loop.
      console.error("[ticker] frame callback failed", error);
    }
  }
  rafId = requestAnimationFrame(loop);
}

/** Subscribe to the shared frame loop. Returns an unsubscribe function. */
export function subscribeFrame(fn: FrameFn): () => void {
  subscribers.add(fn);
  if (rafId === 0) rafId = requestAnimationFrame(loop);
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };
}

export const frameSubscriberCount = (): number => subscribers.size;
