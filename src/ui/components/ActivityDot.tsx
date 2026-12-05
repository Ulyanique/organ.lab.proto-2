import { useRef } from "react";
import { engine } from "../../audio/engine";
import { useFrame } from "../hooks/useFrame";

/** Node activity indicator driven directly by the DOM (no React re-render). */
export function ActivityDot({ nodeId }: { nodeId: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    const element = ref.current;
    if (element) element.style.opacity = String(0.16 + 0.84 * engine.level(nodeId));
  });
  return <span ref={ref} className="block h-[6px] w-[6px] bg-white" style={{ opacity: 0.16 }} />;
}
