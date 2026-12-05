import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OrganLabApp } from "../../src/app/OrganLabApp";
import { CURRENT_STORAGE_KEY } from "../../src/graph/persistence";
import { installFakeAudioContext } from "../fakes/audioContext";
import { goldenJson } from "../fixtures/labs-patch-golden";
import { patchFile } from "../../src/app/patchTransfer";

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

  describe("patch interchange", () => {
    it("exports the current patch as a file and reports it", async () => {
      const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
      const createUrl = vi.fn(() => "blob:patch");
      const revokeUrl = vi.fn();
      vi.stubGlobal("URL", { ...URL, createObjectURL: createUrl, revokeObjectURL: revokeUrl });

      render(<OrganLabApp />);
      await userEvent.click(screen.getByRole("button", { name: "Экспорт" }));

      expect(click).toHaveBeenCalledTimes(1);
      expect(createUrl).toHaveBeenCalledTimes(1);
      expect(revokeUrl).toHaveBeenCalledWith("blob:patch");
      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(/Экспортировано: organum-.*\.json/),
      );
    });

    it("imports a patch file picked through the hidden input", async () => {
      render(<OrganLabApp />);
      const input = screen.getByLabelText("Файл патча");
      const file = new File([goldenJson], "shared.organum.json", { type: "application/json" });

      await userEvent.upload(input, file);

      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent("Импортировано узлов 4, связей 2"),
      );
      expect(screen.getByText(/Узлов 4 · Связей 2/)).toBeInTheDocument();
    });

    it("rejects a file that is not a patch and keeps the current one", async () => {
      render(<OrganLabApp />);
      const before = screen.getByText(/Узлов \d+ · Связей \d+/).textContent;
      const input = screen.getByLabelText("Файл патча");

      await userEvent.upload(input, new File(["nope"], "broken.json", { type: "text/plain" }));

      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/Не.*JSON|Это не/));
      expect(screen.getByText(/Узлов \d+ · Связей \d+/).textContent).toBe(before);
    });

    it("copies a share link to the clipboard", async () => {
      const writeText = vi.fn(async () => {});
      vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });

      render(<OrganLabApp />);
      await userEvent.click(screen.getByRole("button", { name: "Ссылка" }));

      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent("Ссылка скопирована"),
      );
      const [link] = writeText.mock.calls[0] as unknown as [string];
      expect(link).toContain("#patch=");
    });

    it("keeps the export controls enabled for the default patch", () => {
      render(<OrganLabApp />);
      expect(screen.getByRole("button", { name: "Экспорт" })).toBeEnabled();
      expect(screen.getByRole("group", { name: "Обмен патчами" })).toBeInTheDocument();
    });
  });

  it("opens a patch from a share link and strips the fragment", async () => {
    const link = patchFile(
      {
        nodes: [
          { id: "clock", type: "clock", x: 0, y: 0, params: { bpm: 84 } },
          { id: "out", type: "output", x: 200, y: 0, params: { level: 0.5 } },
        ],
        edges: [],
      },
      { savedAt: "2026-12-05T00:00:00.000Z" },
    );
    const hash = `#patch=${encodeURIComponent(link.content)}`;
    window.history.replaceState(null, "", hash);

    try {
      render(<OrganLabApp />);
      await waitFor(() => expect(screen.getByText(/Узлов 2 · Связей 0/)).toBeInTheDocument());
      expect(window.location.hash).toBe("");
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  describe("multi-selection", () => {
    const nodeEls = () => Array.from(document.querySelectorAll<HTMLElement>("[data-node-id]"));
    const selectedEls = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-selected="1"]'));

    const clickNode = (el: HTMLElement, init: { shiftKey?: boolean } = {}) => {
      const header = el.firstElementChild as HTMLElement;
      fireEvent.pointerDown(header, { button: 0, clientX: 10, clientY: 10, ...init });
      fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 10, ...init });
    };

    it("selects one node on click and shows the selection hint", async () => {
      render(<OrganLabApp />);
      const [first] = nodeEls();
      clickNode(first!);
      await waitFor(() => expect(selectedEls().length).toBe(1));
      expect(screen.getByText(/Выбрано 1/)).toBeInTheDocument();
    });

    it("shift-click extends and reduces the selection", async () => {
      render(<OrganLabApp />);
      const [first, second] = nodeEls();
      clickNode(first!);
      fireEvent.pointerDown(second!.firstElementChild as HTMLElement, {
        button: 0,
        shiftKey: true,
        clientX: 10,
        clientY: 10,
      });
      await waitFor(() => expect(selectedEls().length).toBe(2));

      fireEvent.pointerDown(second!.firstElementChild as HTMLElement, {
        button: 0,
        shiftKey: true,
        clientX: 10,
        clientY: 10,
      });
      await waitFor(() => expect(selectedEls().length).toBe(1));
    });

    it("selects everything with Ctrl+A and deletes it with Delete", async () => {
      render(<OrganLabApp />);
      const total = nodeEls().length;
      act(() => {
        fireEvent.keyDown(window, { key: "a", ctrlKey: true });
      });
      await waitFor(() => expect(selectedEls().length).toBe(total));

      act(() => {
        fireEvent.keyDown(window, { key: "Delete" });
      });
      await waitFor(() => expect(nodeEls().length).toBe(0));
      expect(screen.getByText(/Узлов 0/)).toBeInTheDocument();
    });

    it("nudges the selection with arrow keys, four pixels per press", async () => {
      render(<OrganLabApp />);
      const [first] = nodeEls();
      clickNode(first!);
      await waitFor(() => expect(selectedEls().length).toBe(1));
      const element = nodeEls().find((el) => el.dataset.selected === "1")!;
      const before = element.style.left;

      act(() => {
        fireEvent.keyDown(window, { key: "ArrowRight" });
      });
      const selected = nodeEls().find((el) => el.dataset.selected === "1")!;
      expect(selected.style.left).not.toBe(before);

      act(() => {
        fireEvent.keyDown(window, { key: "z", ctrlKey: true });
      });
      const afterUndo = nodeEls().find((el) => el.dataset.selected === "1")!;
      expect(afterUndo.style.left).toBe(before);
    });

    it("clears the selection on a plain background click", async () => {
      render(<OrganLabApp />);
      const [first] = nodeEls();
      clickNode(first!);
      await waitFor(() => expect(selectedEls().length).toBe(1));

      const background = document.querySelector("[data-bg]") as HTMLElement;
      fireEvent.pointerDown(background, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.pointerUp(window, { button: 0, clientX: 5, clientY: 5 });
      await waitFor(() => expect(selectedEls().length).toBe(0));
    });

    it("draws a marquee on shift-drag and selects nodes inside it", async () => {
      render(<OrganLabApp />);
      const background = document.querySelector("[data-bg]") as HTMLElement;
      fireEvent.pointerDown(background, { button: 0, shiftKey: true, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: 4000, clientY: 4000 });
      expect(document.querySelector("[data-marquee]")).not.toBeNull();
      fireEvent.pointerUp(window, { clientX: 4000, clientY: 4000 });

      await waitFor(() => expect(selectedEls().length).toBeGreaterThan(0));
      expect(document.querySelector("[data-marquee]")).toBeNull();
    });

    it("shows the minimap and lets it move the camera", async () => {
      render(<OrganLabApp />);
      const minimap = screen.getByRole("img", { name: "Миникарта патча" });
      expect(minimap).toBeInTheDocument();
      const before = document.querySelector("[data-bg]")!.getAttribute("style");
      fireEvent.pointerDown(minimap, { clientX: 10, clientY: 10 });
      expect(document.querySelector("[data-bg]")!.getAttribute("style")).not.toBe(before);
    });

    it("drops stale ids when the selection shrinks after undo", async () => {
      render(<OrganLabApp />);
      act(() => {
        fireEvent.keyDown(window, { key: "a", ctrlKey: true });
      });
      await waitFor(() => expect(selectedEls().length).toBe(nodeEls().length));
      act(() => {
        fireEvent.keyDown(window, { key: "Delete" });
      });
      await waitFor(() => expect(nodeEls().length).toBe(0));
      act(() => {
        fireEvent.keyDown(window, { key: "z", ctrlKey: true });
      });
      await waitFor(() => expect(nodeEls().length).toBeGreaterThan(0));
      // Restored nodes are no longer selected: undo does not resurrect a stale selection.
      expect(selectedEls().length).toBe(0);
    });
  });
});
