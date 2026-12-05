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
});
