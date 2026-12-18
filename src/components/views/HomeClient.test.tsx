// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToString } from "react-dom/server";
import { fireEvent, render, screen } from "@testing-library/react";
import HomeClient from "./HomeClient";
import { useSettingsStore } from "@/store/settingsStore";
import type { StoreSettings } from "@/types";

vi.mock("@/components/features/RibbonUsageCarousel", () => ({
  RibbonUsageCarousel: () => null,
}));

vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
}));
vi.mock("@/components/layout/StoreHeader", () => ({ StoreHeader: () => null }));
vi.mock("@/components/sections/SectionRenderer", () => ({
  SectionRenderer: ({
    section,
    products,
  }: {
    section: { title: string };
    products: { name: string }[];
  }) => (
    <section>
      {section.title}: {products.map((p) => p.name).join(", ")}
    </section>
  ),
}));

const real = {
  id: "general",
  homeSections: [
    { id: "a", type: "product_shelf", title: "Fitas para seu laço", isActive: true, width: "full" },
    { id: "b", type: "banner_balloon", title: "Banner desligado", isActive: false, width: "full" },
  ],
} as unknown as StoreSettings;

describe("HomeClient — HTML do servidor (vitrine vazia)", () => {
  beforeEach(() => {
    // Estado de quem acabou de abrir o site: store ainda com o padrão.
    useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  });

  it("usa as configurações do servidor enquanto a store não carregou", () => {
    const html = renderToString(
      <HomeClient initialSettings={real} initialShelves={{}} />
    );
    expect(html).toContain("Fitas para seu laço");
    expect(html).not.toContain("Banner desligado");
    expect(html).not.toContain("Estamos arrumando a vitrine");
  });

  it("sem seção ativa, leva o cliente para as páginas da loja (sem falar de admin)", () => {
    const html = renderToString(
      <HomeClient
        initialSettings={{ id: "general", homeSections: [] } as unknown as StoreSettings} initialShelves={{}}
      />
    );
    expect(html).toContain("Estamos arrumando a vitrine");
    expect(html).toContain('href="/fitas"');
    expect(html).not.toContain("Admin");
  });

  it("leitura do servidor falhou: não mostra aviso enquanto o navegador busca", () => {
    const html = renderToString(
      <HomeClient
        initialSettings={{} as StoreSettings} initialShelves={{}}
      />
    );
    expect(html).not.toContain("Estamos arrumando a vitrine");
  });

  it("cada vitrine recebe os produtos resolvidos no servidor (#399)", () => {
    const html = renderToString(
      <HomeClient
        initialSettings={real}
        initialShelves={{ a: [{ id: "1", name: "Fita Cetim Rosa" } as never] }}
      />
    );
    expect(html).toContain("Fita Cetim Rosa");
  });

  afterEach(() => vi.unstubAllGlobals());

  it("servidor sem dados: recupera só as vitrines da rota de catálogo", async () => {
    useSettingsStore.setState({ settings: real, isLoading: false } as never);
    const fetchShelves = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ shelves: { a: [{ id: "9", name: "Fita de recuperação" }] } }),
    });
    vi.stubGlobal("fetch", fetchShelves);
    render(
      <HomeClient initialSettings={{} as StoreSettings} initialShelves={{}} />
    );
    expect(await screen.findByText(/Fita de recuperação/)).toBeTruthy();
    expect(fetchShelves).toHaveBeenCalledWith("/catalogo/vitrines", { signal: expect.any(AbortSignal) });
  });

  it("oferece nova tentativa quando a rota de vitrines falha", async () => {
    useSettingsStore.setState({ settings: real, isLoading: false } as never);
    const fetchShelves = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ shelves: { a: [{ id: "9", name: "Fita recuperada" }] } }),
      });
    vi.stubGlobal("fetch", fetchShelves);
    render(<HomeClient initialSettings={{} as StoreSettings} initialShelves={{}} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText(/Fita recuperada/)).toBeInTheDocument();
    expect(fetchShelves).toHaveBeenCalledTimes(2);
  });

  it("no navegador, depois de montar, continua mostrando as seções reais", () => {
    render(<HomeClient initialSettings={real} initialShelves={{}} />);
    expect(screen.getByText(/Fitas para seu laço/)).toBeTruthy();
    expect(screen.queryByText("Estamos arrumando a vitrine.")).toBeNull();
  });

  it("renderiza os blocos Como comprar e Por que a Mix depois das vitrines (#786)", () => {
    const { container } = render(
      <HomeClient initialSettings={real} initialShelves={{}} />
    );
    const vitrines = container.querySelector("#vitrines");
    const comoComprar = screen.getByRole("region", { name: "Como comprar" });
    const porQueMix = screen.getByRole("region", { name: "Por que a Mix" });

    expect(vitrines).toBeTruthy();
    expect(
      vitrines!.compareDocumentPosition(comoComprar) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      comoComprar.compareDocumentPosition(porQueMix) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});
