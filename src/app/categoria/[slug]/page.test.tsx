// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import CategoriaPage from "./page";

let params = new URLSearchParams();
let productsLoading = false;
const category = {
  id: "festas",
  name: "Festas",
  active: true,
  subcategories: [
    { id: "baloes", name: "Balões", order: 1 },
    { id: "velas", name: "Velas", order: 2 },
  ],
};
const store = {
  categories: [] as (typeof category)[],
  isLoading: true,
  subscribe: vi.fn(),
};

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "festas" }),
  useSearchParams: () => params,
}));
vi.mock("@/store/categoryStore", () => ({
  useCategoryStore: (select: (state: typeof store) => unknown) => select(store),
}));
vi.mock("@/hooks/useCatalogQueries", () => ({
  useCategoryProducts: (name: string | null) => ({ products: [], loading: name != null && productsLoading }),
}));
vi.mock("@/components/layout/StoreHeader", () => ({ StoreHeader: () => null }));
vi.mock("@/components/features/ProductCard", () => ({ ProductCard: () => null }));
vi.mock("@/components/ui/BackButton", () => ({ BackButton: () => null }));
vi.mock("@/components/ui/ShowMoreButton", () => ({ ShowMoreButton: () => null }));
vi.mock("@/components/features/AskWhatsAppButton", () => ({ AskWhatsAppButton: () => null }));

afterEach(() => {
  cleanup();
  params = new URLSearchParams();
  productsLoading = false;
});

function expectLoading() {
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("Carregando produtos…");
  expect(status.querySelector(".animate-spin")?.getAttribute("aria-hidden")).toBe("true");
}

it("anuncia o carregamento enquanto busca as categorias", () => {
  store.categories = [];
  store.isLoading = true;
  render(<CategoriaPage />);
  expectLoading();
});

it("anuncia o carregamento na grade com a categoria já resolvida", () => {
  productsLoading = true;
  store.categories = [category];
  store.isLoading = false;
  render(<CategoriaPage />);
  expect(screen.getByRole("heading", { name: "Festas" })).toBeTruthy();
  expectLoading();
});

describe("Filtros de subcategoria", () => {
  it.each([
    { query: "?sub=velas", ativo: "Velas" },
    { query: "", ativo: "Todas" },
  ])("marca apenas $ativo com aria-current para /categoria/festas$query", ({ query, ativo }) => {
    store.categories = [category];
    store.isLoading = false;
    params = new URLSearchParams(query);
    render(<CategoriaPage />);

    for (const name of ["Todas", "Balões", "Velas"]) {
      const chip = screen.getByRole("link", { name });
      expect(chip.getAttribute("aria-current")).toBe(name === ativo ? "page" : null);
    }
  });
});
