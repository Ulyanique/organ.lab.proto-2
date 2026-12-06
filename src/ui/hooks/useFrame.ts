import { useEffect, useRef } from "react";
import { subscribeFrame, type FrameFn } from "../lib/ticker";

/** Run `fn` on every animation frame while the component is mounted. */
export function useFrame(fn: FrameFn): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => subscribeFrame(() => ref.current()), []);
}
