// @vitest-environment happy-dom
import { describe, expect, it, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { StockNote } from "./StockNote";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("StockNote (#460)", () => {
  it("anuncia apenas o texto de estoque e mantém o link do WhatsApp fora da região viva", async () => {
    render(<StockNote checkedAt={null} question="q" />);
    const status = await screen.findByText("Confirme a disponibilidade no WhatsApp.", { selector: "p" });
    const link = screen.getByRole("link", { name: /Perguntar no WhatsApp/ });
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(link.closest("[aria-live]")).toBeNull();
  });

  it("importação recente: diz que o estoque foi conferido e oferece o WhatsApp", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T19:00:00Z"));
    render(<StockNote checkedAt="2026-11-29T12:00:00Z" freshDays={2} question="Oi! Vocês têm Fita X disponível?" />);
    expect(await screen.findByText(/Estoque conferido hoje/)).toBeTruthy();
    const link = screen.getByRole("link", { name: /Perguntar no WhatsApp/ });
    expect(decodeURIComponent(link.getAttribute("href") ?? "")).toContain("Fita X");
  });

  it("importação velha ou ausente: não afirma estoque", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T19:00:00Z"));
    render(<StockNote checkedAt="2026-11-20T12:00:00Z" freshDays={2} question="q" />);
    expect(await screen.findByText("Confirme a disponibilidade no WhatsApp.")).toBeTruthy();
    expect(screen.queryByText(/Estoque conferido/)).toBeNull();
    cleanup();
    render(<StockNote checkedAt={null} question="q" />);
    expect(await screen.findByText("Confirme a disponibilidade no WhatsApp.")).toBeTruthy();
  });

  it("produto esgotado não diz 'estoque conferido'", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T19:00:00Z"));
    render(<StockNote checkedAt="2026-11-29T12:00:00Z" freshDays={2} question="q" soldOut />);
    expect(await screen.findByText("Confirme a disponibilidade no WhatsApp.")).toBeTruthy();
  });
});
