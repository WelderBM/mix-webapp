import { describe, expect, it } from "vitest";
import { looksAutoNamed, ribbonDisplayName, ribbonNameParts } from "./ribbonName";

// Nomes reais do banco de produção (29/11) e o comprimento de cada rolo.
const CASES: [string, number, string | undefined, string][] = [
  ["Fita Maxi 32mm Nova Eva Lilas", 100, "Decorada", "Fita Nova Eva Lilás 32mm × 100m"],
  ["Fita Maxi 32mm Select Vermelho", 50, "Lisa", "Fita Select Vermelho 32mm × 50m"],
  ["Fita Maxi 16mm FM 100L Azul Claro", 50, "Lisa", "Fita FM 100L Azul Claro 16mm × 50m"],
  ["Fita Maxi 32mm FM 03D Azul Petroleo/ouro", 100, "Decorada", "Fita FM 03D Azul Petróleo/Ouro 32mm × 100m"],
  ["Fita Master 32mm Xingo Azul Royal", 100, "Lisa", "Fita Lisa Azul Royal 32mm × 100m"],
  ["Fita Master 32mm Xingo Azul Royal p/ metro", 100, "Lisa", "Fita Lisa Azul Royal 32mm × 100m p/ metro"],
  ["Fita Maxi 32mm Line Azul Marinho/ouro P Metro", 100, "Decorada", "Fita Line Azul Marinho/Ouro 32mm × 100m p/ metro"],
  ["Fita Plástica 32mm Cromus Glitter Azul Claro", 25, "Glitter", "Fita Glitter Azul Claro 32mm × 25m"],
  ["Fita Plástica 32mm Cromus Vermelho (cód. 13915)", 25, "Lisa", "Fita Lisa Vermelho 32mm × 25m"],
  ["Fita Maxi 32mm Paperlook Jardim De Carinho Nude", 100, "Paper Look", "Fita Paper Look Jardim de Carinho Nude 32mm × 100m"],
  ["Fita Maxi 16mm Paperlook Para Alguem Especial Barbante", 50, "Paper Look", "Fita Paper Look Para Alguém Especial Barbante 16mm × 50m"],
  ["Fita Maxi 16mm Pra Te Ver Sorrir Rosa Po/rose", 50, "Decorada", "Fita Pra Te Ver Sorrir Rosa Pó/Rose 16mm × 50m"],
];

describe("ribbonDisplayName (#455)", () => {
  it.each(CASES)("%s", (name, meters, sub, expected) => {
    expect(ribbonDisplayName(name, meters, sub)).toBe(expected);
  });

  it("também lê a DESCRICAO do Noturno", () => {
    expect(ribbonDisplayName("FITA MAXI NOVA EVA 32MMX100 LILAS", 100, "Decorada")).toBe(
      "Fita Nova Eva Lilás 32mm × 100m"
    );
  });

  it("sem comprimento conhecido fica só a largura", () => {
    expect(ribbonDisplayName("Fita Maxi 32mm Select Ouro", undefined, "Lisa")).toBe("Fita Select Ouro 32mm");
  });

  it("separa p/ metro e largura", () => {
    expect(ribbonNameParts("Fita Maxi 32mm Line Lilas P Metro")).toEqual({ label: "Line Lilás", widthMm: 32, perMeter: true });
  });

  it("reconhece o nome no padrão antigo gerado pelo sistema", () => {
    expect(looksAutoNamed("Fita Maxi 32mm Rosa")).toBe(true);
    expect(looksAutoNamed("Fita Plástica 32mm Cromus Ouro")).toBe(true);
    expect(looksAutoNamed("Fita rosa da vitrine")).toBe(false);
  });

  it("parêntese que não é marca fica no nome (revisão do #468)", () => {
    expect(ribbonDisplayName("Fita Maxi 32mm Rosa Bebê (claro)", 100, "Lisa")).toContain("(claro)");
    expect(ribbonDisplayName("Fita Lisa Verde Escuro 32mm × 100m (Xingo)", 100, "Lisa")).toBe("Fita Lisa Verde Escuro 32mm × 100m");
  });
});
