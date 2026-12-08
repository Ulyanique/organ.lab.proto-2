import { createRef } from "react";
import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createNode } from "../../src/graph/mutations";
import type { Graph } from "../../src/graph/types";
import { PatchCanvas } from "../../src/ui/components/PatchCanvas";
import { usePatchHistory, type PatchHistory } from "../../src/ui/hooks/usePatchHistory";

const initial: Graph = {
  nodes: [createNode("output", 0, 0, {}, "first"), createNode("output", 300, 0, {}, "second")],
  edges: [],
};

function Harness({
  ready,
  group = false,
}: {
  ready: (history: PatchHistory) => void;
  group?: boolean;
}) {
  const history = usePatchHistory(initial);
  ready(history);
  return (
    <PatchCanvas
      graph={history.graph}
      view={{ x: 0, y: 0, z: 1 }}
      containerRef={createRef<HTMLDivElement>()}
      onViewChange={() => {}}
      onMove={(id, x, y, token) => history.dispatchGrouped({ type: "node/move", id, x, y }, token)}
      onMoveMany={(moves, token) =>
        history.dispatchGrouped({ type: "node/moveMany", moves }, token)
      }
      onParams={() => {}}
      onRemove={() => {}}
      onConnect={() => {}}
      onRewire={() => {}}
      onDisconnect={() => {}}
      onZoomBy={() => {}}
      onFit={() => {}}
      selection={{ ids: group ? ["first", "second"] : ["first"], primary: "first" }}
      onSelect={() => {}}
      size={{ width: 800, height: 600 }}
      onNavigate={() => {}}
    />
  );
}

function event(type: string, x: number) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: 0 });
  return e;
}

function dispatch(target: EventTarget, type: string, x: number) {
  act(() => {
    target.dispatchEvent(event(type, x));
  });
}

describe("canvas drag history", () => {
  for (const group of [false, true]) {
    it(`records multiple movements as one undo step (${group ? "group" : "single"})`, () => {
      let history!: PatchHistory;
      const { container } = render(
        <Harness
          ready={(value) => {
            history = value;
          }}
          group={group}
        />,
      );
      const header = container.querySelector('[data-node-id="first"] > div')!;
      dispatch(header, "pointerdown", 0);
      dispatch(window, "pointermove", 20);
      dispatch(window, "pointermove", 40);
      dispatch(window, "pointermove", 60);
      dispatch(window, "pointerup", 60);
      expect(history.graph.nodes[0].x).toBe(64);
      expect(history.graph.nodes[1].x).toBe(group ? 364 : 300);
      act(() => history.undo());
      expect(history.graph).toBe(initial);
      expect(history.canUndo).toBe(false);
      act(() => history.redo());
      expect(history.graph.nodes[0].x).toBe(64);
      expect(history.graph.nodes[1].x).toBe(group ? 364 : 300);
    });
  }

  it("does not add an undo step when a drag returns to its starting position", () => {
    let history!: PatchHistory;
    const { container } = render(
      <Harness
        ready={(value) => {
          history = value;
        }}
      />,
    );
    const header = container.querySelector('[data-node-id="first"] > div')!;
    dispatch(header, "pointerdown", 0);
    dispatch(window, "pointermove", 24);
    expect(history.canUndo).toBe(true);
    dispatch(window, "pointermove", 0);
    dispatch(window, "pointerup", 0);
    expect(history.graph).toBe(initial);
    expect(history.canUndo).toBe(false);
  });

  it("keeps separate drags as separate steps, including a cancelled drag", () => {
    let history!: PatchHistory;
    const { container } = render(
      <Harness
        ready={(value) => {
          history = value;
        }}
      />,
    );
    const header = container.querySelector('[data-node-id="first"] > div')!;
    dispatch(header, "pointerdown", 0);
    dispatch(window, "pointermove", 20);
    dispatch(window, "pointerup", 20);
    dispatch(header, "pointerdown", 0);
    dispatch(window, "pointermove", 20);
    dispatch(window, "pointercancel", 20);
    expect(history.graph.nodes[0].x).toBe(48);
    act(() => history.undo());
    expect(history.graph.nodes[0].x).toBe(24);
    act(() => history.undo());
    expect(history.graph).toBe(initial);
  });
});
