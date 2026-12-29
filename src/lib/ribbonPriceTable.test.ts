import { describe, expect, it } from "vitest";
import { ribbonPriceTier, ribbonSizeInTable } from "./ribbonPriceTable";

describe("ribbonPriceTier", () => {
  it.each(["Lisa", "lisa", " Lisa ", "LISA", "Lísa"])("reconhece %j como lisa em 16x50", (finish) => {
    expect(ribbonPriceTier(16, 50, finish)?.rollPrice).toBe(10);
  });

  it.each(["Glitter", "glitter"])("reconhece %j em 32x25", (finish) => {
    expect(ribbonPriceTier(32, 25, finish)?.rollPrice).toBe(20);
  });

  it.each(["Nacarado", "Nacorado", "nacorado"])("inclui %j na faixa listrada em 18x25", (finish) => {
    expect(ribbonPriceTier(18, 25, finish)).toMatchObject({ key: "listrada", rollPrice: 12 });
  });

  it("preserva os preços normal e à vista em 32x100", () => {
    expect(ribbonPriceTier(32, 100, "Decorada")).toMatchObject({ rollPrice: 44, cashRollPrice: 42 });
  });

  it.each(["Textura", "", "  ", null, undefined])("usa o resto para %j em 16x50", (finish) => {
    expect(ribbonPriceTier(16, 50, finish)?.rollPrice).toBe(15);
  });

  it.each(["Textura", "", "  ", null, undefined])("não sugere preço para %j em 32x25", (finish) => {
    expect(ribbonPriceTier(32, 25, finish)).toBeNull();
  });

  it("não sugere preço fora da tabela", () => {
    expect(ribbonPriceTier(99, 99, "Lisa")).toBeNull();
  });
});

describe("ribbonSizeInTable", () => {
  it("distingue medidas cadastradas das ausentes", () => {
    expect(ribbonSizeInTable(16, 50)).toBe(true);
    expect(ribbonSizeInTable(99, 99)).toBe(false);
  });
});
