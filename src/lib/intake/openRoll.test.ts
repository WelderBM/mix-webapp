import { describe, expect, it } from "vitest";
import { openRollEstimate, openRollLabel } from "./openRoll";

// Casos da planilha do Noturno de 20/10 (#436).
describe("openRollEstimate (#436)", () => {
  it("estoque fora de múltiplo do rolo: fechados + metros abertos", () => {
    expect(openRollEstimate("FITA DEC CETIM C/H EU TE AMO ROSE 21,5MMX10M", 22.47)).toEqual({ closedRolls: 2, openMeters: 2.47 });
    expect(openRollLabel({ closedRolls: 2, openMeters: 2.47 })).toBe("Provável rolo aberto (~2,47 m)");
  });

  it("múltiplo exato do rolo: só fechados, sem alerta", () => {
    expect(openRollEstimate("FITA NT JUTA 05.0 CM C/12UN 2 METROS", 10)).toBeNull();
    expect(openRollEstimate("FITA MAXI 32MMX100M LILAS", 300)).toBeNull();
  });

  it("sem tamanho do rolo no nome: estoque quebrado indica rolo aberto, sem metros", () => {
    expect(openRollEstimate("FITA CETIM MARROM", 7.48)).toEqual({ closedRolls: null, openMeters: null });
    expect(openRollLabel({ closedRolls: null, openMeters: null })).toBe("Provável rolo aberto");
    expect(openRollEstimate("FITA CETIM MARROM", 7)).toBeNull();
  });

  it("estoque zero ou negativo não alerta", () => {
    expect(openRollEstimate("FITA CETIM 10MMX10M", 0)).toBeNull();
  });

  it("fita plástica contada em rolos (inteiro < rolo) não alerta; meio rolo sim", () => {
    expect(openRollEstimate("FITA MAXI 32MMX100M LILAS", 3)).toBeNull();
    expect(openRollEstimate("FITA MAXI MODERN LOVE 32MMX100M ROSE/OURO", 0.5)).toEqual({ closedRolls: 0, openMeters: 50 });
    expect(openRollEstimate("FITA MAXI 32MMX100M LILAS", 12)).toBeNull();
    expect(openRollEstimate("FITA CETIM 10MMX10M", 25)).toEqual({ closedRolls: 2, openMeters: 5 });
  });

  it("nome com acento também é fita plástica (revisão do #471)", () => {
    expect(openRollEstimate("FITA PLÁSTICA 32MMX100M AZUL", 2.5)).toEqual({ closedRolls: 2, openMeters: 50 });
  });
});
