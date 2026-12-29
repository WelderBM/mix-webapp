// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const calls: string[] = [];
const { updateDoc, commit } = vi.hoisted(() => ({
  updateDoc: vi.fn(),
  commit: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  getDocs: vi.fn(async () => ({
    docs: [{ ref: { col: "categories", id: "fitas" }, data: () => ({ subcategories: [] }) }],
  })),
  updateDoc,
  writeBatch: () => ({ update: vi.fn(), commit }),
}));

import { RibbonCategoryMigration } from "./RibbonCategoryMigration";

const fita = { id: "a", name: "Fita Maxi 32mm Select Lilas", type: "RIBBON", category: "Fitas", subcategory: "Fita para laço" } as never;

describe("RibbonCategoryMigration (#453)", () => {
  beforeEach(() => {
    calls.length = 0;
    updateDoc.mockReset().mockImplementation(async () => calls.push("categoria"));
    commit.mockReset().mockImplementation(async () => calls.push("produtos"));
  });

  it("grava o doc da categoria antes dos produtos (revisão do #466)", async () => {
    render(<RibbonCategoryMigration products={[fita]} />);
    fireEvent.click(screen.getByRole("button", { name: /Padronizar categoria \(1\)/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Aplicar em 1 fitas/ }));
    await waitFor(() => expect(calls).toEqual(["categoria", "produtos"]));
  });

  it("se o doc da categoria falhar, nenhum produto muda (dá para repetir)", async () => {
    updateDoc.mockRejectedValueOnce(new Error("rede"));
    render(<RibbonCategoryMigration products={[fita]} />);
    fireEvent.click(screen.getByRole("button", { name: /Padronizar categoria/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Aplicar em 1 fitas/ }));
    await waitFor(() => expect(updateDoc).toHaveBeenCalled());
    expect(commit).not.toHaveBeenCalled();
  });

  it("mostra o progresso e desabilita o botão enquanto grava (#857)", async () => {
    updateDoc.mockImplementationOnce(() => new Promise(() => {}));
    render(<RibbonCategoryMigration products={[fita]} />);
    fireEvent.click(screen.getByRole("button", { name: "Padronizar categoria (1)" }));
    fireEvent.click(await screen.findByRole("button", { name: "Aplicar em 1 fitas" }));

    await waitFor(() => expect(updateDoc).toHaveBeenCalled());
    const button = screen.getByRole("button", { name: "Aplicando em 1 fitas…" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "Aplicar em 1 fitas" })).toBeNull();
  });

  it("sem nada para mudar, o botão não aparece", () => {
    render(<RibbonCategoryMigration products={[]} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
