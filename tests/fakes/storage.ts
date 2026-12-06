import type { KeyValueStorage } from "../../src/graph/persistence";

/**
 * In-memory `localStorage` stand-in with controllable failure modes.
 *
 * jsdom ships a real `localStorage`, but it throws on quota in ways that are
 * awkward to reproduce; a fake makes the failure paths (quota, corrupt entry)
 * first-class test cases instead of untested code.
 */
export interface FakeStorage extends KeyValueStorage {
  /** Current contents, for assertions. */
  readonly data: Map<string, string>;
  /** Make every write throw, as a full origin quota does. */
  breakWrites(): void;
  /** Restore writes. */
  fixWrites(): void;
  /** Number of `setItem` calls, to prove writes did (not) happen. */
  readonly writes: number;
}

export function createFakeStorage(initial: Record<string, string> = {}): FakeStorage {
  const data = new Map(Object.entries(initial));
  let writes = 0;
  let broken = false;

  return {
    get data() {
      return data;
    },
    breakWrites() {
      broken = true;
    },
    fixWrites() {
      broken = false;
    },
    get writes() {
      return writes;
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (broken) throw new DOMException("quota exceeded", "QuotaExceededError");
      writes += 1;
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}
