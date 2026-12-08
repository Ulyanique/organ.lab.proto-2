import { useCallback, useEffect, useRef } from "react";

/** A control drag has one history token and releases it on up, cancel, blur or unmount. */
export function useControlGesture() {
  const gesture = useRef<{ pointerId: number; group: symbol; index?: number } | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const end = useCallback((pointerId: number) => {
    if (gesture.current?.pointerId === pointerId) cleanup.current?.();
  }, []);

  const begin = useCallback((pointerId: number, index?: number) => {
    if (gesture.current) return null;
    const group = Symbol("control drag");
    gesture.current = { pointerId, group, index };
    const finish = () => {
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      window.removeEventListener("blur", finish);
      gesture.current = null;
      cleanup.current = null;
    };
    const onEnd = (event: PointerEvent) => {
      if (event.pointerId === pointerId) finish();
    };
    cleanup.current = finish;
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    window.addEventListener("blur", finish);
    return group;
  }, []);

  return { gesture, begin, end };
}
