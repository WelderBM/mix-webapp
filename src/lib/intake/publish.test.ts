import { describe, it, expect } from "vitest";
import {
  appendGroupVariants,
  brandForProduct,
  buildGroupProductFromIntake,
  validateGroup,
  buildProductFromIntake,
  extractRollMeters,
  matchCategory,
  parsePrice,
  statusTransitionDeltas,
  validateLaunch,
  type LaunchInput,
} from "./publish";
import { getEffectiveUnitPrice } from "@/lib/ribbon-pricing";
import type { IntakeItem } from "@/types/intake";
import type { Product } from "@/types";

const item = (o: Partial<IntakeItem> = {}): IntakeItem =>
  ({
    id: "13734",
    sourceCode: "13734",
    name: "CANECA BRANCA 300ML",
    stock: 5,
    suggestedType: "STANDARD_ITEM",
    suggestedUnit: "un",
    status: "pendente",
    ...o,
  }) as IntakeItem;

const input = (o: Partial<LaunchInput> = {}): LaunchInput => ({
  name: "CANECA BRANCA 300ML",
  price: 19.9,
  categoryName: "Canecas",
  unit: "un",
  packQty: null,
  photoUrls: ["https://img/x.webp"],
  rollMeters: null,
  ...o,
});

describe("extractRollMeters", () => {
  it("lê a metragem do nome do Noturno", () => {
    expect(extractRollMeters("FITA MAXI TRUE LOVE 32MMX100M VERMELHO")).toBe(100);
    expect(extractRollMeters("FITA CETIM N.5 22MM 10 M")).toBe(10);
    expect(extractRollMeters("FITA GORGURAO 9MM X 50M")).toBe(50);
    expect(extractRollMeters("FITA CETIM 22MMX10MTS ROSE")).toBe(10);
    expect(extractRollMeters("FITA VOIL 38MM 10 METROS")).toBe(10);
    expect(extractRollMeters("FITA MAXI FM 03D 32MMX100 AMEIXA/OURO")).toBe(100);
    expect(extractRollMeters("FITA MAXI FM 100L 16MMX50 VERMELHO")).toBe(50);
  });

  it("não confunde milímetro nem mililitro com metro", () => {
    expect(extractRollMeters("FITA CETIM 22MM VERMELHA")).toBeNull();
    expect(extractRollMeters("FITA 48MMX40MM DE EMP")).toBeNull();
    expect(extractRollMeters("CANECA 300ML")).toBeNull();
  });
});

describe("matchCategory", () => {
  const cats = [{ name: "Fitas" }, { name: "sacos" }, { name: "Ursinhos" }];
  it("casa a chave normalizada com o nome livre da categoria", () => {
    expect(matchCategory("fitas", cats)).toBe("Fitas");
    expect(matchCategory("ursinhos", cats)).toBe("Ursinhos");
  });
  it("sem palpite ou sem categoria correspondente → null", () => {
    expect(matchCategory(null, cats)).toBeNull();
    expect(matchCategory("caixas", cats)).toBeNull();
  });
});

describe("parsePrice", () => {
  it("aceita vírgula, ponto e milhar pt-BR", () => {
    expect(parsePrice("12,90")).toBe(12.9);
    expect(parsePrice("12.90")).toBe(12.9);
    expect(parsePrice("1.234,50")).toBe(1234.5);
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("abc")).toBeNull();
  });
});

describe("validateLaunch", () => {
  it("passa com tudo preenchido", () => {
    expect(validateLaunch(input(), false)).toBeNull();
  });
  it("exige preço positivo, categoria e foto", () => {
    expect(validateLaunch(input({ price: null }), false)).toMatch(/preço/);
    expect(validateLaunch(input({ price: 0 }), false)).toMatch(/preço/);
    expect(validateLaunch(input({ categoryName: "" }), false)).toMatch(/categoria/);
    expect(validateLaunch(input({ photoUrls: [] }), false)).toMatch(/foto/);
  });
  it("exige escolher como é vendido (exceto fita)", () => {
    expect(validateLaunch(input({ unit: null }), false)).toMatch(/pacote, unidade ou metro/);
    expect(validateLaunch(input({ unit: null, rollMeters: 100 }), true)).toBeNull();
  });

  it("pacote exige quantidade inteira maior que 1", () => {
    expect(validateLaunch(input({ unit: "pct", packQty: null }), false)).toMatch(/unidades vêm no pacote/);
    expect(validateLaunch(input({ unit: "pct", packQty: 1 }), false)).toMatch(/unidades vêm no pacote/);
    expect(validateLaunch(input({ unit: "pct", packQty: 2.5 }), false)).toMatch(/unidades vêm no pacote/);
    expect(validateLaunch(input({ unit: "pct", packQty: 100 }), false)).toBeNull();
  });

  it("fita exige metragem do rolo", () => {
    expect(validateLaunch(input({ rollMeters: null }), true)).toMatch(/metros/);
    expect(validateLaunch(input({ rollMeters: 100 }), true)).toBeNull();
  });
});

describe("buildProductFromIntake", () => {
  it("várias fotos: a primeira é a capa e vira imageUrl (#201)", () => {
    const p = buildProductFromIntake(item(), input({ photoUrls: ["a.webp", "b.webp", "c.webp"] }));
    expect(p.images).toEqual([
      { id: "cover", url: "a.webp", isCover: true },
      { id: "foto-2", url: "b.webp", isCover: false },
      { id: "foto-3", url: "c.webp", isCover: false },
    ]);
    expect(p.imageUrl).toBe("a.webp");
  });

  it("grava a subcategoria escolhida (#232) e omite quando não há", () => {
    expect(buildProductFromIntake(item(), input({ subcategoryName: "Seda" })).subcategory).toBe("Seda");
    expect(buildProductFromIntake(item(), input({ subcategoryName: null })).subcategory).toBeUndefined();
    expect(buildProductFromIntake(item(), input()).subcategory).toBeUndefined();
  });

  it("item comum: preço, unidade, foto de capa e vínculo com o Noturno", () => {
    const p = buildProductFromIntake(item(), input());
    expect(p).toMatchObject({
      type: "STANDARD_ITEM",
      price: 19.9,
      unit: "un",
      category: "Canecas",
      imageUrl: "https://img/x.webp",
      images: [{ id: "cover", url: "https://img/x.webp", isCover: true }],
      inStock: true,
      disabled: false,
      sourceCode: "13734",
    });
    expect(getEffectiveUnitPrice({ id: "x", ...p } as Product)).toBe(19.9);
  });

  it("fita de laço vira rolo fechado vendável pelo preço do rolo", () => {
    const p = buildProductFromIntake(
      item({ suggestedType: "RIBBON" }),
      input({ price: 25, rollMeters: 100 })
    );
    expect(p).toMatchObject({
      type: "RIBBON",
      unit: "m",
      rollPrice: 25,
      canBeSoldAsRoll: true,
      ribbonInventory: { status: "FECHADO", remainingMeters: 100, totalRollMeters: 100 },
    });
    expect(p).not.toHaveProperty("price");
    expect(getEffectiveUnitPrice({ id: "x", ...p } as Product)).toBe(25);
  });

  it("grava a medida reconhecida no balão sem trocar o nome aprovado (#455)", () => {
    const balloon = item({ family: "BALAO", name: "BALAO METALIZADO 1640 CM ROSE 2" });
    const p = buildProductFromIntake(balloon, input({ name: "Balão número 2" }));
    expect(p).toMatchObject({ name: "Balão número 2", balloonSizeLabel: "40 cm" });
    expect(buildProductFromIntake(item({ family: "BALAO", name: "BALAO TEMATICO LEAO" }), input()))
      .not.toHaveProperty("balloonSizeLabel");
  });

  it.each([
    "BALAO LISO BRANCO 50 UN",
    "BALAO LATEX ROXO 25 UNID",
    "BALAO 50 UND ROXO",
    // Com marcador de látex e pacote na primeira posição: exercita o
    // packageMarker de verdade (revisão cruzada do #603).
    "BALAO 50 UND LISO ROXO",
    "BALAO 25 UNID NEON ROSA",
    "BALAO 50 PCS LISO ROXO",
    "BALAO 50 LISO ROXO",
    "BALAO 6,50 LISO ROXO",
  ])(
    "não confunde quantidade com polegadas em %s",
    (name) => {
      const p = buildProductFromIntake(item({ family: "BALAO", name }), input());
      expect(p).not.toHaveProperty("balloonSizeLabel");
    },
  );

  it("decimal com ponto não trunca: 6.5 vira 6,5 polegadas (#455)", () => {
    const p = buildProductFromIntake(item({ family: "BALAO", name: "BALAO 6.5 LISO C/50 LILAS" }), input());
    expect(p.balloonSizeLabel).toBe('6,5"');
  });

  it("faixa colada no C vira faixa, não só o último número (#455)", () => {
    const p = buildProductFromIntake(item({ family: "BALAO", name: "BALAO METAL C70-75 CM N.0 PRATA" }), input());
    expect(p.balloonSizeLabel).toBe("70–75 cm");
  });

  it("pacote grava a quantidade; unidade não", () => {
    const pack = buildProductFromIntake(item(), input({ unit: "pct", packQty: 100, price: 18 }));
    expect(pack).toMatchObject({ unit: "pct", packQty: 100, price: 18 });
    const unit = buildProductFromIntake(item(), input({ unit: "un", packQty: 100 }));
    expect(unit.packQty).toBeUndefined();
  });

  it("estoque zero publica fora de estoque", () => {
    expect(buildProductFromIntake(item({ stock: 0 }), input()).inStock).toBe(false);
  });
});

describe("statusTransitionDeltas", () => {
  it("publicar tira um pendente da família", () => {
    expect(statusTransitionDeltas("pendente", "publicado")).toEqual({
      byStatus: { pendente: -1, publicado: 1 },
      familyPending: -1,
    });
  });
  it("voltar para pendentes devolve à família", () => {
    expect(statusTransitionDeltas("pulado", "pendente").familyPending).toBe(1);
  });
  it("mesmo status não muda nada", () => {
    expect(statusTransitionDeltas("pulado", "pulado")).toEqual({ byStatus: {}, familyPending: 0 });
  });
});

describe("lançamento em grupo (#201)", () => {
  const m = (sourceCode: string, label: string, stock: number) => ({
    item: item({ sourceCode, stock }),
    label,
  });
  it("um produto com uma variação por cor; id = código do Noturno", () => {
    const p = buildGroupProductFromIntake(
      [m("501", "Branco cor 501", 3), m("540", "Verde cor 540", 0)],
      input({ name: "Zíper nylon 15cm" }),
    );
    expect(p.name).toBe("Zíper nylon 15cm");
    expect(p.sourceCode).toBeUndefined();
    expect(p.inStock).toBe(true);
    expect(p.variants).toEqual([
      { id: "501", type: "Cor", name: "Branco cor 501", inStock: true, attributes: { Cor: "Branco cor 501" } },
      { id: "540", type: "Cor", name: "Verde cor 540", inStock: false, attributes: { Cor: "Verde cor 540" } },
    ]);
  });
  it("não usa a primeira medida como tamanho do grupo (#455)", () => {
    const a = { item: item({ family: "BALAO", name: "BALAO 9 LISO C/50 ROXO" }), label: '9"' };
    const b = { item: item({ family: "BALAO", name: "BALAO 16 LISO C/10 ROXO" }), label: '16"' };
    expect(buildProductFromIntake(a.item, input()).balloonSizeLabel).toBe('9"');
    expect(buildGroupProductFromIntake([a, b], input()).balloonSizeLabel).toBeUndefined();
  });

  it("sem nenhuma cor em estoque, produto esgotado", () => {
    expect(buildGroupProductFromIntake([m("1", "A", 0), m("2", "B", 0)], input()).inStock).toBe(false);
  });
  it("valida: 2+ cores, nomes preenchidos e diferentes", () => {
    expect(validateGroup([m("1", "Azul", 1)])).toMatch(/2 opções/);
    expect(validateGroup([m("1", "Azul", 1), m("2", " ", 1)])).toMatch(/nome/);
    expect(validateGroup([m("1", "Azul", 1), m("2", "azul", 1)])).toMatch(/mesmo nome/);
    expect(validateGroup([m("1", "Azul", 1), m("2", "Verde", 1)])).toBeNull();
    const many = Array.from({ length: 201 }, (_, k) => m(String(k), `Cor ${k}`, 1));
    expect(validateGroup(many)).toMatch(/grande demais/);
  });
});

describe("appendGroupVariants (#253)", () => {
  const existing = [
    { id: "1", type: "Cor", name: "Azul", inStock: false, attributes: { Cor: "Azul" } },
  ];

  it("acrescenta a cor nova com o código do Noturno e recalcula o estoque", () => {
    const r = appendGroupVariants(existing, [
      { item: item({ sourceCode: "2", stock: 3 }), label: "Verde" },
    ]);
    expect(r).toEqual({
      inStock: true,
      variants: [
        existing[0],
        { id: "2", type: "Cor", name: "Verde", inStock: true, attributes: { Cor: "Verde" } },
      ],
    });
  });

  it("código que já é variação não duplica", () => {
    const r = appendGroupVariants(existing, [{ item: item({ sourceCode: "1" }), label: "Azul" }]);
    expect(r).toEqual({ inStock: false, variants: existing });
  });

  it("nome repetido com código diferente é erro", () => {
    const r = appendGroupVariants(existing, [{ item: item({ sourceCode: "9" }), label: " azul " }]);
    expect("error" in r && r.error).toMatch(/^O produto já tem uma opção "azul"./);
  });
});

describe("brandForProduct (#55)", () => {
  it("leva a marca do Noturno com inicial maiúscula", () => {
    expect(brandForProduct({ brand: "SAO ROQUE", flags: [] })).toBe("Sao Roque");
    expect(brandForProduct({ brand: "3M", flags: [] })).toBe("3M");
    expect(brandForProduct({ brand: "JBL", flags: [] })).toBe("JBL");
  });
  it("marca genérica ou vazia fica de fora", () => {
    expect(brandForProduct({ brand: "DIVERSOS", flags: ["marca_generica"] })).toBeUndefined();
    expect(brandForProduct({ brand: null, flags: [] })).toBeUndefined();
  });
});
