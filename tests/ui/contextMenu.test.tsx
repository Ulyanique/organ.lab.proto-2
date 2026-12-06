import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContextMenu } from "../../src/ui/components/ContextMenu";
import { canvasMenu, nodeMenu, type MenuItem } from "../../src/ui/lib/menu";
import { createNode } from "../../src/graph/mutations";

const items: MenuItem[] = canvasMenu({
  hasClipboard: true,
  canUndo: true,
  canRedo: false,
  nodeCount: 2,
});

const setup = (overrides: Partial<Parameters<typeof ContextMenu>[0]> = {}) => {
  const onAction = vi.fn();
  const onClose = vi.fn();
  render(
    <ContextMenu
      request={{ x: 40, y: 40, target: null }}
      items={items}
      pointer="fine"
      onAction={onAction}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { onAction, onClose };
};

describe("context menu widget", () => {
  it("is a real menu widget, not a dialog", () => {
    setup();
    const menu = screen.getByRole("menu");
    expect(menu).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    // Fine-pointer users can type immediately.
    expect(screen.getByRole("searchbox", { name: "Поиск узлов" })).toHaveFocus();
  });

  it("renders headings and separators as non-interactive text", () => {
    setup();
    expect(screen.getByText("Добавить")).toBeInTheDocument();
    // Headings are not menu items: only real actions are announced as such.
    expect(screen.queryByRole("menuitem", { name: "Добавить" })).toBeNull();
  });

  it("runs an action and closes", async () => {
    const { onAction, onClose } = setup();
    await userEvent.click(screen.getByRole("menuitem", { name: /Вписать патч/ }));
    expect(onAction).toHaveBeenCalledWith("view:fit");
    expect(onClose).toHaveBeenCalled();
  });

  it("refuses to run a disabled action", async () => {
    const { onAction } = setup();
    const redo = screen.getByRole("menuitem", { name: /Повторить/ });
    expect(redo).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(redo);
    expect(onAction).not.toHaveBeenCalled();
  });

  it("explains why an action is unavailable", () => {
    setup({
      items: canvasMenu({ hasClipboard: false, canUndo: false, canRedo: false, nodeCount: 1 }),
    });
    expect(screen.getByRole("menuitem", { name: /Вставить/ })).toHaveTextContent("буфер пуст");
  });

  it("walks the actionable items with the arrow keys, skipping disabled ones", async () => {
    const { onAction } = setup();
    screen.getByRole("menu").focus();
    // Highlight starts on the first actionable item ("Гармония"). One step up wraps
    // to the last one — "Повторить" is disabled, so it must be skipped, not entered.
    await userEvent.keyboard("{ArrowUp}");
    await userEvent.keyboard("{Enter}");
    expect(onAction).toHaveBeenCalledWith("view:fit");
  });

  it("steps over a disabled item downwards instead of stalling on it", async () => {
    const { onAction } = setup();
    screen.getByRole("menu").focus();
    // Гармония → Мелодия → … the disabled "Повторить" must not receive Enter.
    for (let step = 0; step < 20; step += 1) await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Enter}");
    expect(onAction).not.toHaveBeenCalledWith("history:redo");
  });

  it("filters by name, category and type while keeping other actions available", async () => {
    const user = userEvent.setup();
    const { onAction } = setup();
    const search = screen.getByRole("searchbox", { name: "Поиск узлов" });
    await user.type(search, "спектрограмма");
    expect(screen.getByRole("menuitem", { name: "Спектрограмма" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Орган" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Вписать патч/ })).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(onAction).toHaveBeenCalledWith("node-add:spectrogram");
  });

  it("searches Latin type ids and protects Enter when nothing matches", async () => {
    const user = userEvent.setup();
    const { onAction } = setup();
    const search = screen.getByRole("searchbox", { name: "Поиск узлов" });
    await user.type(search, "scope");
    expect(screen.getByRole("menuitem", { name: "Осциллограф" })).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, "неттакогоузла");
    expect(screen.getByRole("status")).toHaveTextContent("Узлы не найдены");
    await user.keyboard("{Enter}");
    expect(onAction).not.toHaveBeenCalled();
    await user.clear(search);
    expect(screen.getByRole("menuitem", { name: "Орган" })).toBeInTheDocument();
  });

  it("supports category search and keyboard navigation through filtered results", async () => {
    const user = userEvent.setup();
    const { onAction } = setup();
    const search = screen.getByRole("searchbox", { name: "Поиск узлов" });
    await user.type(search, "визуализация");
    expect(screen.getByRole("menuitem", { name: "Спектр" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Осциллограф" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Спектрограмма" })).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onAction).toHaveBeenCalledWith("node-add:scope");
  });

  it("does not add search to a node-specific menu", () => {
    setup({
      request: { x: 10, y: 10, target: { kind: "node", id: "o" } },
      items: nodeMenu({ node: createNode("organ", 0, 0), selectionSize: 1, hasClipboard: false }),
    });
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.getByRole("menu")).toHaveFocus();
  });

  it("does not auto-open the touch keyboard and leaves node menus unchanged", () => {
    setup({ pointer: "coarse" });
    expect(screen.getByRole("menu")).toHaveFocus();
    expect(screen.getByRole("searchbox")).not.toHaveFocus();
  });

  it("closes on Escape", async () => {
    const { onClose } = setup();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("closes when a pointer goes down outside", async () => {
    const { onClose } = setup();
    await userEvent.click(document.body);
    expect(onClose).toHaveBeenCalled();
  });

  it("stays open when the pointer goes down inside", async () => {
    const { onClose } = setup();
    await userEvent.click(screen.getByText("Добавить"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("positions itself inside the viewport", () => {
    render(
      <ContextMenu
        request={{ x: window.innerWidth - 2, y: window.innerHeight - 2, target: null }}
        items={items}
        pointer="fine"
        onAction={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const menus = screen.getAllByRole("menu");
    const menu = menus[menus.length - 1]!.closest("[data-context-menu]") as HTMLElement;
    // A menu opened at the very corner must still be visible.
    expect(parseFloat(menu.style.left)).toBeLessThanOrEqual(window.innerWidth);
    expect(parseFloat(menu.style.top)).toBeLessThanOrEqual(window.innerHeight);
  });

  it("sizes rows for the pointer: 44 px on touch, 24 px on a mouse", () => {
    const { unmount } = render(
      <ContextMenu
        request={{ x: 10, y: 10, target: null }}
        items={nodeMenu({
          node: createNode("filter", 0, 0),
          selectionSize: 1,
          hasClipboard: false,
        })}
        pointer="coarse"
        onAction={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const row = screen.getByRole("menuitem", { name: /Дублировать/ });
    expect(row.style.height).toBe("44px");
    unmount();

    render(
      <ContextMenu
        request={{ x: 10, y: 10, target: null }}
        items={nodeMenu({
          node: createNode("filter", 0, 0),
          selectionSize: 1,
          hasClipboard: false,
        })}
        pointer="fine"
        onAction={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("menuitem", { name: /Дублировать/ }).style.height).toBe("24px");
  });
});
