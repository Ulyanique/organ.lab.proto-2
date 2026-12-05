/**
 * Input-capability detection.
 *
 * The interface has to serve a mouse on a 27" display, a stylus on a tablet and a
 * thumb on a phone with the same markup. The rule that makes this work is that
 * *hit targets* grow with the pointer's coarseness while the *visual* density
 * stays strict — a 44 px tap area can still look like a 24 px control.
 *
 * Everything here is a pure function of a media-feature map so it can be tested
 * without a browser; `useDevice()` binds it to `matchMedia` with listeners.
 */

/** Minimum interactive size in CSS pixels, per pointer precision. */
export const TOUCH_TARGET = { fine: 24, coarse: 44 } as const;

export type PointerKind = "fine" | "coarse";

export interface DeviceTraits {
  /** Coarse pointer: touch or a stylus without hover. Drives hit-target size. */
  pointer: PointerKind;
  /** No hover capability: hints and tooltips must be reachable by tap. */
  hover: boolean;
  /** Layout bucket, computed from viewport width. */
  size: "compact" | "medium" | "wide";
  /** Respect the OS "reduce motion" setting. */
  reducedMotion: boolean;
}

export const WIDE_MIN = 1024;
export const MEDIUM_MIN = 720;

/** Viewport width → layout bucket. Thresholds are the contract; tests pin them. */
export function sizeFromWidth(width: number): DeviceTraits["size"] {
  if (width >= WIDE_MIN) return "wide";
  if (width >= MEDIUM_MIN) return "medium";
  return "compact";
}

/**
 * Read traits from a media-feature lookup. `match` is injected so this stays a
 * pure function: `match("(pointer: coarse)")` in the browser, a map in tests.
 */
export function traitsFrom(match: (query: string) => boolean, width: number): DeviceTraits {
  return {
    pointer: match("(pointer: coarse)") ? "coarse" : "fine",
    // Touch-first devices often report `hover: none`; treat that as no hover.
    hover: match("(hover: hover)"),
    size: sizeFromWidth(width),
    reducedMotion: match("(prefers-reduced-motion: reduce)"),
  };
}

/** Minimum size of a hit target for a given pointer, in CSS pixels. */
export function hitTarget(pointer: PointerKind): number {
  return TOUCH_TARGET[pointer];
}

/**
 * Should the left rail be forced into its drawer? Compact screens cannot afford
 * a permanent 176 px column next to a canvas that needs the whole width.
 */
export function railIsDrawer(traits: DeviceTraits): boolean {
  return traits.size === "compact";
}
