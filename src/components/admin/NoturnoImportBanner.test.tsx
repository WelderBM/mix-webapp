// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const { getDocMock } = vi.hoisted(() => ({ getDocMock: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ doc: vi.fn(), getDoc: getDocMock }));

import { NoturnoImportBanner } from "./NoturnoImportBanner";

const DAY = 24 * 60 * 60 * 1000;
const snap = (data: unknown) => ({ data: () => data });

describe("NoturnoImportBanner (#416)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("nunca importado: mostra o aviso e o link para importar", async () => {
    getDocMock.mockResolvedValue(snap(undefined));
    render(<NoturnoImportBanner />);
    expect(await screen.findByText("Hora de atualizar o estoque")).toBeTruthy();
    expect(screen.getByText(/ainda não foi importado/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Importar agora" }).getAttribute("href")).toBe(
      "/admin/lancamento/importar"
    );
  });

  it("mantém o título e a descrição no status e o link fora dele (#966)", async () => {
    getDocMock.mockResolvedValue(snap(undefined));
    render(<NoturnoImportBanner />);

    const status = await screen.findByRole("status");
    const link = screen.getByRole("link", { name: "Importar agora" });
    expect(status.textContent).toContain("Hora de atualizar o estoque");
    expect(status.textContent).toContain("ainda não foi importado");
    expect(status.contains(link)).toBe(false);
  });

  it("importado dentro do período: não mostra nada", async () => {
    getDocMock.mockResolvedValue(snap({ lastImportedAt: { seconds: (Date.now() - DAY / 2) / 1000 } }));
    const { container } = render(<NoturnoImportBanner periodDays={2} />);
    await waitFor(() => expect(getDocMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });

  it("vencido: diz há quantos dias foi a última importação", async () => {
    getDocMock.mockResolvedValue(snap({ lastImportedAt: { seconds: (Date.now() - 3 * DAY - 1000) / 1000 } }));
    render(<NoturnoImportBanner periodDays={2} />);
    expect(await screen.findByText(/há 3 dias/)).toBeTruthy();
  });

  it("leitura falhou: não mostra aviso falso", async () => {
    getDocMock.mockImplementation(async () => {
      throw new Error("sem rede");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(<NoturnoImportBanner />);
    await waitFor(() => expect(getDocMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(container.textContent).toBe("");
  });

  it("compacta o aviso em linha no celular e preserva o layout md+ (#740)", async () => {
    getDocMock.mockResolvedValue(snap(undefined));
    render(<NoturnoImportBanner />);

    const banner = (await screen.findByRole("link", { name: "Importar agora" })).parentElement!;
    expect(banner.classList.contains("flex-row")).toBe(true);
    expect(banner.classList.contains("flex-col")).toBe(false);
    expect(banner.classList.contains("items-center")).toBe(true);
    expect(banner.classList.contains("justify-between")).toBe(true);
    expect(banner.classList.contains("p-3")).toBe(true);
    expect(banner.classList.contains("md:p-4")).toBe(true);
    expect(banner.classList.contains("md:gap-3")).toBe(true);

    const title = screen.getByText("Hora de atualizar o estoque");
    expect(title.classList.contains("text-sm")).toBe(true);
    expect(title.classList.contains("leading-tight")).toBe(true);
    expect(title.classList.contains("md:text-base")).toBe(true);
    expect(title.classList.contains("md:leading-normal")).toBe(true);

    const description = screen.getByText(/ainda não foi importado/);
    expect(description.classList.contains("text-xs")).toBe(true);
    expect(description.classList.contains("leading-snug")).toBe(true);
    expect(description.classList.contains("md:text-sm")).toBe(true);
    // Restaura o line-height desktop de text-sm (20px = leading-5) anterior ao #744 (#745).
    expect(description.classList.contains("md:leading-5")).toBe(true);
    expect(description.classList.contains("md:leading-normal")).toBe(false);

    const cta = screen.getByRole("link", { name: "Importar agora" });
    expect(cta.getAttribute("href")).toBe("/admin/lancamento/importar");
    expect(cta.classList.contains("min-h-11")).toBe(true);
    expect(cta.classList.contains("shrink-0")).toBe(true);
    expect(cta.classList.contains("w-full")).toBe(false);
    expect(cta.classList.contains("px-3")).toBe(true);
    expect(cta.classList.contains("text-xs")).toBe(true);
    expect(cta.classList.contains("md:px-4")).toBe(true);
    expect(cta.classList.contains("md:text-base")).toBe(true);
  });
});
