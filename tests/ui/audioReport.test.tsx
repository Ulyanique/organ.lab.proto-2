import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AudioReportDialog } from "../../src/ui/components/AudioReportDialog";

describe("audio report dialog", () => {
  it("previews without copying, copies only on request and can refresh", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const refresh = vi.fn();
    render(
      <AudioReportDialog
        report="snapshot"
        onRefresh={refresh}
        onClose={() => {}}
        writeText={writeText}
      />,
    );
    expect(screen.getByRole("textbox", { name: "Текст отчёта о звуке" })).toHaveValue("snapshot");
    expect(writeText).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Скопировать отчёт" }));
    expect(writeText).toHaveBeenCalledWith("snapshot");
    expect(screen.getByText("Отчёт скопирован.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Обновить снимок" }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("selects the report for manual copy if clipboard permission fails", async () => {
    const user = userEvent.setup();
    render(
      <AudioReportDialog
        report="report text"
        onRefresh={() => {}}
        onClose={() => {}}
        writeText={async () => {
          throw new Error("denied");
        }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Скопировать отчёт" }));
    const input = screen.getByRole("textbox", {
      name: "Текст отчёта о звуке",
    }) as HTMLTextAreaElement;
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(screen.getByText(/скопируйте вручную/)).toBeInTheDocument();
  });

  it("closes on Escape and keeps keyboard focus within the dialog", async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(<AudioReportDialog report="report" onRefresh={() => {}} onClose={close} />);
    expect(screen.getByRole("textbox")).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Закрыть" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("textbox")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(close).toHaveBeenCalledOnce();
  });
});
