import { describe, expect, it } from "vitest";
import { RIBBON_SUBCATEGORIES, ribbonSubcategory, ribbonTaxonomy } from "./ribbonSubcategory";

// Nomes reais do banco de produção (29/11), um ou mais por linha da tabela do #453.
const CASES: [string, string][] = [
  ["Fita Maxi 32mm Ameixa", "Lisa"],
  ["Fita Maxi FM 32mm Lilas", "Lisa"],
  ["Fita Maxi 16mm FM 100L Pink", "Lisa"],
  ["Fita Maxi 32mm Select Lavanda", "Lisa"],
  ["Fita Maxi 32mm Select Metal Shine Ouro", "Laminada"],
  ["Fita Maxi 32mm FM 03D Azul Petroleo/ouro", "Decorada"],
  ["Fita Maxi 32mm Line Azul Marinho/ouro P Metro", "Decorada"],
  ["Fita Maxi 32mm Nova Eva Natural/marrom", "Decorada"],
  ["Fita Maxi 32mm Trama Merlot/ouro", "Decorada"],
  ["Fita Maxi 32mm Modern Love Rose/ouro (cód. 12996)", "Decorada"],
  ["Fita Maxi 32mm Kraft Love Kraft/vermelho", "Decorada"],
  ["Fita Maxi 16mm My Valentine Areia", "Decorada"],
  ["Fita Maxi 16mm Pra Te Ver Sorrir Rosa Po/rose", "Decorada"],
  ["Fita Maxi 32mm Chocolate Pra Voce Marrom", "Decorada"],
  ["Fita Maxi 32mm Amor Sem Fim Verde Cha", "Decorada"],
  ["Fita Maxi 32mm Bunnies Nude/ouro", "Decorada"],
  ["Fita Maxi 32mm Cecilia Barbante", "Decorada"],
  ["Fita Maxi 32mm Fiorella Verde Bruma/ouro", "Decorada"],
  ["Fita Maxi 32mm Paperlook Azul", "Paper Look"],
  ["Fita Maxi 32mm Paper Look Rosa", "Paper Look"],
  ["Fita Master 32mm Xingo Azul Royal p/ metro", "Lisa"],
  ["Fita Master 32mm Xingo Decorada Hana", "Decorada"],
  ["Fita Plástica 32mm Cromus Verde Escuro", "Lisa"],
  ["Fita Plástica 32mm Cromus Listrada Ouro", "Listrada"],
  ["Fita Plástica 32mm Xingo Listrada Laranja", "Listrada"],
  ["Fita Plástica 32mm Xingo Floral Laranja", "Decorada"],
  ["Fita Plástica 32mm Cromus Glitter Azul Claro 25m", "Glitter"],
  ["Fita Plástica 18mm Cromus Textura Azul", "Textura"],
  ["Fita Plástica 32mm Cromus Nacarada Branca", "Nacarado"],
];

describe("ribbonSubcategory (#453)", () => {
  it.each(CASES)("%s → %s", (name, expected) => {
    expect(ribbonSubcategory(name)).toEqual({ subcategory: expected, matched: true });
  });

  it("sem regra: cai em Decorada e avisa (matched false)", () => {
    expect(ribbonSubcategory("Fita Gorgurão Azul")).toEqual({ subcategory: "Decorada", matched: false });
  });

  it("acento e caixa não importam", () => {
    expect(ribbonSubcategory("fita maxi 32mm pra você branco").subcategory).toBe("Decorada");
  });

  it("toda subcategoria devolvida está na lista oficial", () => {
    for (const [n] of CASES) {
      expect(RIBBON_SUBCATEGORIES).toContain(ribbonSubcategory(n).subcategory);
    }
  });
});

describe("ribbonTaxonomy (revisão do #466)", () => {
  it("fita sem categoria nem subcategoria nasce no padrão", () => {
    expect(ribbonTaxonomy("Fita Maxi Vermelha")).toEqual({ category: "Fitas para laço", subcategory: "Lisa" });
  });
  it("o que veio preenchido vale", () => {
    expect(ribbonTaxonomy("Fita Maxi Vermelha", "Fitas para laço", "Glitter")).toEqual({ category: "Fitas para laço", subcategory: "Glitter" });
    expect(ribbonTaxonomy("Fita de cetim", "Fitas", null)).toEqual({ category: "Fitas" });
  });
});
