// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const search = vi.hoisted(() => ({ params: new URLSearchParams() }));

vi.mock("next/navigation", () => ({
  useParams: () => ({ slug: "festas" }),
  useSearchParams: () => search.params,
}));
vi.mock("@/store/categoryStore", () => {
  const state = {
    categories: [{
      id: "festas",
      name: "Festas",
      active: true,
      subcategories: [
        { id: "baloes", name: "Balões", order: 1 },
        { id: "velas", name: "Velas", order: 2 },
      ],
    }],
    isLoading: false,
    subscribe: vi.fn(),
  };
  return { useCategoryStore: (select: (s: typeof state) => unknown) => select(state) };
});
vi.mock("@/hooks/useCatalogQueries", () => ({
  useCategoryProducts: () => ({ products: [], loading: false }),
}));
vi.mock("@/components/layout/StoreHeader", () => ({ StoreHeader: () => null }));
vi.mock("@/components/features/ProductCard", () => ({ ProductCard: () => null }));
vi.mock("@/components/ui/BackButton", () => ({ BackButton: () => null }));
vi.mock("@/components/ui/ShowMoreButton", () => ({ ShowMoreButton: () => null }));
vi.mock("@/components/features/AskWhatsAppButton", () => ({ AskWhatsAppButton: () => null }));

import CategoriaPage from "./page";

describe("Filtros de subcategoria", () => {
  it.each([
    { query: "?sub=velas", ativo: "Velas" },
    { query: "", ativo: "Todas" },
  ])("marca apenas $ativo com aria-current para /categoria/festas$query", ({ query, ativo }) => {
    search.params = new URLSearchParams(query);
    render(<CategoriaPage />);

    for (const name of ["Todas", "Balões", "Velas"]) {
      const chip = screen.getByRole("link", { name });
      expect(chip.getAttribute("aria-current")).toBe(name === ativo ? "page" : null);
    }
  });
});
