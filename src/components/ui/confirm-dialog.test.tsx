// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ConfirmDialog } from "./confirm-dialog";

it("mostra Processando… durante a ação e restaura o rótulo ao terminar", () => {
  const props = {
    open: true,
    title: "Excluir fita?",
    confirmLabel: "Excluir",
    onOpenChange: vi.fn(),
    onConfirm: vi.fn(),
  };
  const { rerender } = render(<ConfirmDialog {...props} loading />);

  const busy = screen.getByRole("button", { name: "Processando…" });
  expect(busy).toBeDisabled();
  expect(busy).toHaveAttribute("aria-busy", "true");
  expect(busy.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  expect(screen.queryByRole("button", { name: "Excluir" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();

  rerender(<ConfirmDialog {...props} />);

  const confirm = screen.getByRole("button", { name: "Excluir" });
  expect(confirm).toBeEnabled();
  expect(confirm).not.toHaveAttribute("aria-busy", "true");
});
