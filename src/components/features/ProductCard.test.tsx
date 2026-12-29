// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProductCard } from "./ProductCard";
import { Product } from "@/types";

// Mock stores
const { addItemMock, openCartMock } = vi.hoisted(() => ({
  addItemMock: vi.fn(),
  openCartMock: vi.fn(),
}));
vi.mock("@/store/cartStore", () => ({
  useCartStore: () => ({
    addItem: addItemMock,
    openCart: openCartMock,
  }),
}));

vi.mock("@/store/kitBuilderStore", () => ({
  useKitBuilderStore: () => ({
    openKitBuilder: vi.fn(),
  }),
}));

// Mock SafeImage
vi.mock("@/components/ui/SafeImage", () => ({
  SafeImage: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

// Mock next/link
vi.mock("next/link", () => ({
  default: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));

// Mock utilities
vi.mock("@/lib/utils", () => ({
  cn: (...classes: any[]) => classes.filter(Boolean).join(" "),
  formatCurrency: (value: number) => `R$ ${value.toLocaleString("pt-BR")}`,
}));

// Mock lucide-react
vi.mock("lucide-react", () => ({
  ShoppingCart: () => <span>ShoppingCart</span>,
}));

// Mock sonner
vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
  },
}));

// Product fixture
const makeProduct = (overrides: Partial<Product> = {}): Product => ({
  id: "prod-1",
  name: "Cesta de Natal",
  description: "Uma cesta bonita",
  price: 150.0,
  type: "BASE_CONTAINER",
  category: "Cestas",
  unit: "un",
  inStock: true,
  disabled: false,
  ...overrides,
});

describe("ProductCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders product name", () => {
    const product = makeProduct();
    render(<ProductCard product={product} />);
    expect(screen.getByText("Cesta de Natal")).toBeInTheDocument();
  });

  it("renders formatted price with R$ and correct format", () => {
    const product = makeProduct({ price: 150.0 });
    render(<ProductCard product={product} />);
    expect(screen.getByText(/R\$ 150/)).toBeInTheDocument();
  });

  it("shows 'Adicionar' button when inStock is true", () => {
    const product = makeProduct({ inStock: true });
    render(<ProductCard product={product} />);
    expect(screen.getByText("Adicionar")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: `Adicionar ${product.name} ao pedido` })
    ).toBeInTheDocument();
  });

  it("shows 'Ver Opções' button when product has multiple images", () => {
    const product = makeProduct({
      inStock: true,
      images: [
        { id: "img-1", url: "url-1", isCover: true },
        { id: "img-2", url: "url-2", isCover: false },
      ],
    });
    render(<ProductCard product={product} />);
    expect(screen.getByText("Ver Opções")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: `Ver opções de ${product.name}` })
    ).toBeInTheDocument();
  });

  it("renders a link that goes to /produto/{id}", () => {
    const product = makeProduct({ id: "prod-123" });
    render(<ProductCard product={product} />);
    const links = screen.getAllByRole("link");
    expect(links.some((link) => link.getAttribute("href") === "/produto/prod-123")).toBe(true);
  });

  it("renders 'Montar Kit' button for ASSEMBLED_KIT type", () => {
    const product = makeProduct({ type: "ASSEMBLED_KIT" });
    render(<ProductCard product={product} />);
    expect(screen.getByText("Montar Kit")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: `Montar kit ${product.name}` })
    ).toBeInTheDocument();
  });

  it("renders product description", () => {
    const product = makeProduct({ description: "Uma cesta bonita" });
    render(<ProductCard product={product} />);
    expect(screen.getByText("Uma cesta bonita")).toBeInTheDocument();
  });

  describe("RIBBON — disableRibbonRedirect (issue #140)", () => {
    const makeRibbon = (overrides: Partial<Product> = {}): Product =>
      makeProduct({
        id: "ribbon-1",
        type: "RIBBON",
        rollPrice: 30,
        ribbonInventory: { status: "FECHADO" } as any,
        ...overrides,
      });

    it("links to /fitas by default (vitrine behavior)", () => {
      const product = makeRibbon();
      render(<ProductCard product={product} />);
      const links = screen.getAllByRole("link");
      expect(
        links.some((link) => link.getAttribute("href")?.startsWith("/fitas?fita=ribbon-1"))
      ).toBe(true);
    });

    it("renders no links and an action button when disableRibbonRedirect is true", () => {
      const product = makeRibbon();
      const onSelect = vi.fn();
      render(
        <ProductCard product={product} onSelect={onSelect} disableRibbonRedirect />
      );
      expect(screen.queryAllByRole("link")).toHaveLength(0);
      expect(screen.getByText("Adicionar")).toBeInTheDocument();
    });

    it("clicking the action button calls onSelect instead of navigating", () => {
      const product = makeRibbon();
      const onSelect = vi.fn();
      render(
        <ProductCard product={product} onSelect={onSelect} disableRibbonRedirect />
      );
      screen.getByText("Adicionar").click();
      expect(onSelect).toHaveBeenCalledWith(product);
    });

    it("item 5: rolo esgotado trava o botão e não chama onSelect", () => {
      const product = makeRibbon({ inStock: false });
      const onSelect = vi.fn();
      render(<ProductCard product={product} onSelect={onSelect} disableRibbonRedirect />);
      const button = screen.getByText("Esgotado").closest("button")!;
      expect(button.disabled).toBe(true);
      button.click();
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("M5: rolo com variação, sem redirect → 'Ver Opções' para /produto/[id], sem onSelect nem addItem", () => {
      const product = makeRibbon({
        variants: [{ id: "v1", type: "Cor", name: "Azul", inStock: true }],
      });
      const onSelect = vi.fn();
      render(<ProductCard product={product} onSelect={onSelect} disableRibbonRedirect />);
      expect(screen.queryByText("Adicionar")).toBeNull();
      const link = screen.getByRole("link", { name: `Ver opções de ${product.name}` });
      expect(link.getAttribute("href")).toBe("/produto/ribbon-1");
      expect(onSelect).not.toHaveBeenCalled();
      expect(addItemMock).not.toHaveBeenCalled();
    });
  });

  describe("item 5 — indisponível não segue comprável pelo card", () => {
    it("produto esgotado: botão 'Esgotado' travado, sem addItem", () => {
      render(<ProductCard product={makeProduct({ inStock: false })} />);
      const button = screen.getByText("Esgotado").closest("button")!;
      expect(button.disabled).toBe(true);
      button.click();
      expect(addItemMock).not.toHaveBeenCalled();
      expect(screen.queryByText("Adicionar")).toBeNull();
    });

    it("regressão: inStock ausente continua com 'Adicionar' e adiciona", () => {
      const product = makeProduct();
      delete (product as Partial<Product>).inStock;
      render(<ProductCard product={product} />);
      screen.getByText("Adicionar").click();
      expect(addItemMock).toHaveBeenCalledTimes(1);
      expect(openCartMock).toHaveBeenCalledTimes(1);
    });

    it("B2: imagem única com todas as variações esgotadas → travado, não adiciona direto", () => {
      const product = makeProduct({
        images: [{ id: "img-1", url: "url-1", isCover: true }],
        variants: [
          { id: "v1", type: "Cor", name: "Azul", inStock: false },
          { id: "v2", type: "Cor", name: "Rosa", inStock: false },
        ],
      });
      render(<ProductCard product={product} />);
      const button = screen.getByText("Esgotado").closest("button")!;
      expect(button.disabled).toBe(true);
      button.click();
      expect(addItemMock).not.toHaveBeenCalled();
    });

    it("B2: imagem única com alguma variação à venda → 'Ver Opções' para a página do produto", () => {
      const product = makeProduct({
        id: "prod-var",
        variants: [
          { id: "v1", type: "Cor", name: "Azul", inStock: false },
          { id: "v2", type: "Cor", name: "Verde", inStock: true },
        ],
      });
      render(<ProductCard product={product} />);
      expect(screen.queryByText("Adicionar")).toBeNull();
      expect(screen.getByText("Ver Opções").closest("a")!.getAttribute("href")).toBe(
        "/produto/prod-var"
      );
      expect(addItemMock).not.toHaveBeenCalled();
    });

    it("várias imagens + esgotado: comunica 'Esgotado' em vez de 'Ver Opções'", () => {
      const product = makeProduct({
        inStock: false,
        images: [
          { id: "img-1", url: "url-1", isCover: true },
          { id: "img-2", url: "url-2", isCover: false },
        ],
      });
      render(<ProductCard product={product} />);
      expect(screen.getByText("Esgotado")).toBeInTheDocument();
      expect(screen.queryByText("Ver Opções")).toBeNull();
    });

    it("selo 'Oferta' não aparece em esgotado (e aparece no comprável)", () => {
      const { unmount } = render(
        <ProductCard product={makeProduct({ price: 100, originalPrice: 150 })} />
      );
      expect(screen.getByText("Oferta")).toBeInTheDocument();
      unmount();
      render(
        <ProductCard product={makeProduct({ price: 100, originalPrice: 150, inStock: false })} />
      );
      expect(screen.queryByText("Oferta")).toBeNull();
    });
  });
});
