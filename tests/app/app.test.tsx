import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OrganLabApp } from "../../src/app/OrganLabApp";
import { CURRENT_STORAGE_KEY } from "../../src/graph/persistence";
import { installFakeAudioContext } from "../fakes/audioContext";

beforeEach(() => {
  localStorage.clear();
  installFakeAudioContext();
  vi.stubGlobal(
    "Worker",
    class {
      onmessage: ((event: MessageEvent) => void) | null = null;
      postMessage() {}
      terminate() {}
    },
  );
});

describe("OrganLabApp", () => {
  it("renders the shell with a preset loaded", () => {
    render(<OrganLabApp />);
    expect(screen.getByRole("heading", { name: "Organum Infinitum" })).toBeInTheDocument();
    expect(screen.getByText("Крипта")).toBeInTheDocument();
    // The default preset contains an output node with a spectrum.
    expect(screen.getAllByText("Выход").length).toBeGreaterThan(0);
  });

  it("adds a node from the palette", async () => {
    render(<OrganLabApp />);
    const before = screen.getAllByText(/Узлов \d+/)[0].textContent;
    // The palette button is the one whose text is exactly the node title.
    await userEvent.click(screen.getByRole("button", { name: /^Фильтр/ }));
    const after = screen.getAllByText(/Узлов \d+/)[0].textContent;
    expect(after).not.toBe(before);
  });

  it("switches presets", async () => {
    render(<OrganLabApp />);
    const [button] = screen.getAllByRole("button", { name: "Бездна" });
    await userEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));
  });

  it("starts and stops the transport from the header", async () => {
    render(<OrganLabApp />);
    await userEvent.click(screen.getByRole("button", { name: /Запуск/ }));
    await waitFor(() => expect(screen.getByText("■ Стоп")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: /Стоп/ }));
    await waitFor(() => expect(screen.getByText("▶ Запуск")).toBeInTheDocument());
  });

  it("toggles with the space bar", async () => {
    render(<OrganLabApp />);
    act(() => {
      fireEvent.keyDown(window, { code: "Space" });
    });
    await waitFor(() => expect(screen.getByText("■ Стоп")).toBeInTheDocument());
  });

  it("persists the patch to localStorage", async () => {
    render(<OrganLabApp />);
    await waitFor(() => expect(localStorage.getItem(CURRENT_STORAGE_KEY)).toBeTruthy(), {
      timeout: 2000,
    });
  });

  it("supports undo with the keyboard", async () => {
    render(<OrganLabApp />);
    const count = () => Number(/Узлов (\d+)/.exec(screen.getByText(/Узлов \d+/).textContent)![1]);
    const initial = count();
    await userEvent.click(screen.getByRole("button", { name: /^Фильтр/ }));
    expect(count()).toBe(initial + 1);
    act(() => {
      fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    });
    await waitFor(() => expect(count()).toBe(initial));
  });
});
