import { createRef } from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createNode } from "../../src/graph/mutations";
import type { Graph } from "../../src/graph/types";
import { PatchCanvas } from "../../src/ui/components/PatchCanvas";
import { usePatchHistory, type PatchHistory } from "../../src/ui/hooks/usePatchHistory";

const initial: Graph = { nodes: [createNode("organ", 0, 0, {}, "organ")], edges: [] };
function Harness({ ready }: { ready: (history: PatchHistory) => void }) {
  const history = usePatchHistory(initial);
  ready(history);
  return (
    <PatchCanvas
      graph={history.graph}
      view={{ x: 0, y: 0, z: 1 }}
      containerRef={createRef<HTMLDivElement>()}
      onViewChange={() => {}}
      onMove={() => {}}
      onMoveMany={() => {}}
      onParams={(id, patch, token) => {
        const action = { type: "node/params" as const, id, patch };
        if (token) history.dispatchGrouped(action, token);
        else history.dispatch(action);
      }}
      onRemove={() => {}}
      onConnect={() => {}}
      onRewire={() => {}}
      onDisconnect={() => {}}
      onZoomBy={() => {}}
      onFit={() => {}}
      selection={{ ids: [], primary: null }}
      onSelect={() => {}}
      size={{ width: 800, height: 600 }}
      onNavigate={() => {}}
    />
  );
}

function prepare(element: Element) {
  let captured: number | null = null;
  element.setPointerCapture = (id) => {
    captured = id;
  };
  element.hasPointerCapture = (id) => captured === id;
  element.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 100,
    bottom: 100,
    width: 100,
    height: 100,
    toJSON: () => ({}),
  });
}
function pointer(element: EventTarget, type: string, id: number, x: number, y: number) {
  act(() => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, {
      pointerId: id,
      pointerType: "mouse",
      button: 0,
      clientX: x,
      clientY: y,
    });
    element.dispatchEvent(event);
  });
}

describe("control gesture history", () => {
  it("records a slider drag as one step, with a new step for the next drag", () => {
    let history!: PatchHistory;
    const { getByRole } = render(
      <Harness
        ready={(value) => {
          history = value;
        }}
      />,
    );
    const slider = getByRole("slider", { name: "Голоса органа" });
    prepare(slider);
    pointer(slider, "pointerdown", 1, 40, 0);
    pointer(slider, "pointermove", 1, 60, 0);
    pointer(slider, "pointermove", 1, 80, 0);
    pointer(slider, "pointerup", 1, 80, 0);
    expect(history.graph.nodes[0].params.polyphony).toBe(19);
    act(() => history.undo());
    expect(history.graph).toBe(initial);
    expect(history.canUndo).toBe(false);
    act(() => history.redo());
    expect(history.graph.nodes[0].params.polyphony).toBe(19);
    pointer(slider, "pointerdown", 2, 20, 0);
    pointer(slider, "pointercancel", 2, 20, 0);
    act(() => history.undo());
    expect(history.graph.nodes[0].params.polyphony).toBe(19);
  });

  it("does not add an undo step if the slider returns to its original value", () => {
    let history!: PatchHistory;
    const { getByRole } = render(
      <Harness
        ready={(value) => {
          history = value;
        }}
      />,
    );
    const slider = getByRole("slider", { name: "Голоса органа" });
    prepare(slider);
    pointer(slider, "pointerdown", 1, 80, 0);
    expect(history.canUndo).toBe(true);
    pointer(slider, "pointermove", 1, 30.43, 0);
    pointer(slider, "pointerup", 1, 30.43, 0);
    expect(history.graph).toBe(initial);
    expect(history.canUndo).toBe(false);
  });

  it("releases a gesture outside the control and keeps keyboard edits separate", () => {
    let history!: PatchHistory;
    const { getByRole } = render(
      <Harness
        ready={(value) => {
          history = value;
        }}
      />,
    );
    const slider = getByRole("slider", { name: "Голоса органа" });
    prepare(slider);
    pointer(slider, "pointerdown", 1, 40, 0);
    pointer(window, "pointerup", 1, 40, 0);
    pointer(slider, "pointerdown", 2, 60, 0);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    pointer(slider, "pointerdown", 3, 80, 0);
    pointer(slider, "pointerup", 3, 80, 0);
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(history.graph.nodes[0].params.polyphony).toBe(20);
    act(() => history.undo());
    expect(history.graph.nodes[0].params.polyphony).toBe(19);
    act(() => history.undo());
    expect(history.graph.nodes[0].params.polyphony).toBe(15);
    act(() => history.undo());
    expect(history.graph.nodes[0].params.polyphony).toBe(10);
    act(() => history.undo());
    expect(history.graph).toBe(initial);
  });

  it("drags a slider outside its track without pointer capture and ignores another pointer", () => {
    let history!: PatchHistory;
    const { getByRole } = render(
      <Harness
        ready={(value) => {
          history = value;
        }}
      />,
    );
    const slider = getByRole("slider", { name: "Голоса органа" });
    prepare(slider);
    slider.setPointerCapture = () => {
      throw new Error("not supported");
    };
    slider.hasPointerCapture = () => false;
    pointer(slider, "pointerdown", 1, 40, 0);
    pointer(window, "pointermove", 2, 0, 0);
    expect(history.graph.nodes[0].params.polyphony).toBe(10);
    pointer(window, "pointermove", 1, 80, 0);
    pointer(window, "pointerup", 1, 80, 0);
    pointer(window, "pointermove", 1, 0, 0);
    expect(history.graph.nodes[0].params.polyphony).toBe(19);
    act(() => history.undo());
    expect(history.graph).toBe(initial);
    expect(history.canUndo).toBe(false);
  });

  it("drags a drawbar without pointer capture and stops after cancellation", () => {
    let history!: PatchHistory;
    const { getByRole } = render(
      <Harness
        ready={(value) => {
          history = value;
        }}
      />,
    );
    const slider = getByRole("slider", { name: "Футаж 16" });
    prepare(slider);
    slider.setPointerCapture = () => {
      throw new Error("not supported");
    };
    slider.hasPointerCapture = () => false;
    pointer(slider, "pointerdown", 1, 0, 80);
    pointer(window, "pointermove", 1, 0, 10);
    pointer(window, "pointercancel", 1, 0, 10);
    pointer(window, "pointermove", 1, 0, 100);
    expect((history.graph.nodes[0].params.bars as number[])[0]).toBe(7);
    act(() => history.undo());
    expect(history.graph).toBe(initial);
  });

  it("groups drawbar values and associated preset changes in one step", () => {
    let history!: PatchHistory;
    const { getByRole } = render(
      <Harness
        ready={(value) => {
          history = value;
        }}
      />,
    );
    const slider = getByRole("slider", { name: "Футаж 16" });
    prepare(slider);
    pointer(slider, "pointerdown", 1, 0, 80);
    pointer(slider, "pointermove", 1, 0, 50);
    pointer(slider, "pointermove", 1, 0, 10);
    pointer(slider, "pointerup", 1, 0, 10);
    expect((history.graph.nodes[0].params.bars as number[])[0]).toBe(7);
    act(() => history.undo());
    expect(history.graph).toBe(initial);
    expect(history.canUndo).toBe(false);
    act(() => history.redo());
    expect((history.graph.nodes[0].params.bars as number[])[0]).toBe(7);
  });
});
