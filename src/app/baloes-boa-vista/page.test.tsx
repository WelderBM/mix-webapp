// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  STORE_ADDRESS_LINE,
  STORE_MAPS_URL,
  storeMapsEmbedUrl,
} from "@/lib/storeAddress";
import {
  DEFAULT_STORE_MAP_TITLE,
  STORE_MAP_SHORT_ADDRESS,
} from "@/components/layout/StoreMapEmbed";
import { DEFAULT_STORE_WHATSAPP } from "@/lib/whatsapp";
import { getStoreWhatsAppNumber } from "@/lib/storeWhatsAppServer";
import * as BaloesPageModule from "./page";
import BaloesBoaVistaPage, { revalidate } from "./page";

vi.mock("@/lib/storeWhatsAppServer", () => ({
  getStoreWhatsAppNumber: vi.fn().mockResolvedValue(undefined),
}));

const mockGetStoreWhatsAppNumber = vi.mocked(getStoreWhatsAppNumber);

describe("BaloesBoaVistaPage", () => {
  afterEach(cleanup);

  beforeEach(() => {
    mockGetStoreWhatsAppNumber.mockReset();
    mockGetStoreWhatsAppNumber.mockResolvedValue(undefined);
  });

  it("renders the hero heading without throwing", async () => {
    const jsx = await BaloesBoaVistaPage();
    render(jsx);
    expect(
      screen.getByRole("heading", { level: 1, name: /Balões em Boa Vista/i })
    ).toBeTruthy();
  });

  it("não usa banco de imagem no hero nem bg-cover e mantém apenas foto real da loja", async () => {
    const jsx = await BaloesBoaVistaPage();
    const { container } = render(jsx);

    // Sem imagem de fundo em CSS ("bg-cover") e sem banco de imagem no hero.
    expect(container.innerHTML).not.toContain("bg-cover");
    expect(container.innerHTML).not.toContain("images.unsplash.com");
    expect(container.querySelector("section")?.querySelector("img")).toBeNull();

    const storeImg = container.querySelector("img");
    expect(storeImg).not.toBeNull();
    expect(storeImg?.src).toContain("loja-fachada.webp");
  });

  it("usa ISR com revalidate = 600 e sem force-dynamic (#597)", () => {
    expect(revalidate).toBe(600);
    expect("dynamic" in BaloesPageModule).toBe(false);
  });

  it("usa o WhatsApp configurado em settings/general e cai no padrão quando ausente (#597)", async () => {
    mockGetStoreWhatsAppNumber.mockResolvedValueOnce("+55 (95) 99999-0000");
    const customJsx = await BaloesBoaVistaPage();
    const { unmount } = render(customJsx);
    expect(
      screen.getByRole("link", { name: /Falar no WhatsApp/i }).getAttribute("href")
    ).toMatch(/^https:\/\/wa\.me\/5595999990000\?/);
    unmount();

    const fallbackJsx = await BaloesBoaVistaPage();
    render(fallbackJsx);
    expect(
      screen.getByRole("link", { name: /Falar no WhatsApp/i }).getAttribute("href")
    ).toMatch(new RegExp(`^https://wa\\.me/${DEFAULT_STORE_WHATSAPP}\\?`));
  });

  it("renderiza mapa com faixa visível z-20 acima do iframe, fallback aria-hidden e link Como chegar abaixo (#731)", async () => {
    const jsx = await BaloesBoaVistaPage();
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
