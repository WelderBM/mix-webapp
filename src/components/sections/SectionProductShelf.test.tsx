// @vitest-environment happy-dom
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("@/components/features/ProductCard", () => ({
  ProductCard: ({ product }: { product: { name: string } }) => <div data-testid="card">{product.name}</div>,
}));
vi.mock("@/store/categoryStore", () => ({
  useCategoryStore: (sel: (s: unknown) => unknown) => sel({ categories: [], subscribe: () => {} }),
}));
vi.mock("@/store/cartStore", () => ({ useCartStore: () => ({ openCart: vi.fn(), addItem: vi.fn() }) }));

import { SectionProductShelf } from "./SectionProductShelf";

afterEach(cleanup);

const prods = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, type: "SIMPLE" })) as never[];

describe("SectionProductShelf (#451)", () => {
  it("no máximo 12 cards e 'Ver todos' apontando para a categoria", () => {
    render(
      <SectionProductShelf
        preResolved
        allProducts={prods}
        section={{ id: "s", title: "Fitas", type: "product_shelf", width: "full", isActive: true, source: { mode: "category", categoryId: "fitas" } } as never}
      />
    );
    expect(screen.getAllByTestId("card")).toHaveLength(12);
    const link = screen.getByRole("link", { name: /Ver todos/ });
    expect(link.getAttribute("href")).toBe("/categoria/fitas");
    expect(link.textContent).toContain("+8 produtos");
  });

  it("vitrine manual não ganha 'Ver todos' nem corta os produtos (revisão do #470)", () => {
    render(
      <SectionProductShelf
        preResolved
        allProducts={prods.slice(0, 15)}
        section={{ id: "s", title: "X", type: "product_shelf", width: "full", isActive: true, source: { mode: "manual", productIds: [] } } as never}
      />
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getAllByTestId("card")).toHaveLength(15);
  });
});

describe("Acessibilidade da prateleira (#946)", () => {
  const shelf = (title?: string) => (
    <SectionProductShelf
      preResolved
      allProducts={prods}
      section={{ id: "s", title, type: "product_shelf", width: "full", isActive: true, source: { mode: "category", categoryId: "fitas" } } as never}
    />
  );

  it("associa cada região ao título da própria prateleira", () => {
    render(<>{shelf("Fitas")}{shelf("Laços")}</>);
    for (const name of ["Fitas", "Laços"]) {
      const heading = screen.getByRole("heading", { level: 2, name });
      const region = screen.getByRole("region", { name });
      expect(region.getAttribute("aria-labelledby")).toBe(heading.id);
    }
  });

  it("inclui o título no nome acessível de 'Ver todos'", () => {
    render(shelf("Fitas"));
    expect(screen.getByRole("link", { name: "Ver todos os produtos de Fitas" })).toBeTruthy();
  });

  it("sem título, omite o cabeçalho e a região e mantém o texto do link como nome", () => {
    render(shelf());
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.getByRole("link", { name: /Ver todos/ }).hasAttribute("aria-label")).toBe(false);
  });
});
