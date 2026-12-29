// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { STORE_MAPS_URL } from "@/lib/storeAddress";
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
    const linkName = "Falar no WhatsApp (abre em nova aba)";
    mockGetStoreWhatsAppNumber.mockResolvedValueOnce("+55 (95) 99999-0000");
    const customJsx = await BaloesBoaVistaPage();
    const { unmount } = render(customJsx);
    expect(
      screen.getByRole("link", { name: linkName }).getAttribute("href")
    ).toMatch(/^https:\/\/wa\.me\/5595999990000\?/);
    unmount();

    const fallbackJsx = await BaloesBoaVistaPage();
    render(fallbackJsx);
    expect(
      screen.getByRole("link", { name: linkName }).getAttribute("href")
    ).toMatch(new RegExp(`^https://wa\\.me/${DEFAULT_STORE_WHATSAPP}\\?`));
  });

  it("não duplica o mapa da loja nem o botão Como chegar na página (#768)", async () => {
    const jsx = await BaloesBoaVistaPage();
    const { container } = render(jsx);

    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector("[data-map-layer]")).toBeNull();
    expect(
      screen.queryByRole("heading", { name: /Venha nos visitar/i })
    ).toBeNull();
    expect(screen.queryByRole("link", { name: /Abrir no mapa/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Como chegar/i })).toBeNull();
    const mapLinks = Array.from(container.querySelectorAll("a")).filter(
      (link) => link.getAttribute("href") === STORE_MAPS_URL
    );
    expect(mapLinks).toHaveLength(0);
  });
});
