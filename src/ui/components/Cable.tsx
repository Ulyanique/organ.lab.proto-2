import { memo, useRef } from "react";
import { engine } from "../../audio/engine";
import type { PortType } from "../../graph/specTypes";
import { useFrame } from "../hooks/useFrame";
import { portDash } from "../tokens";

interface CableProps {
  /** Edge id — exposed as `data-edge-id` so tests and debugging can count cables. */
  edgeId?: string;
  d: string;
  type: PortType;
  sourceNodeId: string;
}

/** Patch cable whose opacity pulses with the activity of its source. */
function CableImpl({ edgeId, d, type, sourceNodeId }: CableProps) {
  const ref = useRef<SVGPathElement>(null);
  useFrame(() => {
    const path = ref.current;
    if (path) path.style.strokeOpacity = String(0.28 + 0.72 * engine.level(sourceNodeId));
  });
  return (
    <path
      ref={ref}
      data-edge-id={edgeId}
      d={d}
      fill="none"
      stroke="#e0e0e6"
      strokeWidth={type === "audio" ? 1.4 : 1}
      strokeDasharray={portDash[type]}
      strokeOpacity={0.28}
    />
  );
}

export const Cable = memo(CableImpl);
