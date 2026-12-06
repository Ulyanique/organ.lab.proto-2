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
  `let id=0;onmessage=e=>{clearInterval(id);if(e.data==='start'){id=setInterval(()=>postMessage(Date.now()),${periodMs})}}`;

export function createTicker(periodMs: number, onTick: (delayMs: number) => void): Ticker {
  let worker: Worker | null = null;
  let interval: number | undefined;
  let lastFallbackTick = 0;

  const startFallback = () => {
    lastFallbackTick = Date.now();
    interval = window.setInterval(() => {
      const now = Date.now();
      const delay = Math.max(0, now - lastFallbackTick - periodMs);
      lastFallbackTick = now;
      onTick(delay);
    }, periodMs);
  };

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
        instance.onmessage = (event: MessageEvent<unknown>) => {
          if (typeof event.data === "number") onTick(Math.max(0, Date.now() - event.data));
        };
        instance.onerror = (event) => {
          event.preventDefault();
          if (worker !== instance) return;
          stopWorker();
          startFallback();
        };
        instance.postMessage("start");
      } catch {
        stopWorker();
        startFallback();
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
