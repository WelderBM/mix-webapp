// @vitest-environment happy-dom
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const { getDocMock } = vi.hoisted(() => ({ getDocMock: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db: unknown, col: string, id: string) => `${col}/${id}`),
  getDoc: getDocMock,
}));
vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (sel: (s: unknown) => unknown) => sel({ settings: { whatsappNumber: "5595984244194" } }),
}));

import { EmptySearchHelp, resetCatalogHintsCache } from "./EmptySearchHelp";

const names = ["Fita cetim azul 22mm", "Fita cetim azul 10mm", "Papel seda azul", "Fita gorgurao rosa"];
const hintsDoc = (list: string[]) => ({ exists: () => true, data: () => ({ names: list }) });

const waText = () =>
  decodeURIComponent((screen.getByRole("link") as HTMLAnchorElement).href.split("?text=")[1]);

beforeEach(() => {
  vi.clearAllMocks();
  resetCatalogHintsCache();
  sessionStorage.clear();
  getDocMock.mockResolvedValue(hintsDoc(names));
});
afterEach(() => sessionStorage.clear());

describe("EmptySearchHelp (#477)", () => {
  it("exibe o convite inicial e as sugestões na mesma região de status", async () => {
    const mounted = vi.fn();
    render(
      <Profiler id="help" onRender={(_, phase) => {
        if (phase === "mount") {
          const status = screen.getByRole("status");
          mounted(status, status.textContent);
        }
      }}>
        <EmptySearchHelp query="cetim azul" family="fita" />
      </Profiler>,
    );
    const status = screen.getByRole("status");
    expect(mounted).toHaveBeenCalledWith(status, "");
    expect(status.textContent).toBe("Não encontramos “cetim azul” no site. Talvez a gente tenha na loja:");
    expect(status.contains(screen.getByRole("link"))).toBe(false);
    await waitFor(() => expect(status.textContent).toMatch(/podemos verificar/));
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toContain("Fita cetim azul 22mm");
    expect(status.textContent).toContain("Fita cetim azul 10mm");
  });

  it("com item parecido na fila: 'podemos verificar' e até 3 nomes só da família", async () => {
    render(<EmptySearchHelp query="cetim azul" family="fita" />);
    expect(await screen.findByText("Fita cetim azul 22mm")).toBeTruthy();
    expect(screen.getByText("Fita cetim azul 10mm")).toBeTruthy();
    expect(screen.queryByText("Papel seda azul")).toBeNull();
    expect(screen.getByText(/podemos verificar na loja física/, { selector: "strong" })).toBeTruthy();
    expect(screen.queryByText(/temos/i)).toBeNull();
    expect(waText()).toContain('Procurei "cetim azul"');
    expect(waText()).toContain("Fita cetim azul 22mm");
  });

  it("sem nada parecido: convite genérico com o termo buscado", async () => {
    render(<EmptySearchHelp query="xadrez" family="fita" />);
    await waitFor(() => expect(getDocMock).toHaveBeenCalledTimes(1));
    expect(screen.getByText(/Não encontramos “xadrez” no site/, { selector: "p:not([role])" })).toBeTruthy();
    expect(waText()).toBe('Oi! Procurei "xadrez" no site e não achei. Vocês podem verificar se tem na loja?');
  });

  it("lê o índice uma vez só por visita", async () => {
    const { rerender } = render(<EmptySearchHelp query="cetim" family="fita" />);
    await screen.findByText("Fita cetim azul 22mm");
    rerender(<EmptySearchHelp query="gorgurao" family="fita" />);
    expect(await screen.findByText("Fita gorgurao rosa")).toBeTruthy();
    expect(getDocMock).toHaveBeenCalledTimes(1);
  });

  it("sem termo não lê nada nem mostra nada", () => {
    const { container } = render(<EmptySearchHelp query="  " family="fita" />);
    expect(container.innerHTML).toBe("");
    expect(getDocMock).not.toHaveBeenCalled();
  });

  it("falha na leitura cai no convite genérico", async () => {
    getDocMock.mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<EmptySearchHelp query="cetim" family="fita" />);
    await waitFor(() => expect(getDocMock).toHaveBeenCalled());
    expect(screen.getByText(/Não encontramos “cetim” no site/, { selector: "p:not([role])" })).toBeTruthy();
  });

  it.each([["{}"], ['[null]'], ["quebrado"]])("cache inválido %s: descarta e relê o Firestore", async (raw) => {
    sessionStorage.setItem("mix-catalog-hints", raw);
    render(<EmptySearchHelp query="cetim" family="fita" />);
    expect(await screen.findByText("Fita cetim azul 22mm")).toBeTruthy();
    expect(getDocMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(sessionStorage.getItem("mix-catalog-hints")!)).toEqual(names);
  });

  it("documento com item que não é texto: usa só os textos", async () => {
    getDocMock.mockResolvedValueOnce(hintsDoc([null, 42, "Fita cetim lilas"] as never));
    render(<EmptySearchHelp query="cetim" family="fita" />);
    expect(await screen.findByText("Fita cetim lilas")).toBeTruthy();
  });
});
