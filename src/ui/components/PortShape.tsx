import type { PortType } from "../../graph/specTypes";

interface PortShapeProps {
  type: PortType;
  filled: boolean;
  hot: boolean;
}

/** Port glyph: shape encodes signal type, fill encodes connection state. */
export function PortShape({ type, filled, hot }: PortShapeProps) {
  const color = hot ? "#ffffff" : filled ? "#d8d8de" : "#8a8a93";
  const background = filled || hot ? (hot && !filled ? "#3a3a42" : "#d8d8de") : "#0d0d10";
  const base = "block border transition-colors";
  const style = { borderColor: color, background };

  switch (type) {
    case "clock":
      return (
        <span
          className={base}
          style={{ ...style, width: 8, height: 8, transform: "rotate(45deg)" }}
        />
      );
    case "ctx":
      return <span className={base} style={{ ...style, width: 9, height: 9 }} />;
    case "note":
      return <span className={base} style={{ ...style, width: 9, height: 9, borderRadius: 9 }} />;
    case "audio":
      return (
        <span
          className={base}
          style={{
            ...style,
            width: 11,
            height: 11,
            borderRadius: 11,
            boxShadow: filled ? "none" : "inset 0 0 0 2px #0d0d10",
          }}
        />
      );
  }
}
