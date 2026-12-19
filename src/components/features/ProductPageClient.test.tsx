// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ProductPageClient from "./ProductPageClient";
import { Product, ProductVariant } from "@/types";

// Mock stores
// addItem devolve se o item entrou (o store recusa indisponível).
const addItem = vi.fn((_item: unknown) => true);
const openCart = vi.fn();
vi.mock("@/store/cartStore", () => ({
  useCartStore: () => ({
    addItem,
    openCart,
  }),
}));

// Mock sonner
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
  },
}));

// Mock lucide-react (avoid pulling real icon SVGs into the DOM assertions)
vi.mock("lucide-react", () => ({
  ShoppingCart: () => <span data-testid="icon-cart" />,
  Check: () => <span data-testid="icon-check" />,
  ShieldCheck: () => <span data-testid="icon-shield" />,
  MessageCircle: () => <span data-testid="icon-whatsapp" />,
}));

// Mock ProductImageGallery — its own behavior is out of scope here, we only
// need it to expose enough to trigger onSelectImage from a test.
vi.mock("@/components/features/ProductImageGallery", () => ({
  ProductImageGallery: ({
    images,
    onSelectImage,
  }: {
    images: { url: string; label?: string }[];
    onSelectImage: (url: string) => void;
  }) => (
    <div data-testid="gallery">
      {images.map((img) => (
        <button key={img.url} onClick={() => onSelectImage(img.url)}>
          img:{img.label || img.url}
        </button>
      ))}
    </div>
  ),
}));

// Mock BackButton (irrelevant to interactive behavior under test)
vi.mock("@/components/ui/BackButton", () => ({
  BackButton: () => <button>Voltar</button>,
}));

// Mock ProductCard — usado pelas duas vitrines novas (issue #168). Seu
// próprio comportamento já é coberto por ProductCard.test.tsx; aqui só
// precisa expor o nome do produto renderizado.
vi.mock("@/components/features/ProductCard", () => ({
  ProductCard: ({ product }: { product: Product }) => (
    <div data-testid="product-card">{product.name}</div>
  ),
}));

// productStore (issue #168) — catálogo completo pras vitrines de
// relacionados/vistos recentemente. Estado controlado por
// `setProductStoreState` em cada teste; default vazio não quebra nenhum
// teste pré-existente (as duas seções novas simplesmente não renderizam).
let productStoreState: { allProducts: Product[]; isLoading: boolean } = {
  allProducts: [],
  isLoading: false,
};
const fetchProductsMock = vi.fn();
function setProductStoreState(state: Partial<typeof productStoreState>) {
  productStoreState = { allProducts: [], isLoading: false, ...state };
}
vi.mock("@/store/productStore", () => ({
  useProductStore: (selector: (state: any) => any) =>
    selector({ ...productStoreState, fetchProducts: fetchProductsMock }),
}));

// Leituras recortadas (useProductNeighbors, #399): a consulta por `in`
// devolve `recent`; a por categoria, `related`.
const firestoreDocs: { related: Product[]; recent: Product[] } = { related: [], recent: [] };
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({})),
  documentId: vi.fn(() => "__id__"),
  limit: vi.fn(() => ({ kind: "limit" })),
  where: vi.fn((field: string) => ({ kind: "where", field })),
  query: vi.fn((_c: unknown, ...cs: { kind: string; field?: string }[]) => ({
    byId: cs.some((c) => c.field === "__id__"),
  })),
  getDocs: vi.fn(async (q: { byId: boolean }) => ({
    docs: (q.byId ? firestoreDocs.recent : firestoreDocs.related).map((p) => ({
      id: p.id,
      data: () => p,
    })),
  })),
}));

// useRecentlyViewed (issue #168) — controlado por `setRecentlyViewedState`.
let recentlyViewedState: { recentIds: string[] } = { recentIds: [] };
const recordVisitMock = vi.fn();
function setRecentlyViewedState(recentIds: string[]) {
  recentlyViewedState = { recentIds };
}
vi.mock("@/hooks/useRecentlyViewed", () => ({
  useRecentlyViewed: () => ({
    recentIds: recentlyViewedState.recentIds,
    recordVisit: recordVisitMock,
  }),
}));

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

describe("ProductPageClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setProductStoreState({});
    setRecentlyViewedState([]);
    firestoreDocs.related = [];
    firestoreDocs.recent = [];
  });

  it("renders product name, price and description from the resolved prop", () => {
    const product = makeProduct();
    render(<ProductPageClient product={product} />);

    expect(screen.getByText("Cesta de Natal")).toBeInTheDocument();
    expect(screen.getByText(/R\$ 150\.00/)).toBeInTheDocument();
    expect(
      screen.getByText("Uma cesta bonita para presentear")
    ).toBeInTheDocument();
  });

  it("shows 'Preço Indisponível' when the product has no effective price", () => {
    const product = makeProduct({ price: undefined });
    render(<ProductPageClient product={product} />);

    expect(screen.getByText("Preço indisponível")).toBeInTheDocument();
    expect(screen.getByText("Preço Indisponível")).toBeInTheDocument();
  });

  describe("item 5 — produto esgotado", () => {
    it("produto simples esgotado: 'Esgotado no Momento', não adiciona e explica", () => {
      render(<ProductPageClient product={makeProduct({ inStock: false })} />);
      fireEvent.click(screen.getByText("Esgotado no Momento"));
      expect(addItem).not.toHaveBeenCalled();
      expect(openCart).not.toHaveBeenCalled();
      expect(screen.getByText("Este produto está esgotado no momento.")).toBeInTheDocument();
    });

    it("produto pai esgotado bloqueia variação em estoque", () => {
      const product = makeProduct({
        inStock: false,
        variants: [{ id: "v-p", type: "Tamanho", name: "P", price: 90, inStock: true }],
      });
      render(<ProductPageClient product={product} />);
      fireEvent.click(screen.getByRole("button", { name: "P" }));
      fireEvent.click(screen.getByText("Esgotado no Momento"));
      expect(addItem).not.toHaveBeenCalled();
    });

    it("regressão: inStock ausente segue comprável", () => {
      const product = makeProduct();
      delete (product as Partial<Product>).inStock;
      render(<ProductPageClient product={product} />);
      fireEvent.click(screen.getByText("Adicionar ao Carrinho"));
      expect(addItem).toHaveBeenCalledTimes(1);
    });
  });

  describe("modo matriz (dimensões combinadas)", () => {
    // 3 variações: a partir do default (P-Azul), tanto "Vermelho" (mesmo
    // Tamanho) quanto "G" (mesma Cor) formam combinação existente — os dois
    // chips aparecem habilitados (isOptionAvailable exige bater com toda a
    // seleção atual nas outras dimensões).
    const matrixVariants: ProductVariant[] = [
      {
        id: "v-p-azul",
        type: "Tamanho",
        name: "P - Azul",
        price: 100,
        inStock: true,
        attributes: { Tamanho: "P", Cor: "Azul" },
      },
      {
        id: "v-p-vermelho",
        type: "Tamanho",
        name: "P - Vermelho",
        price: 110,
        inStock: true,
        attributes: { Tamanho: "P", Cor: "Vermelho" },
      },
      {
        id: "v-g-azul",
        type: "Tamanho",
        name: "G - Azul",
        price: 130,
        inStock: false,
        attributes: { Tamanho: "G", Cor: "Azul" },
      },
    ];

    it("anuncia a seleção ao trocar a cor", () => {
      const product = makeProduct({ variants: matrixVariants, price: undefined });
      render(<ProductPageClient product={product} />);

      const group = screen.getByRole("group", { name: "Cor" });
      const first = screen.getByRole("button", { name: "Azul", pressed: true });
      const second = screen.getByRole("button", { name: "Vermelho", pressed: false });
      expect(group).toContainElement(first);
      expect(group).toContainElement(second);

      fireEvent.click(second);
      expect(first).toHaveAttribute("aria-pressed", "false");
      expect(second).toHaveAttribute("aria-pressed", "true");
    });

    it("pre-selects the first variant and shows its price by default", () => {
      const product = makeProduct({ variants: matrixVariants, price: undefined });
      render(<ProductPageClient product={product} />);

      expect(screen.getByText(/R\$ 100\.00/)).toBeInTheDocument();
      expect(screen.getByText("Adicionar ao Carrinho")).toBeInTheDocument();
    });

    it("selecting a dimension value updates the effective price", () => {
      const product = makeProduct({ variants: matrixVariants, price: undefined });
      render(<ProductPageClient product={product} />);

      fireEvent.click(screen.getByRole("button", { name: "Vermelho" }));

      expect(screen.getByText(/R\$ 110\.00/)).toBeInTheDocument();
    });

    it("selecting a chip that resolves to an out-of-stock variant blocks add-to-cart", () => {
      const product = makeProduct({ variants: matrixVariants, price: undefined });
      render(<ProductPageClient product={product} />);

      fireEvent.click(screen.getByRole("button", { name: "G" }));
      expect(screen.getByText("Esgotado Nessa Opção")).toBeInTheDocument();

      fireEvent.click(screen.getByText("Esgotado Nessa Opção"));

      expect(addItem).not.toHaveBeenCalled();
      expect(
        screen.getByText("Essa opção está esgotada. Escolha outra.")
      ).toBeInTheDocument();
    });
  });

  describe("modo legado (variantGroups por .type)", () => {
    const legacyVariants: ProductVariant[] = [
      { id: "v-p", type: "Tamanho", name: "P", price: 90, inStock: true },
      { id: "v-g", type: "Tamanho", name: "G", price: 110, inStock: false },
    ];

    it("anuncia a seleção e o tamanho esgotado", () => {
      const product = makeProduct({ variants: legacyVariants, price: undefined });
      render(<ProductPageClient product={product} />);

      const group = screen.getByRole("group", { name: "Tamanho" });
      const first = screen.getByRole("button", { name: "P", pressed: true });
      const second = screen.getByRole("button", { name: "G (esgotado)", pressed: false });
      expect(group).toContainElement(first);
      expect(group).toContainElement(second);

      fireEvent.click(second);
      expect(first).toHaveAttribute("aria-pressed", "false");
      expect(second).toHaveAttribute("aria-pressed", "true");
    });

    it("blocks add-to-cart and shows an alert when the selected variant is out of stock", () => {
      const product = makeProduct({ variants: legacyVariants, price: undefined });
      render(<ProductPageClient product={product} />);

      // A primeira variação da lista é pré-selecionada por padrão.
      expect(screen.getByText(/R\$ 90\.00/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "G (esgotado)" }));
      // "G" está com inStock: false — bloqueia a ação.
      expect(screen.getByText("Esgotado Nessa Opção")).toBeInTheDocument();
      fireEvent.click(screen.getByText("Esgotado Nessa Opção"));

      expect(addItem).not.toHaveBeenCalled();
      expect(
        screen.getByText("Essa opção está esgotada. Escolha outra.")
      ).toBeInTheDocument();
    });

    it("switching to an in-stock variant re-enables add-to-cart", () => {
      const product = makeProduct({ variants: legacyVariants, price: undefined });
      render(<ProductPageClient product={product} />);

      fireEvent.click(screen.getByRole("button", { name: "G (esgotado)" }));
      fireEvent.click(screen.getByRole("button", { name: "P" }));
      fireEvent.click(screen.getByText("Adicionar ao Carrinho"));

      expect(addItem).toHaveBeenCalledTimes(1);
      expect(openCart).toHaveBeenCalledTimes(1);
      // O aviso "adicionado" vem só do cartStore (#339); a página não repete.
      expect(toastSuccess).not.toHaveBeenCalled();
    });
  });

  describe("adicionar ao carrinho (produto simples, sem variações)", () => {
    it("calls addItem with the resolved product and opens the cart", () => {
      const product = makeProduct();
      render(<ProductPageClient product={product} />);

      fireEvent.click(screen.getByText("Adicionar ao Carrinho"));

      expect(addItem).toHaveBeenCalledTimes(1);
      expect(addItem.mock.calls[0][0]).toMatchObject({
        type: "SIMPLE",
        quantity: 1,
        product,
      });
      expect(openCart).toHaveBeenCalledTimes(1);
      // O aviso "adicionado" vem só do cartStore (#339); a página não repete.
      expect(toastSuccess).not.toHaveBeenCalled();
    });

    it("não abre o carrinho quando o store recusa o item (addItem → false)", () => {
      addItem.mockReturnValueOnce(false);
      render(<ProductPageClient product={makeProduct()} />);

      fireEvent.click(screen.getByText("Adicionar ao Carrinho"));

      expect(addItem).toHaveBeenCalledTimes(1);
      expect(openCart).not.toHaveBeenCalled();
    });

    it("resets selection state when the product prop changes (client navigation)", () => {
      const productA = makeProduct({ id: "a", name: "Produto A" });
      const productB = makeProduct({
        id: "b",
        name: "Produto B",
        images: [{ id: "img-b", url: "url-b", isCover: true, label: "Capa B" }],
      });

      const { rerender } = render(<ProductPageClient product={productA} />);
      expect(screen.getByText("Produto A")).toBeInTheDocument();

      rerender(<ProductPageClient product={productB} />);
      expect(screen.getByText("Produto B")).toBeInTheDocument();
    });
  });

  describe("vitrine 'Você também pode gostar' (issue #168, item 2)", () => {
    it("shows other products from the same category, excluding the current product", () => {
      const current = makeProduct({ id: "prod-1", category: "Cestas" });
      const related = makeProduct({
        id: "prod-2",
        name: "Cesta de Páscoa",
        category: "Cestas",
      });
      const otherCategory = makeProduct({
        id: "prod-3",
        name: "Balão Metalizado",
        category: "Balões",
      });
      setProductStoreState({ allProducts: [current, related, otherCategory] });

      render(<ProductPageClient product={current} />);

      expect(screen.getByText("Você também pode gostar")).toBeInTheDocument();
      expect(screen.getByText("Cesta de Páscoa")).toBeInTheDocument();
      expect(screen.queryByText("Balão Metalizado")).not.toBeInTheDocument();
      expect(
        screen.queryAllByTestId("product-card").map((el) => el.textContent)
      ).not.toContain("Cesta de Natal");
    });

    it("does not render the section when no other product shares the category (no error)", () => {
      const current = makeProduct({ id: "prod-1", category: "Cestas" });
      setProductStoreState({ allProducts: [current] });

      render(<ProductPageClient product={current} />);

      expect(
        screen.queryByText("Você também pode gostar")
      ).not.toBeInTheDocument();
    });
  });

  describe("vitrine 'Vistos recentemente' (issue #168, item 1)", () => {
    it("shows previously viewed products resolved from recentIds, excluding the current one", () => {
      const current = makeProduct({ id: "prod-1", category: "Cestas" });
      const previouslyViewed = makeProduct({
        id: "prod-9",
        name: "Kit Aniversário",
        category: "Kits",
      });
      setProductStoreState({ allProducts: [current, previouslyViewed] });
      setRecentlyViewedState(["prod-9", "prod-1"]);

      render(<ProductPageClient product={current} />);

      expect(screen.getByText("Vistos recentemente")).toBeInTheDocument();
      expect(screen.getByText("Kit Aniversário")).toBeInTheDocument();
    });

    it("records a visit to the current product on mount", () => {
      const current = makeProduct({ id: "prod-1" });
      setProductStoreState({ allProducts: [current] });

      render(<ProductPageClient product={current} />);

      expect(recordVisitMock).toHaveBeenCalledWith("prod-1");
    });

    it("a first-time visitor with no browsing history sees no error and no section", () => {
      const current = makeProduct({ id: "prod-1" });
      setProductStoreState({ allProducts: [current] });
      setRecentlyViewedState([]);

      render(<ProductPageClient product={current} />);

      expect(
        screen.queryByText("Vistos recentemente")
      ).not.toBeInTheDocument();
    });
  });

  it("store vazia: lê só relacionados e vistos, sem baixar o catálogo inteiro (#399)", async () => {
    const current = makeProduct({ id: "prod-1", category: "Cestas" });
    const sibling = makeProduct({ id: "prod-2", name: "Cesta Irmã", category: "Cestas" });
    const seen = makeProduct({ id: "prod-9", name: "Kit Visto", category: "Kits" });
    const off = makeProduct({ id: "prod-3", name: "Desativada", category: "Cestas", disabled: true });
    setProductStoreState({ allProducts: [], isLoading: true });
    setRecentlyViewedState(["prod-9", "prod-1"]);
    firestoreDocs.related = [current, sibling, off];
    firestoreDocs.recent = [seen];

    render(<ProductPageClient product={current} />);

    expect(await screen.findByText("Cesta Irmã")).toBeInTheDocument();
    expect(screen.getByText("Kit Visto")).toBeInTheDocument();
    expect(screen.queryByText("Desativada")).not.toBeInTheDocument();
    expect(fetchProductsMock).not.toHaveBeenCalled();
  });
});

describe("ProductPageClient — estoque honesto (#460)", () => {
  it("não mostra mais o selo fixo de 'Estoque Disponível' e oferece perguntar no WhatsApp", async () => {
    const { render: r, screen: sc } = await import("@testing-library/react");
    const mod = await import("./ProductPageClient");
    const Comp = mod.default;
    r(<Comp product={{ id: "p1", name: "Fita Teste", price: 10, type: "SIMPLE" } as any} />);
    expect(sc.queryByText(/Estoque Disponível/)).toBeNull();
    const link = sc.getByRole("link", { name: /Perguntar no WhatsApp/ });
    expect(decodeURIComponent(link.getAttribute("href") ?? "")).toContain("Fita Teste");
  });
});
