// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { getDoc } from "firebase/firestore";
import type { StoreSection } from "@/types";
import { SITE_URL } from "@/lib/siteUrl";
import {
  STORE_ADDRESS_LINE,
  STORE_MAPS_URL,
  storeMapsEmbedUrl,
} from "@/lib/storeAddress";
import {
  DEFAULT_STORE_MAP_TITLE,
  STORE_MAP_SHORT_ADDRESS,
} from "@/components/layout/StoreMapEmbed";
import {
  DEFAULT_STORE_WHATSAPP,
  pageHelloText,
  storeWhatsAppUrl,
} from "@/lib/whatsapp";
import { getStoreWhatsAppNumber } from "@/lib/storeWhatsAppServer";
import * as NaturaPageModule from "./page";
import NaturaPage, { revalidate } from "./page";

vi.mock("@/lib/storeWhatsAppServer", () => ({
  getStoreWhatsAppNumber: vi.fn().mockResolvedValue(undefined),
}));

const mockGetStoreWhatsAppNumber = vi.mocked(getStoreWhatsAppNumber);
const mockGetDoc = vi.mocked(getDoc);

// Página é um Server Component async que busca produtos/settings no Firestore.
// Mockamos firebase/firestore pra resolver com dados vazios e testar só a
// renderização (hero sem banco de imagem + aviso/copy), sem tocar em rede real.
vi.mock("firebase/firestore", async () => {
  const actual = await vi.importActual<typeof import("firebase/firestore")>(
    "firebase/firestore"
  );
  return {
    ...actual,
    collection: vi.fn(),
    query: vi.fn(),
    orderBy: vi.fn(),
    doc: vi.fn(),
    getDocs: vi.fn().mockResolvedValue({ docs: [] }),
    getDoc: vi.fn().mockResolvedValue({
      exists: () => false,
      data: () => ({}),
    }),
  };
});

const createNaturaSection = (isActive: boolean): StoreSection => ({
  id: "natura-destaques",
  title: "Destaques Natura",
  type: "product_shelf",
  width: "full",
  source: { mode: "manual", productIds: [] },
  isActive,
});

describe("NaturaPage", () => {
  afterEach(cleanup);

  beforeEach(() => {
    mockGetStoreWhatsAppNumber.mockReset();
    mockGetStoreWhatsAppNumber.mockResolvedValue(undefined);
    mockGetDoc.mockReset();
    mockGetDoc.mockResolvedValue({
      exists: () => false,
      data: () => ({}),
    } as never);
  });

  it("renders the hero heading without throwing", async () => {
    const jsx = await NaturaPage();
    render(jsx);
    expect(
      screen.getByRole("heading", { level: 1, name: /Natura em Boa Vista/i })
    ).toBeTruthy();
  });

  it("não promete linha completa/entrega rápida e exibe o aviso de marcas de terceiros", async () => {
    const jsx = await NaturaPage();
    const { container } = render(jsx);
    const text = container.textContent ?? "";
    expect(text).toMatch(/sem afiliação, patrocínio ou endosso oficial/i);
    expect(text).toMatch(/consulte a disponibilidade/i);
    expect(text).not.toMatch(/linha completa/i);
    expect(text).not.toMatch(/entrega rápida/i);
    expect(text).not.toMatch(/100% originais/i);
    expect(text).not.toMatch(/consultoria especializada/i);
  });

  it("não usa banco de imagem no hero nem bg-cover e mantém apenas foto real da loja", async () => {
    const jsx = await NaturaPage();
    const { container } = render(jsx);

    expect(container.innerHTML).not.toContain("bg-cover");
    expect(container.innerHTML).not.toContain("images.unsplash.com");
    expect(container.querySelector("section")?.querySelector("img")).toBeNull();

    const imgs = Array.from(container.querySelectorAll("img"));
    expect(imgs.length).toBeGreaterThan(0);
    // Hostname exato (não substring) p/ não disparar o CodeQL de sanitização.
    expect(
      imgs.every((img) => new URL(img.src).hostname !== "images.unsplash.com")
    ).toBe(true);
    expect(imgs[0]?.src).toContain("loja-fachada.webp");
  });

  it("usa ISR com revalidate = 600 e sem force-dynamic (#597)", () => {
    expect(revalidate).toBe(600);
    expect("dynamic" in NaturaPageModule).toBe(false);
  });

  it("usa o WhatsApp configurado em settings/general e cai no padrão quando ausente (#597)", async () => {
    mockGetStoreWhatsAppNumber.mockResolvedValueOnce("+55 (95) 99999-0000");
    const customJsx = await NaturaPage();
    const { unmount } = render(customJsx);
    const customLinks = screen.getAllByRole("link", {
      name: /Falar no WhatsApp/i,
    });
    expect(customLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of customLinks) {
      expect(link.getAttribute("href")).toMatch(
        /^https:\/\/wa\.me\/5595999990000\?/
      );
    }
    unmount();

    const fallbackJsx = await NaturaPage();
    render(fallbackJsx);
    const fallbackLinks = screen.getAllByRole("link", {
      name: /Falar no WhatsApp/i,
    });
    expect(fallbackLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of fallbackLinks) {
      expect(link.getAttribute("href")).toMatch(
        new RegExp(`^https://wa\\.me/${DEFAULT_STORE_WHATSAPP}\\?`)
      );
    }
  });

  it("estado vazio da vitrine renderiza link Falar no WhatsApp com URL da loja e alvo >= 44px (#734)", async () => {
    mockGetStoreWhatsAppNumber.mockResolvedValueOnce("+55 (95) 99999-0000");
    const jsx = await NaturaPage();
    render(jsx);

    const emptyHeading = screen.getByRole("heading", {
      level: 3,
      name: /Nenhum produto publicado nesta vitrine no momento/i,
    });
    const emptyBox = emptyHeading.closest("div");
    expect(emptyBox).not.toBeNull();

    const emptyLink = within(emptyBox!).getByRole("link", {
      name: /Falar no WhatsApp/i,
    });
    expect(emptyLink.getAttribute("href")).toBe(
      storeWhatsAppUrl("+55 (95) 99999-0000", pageHelloText(`${SITE_URL}/natura`))
    );
    expect(emptyLink.getAttribute("target")).toBe("_blank");
    expect(emptyLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(emptyLink.className).toMatch(/\b(?:h-12|h-14|min-h-11|min-h-12)\b/);
  });

  it("com seções ativas não renderiza o estado vazio nem seu botão Falar no WhatsApp em #produtos (#734)", async () => {
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ sections: [createNaturaSection(true)] }),
    } as never);

    const jsx = await NaturaPage();
    const { container } = render(jsx);

    expect(
      screen.queryByRole("heading", {
        name: /Nenhum produto publicado nesta vitrine no momento/i,
      })
    ).toBeNull();

    const productsSection = container.querySelector<HTMLElement>("#produtos");
    expect(productsSection).not.toBeNull();
    expect(
      within(productsSection!).queryByRole("link", {
        name: /Falar no WhatsApp/i,
      })
    ).toBeNull();

    const heroSection = screen
      .getByRole("heading", { level: 1, name: /Natura em Boa Vista/i })
      .closest("section");
    expect(heroSection).not.toBeNull();
    expect(heroSection).not.toBe(productsSection);
    const heroWhatsappLink = within(heroSection!).getByRole("link", {
      name: /Falar no WhatsApp/i,
    });
    expect(productsSection!.contains(heroWhatsappLink)).toBe(false);
  });

  it("com seções apenas inativas (isActive: false) renderiza o estado vazio e seu botão Falar no WhatsApp em #produtos (#734)", async () => {
    mockGetDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ sections: [createNaturaSection(false)] }),
    } as never);

    const jsx = await NaturaPage();
    const { container } = render(jsx);

    const productsSection = container.querySelector<HTMLElement>("#produtos");
    expect(productsSection).not.toBeNull();

    expect(
      within(productsSection!).getByRole("heading", {
        level: 3,
        name: /Nenhum produto publicado nesta vitrine no momento/i,
      })
    ).toBeTruthy();

    const emptyLink = within(productsSection!).getByRole("link", {
      name: /Falar no WhatsApp/i,
    });
    expect(emptyLink.getAttribute("href")).toBe(
      storeWhatsAppUrl(undefined, pageHelloText(`${SITE_URL}/natura`))
    );
    expect(emptyLink.getAttribute("target")).toBe("_blank");
    expect(emptyLink.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("renderiza mapa com faixa visível z-20 acima do iframe, fallback aria-hidden e link Como chegar abaixo (#731)", async () => {
    const jsx = await NaturaPage();
    const { container } = render(jsx);

    const iframe = container.querySelector("iframe");
    const fallback = container.querySelector('[data-map-layer="fallback"]');
    const bar = container.querySelector('[data-map-layer="bar"]');

    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute("title")).toBe(DEFAULT_STORE_MAP_TITLE);
    expect(iframe?.getAttribute("src")).toBe(storeMapsEmbedUrl(15));
    expect(iframe?.className).toContain("grayscale");

    expect(screen.getAllByText(STORE_ADDRESS_LINE).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(STORE_MAP_SHORT_ADDRESS)).toBeTruthy();
    expect(bar?.className).toContain("z-20");
    expect(fallback?.getAttribute("aria-hidden")).toBe("true");
    expect(fallback?.querySelector("a, button, [tabindex]")).toBeNull();

    const openMapLink = screen.getByRole("link", { name: /Abrir no mapa/i });
    expect(bar?.contains(openMapLink)).toBe(true);
    expect(openMapLink.getAttribute("href")).toBe(STORE_MAPS_URL);
    expect(openMapLink.getAttribute("target")).toBe("_blank");
    expect(openMapLink.getAttribute("rel")).toBe("noopener noreferrer");

    const directionsLink = screen.getByRole("link", { name: /Como chegar/i });
    expect(directionsLink.getAttribute("href")).toBe(STORE_MAPS_URL);
    expect(directionsLink.getAttribute("target")).toBe("_blank");
    expect(directionsLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(iframe?.parentElement?.contains(directionsLink)).toBe(false);
  });
});
