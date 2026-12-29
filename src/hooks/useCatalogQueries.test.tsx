// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { getDocs } from "firebase/firestore";
import type { KitRecipe, Product } from "@/types";

// Store: catálogo trocável por teste; fetchProducts espionado.
const store = { allProducts: [] as Product[], fetchProducts: vi.fn() };
vi.mock("@/store/productStore", () => {
  const useProductStore = (selector: (s: typeof store) => unknown) => selector(store);
  useProductStore.getState = () => store;
  return { useProductStore };
});

// Firestore: a consulta por `in` devolve `recent` (ou falha); as outras, `slice`.
const docs: { slice: Product[]; recent: Product[]; recentFails: boolean; recipes: KitRecipe[]; recipesFail: boolean } = {
  slice: [],
  recent: [],
  recentFails: false,
  recipes: [],
  recipesFail: false,
};
const { whereMock } = vi.hoisted(() => ({
  whereMock: vi.fn((field: string, _op: string, value: unknown) => ({ field, value })),
}));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn((_db, name) => name),
  documentId: vi.fn(() => "__id__"),
  limit: vi.fn(() => ({})),
  where: whereMock,
  query: vi.fn((collection: string, ...cs: { field?: string }[]) => ({
    collection,
    byId: cs.some((c) => c.field === "__id__"),
  })),
  getDocs: vi.fn(async (q: { byId: boolean; collection: string }) => {
    if (q.collection === "kit_recipes" && docs.recipesFail) throw new Error("receita falhou");
    if (q.byId && q.collection === "products" && docs.recentFails) throw new Error("in falhou");
    const rows = q.collection === "kit_recipes" ? docs.recipes : q.byId ? docs.recent : docs.slice;
    return {
      docs: rows.map((p) => ({ id: p.id, data: () => p })),
    };
  }),
}));

import { useCategoryProducts, useProductNeighbors, useRibbonProducts, useSubcategoryProducts } from "./useCatalogQueries";

const p = (over: Partial<Product>): Product =>
  ({ id: "x", name: "P", price: 1, type: "STANDARD_ITEM", unit: "un", inStock: true, ...over }) as Product;

beforeEach(() => {
  store.allProducts = [];
  store.fetchProducts.mockClear();
  whereMock.mockClear();
  docs.slice = [];
  docs.recent = [];
  docs.recentFails = false;
  docs.recipes = [];
  docs.recipesFail = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("useCategoryProducts (#399)", () => {
  it("store vazia: lê só a categoria e tira desativados", async () => {
    docs.slice = [p({ id: "a", category: "Cestas" }), p({ id: "b", category: "Cestas", disabled: true })];
    const { result } = renderHook(() => useCategoryProducts("Cestas"));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.products.map((x) => x.id)).toEqual(["a"]);
    expect(whereMock).toHaveBeenCalledWith("category", "==", "Cestas");
    expect(store.fetchProducts).not.toHaveBeenCalled();
  });

  it("catálogo já na store: usa a store sem ler", () => {
    store.allProducts = [p({ id: "a", category: "Cestas" })];
    const { result } = renderHook(() => useCategoryProducts("Cestas"));
    expect(result.current).toEqual({ products: store.allProducts, loading: false });
    expect(whereMock).not.toHaveBeenCalled();
  });

  it("kit no recorte usa a receita por id sem carregar o catálogo inteiro", async () => {
    docs.slice = [p({ id: "k", category: "Kits", type: "ASSEMBLED_KIT", recipeId: "r" })];
    docs.recipes = [{ id: "r", components: [{ type: "RIBBON_SERVICE" }] } as KitRecipe];
    const { result } = renderHook(() => useCategoryProducts("Kits"));
    await waitFor(() => expect(result.current.products.map((product) => product.id)).toEqual(["k"]));
    expect(whereMock).toHaveBeenCalledWith("__id__", "in", ["r"]);
    expect(store.fetchProducts).not.toHaveBeenCalled();
  });

  it("receita que falha não apaga os outros produtos do recorte", async () => {
    docs.slice = [p({ id: "k", type: "ASSEMBLED_KIT", recipeId: "r" }), p({ id: "a" })];
    docs.recipesFail = true;
    const { result } = renderHook(() => useCategoryProducts("Kits"));
    await waitFor(() => expect(result.current.products.map((product) => product.id)).toEqual(["a"]));
  });
});

describe("useProductNeighbors (#399)", () => {
  it("subcategoria vazia também entra na consulta, igual ao filtro em memória", async () => {
    const current = p({ id: "c", category: "Fitas", subcategory: "" });
    renderHook(() => useProductNeighbors(current, [], 8));
    await waitFor(() => expect(whereMock).toHaveBeenCalledWith("subcategory", "==", ""));
  });

  it("falha nos vistos não apaga os relacionados; id inválido não vai para a consulta", async () => {
    const current = p({ id: "c", category: "Fitas" });
    docs.slice = [current, p({ id: "irma", category: "Fitas" })];
    docs.recentFails = true;
    const { result } = renderHook(() => useProductNeighbors(current, ["", "a/b", "v1"], 8));
    await waitFor(() =>
      expect(result.current.relatedProducts.map((x) => x.id)).toEqual(["irma"])
    );
    expect(result.current.recentlyViewedProducts).toEqual([]);
    expect(whereMock).toHaveBeenCalledWith("__id__", "in", ["v1"]);
  });
});

describe("useRibbonProducts (#399, fatia 3)", () => {
  it("store vazia: lê só type == RIBBON e tira desativadas", async () => {
    docs.slice = [p({ id: "f1", type: "RIBBON" }), p({ id: "f2", type: "RIBBON", disabled: true })];
    const { result } = renderHook(() => useRibbonProducts());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.products.map((x) => x.id)).toEqual(["f1"]);
    expect(whereMock).toHaveBeenCalledWith("type", "==", "RIBBON");
    expect(store.fetchProducts).not.toHaveBeenCalled();
  });

  it("catálogo já carregado: filtra a store e não lê nada", () => {
    store.allProducts = [p({ id: "f1", type: "RIBBON" }), p({ id: "s1" })];
    const { result } = renderHook(() => useRibbonProducts());
    expect(result.current.loading).toBe(false);
    expect(result.current.products.map((x) => x.id)).toEqual(["f1"]);
    expect(whereMock).not.toHaveBeenCalled();
  });
});

describe("useSubcategoryProducts (#399, /baloes)", () => {
  const isCustom = (x: Product) => x.subcategory === "Balões personalizados";

  it("store vazia: lê só a subcategoria e tira desativados", async () => {
    docs.slice = [
      p({ id: "b1", subcategory: "Balões personalizados" }),
      p({ id: "b2", subcategory: "Balões personalizados", disabled: true }),
    ];
    const { result } = renderHook(() => useSubcategoryProducts("Balões personalizados", isCustom));
    expect(result.current).toEqual({ products: [], loading: true });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.products.map((x) => x.id)).toEqual(["b1"]);
    expect(whereMock).toHaveBeenCalledWith("subcategory", "==", "Balões personalizados");
  });

  it("encerra o carregamento com lista vazia se a leitura falhar", async () => {
    vi.mocked(getDocs).mockRejectedValueOnce(new Error("leitura falhou"));
    const { result } = renderHook(() => useSubcategoryProducts("Balões personalizados", isCustom));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current).toEqual({ products: [], loading: false }));
  });

  it("catálogo carregado: filtra a store e não lê nada", () => {
    store.allProducts = [p({ id: "b1", subcategory: "Balões personalizados" }), p({ id: "x" })];
    const { result } = renderHook(() => useSubcategoryProducts("Balões personalizados", isCustom));
    expect(result.current.loading).toBe(false);
    expect(result.current.products.map((x) => x.id)).toEqual(["b1"]);
    expect(whereMock).not.toHaveBeenCalled();
  });
});
