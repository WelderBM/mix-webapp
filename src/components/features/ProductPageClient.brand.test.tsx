// @vitest-environment happy-dom
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import ProductPageClient from "./ProductPageClient";
import { Product, ProductVariant } from "@/types";

// PR #605 — PDP sem roxo/rosa residual. Duas camadas:
// 1. guard de fonte: nenhuma classe Tailwind roxa/rosa em qualquer prefixo
//    (pega também ramos condicionais que o render não exercita);
// 2. render: os pontos que eram roxos (chip selecionado, preço) usam os
//    tokens brand, conferidos token a token.
// Mocks iguais aos de ProductPageClient.test.tsx (stores, firestore, galeria).

vi.mock("@/store/cartStore", () => ({
  useCartStore: () => ({ addItem: vi.fn(), openCart: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("lucide-react", () => ({
  ShoppingCart: () => <span data-testid="icon-cart" />,
  Check: () => <span data-testid="icon-check" />,
  ShieldCheck: () => <span data-testid="icon-shield" />,
  MessageCircle: () => <span data-testid="icon-whatsapp" />,
}));
vi.mock("@/components/features/ProductImageGallery", () => ({
  ProductImageGallery: () => <div data-testid="gallery" />,
}));
vi.mock("@/components/ui/BackButton", () => ({
  BackButton: () => <button>Voltar</button>,
}));
vi.mock("@/components/features/ProductCard", () => ({
  ProductCard: ({ product }: { product: Product }) => (
    <div data-testid="product-card">{product.name}</div>
  ),
}));
vi.mock("@/store/productStore", () => ({
  useProductStore: (selector: (state: any) => any) =>
    selector({ allProducts: [], isLoading: false, fetchProducts: vi.fn() }),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})),
  documentId: vi.fn(() => "__id__"),
  limit: vi.fn(() => ({ kind: "limit" })),
  where: vi.fn((field: string) => ({ kind: "where", field })),
  query: vi.fn(() => ({})),
  getDocs: vi.fn(async () => ({ docs: [] })),
}));
vi.mock("@/hooks/useRecentlyViewed", () => ({
  useRecentlyViewed: () => ({ recentIds: [], recordVisit: vi.fn() }),
}));

// Classe Tailwind roxa/rosa com qualquer prefixo de propriedade (bg-, text-,
// border-, from-, via-, to-, fill-, stroke-, ring-, outline-, shadow-,
// decoration-, accent-, caret-…) e variantes (hover:, md:, group-hover:…).
const PURPLE_PINK_CLASS =
  /(?:^|[\s"'`:])(?:[a-z]+-)*(?:purple|pink|fuchsia|violet)-(?:50|[1-9]00|950)(?:\/\d{1,3})?\b/;
// Mesmo sem escala numérica (ex.: `text-purple`, `from-pink`, arbitrário).
const PURPLE_PINK_TOKEN =
  /\b(?:bg|text|border|from|via|to|fill|stroke|ring|outline|shadow|decoration|accent|caret|divide|placeholder)-(?:purple|pink|fuchsia|violet)\b/;

const makeProduct = (overrides: Partial<Product> = {}): Product => ({
  id: "prod-1",
  name: "Cesta de Natal",
  description: "Uma cesta bonita para presentear",
  price: 150,
  type: "BASE_CONTAINER",
  category: "Cestas",
  unit: "un",
  inStock: true,
  disabled: false,
  ...overrides,
});

const legacyVariants: ProductVariant[] = [
  { id: "v-p", type: "Tamanho", name: "P", price: 90, inStock: true },
  { id: "v-g", type: "Tamanho", name: "G", price: 110, inStock: true },
];

describe("ProductPageClient — fonte sem roxo/rosa", () => {
  const source = readFileSync(
    path.resolve(process.cwd(), "src/components/features/ProductPageClient.tsx"),
    "utf8"
  );

  it("não contém classes Tailwind roxas/rosas em nenhum prefixo", () => {
    expect(source).not.toMatch(PURPLE_PINK_CLASS);
    expect(source).not.toMatch(PURPLE_PINK_TOKEN);
  });

  it("usa os tokens da marca no lugar", () => {
    for (const token of ["border-brand", "bg-brand-soft", "text-brand-accent", "text-brand-secondary"]) {
      expect(source).toContain(token);
    }
  });
});

describe("ProductPageClient — tokens brand no render", () => {
  it("chip de variação selecionado usa border-brand, bg-brand-soft e text-brand-accent", () => {
    render(<ProductPageClient product={makeProduct({ variants: legacyVariants, price: undefined })} />);
    const selected = screen.getByRole("button", { name: "P" });
    expect(selected).toHaveClass("border-brand");
    expect(selected).toHaveClass("bg-brand-soft");
    expect(selected).toHaveClass("text-brand-accent");

    const other = screen.getByRole("button", { name: "G" });
    expect(other).not.toHaveClass("border-brand");
    expect(other).not.toHaveClass("bg-brand-soft");
  });

  it("preço usa text-brand-secondary", () => {
    render(<ProductPageClient product={makeProduct()} />);
    expect(screen.getByText(/R\$ 150\.00/)).toHaveClass("text-brand-secondary");
  });

  it("HTML renderizado não tem roxo/rosa (inclui filhos não mockados: detalhes, aviso de estoque, botões)", () => {
    const { container } = render(
      <ProductPageClient product={makeProduct({ variants: legacyVariants, price: undefined })} />
    );
    expect(container.innerHTML).not.toMatch(PURPLE_PINK_CLASS);
    expect(container.innerHTML).not.toMatch(PURPLE_PINK_TOKEN);
  });
});
