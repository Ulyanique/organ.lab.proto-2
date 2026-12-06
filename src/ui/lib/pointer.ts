/**
 * Pointer-capture helpers.
 *
 * Pointer capture is not available in every environment (older Safari builds,
 * synthetic events, some test DOMs). These wrappers degrade gracefully instead
 * of throwing inside a pointer handler.
 */

export function capturePointer(element: Element, pointerId: number): void {
  const target = element as Element & { setPointerCapture?: (id: number) => void };
  if (typeof target.setPointerCapture === "function") {
    try {
      target.setPointerCapture(pointerId);
    } catch {
      /* capture is a best-effort optimisation */
    }
  }
}

export function hasPointerCapture(element: Element, pointerId: number): boolean {
  const target = element as Element & { hasPointerCapture?: (id: number) => boolean };
  return typeof target.hasPointerCapture === "function" && target.hasPointerCapture(pointerId);
}
