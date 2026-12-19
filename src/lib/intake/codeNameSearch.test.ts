import { describe, it, expect } from "vitest";
import {
  DEFAULT_CODE_NAME_LIMIT,
  normalizeCode,
  searchCodeName,
  type CodeNameItem,
} from "./codeNameSearch";

interface CatalogSample extends CodeNameItem {
  price?: number | null;
  stock?: number;
}

const CATALOG: readonly CatalogSample[] = [
  {
    code: "9100",
    name: "FITA MAXI 32MMX100M REF 2041 VERMELHA",
    ref: "7898123400011",
    brand: "Albano",
    price: 44,
    stock: 6,
  },
  {
    code: "20410",
    name: "BALÃO SÃO ROQUE N.7 LILÁS C/50",
    ref: "SR-20410",
    brand: "São Roque",
    price: 16.5,
    stock: 12,
  },
  {
    code: "82041",
    name: "CAIXA PRESENTE TAM M CORAÇÃO",
    ref: null,
    brand: "Cromus",
    price: 14,
    stock: 4,
  },
  {
    code: "2041",
    name: "BALÃO ROXO N.7 C/50 UND.",
    ref: "7891122334455",
    brand: "Pic Pic",
    price: 15,
    stock: 20,
  },
  {
    code: "AB-1",
    name: "FITA CETIM PROGRESSO N.5 VERMELHO",
    ref: "PR-005",
    brand: "Progresso",
    price: 10,
    stock: 15,
  },
  {
    code: "AB-10",
    name: "FITA GORGURÃO N.5 ROSA",
    ref: null,
    brand: null,
    price: 12,
    stock: 8,
  },
  {
    code: "XAB-1",
    name: "LAÇO PRONTO G VERMELHO",
    ref: undefined,
    brand: undefined,
    price: 6,
    stock: 30,
  },
  {
    code: "305",
    name: "balao coracao amarelo n.9",
    ref: null,
    brand: "São Roque",
    price: 18,
    stock: 9,
  },
  {
    code: "1508",
    name: "SACO POLI TRANSPARENTE 20X30 C/100",
    ref: "PL-2030",
    brand: "Cromus",
    price: 22,
    stock: 5,
  },
];

describe("normalizeCode", () => {
  it("ignora caixa, acento e separadores", () => {
    expect(normalizeCode("AB-1")).toBe("ab1");
    expect(normalizeCode("ab1")).toBe("ab1");
    expect(normalizeCode("AB 1")).toBe("ab1");
    expect(normalizeCode("ÁB/1.2_3")).toBe("ab123");
    expect(normalizeCode("  ---  ")).toBe("");
  });
});

describe("searchCodeName", () => {
  it("coloca código exato no topo acima de prefixo, parcial e nome com os mesmos dígitos", () => {
    const results = searchCodeName(CATALOG, "2041");

    expect(results.map((r) => [r.item.code, r.matchKind])).toEqual([
      ["2041", "exact-code"],
      ["20410", "code-prefix"],
      ["82041", "code-partial"],
      ["9100", "terms"],
    ]);
  });

  it("preserva a referência exata do objeto original (campos extras como price/stock)", () => {
    const [first] = searchCodeName(CATALOG, "2041");
    const original = CATALOG.find((i) => i.code === "2041");

    expect(first.item).toBe(original);
    expect(first.item.price).toBe(15);
    expect(first.item.stock).toBe(20);
  });

  it("acha código com hífen quando consultado sem hífen, com espaço ou outra caixa", () => {
    // Consulta de um termo só usa code-prefix e code-partial normalmente
    for (const q of ["ab1", "AB1", "áb1"]) {
      const results = searchCodeName(CATALOG, q);
      expect(results.map((r) => [r.item.code, r.matchKind])).toEqual([
        ["AB-1", "exact-code"],
        ["AB-10", "code-prefix"],
        ["XAB-1", "code-partial"],
      ]);
    }

    // Com 2+ termos, a junção vale só para exact-code: AB-10 cai para terms e XAB-1 sai
    for (const q of ["AB-1", "AB 1", "ab 1", "áb-1"]) {
      const results = searchCodeName(CATALOG, q);
      expect(results.map((r) => [r.item.code, r.matchKind])).toEqual([
        ["AB-1", "exact-code"],
        ["AB-10", "terms"],
      ]);
    }
  });

  it("não promove junção multi-termo para code-prefix ou code-partial (caso '7 50')", () => {
    const items: CodeNameItem[] = [
      { code: "17502", name: "CAIXA PRESENTE TAM P" },
      { code: "7509", name: "FITA CETIM BRANCA" },
      { code: "2041", name: "BALÃO ROXO N.7 C/50 UND." },
    ];

    expect(searchCodeName(items, "7 50").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["2041", "terms"],
    ]);

    // Código exato que casa a junção continua vindo no topo
    const withExact: CodeNameItem[] = [
      ...items,
      { code: "7-50", name: "LAÇO ESPECIAL" },
    ];
    expect(searchCodeName(withExact, "7 50").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["7-50", "exact-code"],
      ["2041", "terms"],
    ]);
  });

  it("não entra em code-prefix/code-partial para consulta de 1 caractere, mas mantém exact-code e terms", () => {
    const items: CodeNameItem[] = [
      { code: "2041", name: "BALÃO ROXO N.7 C/50 UND." },
      { code: "701", name: "FITA LISA BRANCA" },
      { code: "1750", name: "CAIXA PRESENTE" },
      { code: "7", name: "FITA ESPECIAL" },
    ];

    expect(searchCodeName(items, "7").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["7", "exact-code"],
      ["2041", "terms"],
      ["701", "terms"],
    ]);
  });

  it("ranqueia prefixo de código antes de código parcial (trecho do meio)", () => {
    const items: CodeNameItem[] = [
      { code: "2041", name: "BALÃO ROXO N.7" },
      { code: "0419", name: "FITA LISA 16X50" },
      { code: "90415", name: "CAIXA KRAFT P" },
      { code: "041", name: "SACO PRESENTE" },
    ];

    const results = searchCodeName(items, "041");
    expect(results.map((r) => [r.item.code, r.matchKind])).toEqual([
      ["041", "exact-code"],
      ["0419", "code-prefix"],
      ["2041", "code-partial"],
      ["90415", "code-partial"],
    ]);
  });

  it("acha trecho do meio do código (041 acha 2041), mas não meio de palavra do nome", () => {
    const byCodePartial = searchCodeName(CATALOG, "041");
    expect(byCodePartial.map((r) => [r.item.code, r.matchKind])).toEqual([
      ["20410", "code-partial"],
      ["82041", "code-partial"],
      ["2041", "code-partial"],
    ]);

    expect(searchCodeName(CATALOG, "alao")).toEqual([]);
    expect(searchCodeName(CATALOG, "corac")).toHaveLength(2);
    expect(searchCodeName(CATALOG, "racao")).toEqual([]);
  });

  it("ignora acento e caixa nos dois sentidos (consulta sem acento ↔ item com acento e vice-versa)", () => {
    // Consulta sem acento/minúscula acha item em MAIÚSCULA COM ACENTO ("BALÃO ROXO...")
    const noAccentQuery = searchCodeName(CATALOG, "balao lilas");
    expect(noAccentQuery.map((r) => [r.item.code, r.matchKind])).toEqual([
      ["20410", "terms"],
    ]);

    // Consulta COM ACENTO/MAIÚSCULA acha item minúsculo sem acento ("balao coracao amarelo n.9")
    const accentedQuery = searchCodeName(CATALOG, "BALÃO CORAÇÃO AMARELO");
    expect(accentedQuery.map((r) => [r.item.code, r.matchKind])).toEqual([
      ["305", "terms"],
    ]);
  });

  it("casa múltiplos termos parciais fora de ordem e mistura código + nome/ref/marca", () => {
    expect(searchCodeName(CATALOG, "rox 204").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["2041", "terms"],
    ]);

    expect(searchCodeName(CATALOG, "cetim ab1").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["AB-1", "terms"],
    ]);

    expect(searchCodeName(CATALOG, "progr verm").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["AB-1", "terms"],
    ]);

    expect(searchCodeName(CATALOG, "pl2030 saco").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["1508", "terms"],
    ]);
  });

  it("não casa quando algum termo não existe ou só aparece no meio do código em consulta multi-termo", () => {
    expect(searchCodeName(CATALOG, "balao azul")).toEqual([]);
    expect(searchCodeName(CATALOG, "2041 azul")).toEqual([]);
    expect(searchCodeName(CATALOG, "inexistente")).toEqual([]);
    // Parcial no meio do código ("041" em "2041") não vale dentro de consulta multi-termo
    expect(searchCodeName(CATALOG, "rox 041")).toEqual([]);
  });

  it("retorna vazio para consulta vazia ou apenas espaços/pontuação", () => {
    for (const q of ["", "   ", "\t\n", "---", ".,/!@#", " - / . "]) {
      expect(searchCodeName(CATALOG, q)).toEqual([]);
    }
  });

  it("respeita options.limit (padrão 50, limite positivo, fracionário, zero, negativo, ±Infinity e NaN)", () => {
    const many: CodeNameItem[] = Array.from({ length: 65 }, (_, i) => ({
      code: String(1000 + i),
      name: `FITA CETIM COR ${i + 1}`,
    }));

    expect(DEFAULT_CODE_NAME_LIMIT).toBe(50);
    expect(searchCodeName(many, "fita")).toHaveLength(50);
    expect(searchCodeName(many, "fita", { limit: 5 })).toHaveLength(5);
    expect(searchCodeName(many, "fita", { limit: 2.9 })).toHaveLength(2);
    expect(searchCodeName(many, "fita", { limit: 0.5 })).toEqual([]);
    expect(searchCodeName(many, "fita", { limit: 0 })).toEqual([]);
    expect(searchCodeName(many, "fita", { limit: -10 })).toEqual([]);
    expect(searchCodeName(many, "fita", { limit: -Infinity })).toEqual([]);
    expect(searchCodeName(many, "fita", { limit: Number.NaN })).toEqual([]);
    expect(searchCodeName(many, "fita", { limit: Infinity })).toHaveLength(65);
  });

  it("trata ref e brand nulos ou ausentes com segurança", () => {
    const items: CodeNameItem[] = [
      { code: "701", name: "FITA LISA BRANCA", ref: null, brand: null },
      { code: "702", name: "FITA LISA PRETA" },
      { code: "703", name: "FITA LISA VERDE", ref: "", brand: "" },
    ];

    expect(searchCodeName(items, "fita lisa").map((r) => r.item.code)).toEqual([
      "701",
      "702",
      "703",
    ]);
  });

  it("mantém desempate estável pela ordem original e não deduplica códigos repetidos", () => {
    const items: CodeNameItem[] = [
      { code: "500", name: "FITA CETIM AZUL (LOTE A)" },
      { code: "5001", name: "FITA CETIM AZUL (PREFIXO 1)" },
      { code: "500", name: "FITA CETIM AZUL (LOTE B)" },
      { code: "5002", name: "FITA CETIM AZUL (PREFIXO 2)" },
      { code: "9500", name: "FITA CETIM AZUL (PARCIAL 1)" },
      { code: "8500", name: "FITA CETIM AZUL (PARCIAL 2)" },
      { code: "100", name: "CAIXA 500 ML (TERMO 1)" },
      { code: "101", name: "SACO 500 UN (TERMO 2)" },
    ];

    const results = searchCodeName(items, "500");
    expect(results.map((r) => [r.item.code, r.item.name, r.matchKind])).toEqual([
      ["500", "FITA CETIM AZUL (LOTE A)", "exact-code"],
      ["500", "FITA CETIM AZUL (LOTE B)", "exact-code"],
      ["5001", "FITA CETIM AZUL (PREFIXO 1)", "code-prefix"],
      ["5002", "FITA CETIM AZUL (PREFIXO 2)", "code-prefix"],
      ["9500", "FITA CETIM AZUL (PARCIAL 1)", "code-partial"],
      ["8500", "FITA CETIM AZUL (PARCIAL 2)", "code-partial"],
      ["100", "CAIXA 500 ML (TERMO 1)", "terms"],
      ["101", "SACO 500 UN (TERMO 2)", "terms"],
    ]);
  });

  it("não casa item de código vazio como código e não muta a lista de entrada", () => {
    const items: CodeNameItem[] = [
      { code: "", name: "BALÃO DOURADO N.9" },
      { code: " - ", name: "BALÃO PRATA N.9" },
      { code: "2041", name: "BALÃO ROXO N.7" },
    ];
    const snapshot = items.map((i) => ({ ...i }));

    const results = searchCodeName(items, "balao");
    expect(results.map((r) => [r.item.code, r.matchKind])).toEqual([
      ["", "terms"],
      [" - ", "terms"],
      ["2041", "terms"],
    ]);
    expect(items).toEqual(snapshot);
  });

  it("casa códigos numéricos com ou sem zeros à esquerda, inclusive em busca código+nome", () => {
    const items: CodeNameItem[] = [
      { code: "0004321", name: "LAÇO AZUL", brand: "TESTE" },
      { code: "4322", name: "LAÇO VERDE", brand: "TESTE" },
      { code: "123456789", name: "PRODUTO LONGO" },
      { code: "701", name: "BALÃO ROXO N.7" },
    ];

    expect(searchCodeName(items, "4321").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["0004321", "exact-code"],
    ]);
    expect(searchCodeName(items, "0004322").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["4322", "exact-code"],
    ]);
    expect(searchCodeName(items, "432").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["0004321", "code-prefix"],
      ["4322", "code-prefix"],
    ]);
    expect(searchCodeName(items, "000432").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["0004321", "code-prefix"],
      ["4322", "code-prefix"],
    ]);
    expect(searchCodeName(items, "4321 azul").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["0004321", "terms"],
    ]);
    expect(searchCodeName(items, "432 azul").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["0004321", "terms"],
    ]);
    expect(searchCodeName(items, "0004322 verde").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["4322", "terms"],
    ]);
    expect(searchCodeName(items, "123456789 longo").map((r) => [r.item.code, r.matchKind])).toEqual([
      ["123456789", "terms"],
    ]);
    // Zeros à esquerda de 2 dígitos ("07") não devem casar prefixo de código "701" em consulta multi-termo
    expect(searchCodeName(items, "balao 07")).toEqual([]);
  });
});
