import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Slider } from "../../src/ui/components/controls/Slider";
import { Choice } from "../../src/ui/components/controls/Choice";
import { Drawbars } from "../../src/ui/components/controls/Drawbars";
import { Header } from "../../src/ui/components/Header";
import { StatusBar } from "../../src/ui/components/StatusBar";
import { NodePalette } from "../../src/ui/components/NodePalette";
import { Spectrum } from "../../src/ui/components/Spectrum";
import type { ChoiceSpec, SliderSpec } from "../../src/graph/specTypes";
import { SPECS } from "../../src/graph/spec";
import { capturePointer, hasPointerCapture } from "../../src/ui/lib/pointer";
import { useHotkeys } from "../../src/ui/hooks/useHotkeys";

const sliderSpec: SliderSpec = {
  kind: "slider",
  key: "bpm",
  label: "Темп",
  min: 0,
  max: 1,
  def: 0.5,
  dec: 2,
};

const choiceSpec: ChoiceSpec = {
  kind: "choice",
  key: "mode",
  label: "Режим",
  options: ["Бас", "Тоника", "Пульс"],
  def: 0,
};

describe("Slider", () => {
  it("formats the value and exposes ARIA metadata", () => {
    render(<Slider spec={sliderSpec} value={0.25} onChange={() => {}} />);
    const slider = screen.getByRole("slider", { name: "Темп" });
    expect(slider).toHaveAttribute("aria-valuenow", "0.25");
    expect(screen.getByText("0.25")).toBeInTheDocument();
  });

  it("formats percentages", () => {
    render(
      <Slider
        spec={{ ...sliderSpec, pct: true, dec: undefined }}
        value={0.42}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText("42%")).toBeInTheDocument();
  });

  it("resets to the default on double click", async () => {
    const onChange = vi.fn();
    render(<Slider spec={sliderSpec} value={0.1} onChange={onChange} />);
    await userEvent.dblClick(screen.getByRole("slider"));
    expect(onChange).toHaveBeenCalledWith(0.5);
  });

  it("supports Home, End and all arrow keys without triggering canvas nudges", () => {
    const onChange = vi.fn();
    const onNudge = vi.fn();
    function Harness() {
      useHotkeys({ onNudge });
      return <Slider spec={{ ...sliderSpec, step: 0.1 }} value={0.5} onChange={onChange} />;
    }
    render(<Harness />);
    const slider = screen.getByRole("slider");
    for (const [key, expected] of [
      ["Home", 0],
      ["End", 1],
      ["ArrowUp", 0.6],
      ["ArrowRight", 0.6],
      ["ArrowDown", 0.4],
      ["ArrowLeft", 0.4],
    ] as const) {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      fireEvent(slider, event);
      expect(event.defaultPrevented).toBe(true);
      expect(onChange).toHaveBeenLastCalledWith(expected);
    }
    expect(onNudge).not.toHaveBeenCalled();
  });

  it("does not emit redundant boundary changes or intercept modified shortcuts", () => {
    const onChange = vi.fn();
    render(<Slider spec={sliderSpec} value={0} onChange={onChange} />);
    const slider = screen.getByRole("slider");
    fireEvent.keyDown(slider, { key: "Home" });
    fireEvent.keyDown(slider, { key: "ArrowDown" });
    fireEvent.keyDown(slider, { key: "End", ctrlKey: true });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("steps with the arrow keys", async () => {
    const onChange = vi.fn();
    render(<Slider spec={{ ...sliderSpec, step: 0.1 }} value={0.5} onChange={onChange} />);
    const slider = screen.getByRole("slider");
    slider.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenCalledWith(0.6);
  });
});

describe("Choice", () => {
  it("cycles forward and backward", async () => {
    const onChange = vi.fn();
    render(<Choice spec={choiceSpec} value={2} onChange={onChange} />);
    await userEvent.click(screen.getByLabelText("Режим: следующий"));
    expect(onChange).toHaveBeenCalledWith(0);
    await userEvent.click(screen.getByLabelText("Режим: предыдущий"));
    expect(onChange).toHaveBeenCalledWith(1);
  });

  it("exposes the reverse-dotted melody rhythm through the selector", async () => {
    const spec = SPECS.melody.params.find((param) => param.key === "rhythm");
    if (!spec || spec.kind !== "choice") throw new Error("missing melody rhythm selector");
    const onChange = vi.fn();
    const view = render(<Choice spec={spec} value={2} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Ритм: следующий" }));
    expect(onChange).toHaveBeenCalledWith(3);
    view.rerender(<Choice spec={spec} value={3} onChange={onChange} />);
    expect(screen.getByText("Обратный пунктир")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ритм: следующий" }));
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it("shows the current option", () => {
    render(<Choice spec={choiceSpec} value={1} onChange={() => {}} />);
    expect(screen.getByText("Тоника")).toBeInTheDocument();
  });
});

describe("Drawbars", () => {
  it("renders one control per footage", () => {
    render(<Drawbars value={[0, 1, 2, 3, 4, 5, 6, 7, 8]} onChange={() => {}} />);
    expect(screen.getAllByRole("slider")).toHaveLength(9);
    expect(screen.getByLabelText("Футаж 16")).toHaveAttribute("aria-valuenow", "0");
  });

  it("sets endpoints and handles arrows without moving selected nodes", () => {
    const onChange = vi.fn();
    const onNudge = vi.fn();
    function Harness() {
      useHotkeys({ onNudge });
      return <Drawbars value={[4, 0, 0, 0, 0, 0, 0, 0, 0]} onChange={onChange} />;
    }
    render(<Harness />);
    const bar = screen.getByLabelText("Футаж 16");
    expect(bar).toHaveAttribute("aria-orientation", "vertical");
    for (const [key, expected] of [
      ["Home", 0],
      ["End", 8],
      ["ArrowUp", 5],
      ["ArrowRight", 5],
      ["ArrowDown", 3],
      ["ArrowLeft", 3],
    ] as const) {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      fireEvent(bar, event);
      expect(event.defaultPrevented).toBe(true);
      expect(onChange).toHaveBeenLastCalledWith([expected, 0, 0, 0, 0, 0, 0, 0, 0]);
    }
    expect(onNudge).not.toHaveBeenCalled();
  });

  it("steps a bar with the keyboard", async () => {
    const onChange = vi.fn();
    render(<Drawbars value={[0, 0, 0, 0, 0, 0, 0, 0, 0]} onChange={onChange} />);
    const bar = screen.getByLabelText("Футаж 8");
    bar.focus();
    await userEvent.keyboard("{ArrowUp}");
    const next = onChange.mock.calls[0][0] as number[];
    expect(next[2]).toBe(1);
  });
});

describe("Header", () => {
  it("shows the clock, presets and transport state", async () => {
    const onSelectPreset = vi.fn();
    const onToggleTransport = vi.fn();
    render(
      <Header
        presets={[
          { id: "a", name: "Крипта" },
          { id: "b", name: "Бездна" },
        ]}
        activePreset="a"
        elapsed={3725}
        running
        onSelectPreset={onSelectPreset}
        onToggleTransport={onToggleTransport}
      />,
    );
    expect(screen.getByText("01:02:05")).toBeInTheDocument();
    expect(screen.getByText("■ Стоп")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Бездна"));
    expect(onSelectPreset).toHaveBeenCalledWith("b");
    await userEvent.click(screen.getByRole("button", { name: /Стоп/ }));
    expect(screen.getByText("■ Стоп")).toBeInTheDocument();
    expect(onToggleTransport).toHaveBeenCalled();
  });

  it("shows the запуск label when stopped", () => {
    render(
      <Header
        presets={[]}
        activePreset={null}
        elapsed={0}
        running={false}
        onSelectPreset={() => {}}
        onToggleTransport={() => {}}
      />,
    );
    expect(screen.getByText("▶ Запуск")).toBeInTheDocument();
  });
});

describe("StatusBar", () => {
  it("renders transport, key and patch counters", () => {
    render(
      <StatusBar running keyName="D фригийский" chord="Dm" nodeCount={12} edgeCount={16} saved />,
    );
    expect(screen.getByText("Играет")).toBeInTheDocument();
    expect(screen.getByText("D фригийский")).toBeInTheDocument();
    expect(screen.getByText("Dm")).toBeInTheDocument();
    expect(screen.getByText(/Узлов 12/)).toBeInTheDocument();
    expect(screen.getByText("сохранено")).toBeInTheDocument();
  });

  it("shows scheduler delay without claiming it is CPU utilisation", () => {
    render(
      <StatusBar
        running
        keyName="D"
        chord="Dm"
        nodeCount={1}
        edgeCount={0}
        saved
        schedulerDelayMs={140}
        voices={3}
      />,
    );
    expect(screen.getByText("Голосов: 3")).toBeInTheDocument();
    const meter = screen.getByText("Планировщик: 140 мс");
    expect(meter).toHaveAttribute("title", expect.stringContaining("не загрузка CPU"));
    expect(meter.className).toContain("text-amber");
  });

  it("announces repeated scheduler delays only while running", () => {
    const props = { keyName: "D", chord: "Dm", nodeCount: 1, edgeCount: 0, saved: true };
    const { rerender } = render(<StatusBar {...props} running schedulerWarning />);
    const warning = screen.getByText("Повторяются задержки планировщика");
    expect(warning).toHaveAttribute("aria-live", "polite");
    expect(warning).toHaveAttribute("title", expect.stringContaining("не загрузка CPU"));
    rerender(<StatusBar {...props} running={false} schedulerWarning />);
    expect(screen.queryByText("Повторяются задержки планировщика")).not.toBeInTheDocument();
  });

  it("shows the saving indicator when unsaved", () => {
    render(
      <StatusBar running={false} keyName="—" chord="—" nodeCount={0} edgeCount={0} saved={false} />,
    );
    expect(screen.getByText("сохраняем…")).toBeInTheDocument();
  });
});

describe("NodePalette", () => {
  it("lists every node by category and adds on click", async () => {
    const onAdd = vi.fn();
    render(<NodePalette onAdd={onAdd} />);
    expect(screen.getByRole("button", { name: /Орган/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Темп/ }));
    expect(onAdd).toHaveBeenCalledWith("clock");
    const total = Object.keys(SPECS).length;
    expect(screen.getAllByRole("button").length).toBeGreaterThanOrEqual(total);
  });
});

describe("pointer helpers", () => {
  it("degrade gracefully without pointer capture support", () => {
    const element = document.createElement("div");
    expect(() => capturePointer(element, 1)).not.toThrow();
    expect(hasPointerCapture(element, 1)).toBe(false);
  });

  it("use native capture when available", () => {
    const element = document.createElement("div");
    const captured = new Set<number>();
    element.setPointerCapture = (id: number) => void captured.add(id);
    element.hasPointerCapture = (id: number) => captured.has(id);
    capturePointer(element, 7);
    expect(hasPointerCapture(element, 7)).toBe(true);
  });

  it("swallow errors thrown by the implementation", () => {
    const element = document.createElement("div");
    element.setPointerCapture = () => {
      throw new Error("unsupported");
    };
    expect(() => capturePointer(element, 1)).not.toThrow();
  });
});

describe("visual monitoring", () => {
  it("keeps pause state when opening and closing the large view", async () => {
    const user = userEvent.setup();
    render(
      <Spectrum
        nodeId="s"
        mode="spectrogram"
        height={52}
        connected
        speed={30}
        onSpeedChange={() => {}}
      />,
    );
    const pause = screen.getByRole("button", { name: "Пауза спектрограммы" });
    expect(pause).toHaveAttribute("aria-pressed", "false");
    await user.click(pause);
    expect(pause).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Развернуть: Спектрограмма" }));
    const expandedPause = screen.getByRole("button", { name: "Пауза спектрограммы" });
    expect(expandedPause).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Очистить спектрограмму" }));
    expect(expandedPause).toHaveAttribute("aria-pressed", "true");
    await user.click(expandedPause);
    expect(expandedPause).toHaveAttribute("aria-pressed", "false");
    await user.click(screen.getByRole("button", { name: "Закрыть" }));
    expect(screen.getByRole("button", { name: "Пауза спектрограммы" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("shows an explicit disconnected hint and expanded spectrogram speed control", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(
      <Spectrum
        nodeId="spec"
        mode="spectrogram"
        height={52}
        connected={false}
        speed={30}
        onSpeedChange={change}
      />,
    );
    expect(screen.getByText("Подключите звук ко входу")).toBeInTheDocument();
    expect(screen.getByText("9 кГц")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Развернуть: Спектрограмма" }));
    const slider = screen.getByRole("slider", { name: "Скорость спектрограммы" });
    expect(slider).toHaveAttribute("aria-valuenow", "30");
    slider.focus();
    await user.keyboard("{ArrowRight}");
    expect(change).toHaveBeenCalledWith(35);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
