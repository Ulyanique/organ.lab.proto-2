/**
 * Look-ahead scheduling ticker.
 *
 * Runs on a dedicated worker so timer drift cannot be caused by main-thread
 * work (React renders, spectrum painting). Falls back to `setInterval` when
 * workers or object URLs are unavailable (SSR, hardened browsers).
 */
export interface Ticker {
  start(): void;
  stop(): void;
}

const WORKER_SOURCE = (periodMs: number) =>
  `let id=0;onmessage=e=>{clearInterval(id);if(e.data==='start'){id=setInterval(()=>postMessage(0),${periodMs})}}`;

export function createTicker(periodMs: number, onTick: () => void): Ticker {
  let worker: Worker | null = null;
  let interval: number | undefined;

  const stopFallback = () => {
    if (interval !== undefined) {
      window.clearInterval(interval);
      interval = undefined;
    }
  };

  const stopWorker = () => {
    if (worker) {
      worker.postMessage("stop");
      worker.terminate();
      worker = null;
    }
  };

  return {
    start() {
      if (worker || interval !== undefined) return;
      try {
        const blob = new Blob([WORKER_SOURCE(periodMs)], { type: "text/javascript" });
        const instance = new Worker(URL.createObjectURL(blob));
        instance.onmessage = onTick;
        instance.postMessage("start");
        worker = instance;
      } catch {
        interval = window.setInterval(onTick, periodMs);
      }
    },
    stop() {
      stopWorker();
      stopFallback();
    },
  };
}
