/**
 * Collision-resistant, dependency-free id source.
 *
 * Uses `crypto.randomUUID` when available and falls back to a monotonic
 * counter + timestamp for old runtimes and deterministic test environments.
 */
let counter = 0;

export interface IdSource {
  (): string;
}

export function createIdSource(): IdSource {
  const cryptoObj = globalThis.crypto as Crypto | undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return () => cryptoObj.randomUUID();
  }
  return () => {
    counter = (counter + 1) % Number.MAX_SAFE_INTEGER;
    return `id-${Date.now().toString(36)}-${counter.toString(36)}`;
  };
}

export const newId: IdSource = createIdSource();
