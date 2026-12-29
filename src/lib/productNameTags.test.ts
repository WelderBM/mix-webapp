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
      "  Fita Azul  ",
      "  Maxi 32mm Vermelho",
      "Maxi 32mm Vermelho  ",
      "\tFita Azul\n",
      "  Tecido por metro quadrado  ",
      "  Fita p/ metrô  ".normalize("NFD"),
    ])("preserva exatamente: %j", (input) => {
      const result = stripSaleModeTagFromName(input);
      expect(result).toBe(input);
      expect(stripSaleModeTagFromName(result)).toBe(result);
    });

    it("mantém string vazia como vazia", () => {
      expect(stripSaleModeTagFromName("")).toBe("");
      expect(stripSaleModeTagFromName("   ")).toBe("");
    });
  });

  describe("preservação de Unicode decomposto (NFD)", () => {
    it.each([
      ["p/ metrô em NFD (reprodução B1)", "Fita p/ metrô".normalize("NFD")],
      ["por metrô em NFD", "Fita por metrô".normalize("NFD")],
      ["(p/ metrô) em NFD", "Fita (p/ metrô)".normalize("NFD")],
      ["letra acentuada em NFD antes de p/ metro (lookbehind)", "Tôp/ metro 32mm".normalize("NFD")],
      ["p/ metroção em NFD", "Fita p/ metroção".normalize("NFD")],
    ])("mantém inalterado sem normalizar: %s", (_label, input) => {
      expect(stripSaleModeTagFromName(input)).toBe(input);
    });

    it.each([
      [
        "tag no fim com acentos em NFD preservados exatamente",
        "Fita Nova Eva Lilás 32mm × 100m p/ metro".normalize("NFD"),
        "Fita Nova Eva Lilás 32mm × 100m".normalize("NFD"),
      ],
      [
        "tag após separador com acento em NFD preservado exatamente",
        "Plástica 32mm Cromus - p/ metro".normalize("NFD"),
        "Plástica 32mm Cromus".normalize("NFD"),
      ],
      [
        "preserva p/ metrô em NFD e remove apenas a tag real p/ metro",
        "Fita p/ metrô p/ metro".normalize("NFD"),
        "Fita p/ metrô".normalize("NFD"),
      ],
      [
        "insere espaço ao remover tag colada após palavra terminada em marca combinante NFD",
        "Fita Café(p/ metro)32mm".normalize("NFD"),
        "Fita Café 32mm".normalize("NFD"),
      ],
      [
        "insere espaço ao remover tag entre colchetes após palavra em NFD",
        "Fita Café[por metro]Azul".normalize("NFD"),
        "Fita Café Azul".normalize("NFD"),
      ],
    ])("remove tag real mantendo forma NFD exata: %s", (_label, input, expected) => {
      const result = stripSaleModeTagFromName(input);
      expect(result).toBe(expected);
      expect(stripSaleModeTagFromName(result)).toBe(result);
    });
  });

  describe("preservação de sinal negativo em medidas (B2)", () => {
    it.each([
      [
        "separador pipe antes do sinal (reprodução B2 #1)",
        "Fita térmica | p/ metro | -20°C a 80°C",
        "Fita térmica | -20°C a 80°C",
      ],
      [
        "tag no início seguida de medida negativa (reprodução B2 #2)",
        "p/ metro -20°C a 80°C Fita térmica",
        "-20°C a 80°C Fita térmica",
      ],
      [
        "tag no início de parênteses seguida de vírgula e sinal (reprodução B2 #3)",
        "Fita térmica (p/ metro, -20°C a 80°C)",
        "Fita térmica (-20°C a 80°C)",
      ],
      [
        "apenas separador pipe à direita antes do sinal",
        "Fita térmica p/ metro | -20°C",
        "Fita térmica | -20°C",
      ],
      [
        "apenas separador pipe à esquerda antes do sinal",
        "Fita térmica | p/ metro -20°C",
        "Fita térmica | -20°C",
      ],
      [
        "vírgula como separador antes do sinal",
        "Fita térmica, p/ metro, -20°C",
        "Fita térmica, -20°C",
      ],
      [
        "ponto médio como separador antes do sinal",
        "Fita térmica · p/ metro · -20°C",
        "Fita térmica · -20°C",
      ],
      [
        "hífen separador legítimo antes do sinal no meio",
        "Fita térmica - p/ metro - -20°C",
        "Fita térmica - -20°C",
      ],
      [
        "hífen separador legítimo antes do sinal no início",
        "p/ metro - -20°C",
        "-20°C",
      ],
      [
        "hífen separador apenas à direita antes do sinal",
        "Fita térmica p/ metro - -20°C",
        "Fita térmica - -20°C",
      ],
      [
        "hífen separador apenas à esquerda antes do sinal",
        "Fita térmica - p/ metro -20°C",
        "Fita térmica - -20°C",
      ],
      [
        "sinal matemático Unicode U+2212 após pipe",
        "Fita térmica | p/ metro | −20°C a 80°C",
        "Fita térmica | −20°C a 80°C",
      ],
      [
        "sinal matemático Unicode U+2212 no início",
        "p/ metro −20°C a 80°C Fita térmica",
        "−20°C a 80°C Fita térmica",
      ],
      [
        "sinal matemático Unicode U+2212 com espaço após separador",
        "Fita térmica | p/ metro | − 20°C",
        "Fita térmica | − 20°C",
      ],
      [
        "meia-risca U+2013 colada a número preservada como sinal",
        "Fita térmica | p/ metro | –20°C a 80°C",
        "Fita térmica | –20°C a 80°C",
      ],
      [
        "hífen com espaço antes de número segue tratado como separador no início",
        "p/ metro - 20mm Fita",
        "20mm Fita",
      ],
      [
        "hífen com espaço antes de número segue tratado como separador no meio",
        "Fita - p/ metro - 20mm",
        "Fita - 20mm",
      ],
      [
        "hífen com espaço após pipe segue tratado como separador",
        "Fita | p/ metro | - 20°C",
        "Fita | 20°C",
      ],
      [
        "hífen separador legítimo nos dois lados da tag",
        "Fita - p/ metro - Azul",
        "Fita - Azul",
      ],
      ["hífen separador legítimo antes da tag no fim", "Fita - p/ metro", "Fita"],
      ["hífen separador legítimo após a tag no início", "p/ metro - Fita", "Fita"],
      [
        "sinal no lado esquerdo não é consumido pela limpeza do trailing",
        "Fita -20mm p/ metro",
        "Fita -20mm",
      ],
      [
        "sinal no lado esquerdo seguido de hífen separador antes da tag",
        "Fita -20mm - p/ metro",
        "Fita -20mm",
      ],
      ["intervalo positivo antes da tag", "10-20mm p/ metro", "10-20mm"],
      ["intervalo positivo após separador", "p/ metro - 10-20mm", "10-20mm"],
      [
        "intervalo com dois negativos antes da tag",
        "-20 a -10°C p/ metro",
        "-20 a -10°C",
      ],
      [
        "intervalo com dois negativos depois da tag",
        "p/ metro -20 a -10°C",
        "-20 a -10°C",
      ],
      [
        "intervalo negativo antes da tag com pipe",
        "-20 a -10°C | p/ metro | Fita térmica",
        "-20 a -10°C | Fita térmica",
      ],
      [
        "intervalo negativo depois da tag com pipe",
        "Fita térmica | p/ metro | -20 a -10°C",
        "Fita térmica | -20 a -10°C",
      ],
      ["intervalo negativo com barra no início", "p/ metro -20/-10°C", "-20/-10°C"],
      [
        "intervalo negativo com barra após pipe",
        "Fita | p/ metro | -20/-10",
        "Fita | -20/-10",
      ],
      ["tolerância ±5mm no início", "p/ metro ±5mm", "±5mm"],
      ["tolerância ±5mm após pipe", "Fita | p/ metro | ±5mm", "Fita | ±5mm"],
      [
        "decimal negativo com vírgula dentro de parênteses",
        "Fita (p/ metro, -0,5°C)",
        "Fita (-0,5°C)",
      ],
      [
        "decimal negativo com ponto dentro de parênteses",
        "Fita (p/ metro, -0.5°C)",
        "Fita (-0.5°C)",
      ],
      ["decimal negativo sem zero à esquerda com ponto", "p/ metro -.5°C", "-.5°C"],
      ["decimal negativo sem zero à esquerda com vírgula", "p/ metro -,5°C", "-,5°C"],
      ["parênteses com tag antes do negativo", "Fita (p/ metro, -20°C)", "Fita (-20°C)"],
      ["colchetes com negativo antes da tag", "Fita [-20°C, p/ metro]", "Fita [-20°C]"],
      ["colchetes com tag antes do negativo", "Fita [p/ metro, -20°C]", "Fita [-20°C]"],
      ["tag entre parênteses seguida de negativo", "(p/ metro) -20°C", "-20°C"],
      ["negativo seguido de tag entre parênteses", "-20°C (p/ metro)", "-20°C"],
      [
        "nome com tag entre parênteses antes de negativo",
        "Fita (p/ metro) -20°C",
        "Fita -20°C",
      ],
      [
        "nome com negativo antes de tag entre parênteses",
        "Fita -20°C (p/ metro)",
        "Fita -20°C",
      ],
      [
        "parênteses com hífen separador antes do sinal",
        "Fita (p/ metro - -20°C)",
        "Fita (-20°C)",
      ],
      ["tag no meio seguida de negativo no fim", "Fita p/ metro -20°C", "Fita -20°C"],
      ["negativo antes da tag no fim", "Fita -20°C p/ metro", "Fita -20°C"],
      ["tag no início com apenas medida negativa", "p/ metro -20°C", "-20°C"],
      ["medida negativa seguida de tag no fim", "-20°C p/ metro", "-20°C"],
      [
        "tag repetida com medida negativa entre elas",
        "p/ metro -20°C por metro",
        "-20°C",
      ],
      [
        "tag repetida no meio com negativo entre elas",
        "Fita p/ metro -20°C por metro Azul",
        "Fita -20°C Azul",
      ],
      [
        "tag repetida com pipe e negativo entre elas",
        "Fita | p/ metro | -20°C | por metro",
        "Fita | -20°C",
      ],
      [
        "tag repetida em parênteses com negativo entre elas",
        "Fita (p/ metro, -20°C, por metro)",
        "Fita (-20°C)",
      ],
      [
        "tag repetida com hífen separador e negativo entre elas",
        "Fita - p/ metro - -20°C - por metro",
        "Fita - -20°C",
      ],
      [
        "duas tags consecutivas antes de intervalo negativo",
        "p/ metro | por metro | -20°C a 80°C",
        "-20°C a 80°C",
      ],
      [
        "reprodução B2 #1 em Unicode NFD preservado exatamente",
        "Fita térmica | p/ metro | -20°C a 80°C".normalize("NFD"),
        "Fita térmica | -20°C a 80°C".normalize("NFD"),
      ],
    ])("preserva sinal negativo e idempotência: %s", (_label, input, expected) => {
      const result = stripSaleModeTagFromName(input);
      expect(result).toBe(expected);
      expect(stripSaleModeTagFromName(result)).toBe(result);
    });
  });

  describe("início de valor numérico (B3)", () => {
    it.each([
      ["decimal no início", "p/ metro ,5mm Fita", ",5mm Fita"],
      ["decimal após pipe", "Fita | p/ metro | ,5mm", "Fita | ,5mm"],
      ["decimal em grupo", "Fita (p/ metro, ,5mm)", "Fita (,5mm)"],
      ["decimal no meio", "Fita p/ metro ,5mm", "Fita ,5mm"],
      ["fração com hífen", "Fita | p/ metro | -½°C a 5°C", "Fita | -½°C a 5°C"],
      ["fração com meia-risca", "Fita | p/ metro | –½°C", "Fita | –½°C"],
      ["dígitos de largura completa", "p/ metro -２０°C", "-２０°C"],
    ])("preserva valor e idempotência: %s", (_label, input, expected) => {
      const result = stripSaleModeTagFromName(input);
      expect(result).toBe(expected);
      expect(stripSaleModeTagFromName(result)).toBe(result);
    });
  });

  describe("preservação de unidades compostas (I1)", () => {
    it.each([
      "Tecido por metro quadrado",
      "Tecido p/ metro quadrado",
      "Tecido P/ METRO QUADRADO",
      "Tapete por metro quadrados",
      "Tecido por metro-quadrado",
      "Tecido por metro–quadrado",
      "Tecido (por metro quadrado)",
      "Tecido [p/ metro quadrado]",
      "Tecido por metro quadrado 1,40m",
      "Tecido por metro quad.",
      "Tecido por metro\u00A0quadrado",
      "Areia por metro cúbico",
      "Espuma p/ metro cúbico",
      "Areia por metro cubico",
      "AREIA POR METRO CÚBICO",
      "Areia por metro cúbico".normalize("NFD"),
      "AREIA POR METRO CÚBICO".normalize("NFD"),
      "Areia por metro cúbicos",
      "Areia por metro-cúbico",
      "Areia (por metro cúbico)",
      "Areia por metro cúb.",
      "Tecido por metro linear",
      "Cabo p/ metro linear",
      "Tecido por metro lineares",
      "Tecido por metro-linear",
      "Tecido por metro lin.",
      "Lona por metro corrido",
      "Perfil por metro corrente",
      "Tecido por metro²",
      "Tecido por metro ²",
      "Areia por metro³",
      "Areia por metro ³",
      "Tecido por metro^2",
      "Tecido por metro ^2",
      "Areia por metro^3",
      "Areia por metro ^3",
    ])("mantém unidade composta inalterada: %s", (input) => {
      const result = stripSaleModeTagFromName(input);
      expect(result).toBe(input);
      expect(stripSaleModeTagFromName(result)).toBe(result);
    });

    it.each([
      [
        "preserva unidade composta e remove tag real redundante",
        "Tecido por metro quadrado - p/ metro",
        "Tecido por metro quadrado",
      ],
      [
        "preserva metro cúbico e remove tag entre parênteses",
        "Areia por metro cúbico (p/ metro)",
        "Areia por metro cúbico",
      ],
      [
        "não bloqueia palavra começada com quad que não é unidade",
        "Fita p/ metro quadriculada",
        "Fita quadriculada",
      ],
      [
        "não bloqueia palavra começada com linear que não é unidade",
        "Fita p/ metro linearidade",
        "Fita linearidade",
      ],
      [
        "remove tag explicitamente isolada em parênteses antes de quadrado",
        "Tecido (p/ metro) quadrado",
        "Tecido quadrado",
      ],
    ])("%s", (_label, input, expected) => {
      const result = stripSaleModeTagFromName(input);
      expect(result).toBe(expected);
      expect(stripSaleModeTagFromName(result)).toBe(result);
    });
  });
});
