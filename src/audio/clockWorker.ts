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
      worker.terminate();
      worker = null;
    }
  };

  return {
    start() {
      if (worker || interval !== undefined) return;
      let url: string | undefined;
      try {
        const blob = new Blob([WORKER_SOURCE(periodMs)], { type: "text/javascript" });
        url = URL.createObjectURL(blob);
        const instance = new Worker(url);
        worker = instance;
        instance.onmessage = onTick;
        instance.onerror = (event) => {
          event.preventDefault();
          if (worker !== instance) return;
          stopWorker();
          interval = window.setInterval(onTick, periodMs);
        };
        instance.postMessage("start");
      } catch {
        stopWorker();
        interval = window.setInterval(onTick, periodMs);
      } finally {
        if (url) URL.revokeObjectURL(url);
      }
    },
    stop() {
      stopWorker();
      stopFallback();
    },
  };
}
