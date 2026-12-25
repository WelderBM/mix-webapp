// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Navbar from "./Navbar";

// O Lucide aplica aria-hidden por padrão. Exponha só o valor vindo da Navbar.
vi.mock("lucide-react", async (importOriginal) => {
  const icons = await importOriginal<typeof import("lucide-react")>();
  const Icon = (props: React.SVGProps<SVGSVGElement>) => <svg {...props} />;
  return {
    ...icons,
    ChevronDown: Icon,
    ChevronRight: Icon,
    Scissors: Icon,
    Sparkles: Icon,
    PartyPopper: Icon,
    Tag: Icon,
    Menu: Icon,
  };
});

// Mock next/navigation
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
}));

// Mock next/link as a plain anchor
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: React.PropsWithChildren<{ href: string }>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

// Mock UI building blocks not relevant to this component's own logic
vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    ...props
  }: React.PropsWithChildren<{ onClick?: () => void }>) => (
    <button onClick={onClick} {...props}>
      {children}
    </button>
  ),
}));

vi.mock("@/components/features/CartSidebar", () => ({
  CartSidebar: () => null,
  CartIcon: () => <button>CartIcon</button>,
}));

// Sheet (Radix-based) collapsed to a simple conditional render so mobile menu
// content can be asserted without dealing with portals/animations.
vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ open, children }: React.PropsWithChildren<{ open: boolean }>) =>
    open ? <div data-testid="mobile-sheet">{children}</div> : null,
  SheetContent: ({ children }: React.PropsWithChildren<unknown>) => (
    <div>{children}</div>
  ),
  SheetHeader: ({ children }: React.PropsWithChildren<unknown>) => (
    <div>{children}</div>
  ),
  SheetTitle: ({ children }: React.PropsWithChildren<unknown>) => (
    <div>{children}</div>
  ),
  SheetClose: ({ children }: React.PropsWithChildren<unknown>) => (
    <div>{children}</div>
  ),
}));

const openKitBuilderMock = vi.fn();
vi.mock("@/store/kitBuilderStore", () => ({
  useKitBuilderStore: (selector: (state: any) => unknown) =>
    selector({ openKitBuilder: openKitBuilderMock }),
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (selector: (state: any) => unknown) =>
    selector({ settings: { storeName: "Mix Novidades" } }),
}));

// Mutable fixtures for the two data-driven stores behind the "Loja" mega-menu
// (issue #70) — `vi.hoisted` so the factories below (hoisted above imports
// by Vitest) can close over the same objects the tests mutate.
const { mockCategoryState, mockProductState } = vi.hoisted(() => ({
  mockCategoryState: {
    categories: [] as any[],
    isLoading: false,
    hasSubscribed: false,
    subscribe: vi.fn(),
  },
  mockProductState: {
    allProducts: [] as any[],
    isLoading: false,
    fetchProducts: vi.fn(),
  },
}));

vi.mock("@/store/categoryStore", () => ({
  useCategoryStore: (selector: (state: any) => unknown) =>
    selector(mockCategoryState),
}));

vi.mock("@/store/productStore", () => {
  const useProductStore = (selector: (state: any) => unknown) =>
    selector(mockProductState);
  // Navbar's fetch-guard reads the store imperatively (useProductStore.getState())
  // from inside a queueMicrotask, mirroring Zustand's real static API.
  useProductStore.getState = () => mockProductState;
  return { useProductStore };
});

describe("Navbar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Contagem do menu (/catalogo/menu, #399): sem servidor no teste, o
    // menu sai da lista de produtos da store.
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: false })));
    mockCategoryState.categories = [];
    mockProductState.allProducts = [];
  });

  describe("logo oficial (issue #540)", () => {
    it("links to / with accessible name 'Mix Novidades'", () => {
      render(<Navbar />);
      const homeLink = screen.getByRole("link", { name: "Mix Novidades" });
      expect(homeLink).toHaveAttribute("href", "/");
    });

    it("renders compact mix.svg (mobile) and full logo.svg (sm+) with alt 'Mix Novidades'", () => {
      render(<Navbar />);
      const srcs = screen
        .getAllByAltText("Mix Novidades")
        .map((img) => img.getAttribute("src"));
      expect(srcs).toEqual(["/brand/mix.svg", "/brand/logo.svg"]);
    });
  });

  describe("badge de área de atendimento (issue #159)", () => {
    it("renders 'Entregamos em Boa Vista - RR' visible on every page", () => {
      render(<Navbar />);
      expect(
        screen.getByText("Entregamos em Boa Vista - RR")
      ).toBeInTheDocument();
    });

    it("renders the badge as a single element shared by desktop and mobile (not duplicated per breakpoint)", () => {
      render(<Navbar />);
      expect(
        screen.getAllByText("Entregamos em Boa Vista - RR")
      ).toHaveLength(1);
    });
  });

  describe("serviços fixos (regressão)", () => {
    it("renders 'Central de Fitas' linking to /fitas", () => {
      render(<Navbar />);
      const links = screen.getAllByText("Central de Fitas").map(
        (el) => el.closest("a")?.getAttribute("href")
      );
      expect(links).toContain("/fitas");
    });

    it("não mostra 'Monte Sua Cesta' (montar kit fica para depois, relatório 27/10)", () => {
      render(<Navbar />);
      expect(screen.queryByText("Monte Sua Cesta")).not.toBeInTheDocument();
    });
  });

  describe("menu 'Loja' (issue #70)", () => {
    it("does not render the 'Loja' trigger when there are no visible categories", () => {
      mockCategoryState.categories = [];
      mockProductState.allProducts = [];
      render(<Navbar />);
      expect(screen.queryByTestId("loja-menu-trigger")).not.toBeInTheDocument();
    });

    it("does not render 'Loja' when the only category is inactive", () => {
      mockCategoryState.categories = [
        { id: "fitas", name: "Fitas", order: 0, active: false, subcategories: [] },
      ];
      mockProductState.allProducts = [
        { id: "p1", name: "Fita A", category: "Fitas", inStock: true, disabled: false, type: "STANDARD_ITEM", unit: "un" },
      ];
      render(<Navbar />);
      expect(screen.queryByTestId("loja-menu-trigger")).not.toBeInTheDocument();
    });

    it("does not render 'Loja' when the active category has no in-stock product", () => {
      mockCategoryState.categories = [
        { id: "fitas", name: "Fitas", order: 0, active: true, subcategories: [] },
      ];
      mockProductState.allProducts = [
        { id: "p1", name: "Fita A", category: "Fitas", inStock: false, disabled: false, type: "STANDARD_ITEM", unit: "un" },
      ];
      render(<Navbar />);
      expect(screen.queryByTestId("loja-menu-trigger")).not.toBeInTheDocument();
    });

    it("renders visible categories ordered by `order`, linking to /categoria/[slug]", () => {
      mockCategoryState.categories = [
        { id: "baloes", name: "Balões", order: 1, active: true, subcategories: [] },
        { id: "fitas", name: "Fitas", order: 0, active: true, subcategories: [] },
      ];
      mockProductState.allProducts = [
        { id: "p1", name: "Fita A", category: "Fitas", inStock: true, disabled: false, type: "STANDARD_ITEM", unit: "un" },
        { id: "p2", name: "Balão A", category: "Balões", inStock: true, disabled: false, type: "STANDARD_ITEM", unit: "un" },
      ];
      render(<Navbar />);

      expect(screen.getByTestId("loja-menu-trigger")).toBeInTheDocument();

      const fitasLink = screen.getByText("Fitas").closest("a");
      const baloesLink = screen.getByText("Balões").closest("a");
      expect(fitasLink).toHaveAttribute("href", "/categoria/fitas");
      expect(baloesLink).toHaveAttribute("href", "/categoria/baloes");

      // DOM order should follow category `order` (Fitas=0 before Balões=1)
      const allLinks = screen.getAllByRole("link").map((l) => l.getAttribute("href"));
      expect(allLinks.indexOf("/categoria/fitas")).toBeLessThan(
        allLinks.indexOf("/categoria/baloes")
      );
    });

    it("renders subcategories with in-stock products, linking to /categoria/[slug]?sub=[subSlug]", () => {
      mockCategoryState.categories = [
        {
          id: "fitas",
          name: "Fitas",
          order: 0,
          active: true,
          subcategories: [{ id: "cetim", name: "Cetim", order: 0 }],
        },
      ];
      mockProductState.allProducts = [
        {
          id: "p1",
          name: "Fita Cetim",
          category: "Fitas",
          subcategory: "Cetim",
          inStock: true,
          disabled: false,
          type: "STANDARD_ITEM",
          unit: "un",
        },
      ];
      render(<Navbar />);

      const subLinks = screen
        .getAllByText("Cetim")
        .map((el) => el.closest("a")?.getAttribute("href"));
      expect(subLinks).toContain("/categoria/fitas?sub=cetim");
    });

    it("hides a subcategory with zero in-stock products while keeping the parent category visible", () => {
      mockCategoryState.categories = [
        {
          id: "fitas",
          name: "Fitas",
          order: 0,
          active: true,
          subcategories: [
            { id: "cetim", name: "Cetim", order: 0 },
            { id: "organza", name: "Organza", order: 1 },
          ],
        },
      ];
      mockProductState.allProducts = [
        {
          id: "p1",
          name: "Fita Cetim",
          category: "Fitas",
          subcategory: "Cetim",
          inStock: true,
          disabled: false,
          type: "STANDARD_ITEM",
          unit: "un",
        },
        {
          id: "p2",
          name: "Fita Organza",
          category: "Fitas",
          subcategory: "Organza",
          inStock: false,
          disabled: false,
          type: "STANDARD_ITEM",
          unit: "un",
        },
      ];
      render(<Navbar />);

      expect(screen.getByTestId("loja-menu-trigger")).toBeInTheDocument();
      expect(screen.getAllByText("Fitas").length).toBeGreaterThan(0);
      expect(screen.queryByText("Organza")).not.toBeInTheDocument();
    });
  });

  describe("acessibilidade dos dropdowns (#908)", () => {
    beforeEach(() => {
      mockCategoryState.categories = [
        { id: "fitas", name: "Fitas", order: 0, active: true, subcategories: [] },
      ];
      mockProductState.allProducts = [
        { id: "p1", name: "Fita A", category: "Fitas", inStock: true, disabled: false, type: "STANDARD_ITEM", unit: "un" },
      ];
      render(<Navbar />);
    });

    function expectHiddenIcons(element: HTMLElement, count: number) {
      const icons = element.querySelectorAll("svg");
      expect(icons).toHaveLength(count);
      icons.forEach((icon) => expect(icon).toHaveAttribute("aria-hidden", "true"));
    }

    it.each([
      ["Fitas & Laços", "nav-dropdown-fitas-lacos", 2],
      ["Balões & Presentes", "nav-dropdown-baloes-presentes", 1],
      ["Loja", "loja-menu-dropdown", 1],
    ] as const)("liga %s ao painel único e oculta os ícones", (name, id, count) => {
      const trigger = screen.getByRole("button", { name });
      const panel = screen.getByTestId(
        name === "Loja" ? "loja-menu-dropdown" : `nav-group-dropdown-${name}`
      );

      expect(trigger).toHaveAttribute("aria-controls", id);
      expect(panel).toHaveAttribute("id", id);
      expect(document.querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
      expectHiddenIcons(trigger, 1);
      expectHiddenIcons(panel, count);
    });

    it("oculta os ícones de Abrir menu e dos links no menu móvel", () => {
      const button = screen.getByRole("button", { name: "Abrir menu" });
      expectHiddenIcons(button, 1);
      fireEvent.click(button);

      const sheet = screen.getByTestId("mobile-sheet");
      for (const href of ["/fitas", "/baloes", "/categoria/fitas"]) {
        const link = sheet.querySelector<HTMLAnchorElement>(`a[href="${href}"]`);
        expect(link).toBeInTheDocument();
        expectHiddenIcons(link!, 2);
      }
    });
  });

  describe("fallback de toque nos menus hover-only (issue #163)", () => {
    it("opens 'Fitas & Laços' via click, not just hover", () => {
      render(<Navbar />);
      const trigger = screen.getByTestId("nav-group-trigger-Fitas & Laços");
      const dropdown = screen.getByTestId(
        "nav-group-dropdown-Fitas & Laços"
      );

      expect(dropdown.id).toMatch(/^[a-z0-9-]+$/);
      expect(trigger).toHaveAttribute("aria-controls", dropdown.id);
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      // Base classes always include the CSS hover variants
      // (`group-hover:opacity-100`); the click-driven state must add the
      // *plain* utility class, not just a substring match on those variants.
      expect(dropdown.classList.contains("opacity-100")).toBe(false);

      fireEvent.click(trigger);

      expect(trigger).toHaveAttribute("aria-expanded", "true");
      expect(dropdown.classList.contains("opacity-100")).toBe(true);
      expect(dropdown.classList.contains("visible")).toBe(true);
    });

    it("toggles 'Fitas & Laços' closed on a second click", () => {
      render(<Navbar />);
      const trigger = screen.getByTestId("nav-group-trigger-Fitas & Laços");

      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute("aria-expanded", "true");

      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute("aria-expanded", "false");
    });

    it("opens 'Balões & Presentes' via click", () => {
      render(<Navbar />);
      const trigger = screen.getByTestId(
        "nav-group-trigger-Balões & Presentes"
      );
      const dropdown = screen.getByTestId(
        "nav-group-dropdown-Balões & Presentes"
      );

      fireEvent.click(trigger);

      expect(trigger).toHaveAttribute("aria-expanded", "true");
      expect(dropdown.classList.contains("opacity-100")).toBe(true);
    });

    it("opens the 'Loja' mega-menu via click", () => {
      mockCategoryState.categories = [
        { id: "fitas", name: "Fitas", order: 0, active: true, subcategories: [] },
      ];
      mockProductState.allProducts = [
        { id: "p1", name: "Fita A", category: "Fitas", inStock: true, disabled: false, type: "STANDARD_ITEM", unit: "un" },
      ];
      render(<Navbar />);

      const trigger = screen.getByTestId("loja-menu-trigger");
      const dropdown = screen.getByTestId("loja-menu-dropdown");

      expect(dropdown.id).toMatch(/^[a-z0-9-]+$/);
      expect(trigger).toHaveAttribute("aria-controls", dropdown.id);
      expect(trigger).toHaveAttribute("aria-expanded", "false");

      fireEvent.click(trigger);

      expect(trigger).toHaveAttribute("aria-expanded", "true");
      expect(dropdown.classList.contains("opacity-100")).toBe(true);
    });

    it("closes an open group when clicking a child item inside it", () => {
      render(<Navbar />);
      const trigger = screen.getByTestId("nav-group-trigger-Fitas & Laços");
      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute("aria-expanded", "true");

      const centralDeFitasLinks = screen.getAllByText("Central de Fitas");
      // Desktop dropdown instance is the first match rendered in the DOM.
      fireEvent.click(centralDeFitasLinks[0].closest("a")!);

      expect(trigger).toHaveAttribute("aria-expanded", "false");
    });

    it("closes an open group when clicking outside the desktop nav", () => {
      render(<Navbar />);
      const trigger = screen.getByTestId("nav-group-trigger-Fitas & Laços");
      fireEvent.click(trigger);
      expect(trigger).toHaveAttribute("aria-expanded", "true");

      fireEvent.mouseDown(document.body);

      expect(trigger).toHaveAttribute("aria-expanded", "false");
    });

    it("only one group is open at a time (opening 'Loja' closes 'Fitas & Laços')", () => {
      mockCategoryState.categories = [
        { id: "fitas", name: "Fitas", order: 0, active: true, subcategories: [] },
      ];
      mockProductState.allProducts = [
        { id: "p1", name: "Fita A", category: "Fitas", inStock: true, disabled: false, type: "STANDARD_ITEM", unit: "un" },
      ];
      render(<Navbar />);

      const fitasTrigger = screen.getByTestId(
        "nav-group-trigger-Fitas & Laços"
      );
      const lojaTrigger = screen.getByTestId("loja-menu-trigger");

      fireEvent.click(fitasTrigger);
      expect(fitasTrigger).toHaveAttribute("aria-expanded", "true");

      fireEvent.click(lojaTrigger);
      expect(lojaTrigger).toHaveAttribute("aria-expanded", "true");
      expect(fitasTrigger).toHaveAttribute("aria-expanded", "false");
    });
  });
});
