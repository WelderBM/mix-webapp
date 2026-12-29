// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { DEFAULT_STORE_WHATSAPP } from "@/lib/whatsapp";
import { getStoreWhatsAppNumber } from "@/lib/storeWhatsAppServer";
import * as SobrePageModule from "./page";
import SobrePage, { revalidate } from "./page";

vi.mock("@/lib/storeWhatsAppServer", () => ({
  getStoreWhatsAppNumber: vi.fn().mockResolvedValue(undefined),
}));

const mockGetStoreWhatsAppNumber = vi.mocked(getStoreWhatsAppNumber);

describe("SobrePage", () => {
  beforeEach(() => {
    mockGetStoreWhatsAppNumber.mockReset();
    mockGetStoreWhatsAppNumber.mockResolvedValue(undefined);
  });

  it("mostra fatos conhecidos da loja e o aviso de marcas de terceiros", async () => {
    const jsx = await SobrePage();
    render(jsx);
    expect(
      screen.getByRole("heading", { level: 1, name: /Sobre a Mix Novidades/i })
    ).toBeTruthy();
    expect(screen.getByText(/mais de 23 anos/i)).toBeTruthy();
    expect(screen.getByText(/desde 2003/i)).toBeTruthy();
    expect(screen.queryByText(/22 anos/i)).toBeNull();
    expect(SobrePageModule.metadata.description).toMatch(/mais de 23 anos/i);
    expect(SobrePageModule.metadata.description).not.toMatch(/22 anos/i);
    expect(screen.getByText(/Rua Pedro Aldemar Bantim, 945/)).toBeTruthy();
    expect(screen.getByText(/69314-543/)).toBeTruthy();
    expect(screen.getByText(/\+55 95 98424-4194/)).toBeTruthy();
    expect(screen.getByText(/Seg a Sáb: 08:00 às 19:00/)).toBeTruthy();
    expect(screen.getByText(/Domingo: 09:00 às 13:00/)).toBeTruthy();
    expect(
      screen.getByText(/sem afiliação, patrocínio ou endosso oficial/i)
    ).toBeTruthy();
    expect(screen.getByText(/loja de família/i)).toBeTruthy();
    expect(screen.getByText(/Welder, é quem cuida da divulgação/i)).toBeTruthy();
    // CNPJ e razão social confirmados pelo Welder em 11/12/2026.
    expect(screen.getByText(/F Rocha Barroso/)).toBeTruthy();
    expect(screen.getByText(/05\.796\.063\/0001-10/)).toBeTruthy();
  });

  it("usa ISR com revalidate = 600 e sem force-dynamic (#597)", () => {
    expect(revalidate).toBe(600);
    expect("dynamic" in SobrePageModule).toBe(false);
  });

  it("usa o WhatsApp configurado em settings/general nos links e cai no padrão quando ausente (#597)", async () => {
    mockGetStoreWhatsAppNumber.mockResolvedValueOnce("+55 (95) 99999-0000");
    const customJsx = await SobrePage();
    const { unmount } = render(customJsx);
    const customLinks = screen
      .getAllByRole("link")
      .filter((link) => (link.getAttribute("href") ?? "").startsWith("https://wa.me/"));
    expect(customLinks.length).toBe(2);
    for (const link of customLinks) {
      expect(link.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/5595999990000\?/);
    }
    unmount();

    const fallbackJsx = await SobrePage();
    render(fallbackJsx);
    const fallbackLinks = screen
      .getAllByRole("link")
      .filter((link) => (link.getAttribute("href") ?? "").startsWith("https://wa.me/"));
    expect(fallbackLinks.length).toBe(2);
    for (const link of fallbackLinks) {
      expect(link.getAttribute("href")).toMatch(
        new RegExp(`^https://wa\\.me/${DEFAULT_STORE_WHATSAPP}\\?`)
      );
    }
  });
});
