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
        { line: "Maxi", widthMm: 32, lengthM: null, finish: null, model: null, color: "Rosa Bebê" },
      ],
    ];

    it.each(CASES)("%s", (descricao, expected) => {
      expect(parseRibbonAttributes(descricao)).toEqual(expected);
    });
  });

  describe("largura e comprimento nos formatos reais", () => {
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
        lengthM: 25,
        finish: null,
        model: null,
        color: "Azul",
      });
      expect(parseRibbonAttributes("FITA CETIM 22MMX10MTS ROSE")).toMatchObject({
        widthMm: 22,
        lengthM: 10,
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
        color: "Azul Claro",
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
        color: "Verde Escuro",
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

    it("não inventa modelo nem cor quando só existe linha/medida ou termo desconhecido", () => {
      expect(parseRibbonAttributes("Fita Maxi 32mm")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Termodesconhecido")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("Fita Gorgurão Azul")).toEqual({
        line: null,
        widthMm: null,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul",
      });
      expect(parseRibbonAttributes("Fita Cetim 22mm Vermelho")).toEqual({
        line: null,
        widthMm: 22,
        lengthM: null,
        finish: null,
        model: null,
        color: "Vermelho",
      });
    });

    it("I1: não transforma duas cores seguidas em modelo + cor (na dúvida, model e color null)", () => {
      // Linha real de scripts/fix-ribbon-rollprice-faixas.ts:46
      expect(parseRibbonAttributes("Fita Maxi 32mm Select Amarelo Ouro")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("FITA MAXI 32MMX100M VERMELHO E BRANCO")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Rosa Pink")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Coral Vermelho")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Lavanda Lilas")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Off White Ouro")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Azul/Ouro Vermelho")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
    });

    it("I2: extrai medida sem mm quando há linha explícita e nunca vaza medida/número para model", () => {
      // Linha real de src/lib/ribbonPhotos/match.test.ts:68
      expect(parseRibbonAttributes("FITA PLASTICA 32X100 RIZZO LILI VERDE")).toEqual({
        line: "Plástica",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("FITA PLASTICA 32X100M RIZZO LILI VERDE")).toEqual({
        line: "Plástica",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("FITA PLASTICA 30X100MM LILI VERDE")).toEqual({
        line: "Plástica",
        widthMm: 30,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      // Sem linha explícita, não interpreta 32X100 como mm×m e não vaza medida em model.
      expect(parseRibbonAttributes("Fita Cetim 32X100 Lili Verde")).toEqual({
        line: null,
        widthMm: null,
        lengthM: null,
        finish: null,
        model: null,
        color: "Verde",
      });
      // Medida em cm ou número solto nunca viram model.
      expect(parseRibbonAttributes("Fita Maxi 32X100CM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32 Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: null,
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm 100 Rosa")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Rosa",
      });
      // Código numérico legítimo após FM permanece preservado.
      expect(parseRibbonAttributes("Fita Maxi 32mm FM 03 Azul")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "FM 03",
        color: "Azul",
      });
    });

    it("M3: dois acabamentos explícitos distintos retornam finish null (sem desempate silencioso)", () => {
      expect(parseRibbonAttributes("Fita Maxi 32mm Glitter Rosa Lisa")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Rosa",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Lisa Decorada")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
      // Mesmo acabamento repetido não é conflito.
      expect(parseRibbonAttributes("Fita Plástica 32mm Lisa Lisa Rosa")).toEqual({
        line: "Plástica",
        widthMm: 32,
        lengthM: null,
        finish: "Lisa",
        model: null,
        color: "Rosa",
      });
    });

    it("R3/I1: reconhece unidade separada por espaço (cm, m, mm, ml) sem inventar metragem nem contaminar model", () => {
      // Regressões executadas pelo revisor-chefe na R2.
      expect(parseRibbonAttributes("Fita Maxi 32X100 CM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("FITA MAXI 32MM X 100 CM LILI VERDE")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });

      // Variações de espaço, caixa e forma extensa com centímetros.
      expect(parseRibbonAttributes("Fita Maxi 32 X 100 CM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32x100 cm Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32 MM X 100 cm Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32MM X 100 centímetros Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32 CM X 100 CM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32 CM X 100 M Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: 100,
        finish: null,
        model: "Lili",
        color: "Verde",
      });

      // Unidades m, mm e ml separadas por espaço em pares e isoladas (várias posições).
      expect(parseRibbonAttributes("Fita Maxi 32MM X 100 M Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32 X 100 M Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32MM X 100 MM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32 X 100 MM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32MM X 100 ML Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 100 M Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: 100,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 100 MM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 100,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 100 CM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32 MM 100 M Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 100 M 32 MM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32 MM 100 CM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi Lili Verde 32MM X 100 CM")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 100 M X 32 MM Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32 M X 100 M Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });

      // Palavra iniciada em M (incluindo acento Unicode) não é confundida com unidade "M".
      expect(parseRibbonAttributes("Fita Maxi 32MM X 100 Modern Love Azul")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: "Modern Love",
        color: "Azul",
      });
      expect(parseRibbonAttributes("Fita Maxi 32MM X 100 Mãe Rosa")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: null,
        color: "Rosa",
      });
    });

    it("R3/I2: texto livre e finalidade genérica nunca viram model mesmo com linha, medida e cor", () => {
      // Regressão executada pelo revisor-chefe na R2.
      expect(parseRibbonAttributes("Fita Maxi 32mm para presente Azul")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul",
      });

      // Outras finalidades genéricas e texto livre com cor simples, composta ou bicolor.
      expect(parseRibbonAttributes("Fita Maxi 32mm para festa Azul")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm para decoração Azul")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm uso escolar Vermelho")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Vermelho",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm para embrulho Azul Royal")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul Royal",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm para laço Azul Petróleo/Ouro")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul Petróleo/Ouro",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm para lembrancinha Azul Royal")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul Royal",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Termodesconhecido Azul")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul",
      });
      expect(parseRibbonAttributes("Fita Maxi para presente 32mmx100m")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: 100,
        finish: null,
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("Fita Master 32mm Decorada para presente")).toEqual({
        line: "Master",
        widthMm: 32,
        lengthM: null,
        finish: "Decorada",
        model: null,
        color: null,
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Azul para presente")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm para presente Verde Ouro")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: null,
      });
      // Entrada em Unicode NFD (decomposto) com I1 + I2.
      expect(parseRibbonAttributes("Fita Pla\u0301stica 32 X 100 cm para decorac\u0327a\u0303o Azul")).toEqual({
        line: "Plástica",
        widthMm: null,
        lengthM: null,
        finish: null,
        model: null,
        color: "Azul",
      });
    });

    it("R3/I2: preserva modelos reais quando acompanhados de finalidade genérica (e não inventa com texto desconhecido)", () => {
      expect(parseRibbonAttributes("Fita Maxi 32mm Nova Eva para presente Lilás")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Nova Eva",
        color: "Lilás",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Nova Eva Lilás para presente")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Nova Eva",
        color: "Lilás",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Select para festa Vermelho")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Select",
        color: "Vermelho",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm FM 03D para decoração Azul Petróleo/Ouro")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "FM 03D",
        color: "Azul Petróleo/Ouro",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Lili para embrulho Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm Nova Eva uso escolar Lilás")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Nova Eva",
        color: "Lilás",
      });
      expect(parseRibbonAttributes("Fita Maxi 32mm p/ presente Nova Eva Lilás")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Nova Eva",
        color: "Lilás",
      });
      // Expressão desconhecida colada a modelo real não é truncada arbitrariamente: model fica null.
      expect(parseRibbonAttributes("Fita Maxi 32mm Nova Eva para casamento Lilás")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: null,
        color: "Lilás",
      });
      // Combinação de I1 (CM separado) + I2 (finalidade) com modelo real.
      expect(parseRibbonAttributes("Fita Maxi 32MM X 100 CM para presente Lili Verde")).toEqual({
        line: "Maxi",
        widthMm: 32,
        lengthM: null,
        finish: null,
        model: "Lili",
        color: "Verde",
      });
    });
  });
});

describe("classificação completa de evidências (#791, s2)", () => {
  const azul: RibbonAttributes = { ...EMPTY, line: "Maxi", widthMm: 32, color: "Azul" };

  it.each(["pés", "mililitros", "unidades", "% poliéster", "jardas", "mL", "m²"])(
    "não interpreta %s como metros",
    (unit) => {
      const suffix = unit.startsWith("%") ? unit : " " + unit;
      expect(parseRibbonAttributes(`Fita Maxi 32mm X 100${suffix} Azul`)).toEqual(azul);
    },
  );

  // 2 pode ser quantidade. Só 32 tem mm explícitos e 50 é a única metragem.
  const cases: [string, RibbonAttributes][] = [
    ["Fita Maxi 32mm 2X50M", { ...azul, color: null, lengthM: 50 }],
    ["Fita Maxi 32mm 2 x 50 m Azul", { ...azul, lengthM: 50 }],
    ["Fita Maxi 32mm 25m ou 50m Azul", azul],
    ["Fita Maxi 32mm 25 ou 50m Azul", azul],
    ["Fita Maxi 16 ou 32mm Azul", { ...azul, widthMm: null }],
    ["Fita Maxi 32mm 25-50m Azul", azul],
    ["Fita Maxi 32mm 25/50m Azul", azul],
    ["Fita Maxi 32mm 25 a 50m Azul", azul],
    ["Fita Maxi 32mm 25 e 50m Azul", azul],
    ["Fita Maxi 32mm 25, 50m Azul", azul],
    ["Fita Maxi 32x100 ou 50 Azul", azul],
    ["Fita Maxi 32mm 25 ou 50 ou 50m Azul", azul],
    ["Fita Maxi 32mm 50m até 50 ~ 25 Azul", azul],
    ["Fita Maxi 32x100 vs 50 Azul", azul],
    ["Fita Maxi 16;32mmx100 Azul", { ...azul, widthMm: null, lengthM: 100 }],
    ["Fita Maxi 16/32x100 Azul", { ...azul, widthMm: null, lengthM: 100 }],
    ["Fita Maxi 32mm/25/50m Azul", { ...azul, widthMm: null }],
    ["Fita Maxi 32mm 50m vs 50 Azul", { ...azul, lengthM: 50 }],
    ["Fita Maxi 32mm (16) Azul", { ...azul, widthMm: null }],
    ["Fita Maxi 32mm 50m / FM 03 Azul", { ...azul, lengthM: 50, model: "FM 03" }],
    ["Fita Maxi 32mm 50m - ref. 123 Azul", { ...azul, lengthM: 50 }],
    ["Fita Maxi 32mm 50m - 2 un Azul", { ...azul, lengthM: 50 }],
    ["Fita Maxi 32mm s / glitter Azul", azul],
    ["Fita Maxi 32mmx100 ou 50 Azul", azul],
    ["Fita Maxi 32mm s/ glitter Azul", azul],
    ["Fita Maxi 32mm s/glitter Azul", azul],
    ["Fita Maxi 32mm sem o glitter Azul", azul],
    ["Fita Maxi 32mm sem nenhum glitter Azul", azul],
    ["Fita Maxi 32mm exceto glitter Azul", azul],
    ["Fita Maxi 32mmx100m 16mmx50m Azul", { ...azul, widthMm: null }],
    ["Fita Maxi 32mm sem glitter Azul", azul],
    ["Fita Maxi 32mm sem Glitter Nova Eva Azul", { ...azul, model: "Nova Eva" }],
    ["Fita Maxi 32mm Glitter (Lisa) Azul", azul],
    ["Fita Maxi 32mm Lisa (Glitter) Azul", azul],
    ["Fita Maxi 32mm não laminada Azul", azul],
    ["Fita Maxi 32mm Lisa Glitter Azul", azul],
    ["Fita Maxi 32mm Lisa Lisa Azul", { ...azul, finish: "Lisa" }],
    ["Fita Maxi 32mm Glitter Azul (cód. 13915)", { ...azul, finish: "Glitter" }],
    ["32MMX100", { ...EMPTY, widthMm: 32, lengthM: 100 }],
    ["Fita Maxi 32mm X 100 Modern Love Azul", { ...azul, lengthM: 100, model: "Modern Love" }],
    ["Fita Maxi 25m 32mm (50m) Azul", azul],
    ["Fita Maxi 32mmx25m 32mmx50m Azul", azul],
    ["Fita Maxi 16mmx25m 32mmx25m Azul", { ...azul, widthMm: null, lengthM: 25 }],
  ];

  it.each(cases)("%s", (descricao, expected) => {
    expect(parseRibbonAttributes(descricao)).toEqual(expected);
  });
});

describe("disputa de dimensões em pares de fita", () => {
  it.each([
    ["FITA MAXI 32MM X 100 PECAS 100% POLIESTER AZUL", 32],
    ["FITA MAXI 32 X 100 PECAS 100% POLIESTER AZUL", null],
    ["FITA MAXI 32MM X 100 G 100% POLIESTER AZUL", 32],
    ["Fita Maxi 32mm x 100 pct (100% poliester) Azul", 32],
    ["Fita Maxi 32mm x 100 pct 100ml Azul", 32],
    ["Fita Maxi 32mm x 100 pct 10cm Azul", 32],
    ["Fita Maxi 32mm x 100 unids 50g Azul", 32],
    ["FITA MAXI 32MM X 100 PECAS 32MM AZUL", 32],
    ["Fita Maxi 32x100 pct 16mm Azul", 16],
    ["FITA MAXI 32MM X 100 FOLHAS - 3 CORES AZUL", 32],
    ["FITA MAXI 32MM X 100 FT 30CM AZUL", 32],
    ["Fita Maxi 32mm X 100 ft - 3 cores Azul", 32],
    ["FITA MAXI 32 X 100 FT 100% POLIESTER AZUL", null],
  ] as const)("preserva unidade incompatível em %s", (nome, widthMm) => {
    expect(parseRibbonAttributes(nome)).toMatchObject({ widthMm, lengthM: null });
  });

  it.each([
    ["16 ou 32x100m", 100],
    ["16/32x100m", 100],
    ["16 a 32x100m", 100],
    ["16 ou 25 ou 32x100m", 100],
    ["16 ou 32x100mm", null],
    ["16/32x100mm", null],
    ["16mm ou 32x100", 100],
    ["32x100 ou 16mm", 100],
    ["16mm/32x100", 100],
    ["16mm ou 32x100m", 100],
    ["32x100m / 16mm", 100],
    ["32mm 16x100", 100],
    ["32mm 16x100mm", null],
    ["16x100m 32mmx50m", null],
    ["30x100mm ou 50", null],
  ] as const)("mantém a disputa de largura em %s", (medidas, lengthM) => {
    const result = parseRibbonAttributes(`Fita Maxi ${medidas} Azul`);
    expect(result).toMatchObject({ widthMm: null, lengthM });
    if (medidas.includes("/")) expect(result.color).toBe("Azul");
  });
});

describe("vínculos entre medidas de fita", () => {
  it.each([
    ["FITA MAXI 32MM X 100 CX 100 AZUL", 32, null],
    ["FITA MAXI 32MM X 100 PARES 100 LISA AZUL", 32, null],
    ["FITA MAXI 32MM X 100 PECAS 100 AZUL", 32, null],
    ["FITA MAXI 32MM X 100 FOLHAS 100 AZUL", 32, null],
    ["FITA MAXI 32MM X 100 PCT 100 AZUL", 32, null],
    ["FITA MAXI 32 X 100 CX 2 AZUL", null, null],
    ["FITA MAXI 32 X 100 PARES 2 AZUL", null, null],
    ["FITA MAXI 32 X 100 PECAS 2 AZUL", null, null],
    ["FITA MAXI 32 X 100 PECAS 50M AZUL", null, 50],
    ["FITA MAXI 32 X 100 CX 50M AZUL", null, 50],
    ["FITA MAXI 32 X 100 FT 50M AZUL", null, 50],
    ["FITA MAXI 32 X 100 PCT 50M AZUL", null, 50],
    ["FITA MAXI 32MM X 100 CX 50M AZUL", 32, 50],
    ["FITA MAXI 32MM X 100 PARES 50M AZUL", 32, 50],
    ["FITA MAXI 100 CX 32MM AZUL", 32, null],
    ["FITA MAXI 100 BOX 32MM X 50M AZUL", 32, 50],
    ["Fita Maxi 32x100mm até 16x100 Azul", null, null],
    ["FITA MAXI 100 PECAS 32MM AZUL", 32, null],
    ["FITA MAXI 100 PARES 50M AZUL", null, 50],
    ["FITA MAXI 100 FOLHAS 32MM X 50M AZUL", 32, 50],
    ["Fita Maxi 16x100 ou 32x50m Azul", null, null],
    ["Fita Maxi 32x100 ou 16x100 Azul", null, 100],
    ["Fita Maxi 16x100 ou 32x100m Azul", null, 100],
    ["Fita Maxi 16x100 ou 32x100mm Azul", null, null],
    ["Fita Maxi 32mmx100 ou 16x50m Azul", null, null],
    ["Fita Maxi 32x100 a 16mm Azul", null, 100],
    ["Fita Maxi 32x100 e 16mm Azul", null, 100],
    ["Fita Maxi 32x100 vs 16mm Azul", null, 100],
    ["Fita Maxi 32x100 ate 16mm Azul", null, 100],
    ["Fita Maxi 16x100 a 32mmx50m Azul", null, null],
    ["Fita 32x100 Azul", null, null],
    ["Fita 32 / 32x100 Azul", null, null],
    ["Fita 16 ou 32x100 Azul", null, null],
    ["Fita 16 - 32x100 Azul", null, null],
    ["Fita 32 / 32x100m Azul", null, 100],
    ["Fita 32mm ou 32x100 Azul", null, null],
  ] as const)("%s", (nome, widthMm, lengthM) => {
    expect(parseRibbonAttributes(nome)).toMatchObject({ widthMm, lengthM });
  });
});

describe("palavras inteiras e conflitos na cadeia de medidas", () => {
  it.each([
    ["FITA MAXI 100 MX 32MM AZUL", 32, null],
    ["FITA MAXI 100 MTSX 32MM AZUL", 32, null],
    ["FITA MAXI 100 CMX 32MM AZUL", 32, null],
    ["FITA MAXI 100 KGX 32MM AZUL", 32, null],
    ["FITA MAXI 100 MLX 32MM AZUL", 32, null],
    ["FITA MAXI 100 DMX 32MM AZUL", 32, null],
    ["FITA MAXI 100 KMX 32MM AZUL", 32, null],
    ["FITA MAXI 100 GRX 32MM AZUL", 32, null],
    ["FITA MAXI 100 POLX 32MM AZUL", 32, null],
    ["FITA MAXI 100 KG X 32MM AZUL", 32, null],
    ["FITA MAXI 100 CM X 32MM AZUL", 32, null],
    ["FITA MAXI 100 METROSX 32MM AZUL", 32, null],
    ["FITA MAXI 100 MILÍMETROSX 32MM AZUL", 32, null],
    ["FITA MAXI 100 YDSX 32MM AZUL", 32, null],
    ["FITA MAXI 100 MMX 50M AZUL", null, 50],
    ["FITA MAXI 100 MX 32MM X 50M AZUL", 32, 50],
    ["Fita 32x100 ou 50m Azul", null, null],
    ["Fita 50m ou 32x100 Azul", null, null],
    ["Fita 32x100 / 50m Azul", null, null],
    ["Fita 32x100 ou 16x50m Azul", null, null],
    ["Fita 32x100 ou 16mmx50m Azul", null, null],
    ["Fita 16mmx50m ou 32x100 Azul", null, null],
    ["Fita 50m até 25m até 32x100 Azul", null, null],
    ["Fita Maxi 32mm 2x50m ou 100m Azul", 32, null],
    ["Fita Maxi 32mm 2x50m ou 50m Azul", 32, 50],
    ["Fita Maxi 32mm 2x50m / 100m Azul", 32, null],
    ["Fita Maxi 32mm 2x50m versus 50m Azul", 32, 50],
    ["Fita Maxi 32mm 2x50m ou 3x50m Azul", 32, 50],
    ["Fita Maxi 32mm 2x50m / 50m até 3x100m Azul", 32, null],
    ["Fita Maxi 32 mmx100m Azul", 32, 100],
    ["Fita Maxi 32mm 2x50m até 100m Azul", 32, null],
    ["Fita Maxi 16x100mm ou 25mm ou 32x100 Azul", null, null],
    ["Fita Maxi 32x100mm 16x100 Azul", null, null],
    ["Fita Maxi 32x100 ou 16x100cm Azul", null, null],
    ["Fita Maxi 32x100 ou 16x50 duzias Azul", null, null],
    ["Fita Maxi 32mmx100m ou 16mmx50cm Azul", null, null],
    ["Fita Maxi 32mmx100m ou 16mmx50 jardas Azul", null, null],
    ["Fita Maxi 16x50 duzias ou 32x100 Azul", null, null],
    ["Fita Maxi 32x100 ou 25mm ou 16x100mm Azul", null, null],
    ["Fita 32 / 32x100 Azul", null, null],
    ["Fita 32 / 32x100m Azul", null, 100],
    ["Fita 32 / 32x100m Nova Eva Azul", null, 100],
    ["Fita Maxi 100 ROLOS / 32MM Azul", 32, null],
    ["Fita Maxi 100 DUZIAS / 32MM Azul", 32, null],
  ] as const)("%s", (nome, widthMm, lengthM) => {
    expect(parseRibbonAttributes(nome)).toMatchObject({ widthMm, lengthM, color: "Azul" });
    if (nome.includes("Nova Eva")) expect(parseRibbonAttributes(nome).model).toBe("Nova Eva");
  });
});
