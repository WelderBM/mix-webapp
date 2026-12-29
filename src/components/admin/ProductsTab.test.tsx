// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Product } from "@/types";
import { ProductsTab } from "./ProductsTab";

const params = new URLSearchParams();
const patchParams = vi.fn();

vi.mock("next/navigation", () => ({ useSearchParams: () => params }));
vi.mock("@/hooks/useSearchParamsPatch", () => ({
  useSearchParamsPatch: () => patchParams,
}));
vi.mock("./CategoryManager", () => ({ CategoryManager: () => null }));
vi.mock("./TagManager", () => ({ TagManager: () => null }));
vi.mock("./ProductInfoModal", () => ({
  ProductInfoModal: ({ open, product }: { open: boolean; product: Product | null }) =>
    open && product ? <div role="dialog">{product.name}</div> : null,
}));

it("identifica a busca e o filtro e abre o produto pelo botão de ações", () => {
  const product: Product = {
    id: "1",
    name: "Balão Azul",
    type: "STANDARD_ITEM",
    category: "Balões",
    unit: "un",
    inStock: true,
    disabled: false,
  };

  render(
    <ProductsTab
      allProducts={[product]}
      categories={[]}
      tags={[]}
      onEditProduct={vi.fn()}
      customKitEnabled={false}
    />
  );

  expect(screen.getByLabelText("Buscar produto por nome")).toBeTruthy();
  expect(screen.getByLabelText("Filtrar por tipo de produto")).toBeTruthy();
  const button = screen.getByRole("button", { name: "Ver Balão Azul" });
  button.focus();
  expect(document.activeElement).toBe(button);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(button);
  expect(screen.getByRole("dialog").textContent).toBe(product.name);
});
