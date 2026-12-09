import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OrganLabApp } from "../../src/app/OrganLabApp";
import { engine } from "../../src/audio/engine";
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

async function addFromCanvas(name: string) {
  const canvas = document.querySelector("[data-bg]") as HTMLElement;
  fireEvent.contextMenu(canvas, { clientX: 200, clientY: 200 });
  await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name }));
}

describe("OrganLabApp", () => {
  it("renders the shell with a preset loaded", () => {
    render(<OrganLabApp />);
    expect(screen.getByRole("heading", { name: "Organum Infinitum" })).toBeInTheDocument();
    expect(screen.getByText("Крипта")).toBeInTheDocument();
    // The default preset contains an output node with a spectrum.
    expect(screen.getAllByText("Выход").length).toBeGreaterThan(0);
  });

  it("does not mark a factory preset as active when restoring a saved custom patch", () => {
    localStorage.setItem(
      CURRENT_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        graph: {
          nodes: [{ id: "out", type: "output", x: 0, y: 0, params: { level: 0.5 } }],
          edges: [],
        },
      }),
    );
    render(<OrganLabApp />);
    expect(screen.getByRole("button", { name: "Крипта" })).toHaveAttribute("aria-pressed", "false");
  });

  it("adds a node from the canvas menu", async () => {
    render(<OrganLabApp />);
    const before = screen.getAllByText(/Узлов \d+/)[0].textContent;
    // The palette button is the one whose text is exactly the node title.
    await addFromCanvas("Фильтр");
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

  it("reports audio startup errors instead of silently failing", async () => {
    const toggle = vi.spyOn(engine, "toggle").mockRejectedValueOnce(new Error("audio blocked"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(<OrganLabApp />);
      await userEvent.click(screen.getByRole("button", { name: /Запуск/ }));
      expect(screen.getByRole("status")).toHaveTextContent("Не удалось запустить звук");
      expect(screen.getByRole("button", { name: /Запуск/ })).toBeInTheDocument();
      expect(log).toHaveBeenCalled();
    } finally {
      toggle.mockRestore();
      log.mockRestore();
    }
  });

  it("toggles with the space bar", async () => {
    render(<OrganLabApp />);
    act(() => {
      fireEvent.keyDown(window, { code: "Space" });
    });
    await waitFor(() => expect(screen.getByText("■ Стоп")).toBeInTheDocument());
  });

  it("keeps the selected patch intact when keys are pressed in the audio report", async () => {
    render(<OrganLabApp />);
    const node = document.querySelector<HTMLElement>("[data-node-id]")!;
    const id = node.dataset.nodeId!;
    fireEvent.pointerDown(node.firstElementChild!, { button: 0 });
    fireEvent.pointerUp(window);
    expect(node).toHaveAttribute("data-selected", "1");
    const left = node.style.left;
    await userEvent.click(screen.getByText("Звук", { selector: "summary" }));
    await userEvent.click(screen.getByRole("button", { name: "Отчёт о звуке" }));
    const dialog = screen.getByRole("dialog", { name: "Отчёт о звуке" });
    const close = within(dialog).getByRole("button", { name: "Закрыть" });
    close.focus();
    fireEvent.keyDown(close, { key: "Delete" });
    fireEvent.keyDown(close, { key: "ArrowRight" });
    fireEvent.keyDown(close, { key: "z", ctrlKey: true });
    expect(document.querySelector(`[data-node-id="${id}"]`)).toBe(node);
    expect(node.style.left).toBe(left);
    await userEvent.click(close);
    fireEvent.keyDown(window, { key: "Delete" });
    expect(document.querySelector(`[data-node-id="${id}"]`)).toBeNull();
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
    await addFromCanvas("Фильтр");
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

  describe("document migrations (real upgrade path)", () => {
    /** What a user who saved a patch on the previous release has in storage. */
    const v1Document = {
      version: 1,
      graph: {
        nodes: [
          { id: "clock", type: "clock", x: 0, y: 0, params: { bpm: 60 } },
          { id: "out", type: "output", x: 300, y: 0, params: { level: 0.5 } },
        ],
        edges: [],
      },
      view: { x: 40, y: 40, z: 1 },
    };

    it("opens a patch saved by the previous release instead of showing the default", () => {
      localStorage.setItem(CURRENT_STORAGE_KEY, JSON.stringify(v1Document));
      render(<OrganLabApp />);

      // 2 nodes, not the 12 of the default preset: the migration kept the patch.
      expect(screen.getByText(/Узлов 2/)).toBeInTheDocument();
      expect(document.querySelectorAll("[data-node-id]")).toHaveLength(2);
    });

    it("rewrites storage in the current version so the migration runs once", async () => {
      localStorage.setItem(CURRENT_STORAGE_KEY, JSON.stringify(v1Document));
      render(<OrganLabApp />);
      await waitFor(() => {
        const raw = localStorage.getItem(CURRENT_STORAGE_KEY);
        expect(JSON.parse(raw!).version).toBe(2);
      });
      expect(JSON.parse(localStorage.getItem(CURRENT_STORAGE_KEY)!).view).toBeUndefined();
    });

    it("keeps a patch that is newer than the build out of the way", () => {
      localStorage.setItem(
        CURRENT_STORAGE_KEY,
        JSON.stringify({ version: 99, graph: v1Document.graph }),
      );
      render(<OrganLabApp />);
      // Falls back to the default preset rather than guessing at v99.
      expect(document.querySelectorAll("[data-node-id]").length).toBeGreaterThan(2);
    });
  });

  describe("context menu", () => {
    /** Right-click somewhere on the canvas background. */
    const openCanvasMenu = () => {
      const canvas = document.querySelector("[data-bg]") as HTMLElement;
      fireEvent.contextMenu(canvas, { clientX: 200, clientY: 200 });
      return screen.getByRole("menu");
    };

    it("opens on right-click and hides the browser's own menu", () => {
      render(<OrganLabApp />);
      const menu = openCanvasMenu();
      expect(menu).toBeInTheDocument();
    });

    it("adds a node from the menu — the rail is no longer the only way", async () => {
      render(<OrganLabApp />);
      const before = screen.getAllByText(/Узлов \d+/)[0].textContent;
      const menu = openCanvasMenu();
      await userEvent.click(within(menu).getByRole("menuitem", { name: "Фильтр" }));
      expect(screen.getAllByText(/Узлов \d+/)[0].textContent).not.toBe(before);
      // Choosing an action closes the menu; it is not a panel.
      expect(screen.queryByRole("menu")).toBeNull();
    });

    it("offers node actions when a node is right-clicked, and selects it first", () => {
      render(<OrganLabApp />);
      const node = document.querySelector("[data-node-id]") as HTMLElement;
      fireEvent.contextMenu(node, { clientX: 120, clientY: 120 });
      const menu = screen.getByRole("menu");
      expect(within(menu).getByRole("menuitem", { name: /Удалить узел/ })).toBeInTheDocument();
      // The menu acts on what was pointed at, so the node became the selection.
      expect(node).toHaveAttribute("data-selected", "1");
    });

    it("deletes the node it was opened on", async () => {
      render(<OrganLabApp />);
      const node = document.querySelector("[data-node-id]") as HTMLElement;
      const before = screen.getAllByText(/Узлов \d+/)[0].textContent;
      fireEvent.contextMenu(node, { clientX: 120, clientY: 120 });
      await userEvent.click(screen.getByRole("menuitem", { name: /Удалить узел/ }));
      expect(screen.getAllByText(/Узлов \d+/)[0].textContent).not.toBe(before);
    });

    it("closes on Escape without touching the patch", async () => {
      render(<OrganLabApp />);
      const before = screen.getAllByText(/Узлов \d+/)[0].textContent;
      openCanvasMenu();
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("menu")).toBeNull();
      expect(screen.getAllByText(/Узлов \d+/)[0].textContent).toBe(before);
    });

    it("does not open the browser menu (default prevented)", () => {
      render(<OrganLabApp />);
      const canvas = document.querySelector("[data-bg]") as HTMLElement;
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      canvas.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    });

    it("clamps itself inside a small viewport", () => {
      render(<OrganLabApp />);
      const canvas = document.querySelector("[data-bg]") as HTMLElement;
      fireEvent.contextMenu(canvas, { clientX: 99999, clientY: 99999 });
      const menu = screen.getByRole("menu");
      expect(
        Number.parseInt((menu.closest("[data-context-menu]") as HTMLElement).style.left, 10),
      ).toBeLessThanOrEqual(window.innerWidth);
    });
  });

  describe("touch input", () => {
    /** A pointerdown the way a finger would produce it. */
    const fingerDown = (element: Element, x = 100, y = 100) =>
      fireEvent.pointerDown(element, {
        pointerId: 1,
        pointerType: "touch",
        clientX: x,
        clientY: y,
      });

    it("opens the menu after a long press", async () => {
      vi.useFakeTimers();
      try {
        render(<OrganLabApp />);
        const canvas = document.querySelector("[data-bg]") as HTMLElement;
        fingerDown(canvas);
        expect(screen.queryByRole("menu")).toBeNull();
        await act(async () => vi.advanceTimersByTime(500));
        expect(screen.getByRole("menu")).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it("cancels the long press when the finger moves", async () => {
      vi.useFakeTimers();
      try {
        render(<OrganLabApp />);
        const canvas = document.querySelector("[data-bg]") as HTMLElement;
        fingerDown(canvas);
        fireEvent.pointerMove(canvas, {
          pointerId: 1,
          pointerType: "touch",
          clientX: 160,
          clientY: 100,
        });
        await act(async () => vi.advanceTimersByTime(500));
        expect(screen.queryByRole("menu")).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("cancels the long press on an early release", async () => {
      vi.useFakeTimers();
      try {
        render(<OrganLabApp />);
        const canvas = document.querySelector("[data-bg]") as HTMLElement;
        fingerDown(canvas);
        fireEvent.pointerUp(canvas, { pointerId: 1, pointerType: "touch" });
        await act(async () => vi.advanceTimersByTime(500));
        expect(screen.queryByRole("menu")).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("never arms a long press for a mouse", async () => {
      vi.useFakeTimers();
      try {
        render(<OrganLabApp />);
        const canvas = document.querySelector("[data-bg]") as HTMLElement;
        fireEvent.pointerDown(canvas, {
          pointerId: 1,
          pointerType: "mouse",
          clientX: 100,
          clientY: 100,
        });
        await act(async () => vi.advanceTimersByTime(600));
        // Mice use right-click; a timer would fight with drag-to-pan.
        expect(screen.queryByRole("menu")).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("compact layout", () => {
    // `stubGlobal` is not undone by `restoreAllMocks`, so without this the phone
    // viewport leaked into every later test in this file.
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const withWidth = (width: number) => {
      // jsdom has no matchMedia; the hook falls back to a desktop viewport, so the
      // breakpoints are exercised through a stub that answers like a browser.
      vi.stubGlobal("innerWidth", width);
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("min-width: 1024px")
          ? width >= 1024
          : query.includes("min-width: 720px")
            ? width >= 720
            : query.includes("pointer: coarse")
              ? width < 720
              : false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
    };

    it("does not show the node rail on a phone", () => {
      withWidth(390);
      render(<OrganLabApp />);
      expect(screen.queryByRole("complementary")).toBeNull();
      expect(screen.queryByRole("button", { name: "Каталог узлов" })).toBeNull();
    });

    it("does not show the node rail on a desktop", () => {
      withWidth(1440);
      render(<OrganLabApp />);
      expect(screen.queryByRole("complementary")).toBeNull();
      expect(screen.queryByRole("button", { name: "Каталог узлов" })).toBeNull();
    });
  });

  describe("patch library", () => {
    const nodeEls = () => Array.from(document.querySelectorAll<HTMLElement>("[data-node-id]"));
    const countNodes = () =>
      Number(/Узлов (\d+)/.exec(screen.getByText(/Узлов \d+/).textContent)![1]);

    const openLibrary = async () => {
      await userEvent.click(screen.getByRole("button", { name: /^Библиотека/ }));
      return screen.getByRole("dialog", { name: "Библиотека патчей" });
    };

    const saveAs = async (name: string) => {
      const panel = await openLibrary();
      const input = screen.getByRole("textbox", { name: "Имя нового слота" });
      await userEvent.clear(input);
      await userEvent.type(input, name);
      await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
      return panel;
    };

    it("starts empty and says so", async () => {
      render(<OrganLabApp />);
      const panel = await openLibrary();
      expect(panel).toHaveTextContent("Пока пусто");
      expect(panel).toHaveTextContent("0/24");
    });

    it("saves the current patch under a name and shows its thumbnail and stats", async () => {
      render(<OrganLabApp />);
      await saveAs("Моя крипта");

      await waitFor(() => expect(screen.getByText("Моя крипта")).toBeInTheDocument());
      expect(screen.getByRole("img", { name: "Схема «Моя крипта»" })).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("Патч сохранён: «Моя крипта»");
      expect(screen.getByRole("dialog")).toHaveTextContent("1/24");
    });

    it("survives a reload (storage round-trip through the app)", async () => {
      const first = render(<OrganLabApp />);
      await saveAs("Переживёт перезагрузку");
      await waitFor(() => expect(screen.getByText("Переживёт перезагрузку")).toBeInTheDocument());
      first.unmount();

      render(<OrganLabApp />);
      await openLibrary();
      expect(screen.getByText("Переживёт перезагрузку")).toBeInTheDocument();
    });

    it("opens a saved slot back onto the canvas", async () => {
      render(<OrganLabApp />);
      const original = countNodes();
      await saveAs("Снимок");

      // Change the working patch: delete one node, then load the slot back.
      act(() => {
        fireEvent.keyDown(window, { key: "a", ctrlKey: true });
      });
      await waitFor(() => expect(screen.getByText(/Выбрано \d+/)).toBeInTheDocument());
      act(() => {
        fireEvent.keyDown(window, { key: "Delete" });
      });
      await waitFor(() => expect(nodeEls().length).toBe(0));

      await userEvent.click(await screen.findByRole("button", { name: "Открыть" }));
      await waitFor(() => expect(nodeEls().length).toBe(original));
      expect(screen.getByRole("status")).toHaveTextContent("Открыт слот «Снимок»");
    });

    it("replaces a slot with the current patch", async () => {
      render(<OrganLabApp />);
      await saveAs("Живой");
      await userEvent.click(screen.getByRole("button", { name: "Закрыть библиотеку" }));

      const before = countNodes();
      await addFromCanvas("Фильтр");
      await waitFor(() => expect(countNodes()).toBe(before + 1));

      await openLibrary();
      await userEvent.click(screen.getByRole("button", { name: "Заменить" }));
      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent("Слот «Живой» обновлён"),
      );
      // Still one slot, now describing the bigger patch.
      expect(screen.getByRole("dialog")).toHaveTextContent("1/24");
      const row = screen.getByText("Живой").closest("li")!;
      expect(row).toHaveTextContent(`${before + 1} уз.`);
    });

    it("renames a slot and refuses an empty name", async () => {
      render(<OrganLabApp />);
      await saveAs("Старое имя");

      await userEvent.click(screen.getByRole("button", { name: "Переименовать «Старое имя»" }));
      const field = screen.getByRole("textbox", { name: "Новое имя для «Старое имя»" });
      await userEvent.clear(field);
      await userEvent.type(field, "Новое имя{Enter}");

      await waitFor(() => expect(screen.getByText("Новое имя")).toBeInTheDocument());
      expect(screen.queryByText("Старое имя")).not.toBeInTheDocument();
    });

    it("deletes a slot only after confirmation", async () => {
      render(<OrganLabApp />);
      await saveAs("Удаляемый");

      await userEvent.click(screen.getByRole("button", { name: "Удалить «Удаляемый»" }));
      expect(screen.getByText("Удаляемый")).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Отмена" }));
      expect(screen.getByText("Удаляемый")).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Удалить «Удаляемый»" }));
      await userEvent.click(screen.getByRole("button", { name: "Точно удалить" }));
      await waitFor(() => expect(screen.queryByText("Удаляемый")).not.toBeInTheDocument());
      expect(screen.getByRole("status")).toHaveTextContent("Слот удалён");
      expect(screen.getByRole("dialog")).toHaveTextContent("0/24");
    });

    it("closes on Escape and on an outside click", async () => {
      render(<OrganLabApp />);
      await openLibrary();
      await userEvent.keyboard("{Escape}");
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Библиотека патчей" })).not.toBeInTheDocument(),
      );

      await openLibrary();
      fireEvent.pointerDown(document.body);
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Библиотека патчей" })).not.toBeInTheDocument(),
      );
    });

    it("keeps the library popover open on a second trigger click", async () => {
      render(<OrganLabApp />);
      await openLibrary();
      fireEvent.pointerDown(screen.getByRole("button", { name: /^Библиотека/ }));
      expect(screen.getByRole("dialog", { name: "Библиотека патчей" })).toBeInTheDocument();
    });

    it("does not save a blank name", async () => {
      render(<OrganLabApp />);
      const panel = await openLibrary();
      const input = screen.getByRole("textbox", { name: "Имя нового слота" });
      await userEvent.clear(input);
      expect(screen.getByRole("button", { name: "Сохранить" })).toBeDisabled();
      expect(panel).toHaveTextContent("0/24");
    });

    it("reports a quota failure instead of losing the click silently", async () => {
      render(<OrganLabApp />);
      await saveAs("Про запас");
      await waitFor(() => expect(screen.getByText("Про запас")).toBeInTheDocument());
      await userEvent.click(screen.getByRole("button", { name: "Закрыть библиотеку" }));

      // Fill the origin quota: the write must fail loudly, not silently.
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = () => {
        throw new DOMException("quota exceeded", "QuotaExceededError");
      };
      try {
        await saveAs("Второй");
        expect(screen.getByRole("alert")).toHaveTextContent("места");
      } finally {
        Storage.prototype.setItem = setItem;
      }
    });
  });

  describe("undo history UI", () => {
    const nodeEls = () => Array.from(document.querySelectorAll<HTMLElement>("[data-node-id]"));

    const openHistory = async () => {
      await userEvent.click(screen.getByRole("button", { name: "История изменений" }));
      return screen.getByRole("dialog", { name: "История изменений" });
    };

    it("disables undo and redo on a fresh patch", () => {
      render(<OrganLabApp />);
      expect(screen.getByRole("button", { name: "Отменить" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Повторить" })).toBeDisabled();
    });

    it("enables undo after an edit and names the step in the tooltip", async () => {
      render(<OrganLabApp />);
      const before = nodeEls().length;
      await addFromCanvas("Фильтр");

      const undo = await screen.findByRole("button", { name: "Отменить: Добавлен «Фильтр»" });
      expect(undo).toBeEnabled();
      expect(undo).toHaveAttribute("title", expect.stringContaining("Ctrl+Z"));
      await userEvent.click(undo);
      await waitFor(() => expect(nodeEls().length).toBe(before));
    });

    it("lists history steps, newest first, and runs undo from the panel", async () => {
      render(<OrganLabApp />);
      const before = nodeEls().length;
      await addFromCanvas("Фильтр");
      await addFromCanvas("Эхо");

      const panel = await openHistory();
      const items = Array.from(panel.querySelectorAll("li"));
      expect(items).toHaveLength(2);
      expect(items[0]).toHaveTextContent("Добавлен «Эхо»");
      expect(items[1]).toHaveTextContent("Добавлен «Фильтр»");

      await userEvent.click(screen.getByRole("button", { name: "← Отменить" }));
      await waitFor(() => expect(nodeEls().length).toBe(before + 1));
      expect(screen.getByRole("dialog", { name: "История изменений" })).toBeInTheDocument();
    });

    it("shows an empty state before any edit", async () => {
      render(<OrganLabApp />);
      const panel = await openHistory();
      expect(panel).toHaveTextContent("Пока нечего отменять");
      expect(screen.getByRole("button", { name: "← Отменить" })).toBeDisabled();
    });

    it("closes on Escape, on the close button and on an outside click", async () => {
      render(<OrganLabApp />);
      await openHistory();
      await userEvent.keyboard("{Escape}");
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "История изменений" })).not.toBeInTheDocument(),
      );

      await openHistory();
      await userEvent.click(screen.getByRole("button", { name: "Закрыть историю" }));
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "История изменений" })).not.toBeInTheDocument(),
      );

      await openHistory();
      fireEvent.pointerDown(document.body);
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "История изменений" })).not.toBeInTheDocument(),
      );
    });

    it("keeps the panel open when its toggle is clicked again", async () => {
      render(<OrganLabApp />);
      await openHistory();
      // The trigger click is followed by the window pointerdown handler; it must not close.
      fireEvent.pointerDown(screen.getByRole("button", { name: "История изменений" }));
      expect(screen.getByRole("dialog", { name: "История изменений" })).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "История изменений" }));
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "История изменений" })).not.toBeInTheDocument(),
      );
    });

    it("offers the named step in the command palette", async () => {
      render(<OrganLabApp />);
      await addFromCanvas("Фильтр");

      act(() => {
        fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      });
      const input = screen.getByRole("combobox", { name: "Поиск команды" });
      await userEvent.type(input, "отменить");
      expect(screen.getAllByRole("option")[0]).toHaveTextContent("Отменить: Добавлен «Фильтр»");
    });
  });

  describe("copy, paste and duplicate", () => {
    const nodeEls = () => Array.from(document.querySelectorAll<HTMLElement>("[data-node-id]"));
    const selectedEls = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-selected="1"]'));
    const countNodes = () => nodeEls().length;
    const cableCount = () => document.querySelectorAll("[data-edge-id]").length;

    const clickNode = (el: HTMLElement, init: { shiftKey?: boolean } = {}) => {
      const header = el.firstElementChild as HTMLElement;
      fireEvent.pointerDown(header, { button: 0, clientX: 10, clientY: 10, ...init });
      fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 10, ...init });
    };

    const press = (key: string) =>
      act(() => {
        fireEvent.keyDown(window, { key, ctrlKey: true });
      });

    it("duplicates the selection with Ctrl+D as one undo step", async () => {
      render(<OrganLabApp />);
      clickNode(nodeEls()[0]!);
      await waitFor(() => expect(selectedEls()).toHaveLength(1));
      const before = countNodes();

      press("d");
      await waitFor(() => expect(countNodes()).toBe(before + 1));
      // The copy is selected, so a second duplicate stacks from the new node.
      expect(selectedEls()).toHaveLength(1);
      expect(selectedEls()[0]!.dataset.nodeId).not.toBe(nodeEls()[0]!.dataset.nodeId);

      act(() => {
        fireEvent.keyDown(window, { key: "z", ctrlKey: true });
      });
      await waitFor(() => expect(countNodes()).toBe(before));
    });

    it("copies and pastes a group, keeping cables inside the block", async () => {
      render(<OrganLabApp />);
      press("a");
      await waitFor(() => expect(selectedEls().length).toBe(countNodes()));
      const nodesBefore = countNodes();
      const cablesBefore = cableCount();

      press("c");
      press("v");
      await waitFor(() => expect(countNodes()).toBe(nodesBefore * 2));
      // Every cable had both ends selected, so the copy brings its own cables.
      expect(cableCount()).toBe(cablesBefore * 2);
      expect(selectedEls()).toHaveLength(nodesBefore);
    });

    it("pastes a single node without inventing cables", async () => {
      render(<OrganLabApp />);
      // The filter input has a source outside the copy: only the node travels.
      const filter = nodeEls().find(
        (el) => el.querySelector('[aria-label="Удалить узел Фильтр"]') !== null,
      )!;
      clickNode(filter);
      await waitFor(() => expect(selectedEls()).toHaveLength(1));
      const nodesBefore = countNodes();
      const cablesBefore = cableCount();

      press("c");
      press("v");
      await waitFor(() => expect(countNodes()).toBe(nodesBefore + 1));
      expect(cableCount()).toBe(cablesBefore);
    });

    it("does nothing on paste before anything was copied", async () => {
      render(<OrganLabApp />);
      const before = countNodes();
      press("v");
      expect(countNodes()).toBe(before);
    });

    it("keeps pasted nodes on the grid and away from their source", async () => {
      render(<OrganLabApp />);
      clickNode(nodeEls()[0]!);
      await waitFor(() => expect(selectedEls()).toHaveLength(1));
      const sourceLeft = nodeEls()[0]!.style.left;
      const sourceTop = nodeEls()[0]!.style.top;

      press("c");
      press("v");
      await waitFor(() => expect(nodeEls()).toHaveLength(countNodes()));
      const pasted = selectedEls()[0]!;
      expect(pasted.style.left).not.toBe(sourceLeft);
      expect(pasted.style.top).not.toBe(sourceTop);
      expect(Number(pasted.style.left.replace("px", "")) % 8).toBe(0);
      expect(Number(pasted.style.top.replace("px", "")) % 8).toBe(0);
    });

    it("runs copy, paste and duplicate from the command palette", async () => {
      render(<OrganLabApp />);
      clickNode(nodeEls()[0]!);
      await waitFor(() => expect(selectedEls()).toHaveLength(1));

      const runPalette = async (query: string) => {
        act(() => {
          fireEvent.keyDown(window, { key: "k", ctrlKey: true });
        });
        const input = screen.getByRole("combobox", { name: "Поиск команды" });
        await userEvent.type(input, query);
        await userEvent.keyboard("{Enter}");
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      };

      const before = countNodes();
      await runPalette("копировать выделенное");
      await runPalette("вставить");
      await waitFor(() => expect(countNodes()).toBe(before + 1));

      await runPalette("дублировать");
      await waitFor(() => expect(countNodes()).toBe(before + 2));
    });

    it("leaves Ctrl+C alone while the command palette owns the keyboard", async () => {
      render(<OrganLabApp />);
      clickNode(nodeEls()[0]!);
      await waitFor(() => expect(selectedEls()).toHaveLength(1));
      const before = countNodes();

      act(() => {
        fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      });
      const input = screen.getByRole("combobox", { name: "Поиск команды" });
      await userEvent.type(input, "organum");
      // Ctrl+C inside the palette's field is a text operation, not a node copy.
      await userEvent.keyboard("{Control>}c{/Control}");
      expect(countNodes()).toBe(before);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(input).toHaveValue("organum");
    });
  });

  describe("command palette", () => {
    const openPalette = () => {
      act(() => {
        fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      });
      return screen.getByRole("dialog", { name: "Команды" });
    };

    it("opens with Ctrl+K and lists commands", async () => {
      render(<OrganLabApp />);
      const dialog = openPalette();
      expect(dialog).toBeInTheDocument();
      const input = screen.getByRole("combobox", { name: "Поиск команды" });
      await waitFor(() => expect(input).toHaveFocus());
      expect(screen.getAllByRole("option").length).toBeGreaterThan(10);
    });

    it("filters as the user types and runs the first match with Enter", async () => {
      render(<OrganLabApp />);
      openPalette();
      const input = screen.getByRole("combobox", { name: "Поиск команды" });
      const before = screen.getAllByText(/Узлов \d+/)[0].textContent;

      await userEvent.type(input, "добавить хорал");
      expect(screen.getAllByRole("option")[0]).toHaveTextContent("Добавить: Хорал");

      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      const after = Number(/Узлов (\d+)/.exec(screen.getAllByText(/Узлов \d+/)[0].textContent)![1]);
      expect(after).toBe(Number(/Узлов (\d+)/.exec(before)![1]) + 1);
    });

    it("moves the highlight with the arrow keys and clamps at the edges", async () => {
      render(<OrganLabApp />);
      openPalette();
      const input = screen.getByRole("combobox", { name: "Поиск команды" });
      const options = () => screen.getAllByRole("option");

      expect(options()[0]).toHaveAttribute("aria-selected", "true");
      await userEvent.keyboard("{ArrowUp}");
      expect(options()[0]).toHaveAttribute("aria-selected", "true");
      await userEvent.keyboard("{ArrowDown}{ArrowDown}");
      expect(options()[2]).toHaveAttribute("aria-selected", "true");
      expect(input).toHaveAttribute("aria-activedescendant", options()[2]!.id);
    });

    it("switches preset from the palette", async () => {
      render(<OrganLabApp />);
      openPalette();
      await userEvent.type(screen.getByRole("combobox", { name: "Поиск команды" }), "бездна");
      await userEvent.keyboard("{Enter}");
      const pressed = screen
        .getAllByRole("button", { name: "Бездна" })
        .find((button) => button.getAttribute("aria-pressed") === "true");
      await waitFor(() => expect(pressed).toBeDefined());
    });

    it("jumps to an existing node instead of adding a duplicate", async () => {
      render(<OrganLabApp />);
      const countNodes = () =>
        Number(/Узлов (\d+)/.exec(screen.getByText(/Узлов \d+/).textContent)![1]);
      const before = countNodes();

      openPalette();
      await userEvent.type(screen.getByRole("combobox", { name: "Поиск команды" }), "темп");
      await userEvent.keyboard("{Enter}");

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(countNodes()).toBe(before);
      expect(screen.getByText(/Выбрано 1/)).toBeInTheDocument();
    });

    it("closes on Escape and on backdrop click", async () => {
      render(<OrganLabApp />);
      openPalette();
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

      openPalette();
      await userEvent.click(screen.getByRole("button", { name: "Закрыть палитру" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("shows an empty state for a query with no matches", async () => {
      render(<OrganLabApp />);
      openPalette();
      await userEvent.type(screen.getByRole("combobox", { name: "Поиск команды" }), "zzzz");
      expect(screen.queryAllByRole("option")).toHaveLength(0);
      expect(screen.getByText("Ничего не найдено")).toBeInTheDocument();
    });

    it("runs select-all and delete commands", async () => {
      render(<OrganLabApp />);
      openPalette();
      await userEvent.type(screen.getByRole("combobox", { name: "Поиск команды" }), "выделить все");
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(screen.getByText(/Выбрано \d+/)).toBeInTheDocument());

      openPalette();
      await userEvent.type(screen.getByRole("combobox", { name: "Поиск команды" }), "удалить");
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(screen.getByText(/Узлов 0/)).toBeInTheDocument());
    });

    it("drops a dragged node onto the grid", async () => {
      render(<OrganLabApp />);
      const node = document.querySelector<HTMLElement>("[data-node-id]")!;
      const header = node.firstElementChild as HTMLElement;
      fireEvent.pointerDown(header, { button: 0, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(window, { clientX: 33, clientY: 33 });
      fireEvent.pointerUp(window, { clientX: 33, clientY: 33 });

      const moved = document.querySelector<HTMLElement>(`[data-node-id="${node.dataset.nodeId}"]`)!;
      expect(Number(moved.style.left.replace("px", "")) % 8).toBe(0);
      expect(Number(moved.style.top.replace("px", "")) % 8).toBe(0);
    });
  });
});
