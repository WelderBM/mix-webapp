import { describe, expect, it } from "vitest";
import {
  buildCatalogHints,
  hintDisplayName,
  isHintEligible,
  matchCatalogHints,
  MAX_HINTS_BYTES,
} from "./catalogHints";

const item = (over: Record<string, unknown> = {}) => ({
  name: "FITA CETIM AZUL 22MM",
  stock: 5,
  status: "pendente" as const,
  suggestedStatus: "candidato" as const,
  flags: [] as string[],
  priority: 10,
  // Campos sensíveis que NUNCA podem sair no índice.
  unitCost: 1.23,
  sourceCode: "123456",
  sourceRef: "7891234567890",
  brand: "PROGRESSO",
  ...over,
});

describe("isHintEligible", () => {
  it("aceita item pendente, com estoque e sem bandeira de descarte", () => {
    expect(isHintEligible(item() as never)).toBe(true);
  });

  it.each([
    ["publicado (a loja já mostra)", { status: "publicado" }],
    ["pulado", { status: "pulado" }],
    ["fora da loja", { status: "fora_da_loja" }],
    ["balão do catálogo", { status: "catalogo" }],
    ["sem estoque", { stock: 0 }],
    ["estoque negativo", { stock: -2 }],
    ["bloqueado", { suggestedStatus: "bloqueado" }],
    ["revisar", { suggestedStatus: "revisar" }],
    ["placeholder", { flags: ["placeholder"] }],
    ["datado", { flags: ["datado"] }],
    ["obsoleto", { flags: ["obsoleto"] }],
    ["perecível", { flags: ["perecivel"] }],
  ])("recusa %s", (_, over) => {
    expect(isHintEligible(item(over) as never)).toBe(false);
  });

  it("aceita atenção com bandeira só informativa", () => {
    expect(isHintEligible(item({ suggestedStatus: "atencao", flags: ["sem_ean", "estoque_unico"] }) as never)).toBe(true);
  });
});

describe("hintDisplayName", () => {
  it("tira a caixa alta e deixa só a primeira letra maiúscula", () => {
    expect(hintDisplayName("FITA CETIM AZUL  22MM C/10M")).toBe("Fita cetim azul 22mm c/10m");
  });

  it("capitaliza a primeira palavra de conteúdo após uma preposição", () => {
    expect(hintDisplayName("DE FITA CETIM")).toBe("de Fita cetim");
  });

  it("preserva a pontuação colada à sigla", () => {
    expect(hintDisplayName("FOLHA EVA, LISA")).toBe("Folha EVA, lisa");
  });

  it("mantém siglas conhecidas em maiúsculas", () => {
    expect(hintDisplayName("FOLHA EVA LISA A4")).toBe("Folha EVA lisa A4");
  });
});

describe("buildCatalogHints", () => {
  it("guarda só nomes: nada de custo, estoque, código, EAN ou marca", () => {
    const names = buildCatalogHints([item() as never]);
    expect(names).toEqual(["Fita cetim azul 22mm"]);
    const json = JSON.stringify(names);
    for (const leak of ["1.23", "123456", "7891234567890", "PROGRESSO", "5"]) {
      expect(json).not.toContain(leak);
    }
  });

  it("ordena pela prioridade da fila e tira repetidos", () => {
    const names = buildCatalogHints([
      item({ name: "PAPEL SEDA ROSA", priority: 1 }),
      item({ name: "LACO PRONTO VERMELHO", priority: 50 }),
      item({ name: "papel seda rosa", priority: 2 }),
      item({ name: "CELULAR VELHO", status: "publicado", priority: 99 }),
    ] as never[]);
    expect(names).toEqual(["Laco pronto vermelho", "Papel seda rosa"]);
  });

  it("pula o nome que excede o teto e aproveita o próximo", () => {
    const names = buildCatalogHints([
      item({ name: "X".repeat(MAX_HINTS_BYTES + 1), priority: 20 }),
      item(),
    ] as never[]);
    expect(names).toEqual(["Fita cetim azul 22mm"]);
  });

  it("para antes de passar do teto de tamanho do documento", () => {
    const big = Array.from({ length: 30_000 }, (_, i) =>
      item({ name: `FITA DECORADA ESTAMPA NUMERO ${i} COM NOME BEM COMPRIDO` }),
    );
    const names = buildCatalogHints(big as never[]);
    expect(names.length).toBeGreaterThan(0);
    expect(names.length).toBeLessThan(big.length);
    expect(new TextEncoder().encode(JSON.stringify(names)).length).toBeLessThanOrEqual(MAX_HINTS_BYTES);
  });
});

describe("matchCatalogHints", () => {
  const names = ["Fita cetim azul 22mm", "Fita cetim rosa 10mm", "Papel seda azul", "Fita gorgurão azul 38mm"];

  it("casa quando todo termo começa alguma palavra, sem acento", () => {
    expect(matchCatalogHints(names, "fita azul")).toEqual(["Fita cetim azul 22mm", "Fita gorgurão azul 38mm"]);
    expect(matchCatalogHints(names, "GORGURAO")).toEqual(["Fita gorgurão azul 38mm"]);
  });

  it.each([0, -1, NaN, Infinity, -Infinity])("não sugere nada com limite %s", (limit) => {
    expect(matchCatalogHints(names, "fi", limit)).toEqual([]);
  });

  it("respeita o teto informado mesmo quando fracionário", () => {
    expect(matchCatalogHints(names, "fi", 2)).toEqual(names.slice(0, 2));
    expect(matchCatalogHints(names, "fi", 1.5)).toEqual(names.slice(0, 1));
  });

  it("devolve no máximo 3", () => {
    expect(matchCatalogHints(names, "fi")).toHaveLength(3);
  });

  it("não busca com termo vazio ou de uma letra", () => {
    expect(matchCatalogHints(names, "")).toEqual([]);
    expect(matchCatalogHints(names, "f a")).toEqual([]);
  });

  it("nada quando não bate", () => {
    expect(matchCatalogHints(names, "balão")).toEqual([]);
  });
});
