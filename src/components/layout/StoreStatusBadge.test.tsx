// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { StoreStatusBadge } from "./StoreStatusBadge";

// Regressão do PR #604: o badge usava texto translúcido (text-green-500 sobre
// green-500/10, text-yellow-500…) que reprovava contraste AA no fundo claro.
// Boa Vista = UTC-4; quarta-feira 09/12/2026, loja das 08:00 às 19:00.

function badgeAt(isoUtc: string) {
  vi.setSystemTime(new Date(isoUtc));
  render(<StoreStatusBadge />);
  return screen.getByText(/Aberto|Fecha|Abre/).parentElement as HTMLElement;
}

function classes(el: HTMLElement) {
  return el.className.split(/\s+/);
}

const LOW_CONTRAST = [
  "text-green-500",
  "text-yellow-500",
  "bg-green-500/10",
  "bg-yellow-500/10",
  "bg-slate-800",
  "text-slate-300",
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("StoreStatusBadge — contraste AA (#604)", () => {
  it("aberto: verde escuro sobre fundo claro", () => {
    const badge = badgeAt("2026-12-09T18:00:00Z"); // 14:00 em Boa Vista
    expect(screen.getByText("Aberto até às 19:00")).toBeTruthy();
    expect(classes(badge)).toEqual(expect.arrayContaining(["bg-green-50", "text-green-800", "border-green-200"]));
    for (const c of LOW_CONTRAST) expect(classes(badge)).not.toContain(c);
  });

  it("fecha em breve: âmbar escuro sobre fundo claro", () => {
    const badge = badgeAt("2026-12-09T22:30:00Z"); // 18:30 em Boa Vista
    expect(screen.getByText("Fecha em breve às 19:00")).toBeTruthy();
    expect(classes(badge)).toEqual(expect.arrayContaining(["bg-amber-50", "text-amber-800", "border-amber-200"]));
    for (const c of LOW_CONTRAST) expect(classes(badge)).not.toContain(c);
  });

  it("fechado: cinza escuro sobre fundo claro e próxima abertura", () => {
    const badge = badgeAt("2026-12-10T00:00:00Z"); // 20:00 de quarta em Boa Vista
    expect(screen.getByText("Abre Amanhã às 08:00")).toBeTruthy();
    expect(classes(badge)).toEqual(expect.arrayContaining(["bg-slate-100", "text-slate-700", "border-slate-300"]));
    for (const c of LOW_CONTRAST) expect(classes(badge)).not.toContain(c);
  });

  it("tooltip mostra os horários com título legível", () => {
    badgeAt("2026-12-09T18:00:00Z");
    const title = screen.getByText("Horário de Funcionamento");
    expect(classes(title)).toContain("text-slate-400");
    expect(classes(title)).not.toContain("text-slate-500");
    expect(screen.getByText("Seg a Sáb")).toBeTruthy();
    expect(screen.getByText("08:00 - 19:00")).toBeTruthy();
    expect(screen.getByText("Domingo")).toBeTruthy();
    expect(screen.getByText("09:00 - 13:00")).toBeTruthy();
  });
});

describe("StoreStatusBadge — acessibilidade (#906)", () => {
  it("permite focar o selo pelo teclado e associa os horários à descrição", () => {
    const badge = badgeAt("2026-12-09T18:00:00Z");
    const tooltip = screen.getByRole("tooltip");

    expect(badge.tabIndex).toBe(0);
    expect(badge.contains(tooltip)).toBe(false);
    expect(tooltip.parentElement).toBe(badge.parentElement);
    expect(tooltip.id).not.toBe("");
    expect(badge.getAttribute("aria-describedby")).toBe(tooltip.id);
    expect(tooltip.textContent).toContain("Horário de Funcionamento");
  });

  it("revela o tooltip quando o selo recebe foco", () => {
    const badge = badgeAt("2026-12-09T18:00:00Z");
    const wrapper = badge.parentElement as HTMLElement;
    expect(wrapper.tabIndex).toBe(-1);
    expect(classes(wrapper)).toContain("group");
    expect(classes(screen.getByRole("tooltip"))).toEqual(
      expect.arrayContaining([
        "group-hover:opacity-100",
        "group-hover:visible",
        "group-focus-within:opacity-100",
        "group-focus-within:visible",
      ]),
    );
  });

  it("oculta o relógio decorativo dos leitores de tela", () => {
    const badge = badgeAt("2026-12-09T18:00:00Z");
    expect(badge.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });
});
