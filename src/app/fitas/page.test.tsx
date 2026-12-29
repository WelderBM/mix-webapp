// @vitest-environment happy-dom
// /fitas — item 5 (M5): rolo/fita com variação obrigatória ou esgotada não
// segue comprável pela Central, e um bloqueio nunca limpa a seleção.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { Product } from "@/types";

const { searchState, addItemMock, ribbonsState } = vi.hoisted(() => ({
  searchState: { params: new URLSearchParams() },
  addItemMock: vi.fn((_item: unknown) => true),
  ribbonsState: { products: [] as unknown[] },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => searchState.params,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/fitas",
}));
vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("@/hooks/useCatalogQueries", () => ({
  useRibbonProducts: () => ({ products: ribbonsState.products, loading: false }),
}));
vi.mock("@/store/cartStore", () => ({
  useCartStore: () => ({ addItem: addItemMock, openCart: vi.fn() }),
}));
vi.mock("@/store/kitBuilderStore", () => ({
  useKitBuilderStore: (sel: (s: { openKitBuilder: () => void }) => unknown) =>
    sel({ openKitBuilder: vi.fn() }),
}));
vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: () => ({ settings: {}, fetchSettings: vi.fn() }),
}));
vi.mock("@/lib/storefront-theme", () => ({
  resolveStorefrontColors: () => ({ primary: "#E3141E" }),
}));
vi.mock("@/components/layout/StoreHeader", () => ({ StoreHeader: () => null }));
vi.mock("@/components/features/RibbonUsageCarousel", () => ({ RibbonUsageCarousel: () => null }));
vi.mock("@/components/features/LacoBuilder", () => ({ LacoBuilder: () => null }));
vi.mock("@/components/features/RibbonSectionFilter", () => ({ RibbonSectionFilter: () => null }));
vi.mock("@/components/features/AskWhatsAppButton", () => ({ AskWhatsAppButton: () => null }));
vi.mock("@/components/features/EmptySearchHelp", () => ({ EmptySearchHelp: () => null }));
vi.mock("@/components/ui/ShowMoreButton", () => ({ ShowMoreButton: () => null }));
vi.mock("@/components/ui/SafeImage", () => ({
  SafeImage: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

import FitasPage from "./page";

window.HTMLElement.prototype.scrollIntoView = vi.fn();
if (!window.HTMLElement.prototype.hasPointerCapture) {
  window.HTMLElement.prototype.hasPointerCapture = vi.fn(() => false) as any;
}

const ribbon = (overrides: Partial<Product>): Product => ({
  id: "r",
  name: "Fita",
  type: "RIBBON",
  category: "Fitas",
  unit: "m",
  price: 2,
  inStock: true,
  disabled: false,
  ribbonInventory: { status: "ABERTO", remainingMeters: 10, totalRollMeters: 50 },
  ...overrides,
});

const variants = [{ id: "v1", type: "Cor", name: "Dourada", inStock: true }];
const rollWithVariant = ribbon({
  id: "roll-1",
  name: "Rolo Cetim",
  rollPrice: 40,
  ribbonInventory: { status: "FECHADO", remainingMeters: 50, totalRollMeters: 50 },
  variants,
});
const meterWithVariant = ribbon({ id: "open-1", name: "Fita Gorgurão", variants });
const meterSoldOut = ribbon({ id: "open-2", name: "Fita Lisa", inStock: false });
const meterOk = ribbon({ id: "open-3", name: "Fita Xadrez" });

describe("/fitas — item 5 (M5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    addItemMock.mockImplementation(() => true);
    ribbonsState.products = [rollWithVariant, meterWithVariant, meterSoldOut, meterOk];
  });

  it("usa rolo fechado no título e no selo do cartão", () => {
    searchState.params = new URLSearchParams("aba=fechados");
    render(<FitasPage />);

    expect(screen.getByRole("heading", { name: "Rolos fechados" })).toBeDefined();
    expect(screen.getByText("FECHADO").closest("#ribbon-roll-1")).not.toBeNull();
    expect(screen.queryByText("Estoque Lacrado")).toBeNull();
    expect(screen.queryByText("LACRADO")).toBeNull();
  });

  it("rolo com variação: o cartão leva à página do produto e nunca adiciona sem variação", () => {
    searchState.params = new URLSearchParams("aba=fechados");
    render(<FitasPage />);
    const link = screen.getByText("Ver Opções").closest("a")!;
    expect(link.getAttribute("href")).toBe("/produto/roll-1");
    expect(addItemMock).not.toHaveBeenCalled();
  });

  it("fita por metro com variação via link direto: ação travada, motivo e link visíveis, seleção mantida", () => {
    searchState.params = new URLSearchParams("fita=open-1&aba=abertas");
    render(<FitasPage />);
    expect(document.getElementById("ribbon-open-1")!.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByText(/tem opções/).length).toBeGreaterThan(0);
    const links = screen.getAllByText("Escolher opção");
    expect(links[0].closest("a")!.getAttribute("href")).toBe("/produto/open-1");
    const mobile = screen.getByText("Escolha a opção").closest("button")!;
    expect(mobile.disabled).toBe(true);
    fireEvent.click(mobile);
    expect(addItemMock).not.toHaveBeenCalled();
    expect(document.getElementById("ribbon-open-1")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("amostra com variação pode ser escolhida pelo grid, mas 'Adicionar' fica travado", () => {
    searchState.params = new URLSearchParams("aba=abertas");
    render(<FitasPage />);
    fireEvent.click(document.getElementById("ribbon-open-1")!);
    expect(document.getElementById("ribbon-open-1")!.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Escolha a opção").closest("button")!.disabled).toBe(true);
    expect(addItemMock).not.toHaveBeenCalled();
  });

  it("fita esgotada via link direto: sem total, 'Esgotada' e botão travado", () => {
    searchState.params = new URLSearchParams("fita=open-2&aba=abertas");
    render(<FitasPage />);
    expect(screen.getAllByText("Essa fita está esgotada no momento.").length).toBeGreaterThan(0);
    const mobile = screen.getAllByText("Esgotada").map((el) => el.closest("button")).find(Boolean)!;
    expect(mobile.disabled).toBe(true);
    expect(addItemMock).not.toHaveBeenCalled();
  });

  it("store recusa: a seleção é mantida (só limpa quando addItem devolve true)", () => {
    addItemMock.mockImplementation(() => false);
    searchState.params = new URLSearchParams("fita=open-3&aba=abertas");
    render(<FitasPage />);
    const add = screen.getAllByRole("button", { name: /Adicionar/ })[0];
    fireEvent.click(add);
    expect(addItemMock).toHaveBeenCalledTimes(1);
    expect(document.getElementById("ribbon-open-3")!.getAttribute("aria-pressed")).toBe("true");
  });
});
