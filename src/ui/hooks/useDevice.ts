import { useEffect, useState } from "react";
import { traitsFrom, type DeviceTraits } from "../lib/device";

const QUERIES = {
  coarse: "(pointer: coarse)",
  hover: "(hover: hover)",
  reduced: "(prefers-reduced-motion: reduce)",
} as const;

/** Traits matching a desktop browser before the first measurement. */
const INITIAL: DeviceTraits = {
  pointer: "fine",
  hover: true,
  size: "wide",
  reducedMotion: false,
};

/**
 * Subscribe to input capability and viewport changes.
 *
 * Media queries are listened to rather than polled: plugging in a mouse on a
 * tablet, or rotating a phone, fires a change and the layout follows. The width
 * comes from `matchMedia` too, so this hook has exactly one source of truth.
 */
export function useDevice(): DeviceTraits {
  const [traits, setTraits] = useState<DeviceTraits>(() =>
    typeof window === "undefined" || typeof window.matchMedia !== "function" ? INITIAL : measure(),
  );

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const lists = Object.values(QUERIES).map((query) => window.matchMedia(query));
    // A resize changes the layout bucket; listening on the largest breakpoint keeps
    // it to one extra listener instead of a global resize handler.
    const wide = window.matchMedia(`(min-width: 1024px)`);
    const medium = window.matchMedia(`(min-width: 720px)`);
    const update = () => setTraits(measure());
    for (const list of [...lists, wide, medium]) {
      if (typeof list.addEventListener === "function") list.addEventListener("change", update);
      else list.addListener?.(update);
    }
    update();
    return () => {
      for (const list of [...lists, wide, medium]) {
        if (typeof list.removeEventListener === "function") {
          list.removeEventListener("change", update);
        } else list.removeListener?.(update);
      }
    };
  }, []);

  return traits;
}

function measure(): DeviceTraits {
  const match = (query: string) => window.matchMedia(query).matches;
  return traitsFrom(match, window.innerWidth);
}
