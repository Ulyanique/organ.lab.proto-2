import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PatchCanvas } from "../../src/ui/components/PatchCanvas";

describe("context menu canvas anchor", () => {
  it("captures world coordinates at opening, including canvas offset, pan and zoom", async () => {
    const containerRef = createRef<HTMLDivElement>();
    const onCommand = vi.fn();
    const common = {
      graph: { nodes: [], edges: [] },
      containerRef,
      onViewChange: vi.fn(),
      onMove: vi.fn(),
      onParams: vi.fn(),
      onRemove: vi.fn(),
      onConnect: vi.fn(),
      onRewire: vi.fn(),
      onDisconnect: vi.fn(),
      onZoomBy: vi.fn(),
      onFit: vi.fn(),
      selection: { ids: [], primary: null },
      onSelect: vi.fn(),
      onMoveMany: vi.fn(),
      size: { width: 800, height: 600 },
      onNavigate: vi.fn(),
      onCommand,
    };
    const { rerender } = render(<PatchCanvas {...common} view={{ x: 80, y: 50, z: 0.5 }} />);
    const canvas = containerRef.current!;
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 40,
      width: 800,
      height: 600,
      right: 900,
      bottom: 640,
      x: 100,
      y: 40,
      toJSON: () => ({}),
    });
    fireEvent.contextMenu(canvas, { clientX: 310, clientY: 220 });
    // Changing the view while the menu is open must not change the captured point.
    rerender(<PatchCanvas {...common} view={{ x: 0, y: 0, z: 1 }} />);
    await userEvent.click(screen.getByRole("menuitem", { name: "Спектрограмма" }));
    expect(onCommand).toHaveBeenCalledWith("node-add:spectrogram", { x: 260, y: 260 });
  });
});
