import { describe, expect, it } from "vitest";
import { stripSaleModeTagFromName } from "./productNameTags";

describe("stripSaleModeTagFromName (#793)", () => {
  describe("remoção no fim (exemplos reais)", () => {
    it.each([
      ["Maxi 32mm Vermelho p/ metro", "Maxi 32mm Vermelho"],
      ["Plástica 32mm Cromus Vermelho p/ metro", "Plástica 32mm Cromus Vermelho"],
      ["Fita Master 32mm Xingo Azul Royal p/ metro", "Fita Master 32mm Xingo Azul Royal"],
      ["Fita Nova Eva Lilás 32mm × 100m p/ metro", "Fita Nova Eva Lilás 32mm × 100m"],
      [
        "Fita Maxi 32mm Line Azul Marinho/ouro P Metro",
        "Fita Maxi 32mm Line Azul Marinho/ouro",
      ],
    ])("preserva todo o nome exatamente: %s", (input, expected) => {
      expect(stripSaleModeTagFromName(input)).toBe(expected);
    });
  });

  describe("posição da tag (início, meio e fim)", () => {
    it("remove tag no início do nome", () => {
      expect(stripSaleModeTagFromName("p/ metro Maxi 32mm Vermelho")).toBe(
        "Maxi 32mm Vermelho"
      );
      expect(stripSaleModeTagFromName("Por Metro Plástica 32mm Cromus")).toBe(
        "Plástica 32mm Cromus"
      );
    });

    it("remove tag no meio do nome sem deixar espaço duplo", () => {
      expect(stripSaleModeTagFromName("Maxi p/ metro 32mm Vermelho")).toBe(
        "Maxi 32mm Vermelho"
      );
      expect(stripSaleModeTagFromName("Maxi   por metro   32mm Vermelho")).toBe(
        "Maxi 32mm Vermelho"
      );
    });

    it("apara espaços nas pontas ao remover a tag", () => {
      expect(stripSaleModeTagFromName("  Maxi 32mm Vermelho p/ metro  ")).toBe(
        "Maxi 32mm Vermelho"
      );
      expect(stripSaleModeTagFromName("  p/ metro  Maxi 32mm Vermelho  ")).toBe(
        "Maxi 32mm Vermelho"
      );
    });
  });

  describe("variantes de caixa, espaço, hífen e ponto", () => {
    it.each([
      ["Maxi 32mm Vermelho p/ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p/metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho P/ Metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho P/METRO", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p / metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p. metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p.metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p./metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p./ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p. / metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p-metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p - metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho por metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho Por Metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho POR METRO", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho por-metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho por - metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho por–metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho por/metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho (p/ metro)", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho [por metro]", "Maxi 32mm Vermelho"],
    ])("remove variante: %s", (input, expected) => {
      expect(stripSaleModeTagFromName(input)).toBe(expected);
    });
  });

  describe("limpeza de separadores pendurados", () => {
    it.each([
      ["Maxi 32mm Vermelho - p/ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho – p/ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho | p/ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho · p/ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho, p/ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho-p/ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p/ metro -", "Maxi 32mm Vermelho"],
      ["p/ metro - Maxi 32mm Vermelho", "Maxi 32mm Vermelho"],
      ["p/ metro – Maxi 32mm Vermelho", "Maxi 32mm Vermelho"],
      ["p/ metro | Maxi 32mm Vermelho", "Maxi 32mm Vermelho"],
      ["p/ metro · Maxi 32mm Vermelho", "Maxi 32mm Vermelho"],
      ["p/ metro, Maxi 32mm Vermelho", "Maxi 32mm Vermelho"],
      ["- p/ metro - Maxi 32mm Vermelho", "Maxi 32mm Vermelho"],
    ])("remove separador pendurado nas pontas: %s", (input, expected) => {
      expect(stripSaleModeTagFromName(input)).toBe(expected);
    });

    it.each([
      ["Maxi 32mm - p/ metro - Vermelho", "Maxi 32mm - Vermelho"],
      ["Maxi 32mm – p/ metro – Vermelho", "Maxi 32mm – Vermelho"],
      ["Maxi 32mm | p/ metro | Vermelho", "Maxi 32mm | Vermelho"],
      ["Maxi 32mm · p/ metro · Vermelho", "Maxi 32mm · Vermelho"],
      ["Maxi 32mm, p/ metro, Vermelho", "Maxi 32mm, Vermelho"],
      ["Maxi 32mm p/ metro - Vermelho", "Maxi 32mm - Vermelho"],
      ["Maxi 32mm - p/ metro Vermelho", "Maxi 32mm - Vermelho"],
      ["Maxi 32mm (claro, p/ metro)", "Maxi 32mm (claro)"],
      ["Maxi 32mm (p/ metro, claro)", "Maxi 32mm (claro)"],
    ])("não duplica nem deixa separador pendurado no meio: %s", (input, expected) => {
      expect(stripSaleModeTagFromName(input)).toBe(expected);
    });

    it("preserva separadores que não estavam adjacentes à tag", () => {
      expect(stripSaleModeTagFromName("Maxi 32mm - Vermelho p/ metro")).toBe(
        "Maxi 32mm - Vermelho"
      );
      expect(stripSaleModeTagFromName("Fita Azul-Marinho | 32mm p/ metro")).toBe(
        "Fita Azul-Marinho | 32mm"
      );
    });
  });

  describe("não-remoção de palavras parecidas que não são a tag", () => {
    it.each([
      "Fita Metrô 32mm",
      "Estação Metrô Azul",
      "Fita Metro 32mm",
      "Fita 1 metro",
      "Fita 5 metros",
      "Fita por 1 metro",
      "Fita p/ 1 metro",
      "Fita p/ laço",
      "Fita p/ presente",
      "Fita p/",
      "Fita por encomenda",
      "Fita por",
      "Fita p/ metrô",
      "Fita p/ metros",
      "Fita por metros",
      "Fita p/ metrologia",
      "Fita p/ metroção",
      "Top/ metro 32mm",
      "Vapor metro 32mm",
      "Fita 2p/ metro",
      "Fita pmetro",
      "Fita pormetro",
    ])("mantém inalterado: %s", (input) => {
      expect(stripSaleModeTagFromName(input)).toBe(input);
    });
  });

  describe("idempotência (inclusive com tag repetida)", () => {
    it.each([
      ["Maxi 32mm Vermelho p/ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho p/ metro p/ metro", "Maxi 32mm Vermelho"],
      ["Maxi 32mm Vermelho - p/ metro - por metro", "Maxi 32mm Vermelho"],
      ["p/ metro - Maxi 32mm Vermelho - por metro", "Maxi 32mm Vermelho"],
      ["p/ metro - por metro - Maxi 32mm Vermelho", "Maxi 32mm Vermelho"],
      ["Maxi 32mm (p/ metro - por metro)", "Maxi 32mm"],
      ["Maxi 32mm Vermelho", "Maxi 32mm Vermelho"],
      ["p/ metro", "p/ metro"],
      ["p/ metro | por metro", "p/ metro | por metro"],
    ])("f(f(x)) === f(x) para: %s", (input, expected) => {
      const once = stripSaleModeTagFromName(input);
      const twice = stripSaleModeTagFromName(once);
      expect(once).toBe(expected);
      expect(twice).toBe(once);
    });
  });

  describe("nome composto apenas pela tag", () => {
    it.each([
      ["p/ metro", "p/ metro"],
      ["  p/ metro  ", "p/ metro"],
      ["Por Metro", "Por Metro"],
      ["(p/ metro)", "(p/ metro)"],
      ["- p/ metro -", "- p/ metro -"],
      ["p/ metro p/ metro", "p/ metro p/ metro"],
    ])("não vira string vazia silenciosa: %s", (input, expected) => {
      expect(stripSaleModeTagFromName(input)).toBe(expected);
    });
  });

  describe("nome sem tag inalterado", () => {
    it.each([
      "Maxi 32mm Vermelho",
      "Fita Nova Eva Lilás 32mm × 100m",
      "Plástica 32mm Cromus (claro)",
      "Fita - Vermelha | 32mm · 50m",
      "Fita  com  espaço  duplo",
    ])("preserva exatamente: %s", (input) => {
      expect(stripSaleModeTagFromName(input)).toBe(input);
    });

    it("mantém string vazia como vazia", () => {
      expect(stripSaleModeTagFromName("")).toBe("");
      expect(stripSaleModeTagFromName("   ")).toBe("");
    });
  });
});
