import { useCallback, useEffect, useRef } from "react";

/** Follow one pointer on the window, even when pointer capture is unavailable. */
export function useControlGesture() {
  const gesture = useRef<{ pointerId: number; group: symbol } | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const end = useCallback((pointerId: number) => {
    if (gesture.current?.pointerId === pointerId) cleanup.current?.();
  }, []);

  const begin = useCallback(
    (pointerId: number, onMove: (event: PointerEvent, group: symbol) => void) => {
      if (gesture.current) return null;
      const group = Symbol("control drag");
      gesture.current = { pointerId, group };
      const move = (event: PointerEvent) => {
        if (event.pointerId === pointerId) onMove(event, group);
      };
      const finish = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", onEnd, true);
        window.removeEventListener("pointercancel", onEnd, true);
        window.removeEventListener("blur", finish);
        gesture.current = null;
        cleanup.current = null;
      };
      const onEnd = (event: PointerEvent) => {
        if (event.pointerId === pointerId) finish();
      };
      cleanup.current = finish;
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", onEnd, true);
      window.addEventListener("pointercancel", onEnd, true);
      window.addEventListener("blur", finish);
      return group;
    },
    [],
  );

  return { begin, end };
}
