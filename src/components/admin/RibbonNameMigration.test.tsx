// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  documentId: vi.fn(),
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  writeBatch: () => ({ update: vi.fn(), commit: () => new Promise<void>(() => {}) }),
}));

import { RibbonNameMigration } from "./RibbonNameMigration";

const fita = {
  id: "a",
  name: "Fita Maxi 32mm Nova Eva Lilas",
  type: "RIBBON",
  ribbonInventory: { status: "FECHADO", totalRollMeters: 100, remainingMeters: 100 },
} as never;

describe("RibbonNameMigration (#859)", () => {
  it("mostra o progresso e desabilita o botão enquanto grava", async () => {
    render(<RibbonNameMigration products={[fita]} />);
    fireEvent.click(screen.getByRole("button", { name: "Padronizar nomes" }));
    fireEvent.click(await screen.findByRole("button", { name: "Aplicar em 1 fitas" }));

    const aplicando = await screen.findByRole("button", { name: "Aplicando em 1 fitas…" });
    expect(aplicando.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "Aplicar em 1 fitas" })).toBeNull();
  });
});
