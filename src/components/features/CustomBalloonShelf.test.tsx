// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { CustomBalloonShelf } from "./CustomBalloonShelf";

const { state } = vi.hoisted(() => ({
  state: { allProducts: [] as unknown[], isLoading: false, fetchProducts: vi.fn() },
}));
vi.mock("@/store/productStore", () => ({
  useProductStore: (sel: (s: typeof state) => unknown) => sel(state),
}));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  getDocs: async () => ({ docs: [] }),
}));
vi.mock("@/components/features/ProductCard", () => ({
  ProductCard: ({ product }: { product: { name: string } }) => <div>{product.name}</div>,
}));

describe("Balões personalizados na página de balões", () => {
  beforeEach(() => {
    state.allProducts = [];
  });

  it("mostra só os produtos da subcategoria (nome com ou sem acento)", () => {
    state.allProducts = [
      { id: "1", name: "Balão Tema Bolinha", subcategory: "Balões personalizados" },
      { id: "2", name: "Balão Gigante Branco", subcategory: "baloes personalizados" },
      { id: "3", name: "Fita Master", subcategory: "Fita para laço" },
    ];
    render(<CustomBalloonShelf />);
    expect(screen.getByRole("heading", { name: "Balões personalizados" })).toBeTruthy();
    expect(screen.getByText("Balão Tema Bolinha")).toBeTruthy();
    expect(screen.getByText("Balão Gigante Branco")).toBeTruthy();
    expect(screen.queryByText("Fita Master")).toBeNull();
  });

  it("anuncia o carregamento só para leitores de tela até a leitura terminar", async () => {
    render(<CustomBalloonShelf />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Carregando balões personalizados…");
    expect(status.classList.contains("sr-only")).toBe(true);
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("sem nenhum, a seção não aparece", () => {
    state.allProducts = [{ id: "3", subcategory: "Fita para laço" }];
    const { container } = render(<CustomBalloonShelf />);
    expect(container.innerHTML).toBe("");
  });
});
