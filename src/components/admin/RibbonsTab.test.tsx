// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Product, StoreSettings } from "@/types";
import { RibbonsTab } from "./RibbonsTab";

vi.mock("./RibbonUsageGallery", () => ({ RibbonUsageGallery: () => null }));
vi.mock("./RibbonLinesFromNoturno", () => ({ RibbonLinesFromNoturno: () => null }));
vi.mock("./RibbonPhotoRefresh", () => ({ RibbonPhotoRefresh: () => null }));
vi.mock("./RibbonCategoryMigration", () => ({ RibbonCategoryMigration: () => null }));
vi.mock("./RibbonNameMigration", () => ({ RibbonNameMigration: () => null }));
vi.mock("./OpenRibbonRollModal", () => ({ OpenRibbonRollModal: () => null }));
vi.mock("./ImageUploadModal", () => ({ ImageUploadModal: () => null }));
vi.mock("@/lib/firebase", () => ({ auth: {}, db: {} }));
vi.mock("firebase/firestore", () => ({ doc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn() }));
vi.mock("@/lib/intake/actions", () => ({ deleteProducts: vi.fn() }));

afterEach(cleanup);

const fita: Product = {
  id: "rosa",
  name: "Fita Cetim Rosa",
  type: "RIBBON",
  category: "Fitas para laço",
  unit: "un",
  inStock: true,
  disabled: false,
  ribbonInventory: { status: "FECHADO", remainingMeters: 25, totalRollMeters: 25 },
};

const settings: StoreSettings = {
  id: "loja",
  storeName: "Mix",
  whatsappNumber: "",
  theme: { primaryColor: "#000000", activeTheme: "default" },
  filters: { activeCategories: [], categoryOrder: [] },
  homeSections: [],
  bowModels: [{ id: "bola", name: "Bola", subtitle: "", imageUrl: "", sizeIds: ["p"] }],
  bowSizes: [{ id: "p", name: "Pequeno", price: 5 }],
};

function renderTab(product = fita) {
  render(
    <RibbonsTab
      allProducts={[product]}
      settings={settings}
      setSettings={vi.fn()}
      onEditProduct={vi.fn()}
    />
  );
}

it("identifica a busca, o modo ativo e as ações de fitas e laços", () => {
  renderTab();
  expect(screen.getByLabelText(/buscar fita por nome/i)).toBeTruthy();
  const visual = screen.getByRole("button", { name: /visualização/i });
  const edition = screen.getByRole("button", { name: /^edição$/i });
  expect(visual.getAttribute("aria-pressed")).toBe("true");
  expect(edition.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole("button", { name: /editar fita cetim rosa/i })).toBeTruthy();
  expect(screen.getByRole("button", { name: /abrir rolo de fita cetim rosa/i })).toBeTruthy();
  expect(screen.getByRole("button", { name: /remover modelo bola/i })).toBeTruthy();
  expect(screen.getByRole("button", { name: /remover tamanho pequeno/i })).toBeTruthy();

  const expand = screen.getByRole("button", { name: /expandir detalhes de fita cetim rosa/i });
  expect(expand.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(expand);
  expect(screen.getByRole("button", { name: /recolher detalhes de fita cetim rosa/i, expanded: true })).toBeTruthy();

  fireEvent.click(edition);
  expect(visual.getAttribute("aria-pressed")).toBe("false");
  expect(edition.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: /editar fita cetim rosa/i })).toBeTruthy();
  expect(screen.getByRole("button", { name: /excluir fita cetim rosa/i })).toBeTruthy();
});

it("identifica as ações por metro conforme a origem da fita", () => {
  const aberta: Product = {
    ...fita,
    unit: "m",
    ribbonInventory: { status: "ABERTO", remainingMeters: 25, totalRollMeters: 25 },
  };
  renderTab({ ...aberta, openedFromId: "origem" });
  expect(screen.getByRole("button", { name: /editar fita cetim rosa/i })).toBeTruthy();
  expect(screen.getByRole("button", { name: /expandir detalhes de fita cetim rosa/i, expanded: false })).toBeTruthy();
  expect(screen.getByRole("button", { name: /encerrar rolo de fita cetim rosa/i })).toBeTruthy();
  expect(screen.getByRole("button", { name: /devolver fita cetim rosa ao rolo fechado/i })).toBeTruthy();

  cleanup();
  renderTab(aberta);
  expect(screen.getByRole("button", { name: /fechar manualmente fita cetim rosa/i })).toBeTruthy();
});
