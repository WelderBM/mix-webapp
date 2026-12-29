import { describe, expect, it } from "vitest";
import { parseRibbonAttributes, type RibbonAttributes } from "./ribbonAttributes";

const EMPTY: RibbonAttributes = {
  line: null,
  widthMm: null,
  lengthM: null,
  finish: null,
  model: null,
  color: null,
};

describe("parseRibbonAttributes (#791 / #455)", () => {
  describe("exemplos reais da #455 e de ribbonName.test.ts (Maxi, Master e Plástica)", () => {
    const CASES: [string, RibbonAttributes][] = [
      [
        "FITA MAXI 32MMX100M NOVA EVA LILAS",
        { line: "Maxi", widthMm: 32, lengthM: 100, finish: null, model: "Nova Eva", color: "Lilás" },
      ],
      [
        "FITA MAXI NOVA EVA 32MMX100 LILAS",
        { line: "Maxi", widthMm: 32, lengthM: 100, finish: null, model: "Nova Eva", color: "Lilás" },
      ],
      [
        "Fita Maxi 32mm Nova Eva Lilas",
        { line: "Maxi", widthMm: 32, lengthM: null, finish: null, model: "Nova Eva", color: "Lilás" },
      ],
      [
        "Fita Maxi 32mm Select Vermelho",
        { line: "Maxi", widthMm: 32, lengthM: null, finish: null, model: "Select", color: "Vermelho" },
      ],
      [
        "Fita Maxi 16mm FM 100L Azul Claro",
        { line: "Maxi", widthMm: 16, lengthM: null, finish: null, model: "FM 100L", color: "Azul Claro" },
      ],
      [
        "Fita Maxi 32mm FM 03D Azul Petroleo/ouro",
        { line: "Maxi", widthMm: 32, lengthM: null, finish: null, model: "FM 03D", color: "Azul Petróleo/Ouro" },
      ],
      [
        "Fita Master 32mm Xingo Azul Royal",
        { line: "Master", widthMm: 32, lengthM: null, finish: null, model: null, color: "Azul Royal" },
      ],
      [
        "Fita Master 32mm Xingo Azul Royal p/ metro",
        { line: "Master", widthMm: 32, lengthM: null, finish: null, model: null, color: "Azul Royal" },
      ],
      [
        "Fita Maxi 32mm Line Azul Marinho/ouro P Metro",
        { line: "Maxi", widthMm: 32, lengthM: null, finish: null, model: "Line", color: "Azul Marinho/Ouro" },
      ],
      [
        "Fita Plástica 32mm Cromus Glitter Azul Claro",
        { line: "Plástica", widthMm: 32, lengthM: null, finish: "Glitter", model: null, color: "Azul Claro" },
      ],
      [
        "Fita Plástica 32mm Cromus Vermelho (cód. 13915)",
        { line: "Plástica", widthMm: 32, lengthM: null, finish: null, model: null, color: "Vermelho" },
      ],
      [
        "Fita Maxi 32mm Paperlook Jardim De Carinho Nude",
        { line: "Maxi", widthMm: 32, lengthM: null, finish: "Paper Look", model: "Jardim de Carinho", color: "Nude" },
      ],
      [
        "Fita Maxi 16mm Paperlook Para Alguem Especial Barbante",
        {
          line: "Maxi",
          widthMm: 16,
          lengthM: null,
          finish: "Paper Look",
          model: "Para Alguém Especial",
          color: "Barbante",
        },
      ],
      [
        "Fita Maxi 16mm Pra Te Ver Sorrir Rosa Po/rose",
        { line: "Maxi", widthMm: 16, lengthM: null, finish: null, model: "Pra Te Ver Sorrir", color: "Rosa Pó/Rose" },
      ],
      [
        "Fita Maxi 32mm Line Lilas P Metro",
        { line: "Maxi", widthMm: 32, lengthM: null, finish: null, model: "Line", color: "Lilás" },
      ],
      [
        "Fita Maxi 32mm Select Ouro",
        { line: "Maxi", widthMm: 32, lengthM: null, finish: null, model: "Select", color: "Ouro" },
      ],
      [
        "Fita Maxi 32mm Rosa",
        { line: "Maxi", widthMm: 32, lengthM: null, finish: null, model: null, color: "Rosa" },
      ],
      [
        "Fita Plástica 32mm Cromus Ouro",
        { line: "Plástica", widthMm: 32, lengthM: null, finish: null, model: null, color: "Ouro" },
      ],
      [
        "Fita Maxi 32mm Rosa Bebê (claro)",
        { line: "Maxi", widthMm: 32, lengthM: null, finish: null, model: null, color: null },
      ],
    ];

    it.each(CASES)("%s", (descricao, expected) => {
      expect(parseRibbonAttributes(descricao)).toEqual(expected);
    });
  });

  describe("largura e comprimento nos formatos reais", () => {
    it.each([
      ["Fita Maxi 32mm x 100m Nova Eva Azul", "Nova Eva", "Azul"],
      ["Fita Maxi 32mm × 100m Select Rosa", "Select", "Rosa"],
      ["Fita Maxi 32mm x 100m FM 03D Azul", "FM 03D", "Azul"],
    ])("preserva modelo e cor após medidas com espaços em %s", (text, model, color) => {
      expect(parseRibbonAttributes(text)).toMatchObject({ widthMm: 32, lengthM: 100, model, color });
    });

    it("lê 32MMX100M, 32MMX100, 32mm × 100m e 32mm × 100", () => {
      expect(parseRibbonAttributes("FITA MAXI 32MMX100M NOVA EVA LILAS")).toMatchObject({
        widthMm: 32,
        lengthM: 100,
      });
      expect(parseRibbonAttributes("FITA MAXI NOVA EVA 32MMX100 LILAS")).toMatchObject({
        widthMm: 32,
        lengthM: 100,
      });
      expect(parseRibbonAttributes("Fita Nova Eva Lilás 32mm × 100m")).toMatchObject({
        widthMm: 32,
        lengthM: 100,
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm × 100 Nova Eva Lilás")).toMatchObject({
        widthMm: 32,
        lengthM: 100,
      });
    });

    it("lê 32mm sozinho com comprimento null, e comprimento separado com unidade explícita", () => {
      expect(parseRibbonAttributes("Fita Maxi 32mm Select Vermelho")).toMatchObject({
        widthMm: 32,
        lengthM: null,
      });
      expect(parseRibbonAttributes("Fita Plástica 32mm Cromus Glitter Azul Claro 25m")).toEqual({
        line: "Plástica",
        widthMm: 32,
        lengthM: 25,
        finish: "Glitter",
        model: null,
        color: "Azul Claro",
      });
      expect(parseRibbonAttributes("FITA PLASTICA AZUL 25M")).toEqual({
        line: "Plástica",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul",
      });
      expect(parseRibbonAttributes("FITA CETIM 22MMX10MTS ROSE")).toMatchObject({
        widthMm: 22,
        lengthM: null,
        color: "Rose",
      });
      expect(parseRibbonAttributes("FITA VOIL 38MM 10 METROS")).toMatchObject({
        widthMm: 38,
        lengthM: 10,
      });
    });

    it("sem medida retorna largura e comprimento null", () => {
      expect(parseRibbonAttributes("FITA PLASTICA GLITTER AZUL CLARO C/")).toEqual({
        line: "Plástica",
        widthMm: null,
        lengthM: null,
        finish: "Glitter",
        model: null,
        color: null,
      });
    });

    it("não confunde p/ metro, P Metro, por metro, mm×mm ou ml com comprimento", () => {
      expect(parseRibbonAttributes("Fita Master 32mm Xingo Azul Royal p/ metro")).toMatchObject({
        widthMm: 32,
        lengthM: null,
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Line Azul Marinho/ouro P Metro")).toMatchObject({
        widthMm: 32,
        lengthM: null,
      });
      expect(parseRibbonAttributes("Fita Master Xingo Azul Royal por metro")).toMatchObject({
        widthMm: null,
        lengthM: null,
        color: "Azul Royal",
      });
      expect(parseRibbonAttributes("Fita Lisa Azul Royal 32mm × 100m p/ metro")).toMatchObject({
        widthMm: 32,
        lengthM: 100,
        finish: "Lisa",
        color: "Azul Royal",
      });
      expect(parseRibbonAttributes("FITA PLASTICA RAPID METAL 30MMX100MM")).toMatchObject({
        widthMm: 30,
        lengthM: null,
      });
      expect(parseRibbonAttributes("FITA 48MMX40MM DE EMP")).toMatchObject({
        widthMm: 48,
        lengthM: null,
      });
      expect(parseRibbonAttributes("CANECA 300ML")).toEqual(EMPTY);
      expect(parseRibbonAttributes("Fita Maxi 0mm × 0m")).toMatchObject({
        widthMm: null,
        lengthM: null,
      });
    });
  });

  describe("acabamento explícito vs ausente (nunca inferido)", () => {
    it("extrai acabamento apenas quando a palavra está explícita no texto", () => {
      expect(parseRibbonAttributes("FITA MAXI LISO 32MMX100M ROSA")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: "Lisa",
        model: null,
        color: "Rosa",
      });
      expect(parseRibbonAttributes("FITA MASTER LISA PRATA 16MMX50M")).toEqual({
        line: "Master",
        widthMm: 16,
        lengthM: 50,
        finish: "Lisa",
        model: null,
        color: "Prata",
      });
      expect(parseRibbonAttributes("Fita Master 32mm Xingo Decorada Hana")).toEqual({
        line: "Master",
        widthMm: 32,
        lengthM: null,
        finish: "Decorada",
        model: "Hana",
        color: null,
      });
      expect(parseRibbonAttributes("FITA MASTER DECORADA FIORI BORGONHA 16MMX50M")).toEqual({
        line: "Master",
        widthMm: 16,
        lengthM: 50,
        finish: "Decorada",
        model: "Fiori",
        color: "Borgonha",
      });
      expect(parseRibbonAttributes("FITA PLASTICA LAMINADA OURO 32MMX25M")).toEqual({
        line: "Plástica",
        widthMm: 32,
        lengthM: 25,
        finish: "Laminada",
        model: null,
        color: "Ouro",
      });
      expect(parseRibbonAttributes("FITA PLASTICA GLITTER OURO 32MMX25M C/1 UN")).toEqual({
        line: "Plástica",
        widthMm: 32,
        lengthM: 25,
        finish: "Glitter",
        model: null,
        color: "Ouro",
      });
      expect(parseRibbonAttributes("FITA PLASTICA LISTRADA AZUL 18MMX25M C/1 UN")).toEqual({
        line: "Plástica",
        widthMm: 18,
        lengthM: 25,
        finish: "Listrada",
        model: null,
        color: "Azul",
      });
      expect(parseRibbonAttributes("Fita Plástica 18mm Cromus Textura Azul")).toEqual({
        line: "Plástica",
        widthMm: 18,
        lengthM: null,
        finish: "Textura",
        model: null,
        color: "Azul",
      });
      expect(parseRibbonAttributes("Fita Plástica 32mm Cromus Nacarada Branca")).toEqual({
        line: "Plástica",
        widthMm: 32,
        lengthM: null,
        finish: "Nacarado",
        model: null,
        color: "Branca",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Paper Look Rosa")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: "Paper Look",
        model: null,
        color: "Rosa",
      });
    });

    it("mantém finish null quando ausente no texto, mesmo em linha Maxi, Master ou Plástica", () => {
      const noExplicitFinish = [
        "Fita Maxi 32mm Ameixa",
        "Fita Maxi 32mm Select Vermelho",
        "Fita Maxi 32mm Select Metal Shine Ouro",
        "FITA MAXI 32MMX100M NOVA EVA LILAS",
        "FITA MAXI FM 03D 32MMX100 PRETO/OURO",
        "FITA MAXI FM03D 32MMX100 AMARELO",
        "Fita Maxi 16mm FM 100L Pink",
        "Fita Master 32mm Xingo Azul Royal",
        "FITA PLASTICA VERMELHO 32MMX25M C/1 UN",
        "Fita Plástica 32mm Xingo Floral Laranja",
      ];

      for (const descricao of noExplicitFinish) {
        expect(parseRibbonAttributes(descricao).finish, descricao).toBeNull();
      }
    });
  });

  describe("grafia legível, bicolores e códigos reais do Noturno", () => {
    it("normaliza acentos, preposições, siglas FM e bicolores", () => {
      expect(parseRibbonAttributes("FITA MAXI FM03D 32MMX100 AMARELO")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "FM 03D",
        color: "Amarelo",
      });
      expect(parseRibbonAttributes("FITA MAXI LINE 32MMX100M ROSA BALE")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Line",
        color: "Rosa Balé",
      });
      expect(parseRibbonAttributes("FITA MAXI PAPERLOOK 32MMX100M ROSA PETALA")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: "Paper Look",
        model: null,
        color: "Rosa Pétala",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Amor Sem Fim Verde Cha")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Amor Sem Fim",
        color: "Verde Chá",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Fiorella Verde Bruma/ouro")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Fiorella",
        color: "Verde Bruma/Ouro",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Kraft Love Kraft/vermelho")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Kraft Love",
        color: "Kraft/Vermelho",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Chocolate Pra Voce Marrom")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Chocolate Pra Você",
        color: "Marrom",
      });
      expect(parseRibbonAttributes("FITA MAXI PAPERLOOK URSO NATAL 32MMX100M")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: "Paper Look",
        model: "Urso Natal",
        color: null,
      });
      expect(parseRibbonAttributes("FITA MAXI 32MMX100M REF 2041 VERMELHA")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: null,
        color: "Vermelha",
      });
    });

    it("também lê nomes já padronizados sem a linha do fabricante", () => {
      expect(parseRibbonAttributes("Fita Nova Eva Lilás 32mm × 100m")).toEqual({
        line: null,
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Nova Eva",
        color: "Lilás",
      });
      expect(parseRibbonAttributes("Fita Lisa Verde Escuro 32mm × 100m (Xingo)")).toEqual({
        line: null,
        widthMm: 32,
        lengthM: 100,
        finish: "Lisa",
        model: null,
        color: null,
      });
    });
  });

  describe("casos sem atributo e ambíguos (sem chute)", () => {
    it("retorna tudo null para texto vazio ou sem atributos", () => {
      expect(parseRibbonAttributes("")).toEqual(EMPTY);
      expect(parseRibbonAttributes("   ")).toEqual(EMPTY);
      expect(parseRibbonAttributes("Fita")).toEqual(EMPTY);
      expect(parseRibbonAttributes("Fita para presente")).toEqual(EMPTY);
      expect(parseRibbonAttributes("Caixa de papelão especial")).toEqual(EMPTY);
    });

    it.each([
      ["alternativas de largura", "16mm ou 32mm"],
      ["pares conflitantes", "16mm x 50m ou 32mm x 100m"],
      ["barra entre larguras", "16mm/32mm"],
      ["par sem linha nem mm", "32X100"],
      ["unidade separada", "32 mm x 100 m"],
      ["comprimento isolado", "25m"],
      ["unidade incompatível", "32cm x 100m"],
    ])("%s deixa as dimensões null (%s)", (_, text) => {
      expect(parseRibbonAttributes(text)).toMatchObject({ widthMm: null, lengthM: null });
    });

    it.each([
      ["alternativas", "32mm x 50m ou 100m"],
      ["cadeia de três operandos", "32mmx50x100m"],
      ["barra", "32mm / 100m"],
      ["parêntese", "32mm x (100m)"],
      ["conector composto", "32mm x ou 100m"],
      ["palavra intermediária", "32mm x rolo 100m"],
      ["número sem unidade", "32mm 100"],
      ["metadado não listado", "32mm x 100m lote 123"],
      ["composição", "32mm x 100% algodão"],
      ...["cm", "ml", "pecas", "%", "mm", " metros", " m", " kg"].map(unit => ["unidade incompatível", "32mm x 100" + unit]),
    ])("%s deixa o comprimento null (%s)", (_, text) => {
      expect(parseRibbonAttributes("Fita Maxi " + text + " Select Azul")).toMatchObject({ lengthM: null });
    });

    it.each([
      ["duas cores", "Select Amarelo Ouro"],
      ["duas cores", "Rosa Pink"],
      ["alternativas", "Azul ou Verde"],
      ["barra desconhecida", "Off-White/Azul"],
      ["barra tripla", "Azul/Ouro/Verde"],
      ["parêntese", "(Azul)"],
      ["metadado não listado", "Off-White"],
      ["código sem marcador", "123D"],
      ["código dentro do modelo", "Nova ABC123 Eva"],
      ["parêntese não listado", "Azul (123)"],
      ["modelo desconhecido", "Coleção Especial"],
      ["FM sem código", "FM"],
    ])("%s deixa modelo e cor null (%s)", (_, text) => {
      expect(parseRibbonAttributes("Fita Maxi 32mm " + text)).toMatchObject({ model: null, color: null });
    });

    it("dois acabamentos distintos deixam finish null", () => {
      expect(parseRibbonAttributes("Fita Lisa Glitter Azul").finish).toBeNull();
      expect(parseRibbonAttributes("Fita Lisa Liso Azul").finish).toBe("Lisa");
    });

    it("exige linha inteira e inequívoca", () => {
      expect(parseRibbonAttributes("Maximo Masterclass Plásticas").line).toBeNull();
      expect(parseRibbonAttributes("Maxi Master").line).toBeNull();
    });

    it("preserva o par com linha explícita da fixture de ribbonPhotos/match", () => {
      expect(parseRibbonAttributes("FITA PLASTICA 32X100 RIZZO LILI VERDE")).toEqual({
        line: "Plástica", widthMm: 32, lengthM: 100, model: "Lili", color: "Verde", finish: null,
      });
    });

    it("Nmm isolado é canônico; número sem unidade nunca inventa comprimento", () => {
      expect(parseRibbonAttributes("Fita Maxi 32mm 100 Select Azul")).toMatchObject({
        widthMm: 32, lengthM: null, model: "Select", color: "Azul",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm 100")).toMatchObject({
        widthMm: 32, lengthM: null,
      });
    });

    it.each(["25m", "25mts", "25 metros"])("aceita comprimento separado %s", length => {
      expect(parseRibbonAttributes("Fita 32mm " + length + " Azul")).toMatchObject({
        widthMm: 32, lengthM: 25, color: "Azul",
      });
    });
  });
});
