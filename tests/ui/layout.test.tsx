import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import {
  CONTROL_GAP,
  HEADER_H,
  SLIDER_H,
  SLIDER_TEXT_H,
  SLIDER_TRACK_H,
  SPECS,
  BARS_H,
  CHOICE_H,
  SPECTRUM_H,
  SPEC_LIST,
  nodeHeight,
  portsHeight,
} from "../../src/graph/spec";
import { Slider } from "../../src/ui/components/controls/Slider";

/**
 * The slider used to draw its rail straight through the label text.
 *
 * jsdom cannot tell us where a glyph is, but it can tell us where the *boxes* are
 * in the markup, and the bug was structural: the rail and the text shared a row
 * because the old layout had no separate text row at all. These tests pin the
 * structure that makes overlap impossible, plus the token/box agreement that
 * keeps node hit-testing honest.
 */
describe("slider control geometry", () => {
  const renderSlider = () =>
    render(
      <Slider
        spec={{
          kind: "slider",
          key: "x",
          label: "Пустые квинты",
          min: 0,
          max: 1,
          def: 0.3,
          pct: true,
        }}
        value={0.3}
        onChange={() => {}}
      />,
    );

  it("puts the label in its own row, above the rail, never on it", () => {
    const { container } = renderSlider();
    const root = container.firstElementChild!;
    const [textRow, track] = Array.from(root.children) as HTMLElement[];

    expect(textRow).toBeDefined();
    expect(track).toBeDefined();

    // Rail and label are siblings, not nested — no shared stacking box.
    expect(textRow!.contains(track!)).toBe(false);
    // Pointer handling lives on the rail, not on the text.
    expect(track!.getAttribute("role")).toBe("slider");
    expect(textRow!.getAttribute("role")).toBeNull();
    // Label really is inside the text row (the value is its sibling).
    expect(textRow!.textContent).toContain("Пустые квинты");
  });

  it("keeps the whole row stack equal to the spec token", () => {
    const { container } = renderSlider();
    const [textRow, track] = Array.from(container.firstElementChild!.children) as HTMLElement[];

    // The reserved height in `spec.ts` must describe exactly these two rows.
    expect(SLIDER_H).toBe(SLIDER_TEXT_H + SLIDER_TRACK_H);
    expect(textRow!.className).toContain(`leading-[${SLIDER_TEXT_H}px]`);
    expect(track!.className).toContain(`h-[${SLIDER_TRACK_H}px]`);

    // The rail is vertically centred inside its track and thinner than it,
    // so it can never bleed upward into the label row.
    const rail = track!.querySelector("div")!;
    expect(rail.className).toContain("top-[6px]");
    expect(rail.className).toContain("h-[2px]");
    const railTop = Number(/top-\[(\d+)px\]/.exec(rail.className)![1]);
    const railHeight = Number(/h-\[(\d+)px\]/.exec(rail.className)![1]);
    expect(railTop).toBeGreaterThanOrEqual(0);
    expect(railTop + railHeight).toBeLessThanOrEqual(SLIDER_TRACK_H);
  });

  it("gives the rail a full-height hit target, not a 1 px line", () => {
    const { container } = renderSlider();
    const track = container.firstElementChild!.children[1] as HTMLElement;
    // A 1 px rail is nearly impossible to grab; the target must cover the row.
    expect(track.className).toContain(`h-[${SLIDER_TRACK_H}px]`);
    expect(SLIDER_TRACK_H).toBeGreaterThanOrEqual(12);
  });

  it("keeps label and value visually distinct", () => {
    const { container } = renderSlider();
    const textRow = container.firstElementChild!.children[0] as HTMLElement;
    const [label, value] = Array.from(textRow.children) as HTMLElement[];
    // Same size, so the value must earn its emphasis through colour.
    expect(label!.className).not.toBe(value!.className);
    expect(value!.className).toContain("text-[#e4e4ea]");
    expect(label!.className).toContain("text-[#a0a0aa]");
  });
});

describe("node height tokens", () => {
  it("reserves room for the gap between stacked controls", () => {
    const spec = SPECS.harmony; // 4 sliders
    const bare = spec.params.reduce(
      (sum, param) => sum + (param.kind === "slider" ? SLIDER_H : 26),
      0,
    );
    // The renderer uses `gap: CONTROL_GAP`, so the height must budget for it.
    expect(nodeHeight(spec)).toBeGreaterThan(bare + (spec.params.length - 1) * CONTROL_GAP - 1);
    expect(CONTROL_GAP).toBeGreaterThan(0);
  });

  it("grows by exactly one control height plus the gap, for every node", () => {
    // Node height also depends on port count, so nodes cannot be compared to each
    // other. The invariant that actually holds: adding a control to *the same*
    // node grows it by that control's height plus one gap. Checked across the
    // whole catalogue, so a wrong token fails here rather than in the minimap.
    for (const spec of SPEC_LIST) {
      const extra = SPECS.harmony.params.find((p) => p.kind === "slider")!;
      const grown = { ...spec, params: [...spec.params, extra] };
      const withoutGap = spec.params.length === 0 && !spec.extra ? 0 : CONTROL_GAP;
      expect(nodeHeight(grown), `${spec.type}: высота не учла новый контрол`).toBe(
        nodeHeight(spec) + SLIDER_H + withoutGap,
      );
    }
  });

  it("keeps the catalogue's controls consistent with their tokens", () => {
    for (const spec of SPEC_LIST) {
      const controls = spec.params.reduce(
        (sum, param) =>
          sum + (param.kind === "slider" ? SLIDER_H : param.kind === "choice" ? CHOICE_H : BARS_H),
        0,
      );
      const gaps = spec.params.length > 1 ? (spec.params.length - 1) * CONTROL_GAP : 0;
      const spectrum = spec.extra ? SPECTRUM_H + (spec.params.length ? CONTROL_GAP : 0) : 0;
      expect(nodeHeight(spec), `${spec.type}: высота разошлась с токенами`).toBe(
        HEADER_H + portsHeight(spec) + 12 + controls + gaps + spectrum,
      );
    }
  });

  it("adds no gap for a node with no controls", () => {
    const bare = { ...SPECS.clock, params: [] };
    // Header + ports + 12 px padding, and nothing else.
    expect(nodeHeight(bare)).toBe(HEADER_H + portsHeight(SPECS.clock) + 12);
  });
});
