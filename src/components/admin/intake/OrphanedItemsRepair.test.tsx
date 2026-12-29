// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { findOrphanedItems, reopenItems } from "@/lib/intake/actions";
import type { IntakeItem } from "@/types/intake";
import { OrphanedItemsRepair } from "./OrphanedItemsRepair";

vi.mock("@/lib/intake/actions", () => ({
  findOrphanedItems: vi.fn(),
  reopenItems: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

afterEach(cleanup);

describe("OrphanedItemsRepair", () => {
  it("mostra Conferindo… e desabilita o botão durante a conferência", () => {
    vi.mocked(findOrphanedItems).mockReturnValueOnce(new Promise(() => {}));
    render(<OrphanedItemsRepair email={null} onDone={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Conferir produtos apagados" }));

    const button = screen.getByRole("button", { name: "Conferindo…" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByText("Conferir produtos apagados")).toBeNull();
  });

  it("mostra Devolvendo para a fila… e desabilita o botão durante a devolução", async () => {
    vi.mocked(findOrphanedItems).mockResolvedValueOnce([{ id: "1" }] as unknown as IntakeItem[]);
    vi.mocked(reopenItems).mockReturnValueOnce(new Promise(() => {}));
    render(<OrphanedItemsRepair email={null} onDone={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Conferir produtos apagados" }));
    fireEvent.click(await screen.findByRole("button", { name: "Devolver para a fila" }));

    const button = screen.getByRole("button", { name: "Devolvendo para a fila…" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByText("Devolver para a fila")).toBeNull();
  });
});
