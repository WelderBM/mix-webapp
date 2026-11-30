import { describe, expect, it } from "vitest";
import { DEFAULT_STOCK_FRESH_DAYS, stockFreshDays, stockFreshness } from "./stockFreshness";

const HOUR = 60 * 60 * 1000;
// 29/11/2026 15:00 em Boa Vista (UTC-4) = 19:00 UTC.
const now = Date.UTC(2026, 10, 29, 19, 0);

describe("stockFreshness (#460)", () => {
  it("sem importação conhecida não afirma nada", () => {
    expect(stockFreshness(null, 2, now)).toEqual({ kind: "unknown" });
  });

  it("importado hoje (horário de Boa Vista)", () => {
    // 29/11 08:00 em Boa Vista
    expect(stockFreshness(Date.UTC(2026, 10, 29, 12, 0), 2, now)).toEqual({ kind: "fresh", when: "hoje" });
  });

  it("ontem conta pelo calendário de Boa Vista, não pelo UTC", () => {
    // 28/11 23:30 em Boa Vista = 29/11 03:30 UTC: já é 29 em UTC, mas é ontem na loja.
    expect(stockFreshness(Date.UTC(2026, 10, 29, 3, 30), 2, now)).toEqual({ kind: "fresh", when: "ontem" });
  });

  it("dentro do prazo, mas há mais de 1 dia: mostra a data", () => {
    const checked = now - 40 * HOUR; // 27/11 23:00 em Boa Vista
    expect(stockFreshness(checked, 2, now)).toEqual({ kind: "fresh", when: "em 27/11" });
  });

  it("passou do prazo configurado: não afirma nada", () => {
    expect(stockFreshness(now - 49 * HOUR, 2, now)).toEqual({ kind: "unknown" });
    expect(stockFreshness(now - 49 * HOUR, 3, now).kind).toBe("fresh");
  });

  it("data no futuro (relógio errado) não vira afirmação", () => {
    expect(stockFreshness(now + HOUR, 2, now)).toEqual({ kind: "unknown" });
  });

  it("prazo inválido cai no padrão de 2 dias", () => {
    expect(DEFAULT_STOCK_FRESH_DAYS).toBe(2);
    expect(stockFreshDays(undefined)).toBe(2);
    expect(stockFreshDays(0)).toBe(2);
    expect(stockFreshDays("5")).toBe(2);
    expect(stockFreshDays(4)).toBe(4);
  });
});
