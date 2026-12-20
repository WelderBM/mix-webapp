import { describe, expect, it } from "vitest";
import { clampMeters, formatMeters, stepMeters } from "./meters";

describe("formatMeters", () => {
  it("usa vírgula e omite zeros desnecessários", () => {
    expect(formatMeters(2)).toBe("2");
    expect(formatMeters(1.5)).toBe("1,5");
    expect(formatMeters(0.75)).toBe("0,75");
    expect(formatMeters(0.5)).toBe("0,5");
  });

  it("arredonda a duas casas e elimina resíduos de ponto flutuante", () => {
    expect(formatMeters(1.236)).toBe("1,24");
    expect(formatMeters(0.1 + 0.2)).toBe("0,3");
  });

  it("usa a metragem mínima para valores não finitos", () => {
    expect(formatMeters(NaN)).toBe("0,5");
    expect(formatMeters(Infinity)).toBe("0,5");
    expect(formatMeters(-Infinity)).toBe("0,5");
  });
});

describe("stepMeters", () => {
  it("anda de 0,5 em 0,5", () => {
    expect(stepMeters(1, 1)).toBe(1.5);
    expect(stepMeters(1.5, -1)).toBe(1);
  });

  it("arredonda valor quebrado no primeiro toque", () => {
    expect(stepMeters(0.75, 1)).toBe(1);
    expect(stepMeters(0.75, -1)).toBe(0.5);
    expect(stepMeters(1.2, 1)).toBe(1.5);
    expect(stepMeters(1.2, -1)).toBe(1);
  });

  it("não desce abaixo de 0,5 m (o menos não remove o item)", () => {
    expect(stepMeters(0.5, -1)).toBe(0.5);
    expect(stepMeters(0.3, -1)).toBe(0.5);
  });

  it("respeita o estoque", () => {
    expect(stepMeters(9.5, 1, 10)).toBe(10);
    expect(stepMeters(10, 1, 10)).toBe(10);
    // Acima do estoque (duas adições somadas): o "+" não diminui.
    expect(stepMeters(6, 1, 3.3)).toBe(6);
  });
});

describe("clampMeters", () => {
  it("corrige digitação inválida", () => {
    expect(clampMeters(Number.NaN)).toBe(0.5);
    expect(clampMeters(0.2)).toBe(0.5);
    expect(clampMeters(0)).toBe(0.5);
    expect(clampMeters(30, 25)).toBe(25);
    expect(clampMeters(0.75)).toBe(0.75);
  });
});
