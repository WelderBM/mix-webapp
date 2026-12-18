import { describe, expect, it } from "vitest";
import {
  buildCashPriceBatchPreview,
  calculatePercentReducedCashPrice,
  CASH_PRICE_BATCH_UNIT_LABELS,
  CASH_PRICE_BATCH_UNITS,
  isCashPriceBatchUnit,
  type CashPriceBatchItemInput,
  type CashPriceBatchPreviewInput,
} from "./cash-price-batch-preview";

function makeItem(
  overrides: Partial<CashPriceBatchItemInput> = {}
): CashPriceBatchItemInput {
  return {
    id: "prod-ficticio-1",
    label: "Item Fictício A",
    unit: "unit",
    regularPrice: 50,
    previousCashPrice: null,
    ...overrides,
  };
}

describe("cash-price-batch-preview (#521 fatia 1 / #782)", () => {
  describe("helpers de unidade e arredondamento determinístico", () => {
    it("reconhece apenas as unidades válidas separadas", () => {
      expect(CASH_PRICE_BATCH_UNITS).toEqual(["closed_roll", "meter", "unit"]);
      expect(CASH_PRICE_BATCH_UNIT_LABELS).toEqual({
        closed_roll: "Rolo fechado",
        meter: "Metro",
        unit: "Unidade",
      });
      expect(isCashPriceBatchUnit("closed_roll")).toBe(true);
      expect(isCashPriceBatchUnit("meter")).toBe(true);
      expect(isCashPriceBatchUnit("unit")).toBe(true);
      expect(isCashPriceBatchUnit("box")).toBe(false);
      expect(isCashPriceBatchUnit(null)).toBe(false);
      expect(isCashPriceBatchUnit(undefined)).toBe(false);
    });

    it("aplica arredondamento meio-para-cima (half-up) em centavos na redução percentual", () => {
      // 10.05 * 90% = 9.045 -> half-up em centavos = 9.05
      expect(calculatePercentReducedCashPrice(10.05, 10)).toBe(9.05);
      // Clássico de ponto flutuante: 2.01 * 50% = 1.005 (1.005 * 100 = 100.49999999999999) -> half-up = 1.01
      expect(calculatePercentReducedCashPrice(2.01, 50)).toBe(1.01);
      // 33.33 * 85% = 28.3305 -> abaixo de meio centavo = 28.33
      expect(calculatePercentReducedCashPrice(33.33, 15)).toBe(28.33);
      // 10 * 66.67% = 6.667 -> acima de meio centavo = 6.67
      expect(calculatePercentReducedCashPrice(10, 33.33)).toBe(6.67);
      // Valor exato sem fração residual
      expect(calculatePercentReducedCashPrice(44, 5)).toBe(41.8);
      // Chamadas diretas com argumentos fora da faixa ou com fração de centavo retornam NaN
      expect(calculatePercentReducedCashPrice(0, 10)).toBeNaN();
      expect(calculatePercentReducedCashPrice(-10, 10)).toBeNaN();
      expect(calculatePercentReducedCashPrice(10.123, 10)).toBeNaN();
      expect(calculatePercentReducedCashPrice(0.005, 10)).toBeNaN();
      expect(calculatePercentReducedCashPrice(10, 0)).toBeNaN();
      expect(calculatePercentReducedCashPrice(10, 100)).toBeNaN();
      expect(calculatePercentReducedCashPrice(10, Number.NaN)).toBeNaN();
      // Ruído IEEE-754 de valor exato em centavos (0.1 + 0.2 === 0.30000000000000004) segue válido
      expect(calculatePercentReducedCashPrice(0.1 + 0.2, 10)).toBe(0.27);
    });
  });

  describe("precisão em centavos", () => {
    it.each([
      [{ fixedPrice: 10.000000000005 }, "invalid_fixed_price"],
      [{ fixedPrice: 0.009999999995 }, "invalid_fixed_price"],
      [{ amountReduction: 10.000000000005 }, "invalid_amount_reduction"],
    ] as const)("rejeita fração em %o sem gerar registro", (proposal, reasonCode) => {
      const result = buildCashPriceBatchPreview({
        items: [makeItem({ id: "a", regularPrice: 20 })],
        selectedIds: ["a"],
        proposal,
      });
      expect(result.items[0]).toMatchObject({ status: "invalid", applicable: false, reasonCode });
      expect(result.items[0].reasonMessage).toContain("centavo");
      expect(result.auditRecord.entries).toHaveLength(0);
    });

    it.each([
      { currentCashPrice: 10.000000000005 },
      { currentRegularPrice: 20.000000000005 },
    ])("detecta conflito na releitura %o", (reread) => {
      const result = buildCashPriceBatchPreview({
        items: [makeItem({ id: "a", regularPrice: 20, previousCashPrice: 10, ...reread })],
        selectedIds: ["a"],
        proposal: { fixedPrice: 9 },
      });
      expect(result.items[0]).toMatchObject({ status: "conflict", applicable: false });
      expect(result.auditRecord.entries).toHaveLength(0);
    });

    it("aplica o teto antes de converter para centavos", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({ id: "a", regularPrice: 100_000_000 }),
          makeItem({ id: "b", regularPrice: 100_000_000.0000001 }),
        ],
        selectedIds: ["a", "b"],
        proposal: { fixedPrice: 10 },
      });
      expect(result.items[0]).toMatchObject({ status: "valid", regularPrice: 100_000_000 });
      expect(result.items[1]).toMatchObject({ applicable: false, reasonCode: "invalid_regular_price" });
      expect(result.auditRecord.entries).toHaveLength(1);
    });

    it.each([
      [50.00000000001, 0.01, 0.02],
      [50, 0.02, 0.01],
      [49.99999999999, 0.02, 0.01],
    ])("arredonda três centavos com redução de %s%%", (percentReduction, proposedCashPrice, savings) => {
      const result = buildCashPriceBatchPreview({
        items: [makeItem({ id: "a", regularPrice: 0.03 })],
        selectedIds: ["a"],
        proposal: { percentReduction },
      });
      expect(result.items[0]).toMatchObject({ status: "valid", proposedCashPrice, savings });
    });

    it("mantém a precisão do percentual no teto", () => {
      // Desconto exato em centavos = percentual × 10^8 = 5.000.000.000,500001.
      // Restam 4.999.999.999,499999 centavos, abaixo da metade.
      expect(calculatePercentReducedCashPrice(100_000_000, 50.00000000500001))
        .toBe(49_999_999.99);
    });
  });

  describe("proposta de valor fixo", () => {
    it("preserva o valor fixo exato sem arredondamento e calcula economia precisa", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({
            id: "item-1",
            label: "Fita Fictícia A (Rolo)",
            unit: "closed_roll",
            regularPrice: 10,
            previousCashPrice: null,
          }),
          makeItem({
            id: "item-2",
            productId: "prod-balao",
            variantId: "var-vermelho",
            label: "Balão Fictício — Vermelho",
            unit: "unit",
            regularPrice: 15,
            previousCashPrice: 14,
          }),
        ],
        selectedIds: ["item-1", "item-2"],
        proposal: { fixedPrice: 9.9 },
      });

      expect(result.proposalMode).toBe("fixed");
      expect(result.items[0]).toMatchObject({
        id: "item-1",
        productId: "item-1",
        variantId: null,
        unit: "closed_roll",
        selected: true,
        applicable: true,
        status: "valid",
        reasonCode: null,
        reasonMessage: null,
        regularPrice: 10,
        previousCashPrice: null,
        proposedCashPrice: 9.9,
        savings: 0.1,
      });
      expect(result.items[1]).toMatchObject({
        id: "item-2",
        productId: "prod-balao",
        variantId: "var-vermelho",
        unit: "unit",
        selected: true,
        applicable: true,
        status: "valid",
        regularPrice: 15,
        previousCashPrice: 14,
        proposedCashPrice: 9.9,
        savings: 5.1,
      });
      expect(result.summary.totalSavings).toBe(5.2);
    });

    it("rejeita valor fixo com fração de centavo (ex.: 12.345) sem arredondar silenciosamente", () => {
      for (const fractionalFixed of [12.345, 0.005, 0.001, 10.0001, 1e-12]) {
        const result = buildCashPriceBatchPreview({
          items: [makeItem({ id: "item-dec", regularPrice: 15 })],
          selectedIds: ["item-dec"],
          proposal: { fixedPrice: fractionalFixed },
        });

        expect(result.proposalMode).toBe("fixed");
        expect(result.items[0]).toMatchObject({
          status: "invalid",
          applicable: false,
          reasonCode: "invalid_fixed_price",
          proposedCashPrice: null,
          savings: null,
        });
        expect(result.items[0].reasonMessage).toContain("centavo");
        expect(result.auditRecord.entries).toHaveLength(0);
        expect(result.auditRecord.proposalValue).toBeNull();
      }
    });

    it("aceita valores normais com 2 casas (12.34, 19.99, 0.29, 1.14) e absorve ruído IEEE-754 (0.1 + 0.2)", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({ id: "i1", regularPrice: 19.99 }),
          makeItem({ id: "i2", regularPrice: 15 }),
        ],
        selectedIds: ["i1", "i2"],
        proposal: { fixedPrice: 12.34 },
      });

      expect(result.items[0]).toMatchObject({
        status: "valid",
        proposedCashPrice: 12.34,
        savings: 7.65,
      });
      expect(result.items[1]).toMatchObject({
        status: "valid",
        proposedCashPrice: 12.34,
        savings: 2.66,
      });
      expect(result.auditRecord.proposalValue).toBe(12.34);

      const floatNoiseResult = buildCashPriceBatchPreview({
        items: [
          makeItem({
            id: "noise-1",
            regularPrice: 1.14,
            previousCashPrice: 0.57,
            currentCashPrice: 0.57,
          }),
          makeItem({
            id: "noise-2",
            regularPrice: 19.99,
            previousCashPrice: 0.29,
          }),
        ],
        selectedIds: ["noise-1", "noise-2"],
        proposal: { fixedPrice: 0.1 + 0.2 },
      });

      expect(floatNoiseResult.items[0]).toMatchObject({
        status: "valid",
        regularPrice: 1.14,
        previousCashPrice: 0.57,
        proposedCashPrice: 0.3,
        savings: 0.84,
      });
      expect(floatNoiseResult.items[1]).toMatchObject({
        status: "valid",
        regularPrice: 19.99,
        previousCashPrice: 0.29,
        proposedCashPrice: 0.3,
        savings: 19.69,
      });
      expect(floatNoiseResult.auditRecord.proposalValue).toBe(0.3);
    });
  });

  describe("proposta de redução em reais", () => {
    it("calcula subtração decimal exata sem erro de ponto flutuante", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({ id: "a", regularPrice: 19.99, previousCashPrice: 19 }),
          makeItem({ id: "b", regularPrice: 2.3, previousCashPrice: null }),
        ],
        selectedIds: ["a", "b"],
        proposal: { amountReduction: 2 },
      });

      expect(result.proposalMode).toBe("amount_reduction");
      expect(result.items[0]).toMatchObject({
        status: "valid",
        proposedCashPrice: 17.99,
        savings: 2,
      });
      expect(result.items[1]).toMatchObject({
        status: "valid",
        proposedCashPrice: 0.3,
        savings: 2,
      });
      expect(result.summary.totalSavings).toBe(4);
    });

    it("marca inválido quando redução em reais zera ou negativa o preço proposto", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({ id: "igual", regularPrice: 10 }),
          makeItem({ id: "maior", regularPrice: 8 }),
        ],
        selectedIds: ["igual", "maior"],
        proposal: { amountReduction: 10 },
      });

      expect(result.items[0]).toMatchObject({
        status: "invalid",
        applicable: false,
        reasonCode: "proposed_price_not_positive",
        proposedCashPrice: null,
        savings: null,
      });
      expect(result.items[1]).toMatchObject({
        status: "invalid",
        applicable: false,
        reasonCode: "proposed_price_not_positive",
        proposedCashPrice: null,
        savings: null,
      });
      expect(result.auditRecord.entries).toHaveLength(0);
    });

    it("rejeita redução em reais com fração de centavo (ex.: 0.005) e aceita redução mínima de 0.01 e ruído 0.1+0.2", () => {
      for (const fractionalAmount of [0.005, 1.234, 0.001, 1e-12]) {
        const rejected = buildCashPriceBatchPreview({
          items: [makeItem({ id: "item-a", regularPrice: 10 })],
          selectedIds: ["item-a"],
          proposal: { amountReduction: fractionalAmount },
        });
        expect(rejected.items[0]).toMatchObject({
          status: "invalid",
          applicable: false,
          reasonCode: "invalid_amount_reduction",
          proposedCashPrice: null,
          savings: null,
        });
        expect(rejected.items[0].reasonMessage).toContain("centavo");
        expect(rejected.auditRecord.entries).toHaveLength(0);
        expect(rejected.auditRecord.proposalValue).toBeNull();
      }

      const oneCent = buildCashPriceBatchPreview({
        items: [makeItem({ id: "borda-centavo", regularPrice: 19.99 })],
        selectedIds: ["borda-centavo"],
        proposal: { amountReduction: 0.01 },
      });
      expect(oneCent.items[0]).toMatchObject({
        status: "valid",
        proposedCashPrice: 19.98,
        savings: 0.01,
      });
      expect(oneCent.auditRecord.proposalValue).toBe(0.01);

      const floatNoiseAmount = buildCashPriceBatchPreview({
        items: [makeItem({ id: "ruido-reducao", regularPrice: 19.99 - 2 })],
        selectedIds: ["ruido-reducao"],
        proposal: { amountReduction: 10.1 - 10.09 },
      });
      expect(floatNoiseAmount.items[0]).toMatchObject({
        status: "valid",
        regularPrice: 17.99,
        proposedCashPrice: 17.98,
        savings: 0.01,
      });
      expect(floatNoiseAmount.auditRecord.proposalValue).toBe(0.01);
    });
  });

  describe("proposta de redução percentual com arredondamento", () => {
    it("aplica redução percentual determinística em centavos e soma economias sem ruído", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({ id: "p1", regularPrice: 10.05, unit: "unit" }),
          makeItem({ id: "p2", regularPrice: 33.33, unit: "closed_roll" }),
          makeItem({ id: "p3", regularPrice: 2.01, unit: "meter" }),
        ],
        selectedIds: ["p1", "p2", "p3"],
        proposal: { percentReduction: 10 },
      });

      expect(result.proposalMode).toBe("percent_reduction");
      // 10.05 * 90% = 9.045 -> 9.05 (economia 1.00)
      expect(result.items[0]).toMatchObject({
        status: "valid",
        proposedCashPrice: 9.05,
        savings: 1,
      });
      // 33.33 * 90% = 29.997 -> 30.00 (economia 3.33)
      expect(result.items[1]).toMatchObject({
        status: "valid",
        proposedCashPrice: 30,
        savings: 3.33,
      });
      // 2.01 * 90% = 1.809 -> 1.81 (economia 0.20)
      expect(result.items[2]).toMatchObject({
        status: "valid",
        proposedCashPrice: 1.81,
        savings: 0.2,
      });
      expect(result.summary.totalSavings).toBe(4.53);
    });

    it("marca inválido quando arredondamento percentual elimina o desconto ou zera o valor", () => {
      const noDiscount = buildCashPriceBatchPreview({
        items: [makeItem({ id: "centavo", regularPrice: 0.01 })],
        selectedIds: ["centavo"],
        proposal: { percentReduction: 10 },
      });
      expect(noDiscount.items[0]).toMatchObject({
        status: "invalid",
        reasonCode: "proposed_price_not_less_than_regular",
        proposedCashPrice: null,
        savings: null,
      });

      const zeroed = buildCashPriceBatchPreview({
        items: [makeItem({ id: "centavo", regularPrice: 0.01 })],
        selectedIds: ["centavo"],
        proposal: { percentReduction: 90 },
      });
      expect(zeroed.items[0]).toMatchObject({
        status: "invalid",
        reasonCode: "proposed_price_not_positive",
        proposedCashPrice: null,
        savings: null,
      });
    });
  });

  describe("seleção explícita (sem desconto global implícito)", () => {
    it("mantém itens fora da seleção intactos e excluídos do lote e do registro", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({
            id: "sel-1",
            label: "Selecionado 1",
            regularPrice: 30,
            previousCashPrice: 28,
          }),
          makeItem({
            id: "fora-1",
            label: "Fora da Seleção 1",
            regularPrice: 40,
            previousCashPrice: 38,
            currentCashPrice: 35, // mesmo com mudança concorrente, fora da seleção segue intocado
          }),
          makeItem({
            id: "fora-2",
            label: "Fora da Seleção 2",
            regularPrice: null, // mesmo com preço ausente, fora da seleção é apenas não selecionado
          }),
        ],
        selectedIds: new Set(["sel-1"]),
        proposal: { fixedPrice: 25 },
      });

      expect(result.items[0]).toMatchObject({
        id: "sel-1",
        selected: true,
        applicable: true,
        status: "valid",
        proposedCashPrice: 25,
        savings: 5,
      });
      expect(result.items[1]).toMatchObject({
        id: "fora-1",
        selected: false,
        applicable: false,
        status: "unselected",
        reasonCode: "not_selected",
        proposedCashPrice: null,
        savings: null,
      });
      expect(result.items[2]).toMatchObject({
        id: "fora-2",
        selected: false,
        applicable: false,
        status: "unselected",
        reasonCode: "not_selected",
        proposedCashPrice: null,
        savings: null,
      });

      expect(result.auditRecord.entries).toHaveLength(1);
      expect(result.auditRecord.entries[0].id).toBe("sel-1");
      expect(result.summary).toMatchObject({
        totalItems: 3,
        selectedCount: 1,
        validCount: 1,
        invalidCount: 0,
        conflictCount: 0,
        unselectedCount: 2,
        totalSavings: 5,
      });
    });

    it("com seleção vazia não aplica nada implicitamente", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({ id: "i1", regularPrice: 20 }),
          makeItem({ id: "i2", regularPrice: 40 }),
        ],
        selectedIds: [],
        proposal: { percentReduction: 10 },
      });

      expect(result.items.every((item) => item.status === "unselected")).toBe(
        true
      );
      expect(result.auditRecord.entries).toEqual([]);
      expect(result.summary).toMatchObject({
        totalItems: 2,
        selectedCount: 0,
        validCount: 0,
        unselectedCount: 2,
        totalSavings: 0,
      });
    });
  });

  describe("rolo fechado × metro × unidade separados no mesmo lote", () => {
    it("mantém rolo fechado e metro independentes sem derivar um do outro", () => {
      const items: CashPriceBatchItemInput[] = [
        {
          id: "fita-ficticia-rolo",
          productId: "fita-ficticia-rolo",
          label: "Fita Fictícia Azul (Rolo Fechado)",
          unit: "closed_roll",
          regularPrice: 40,
          previousCashPrice: 38,
        },
        {
          id: "fita-ficticia-metro",
          productId: "fita-ficticia-metro",
          label: "Fita Fictícia Azul (Por Metro)",
          unit: "meter",
          regularPrice: 2.5,
          previousCashPrice: null,
        },
        {
          id: "enfeite-ficticio-un",
          productId: "enfeite-ficticio-un",
          label: "Enfeite Fictício",
          unit: "unit",
          regularPrice: 12,
          previousCashPrice: null,
        },
      ];

      // Cenário 1: valor fixo compatível com rolo (35), mas >= regular do metro (2.5) e da unidade (12)
      const fixedResult = buildCashPriceBatchPreview({
        items,
        selectedIds: [
          "fita-ficticia-rolo",
          "fita-ficticia-metro",
          "enfeite-ficticio-un",
        ],
        proposal: { fixedPrice: 35 },
      });

      expect(fixedResult.items[0]).toMatchObject({
        id: "fita-ficticia-rolo",
        unit: "closed_roll",
        status: "valid",
        proposedCashPrice: 35,
        savings: 5,
      });
      expect(fixedResult.items[1]).toMatchObject({
        id: "fita-ficticia-metro",
        unit: "meter",
        status: "invalid",
        reasonCode: "proposed_price_not_less_than_regular",
        proposedCashPrice: null,
        savings: null,
      });
      expect(fixedResult.items[2]).toMatchObject({
        id: "enfeite-ficticio-un",
        unit: "unit",
        status: "invalid",
        reasonCode: "proposed_price_not_less_than_regular",
      });
      expect(fixedResult.summary.applicableCountByUnit).toEqual({
        closed_roll: 1,
        meter: 0,
        unit: 0,
      });
      expect(fixedResult.auditRecord.entries).toEqual([
        {
          id: "fita-ficticia-rolo",
          productId: "fita-ficticia-rolo",
          variantId: null,
          label: "Fita Fictícia Azul (Rolo Fechado)",
          unit: "closed_roll",
          regularPrice: 40,
          beforeCashPrice: 38,
          afterCashPrice: 35,
          savings: 5,
        },
      ]);

      // Cenário 2: redução percentual no mesmo lote calcula cada unidade apenas sobre seu próprio regular
      const percentResult = buildCashPriceBatchPreview({
        items,
        selectedIds: [
          "fita-ficticia-rolo",
          "fita-ficticia-metro",
          "enfeite-ficticio-un",
        ],
        proposal: { percentReduction: 10 },
      });

      expect(percentResult.items[0]).toMatchObject({
        unit: "closed_roll",
        status: "valid",
        proposedCashPrice: 36,
        savings: 4,
      });
      expect(percentResult.items[1]).toMatchObject({
        unit: "meter",
        status: "valid",
        proposedCashPrice: 2.25,
        savings: 0.25,
      });
      expect(percentResult.items[2]).toMatchObject({
        unit: "unit",
        status: "valid",
        proposedCashPrice: 10.8,
        savings: 1.2,
      });
      expect(percentResult.summary.applicableCountByUnit).toEqual({
        closed_roll: 1,
        meter: 1,
        unit: 1,
      });
      expect(percentResult.summary.totalSavingsByUnit).toEqual({
        closed_roll: 4,
        meter: 0.25,
        unit: 1.2,
      });
      expect(percentResult.summary.totalSavings).toBe(5.45);
      expect(percentResult.auditRecord.proposalValue).toBe(10);

      // Cenário 3: selecionar apenas o rolo fechado deixa o metro fora da seleção e sem derivação
      const onlyRollResult = buildCashPriceBatchPreview({
        items,
        selectedIds: ["fita-ficticia-rolo"],
        proposal: { fixedPrice: 36 },
      });
      expect(onlyRollResult.items[0].status).toBe("valid");
      expect(onlyRollResult.items[1].status).toBe("unselected");
      expect(onlyRollResult.items[1].proposedCashPrice).toBeNull();
      expect(onlyRollResult.auditRecord.entries).toHaveLength(1);
    });
  });

  describe("conflito de concorrência", () => {
    it("marca conflito e exclui do lote quando preço à vista mudou desde a leitura", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({
            id: "mudou-valor",
            label: "Mudou Valor",
            regularPrice: 50,
            previousCashPrice: 45,
            currentCashPrice: 42,
          }),
          makeItem({
            id: "criado-concorrente",
            label: "Criado Concorrentemente",
            regularPrice: 50,
            previousCashPrice: null,
            currentCashPrice: 44,
          }),
          makeItem({
            id: "removido-null",
            label: "Removido (null)",
            regularPrice: 50,
            previousCashPrice: 45,
            currentCashPrice: null,
          }),
          makeItem({
            id: "removido-undefined",
            label: "Removido (undefined explícito)",
            regularPrice: 50,
            previousCashPrice: 45,
            currentCashPrice: undefined,
          }),
          makeItem({
            id: "zero-para-null",
            label: "Anterior 0 removido para null (guard explícito)",
            regularPrice: 50,
            previousCashPrice: 0,
            currentCashPrice: null,
          }),
          makeItem({
            id: "regular-mudou",
            label: "Regular Mudou",
            regularPrice: 50,
            previousCashPrice: 45,
            currentCashPrice: 45,
            currentRegularPrice: 55,
          }),
          makeItem({
            id: "sem-conflito-com-releitura",
            label: "Igual na Releitura",
            regularPrice: 50,
            previousCashPrice: 45,
            currentCashPrice: 45,
            currentRegularPrice: 50,
          }),
          makeItem({
            id: "sem-conflito-ambos-ausentes",
            label: "Ambos Ausentes",
            regularPrice: 50,
            previousCashPrice: undefined,
            currentCashPrice: null,
          }),
        ],
        selectedIds: [
          "mudou-valor",
          "criado-concorrente",
          "removido-null",
          "removido-undefined",
          "zero-para-null",
          "regular-mudou",
          "sem-conflito-com-releitura",
          "sem-conflito-ambos-ausentes",
        ],
        proposal: { fixedPrice: 40 },
      });

      const byId = new Map(result.items.map((item) => [item.id, item]));

      for (const conflictedId of [
        "mudou-valor",
        "criado-concorrente",
        "removido-null",
        "removido-undefined",
        "zero-para-null",
        "regular-mudou",
      ]) {
        const entry = byId.get(conflictedId);
        expect(entry).toMatchObject({
          status: "conflict",
          applicable: false,
          reasonCode: "concurrency_conflict",
          proposedCashPrice: null,
          savings: null,
        });
        expect(entry?.reasonMessage).toBeTruthy();
      }

      expect(byId.get("mudou-valor")?.currentCashPrice).toBe(42);
      expect(byId.get("removido-null")?.currentCashPrice).toBeNull();
      expect(byId.get("sem-conflito-com-releitura")).toMatchObject({
        status: "valid",
        applicable: true,
        proposedCashPrice: 40,
        savings: 10,
      });
      expect(byId.get("sem-conflito-ambos-ausentes")).toMatchObject({
        status: "valid",
        applicable: true,
        proposedCashPrice: 40,
        savings: 10,
      });

      expect(result.summary).toMatchObject({
        totalItems: 8,
        selectedCount: 8,
        validCount: 2,
        invalidCount: 0,
        conflictCount: 6,
        unselectedCount: 0,
        totalSavings: 20,
      });
      expect(result.auditRecord.entries.map((e) => e.id)).toEqual([
        "sem-conflito-com-releitura",
        "sem-conflito-ambos-ausentes",
      ]);
    });

    it("marca conflito se releitura retornar valor corrompido (NaN)", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({
            id: "nan-reread",
            regularPrice: 30,
            previousCashPrice: 25,
            currentCashPrice: Number.NaN,
          }),
        ],
        selectedIds: ["nan-reread"],
        proposal: { fixedPrice: 24 },
      });

      expect(result.items[0]).toMatchObject({
        status: "conflict",
        reasonCode: "concurrency_conflict",
        proposedCashPrice: null,
        savings: null,
      });
    });

    it("marca conflito se releitura tiver fração de centavo e evita falso conflito por ruído 0.1+0.2", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({
            id: "reread-cash-frac",
            regularPrice: 30,
            previousCashPrice: 25,
            currentCashPrice: 25.005,
          }),
          makeItem({
            id: "reread-reg-frac",
            regularPrice: 30,
            previousCashPrice: 25,
            currentCashPrice: 25,
            currentRegularPrice: 30.005,
          }),
          makeItem({
            id: "reread-float-noise-same",
            regularPrice: 19.99 - 2,
            previousCashPrice: 0.3,
            currentCashPrice: 0.1 + 0.2,
            currentRegularPrice: 17.99,
          }),
        ],
        selectedIds: [
          "reread-cash-frac",
          "reread-reg-frac",
          "reread-float-noise-same",
        ],
        proposal: { fixedPrice: 15 },
      });

      expect(result.items[0]).toMatchObject({
        status: "conflict",
        reasonCode: "concurrency_conflict",
        currentCashPrice: null,
      });
      expect(result.items[1]).toMatchObject({
        status: "conflict",
        reasonCode: "concurrency_conflict",
      });
      expect(result.items[2]).toMatchObject({
        status: "valid",
        regularPrice: 17.99,
        previousCashPrice: 0.3,
        currentCashPrice: 0.3,
        proposedCashPrice: 15,
        savings: 2.99,
      });
    });
  });

  describe("inválidos e bordas (NaN, Infinity, zero, negativo, >= regular, propostas)", () => {
    it("marca proposta ausente ou conflitante com motivo claro (incluindo valor 0 explícito)", () => {
      const baseItem = makeItem({ id: "i1", regularPrice: 30 });

      const nullProposal = buildCashPriceBatchPreview({
        items: [baseItem],
        selectedIds: ["i1"],
        proposal: null,
      });
      expect(nullProposal.items[0]).toMatchObject({
        status: "invalid",
        reasonCode: "missing_proposal",
      });

      const emptyProposal = buildCashPriceBatchPreview({
        items: [baseItem],
        selectedIds: ["i1"],
        proposal: {},
      });
      expect(emptyProposal.items[0]).toMatchObject({
        status: "invalid",
        reasonCode: "missing_proposal",
      });

      const conflictingTwo = buildCashPriceBatchPreview({
        items: [baseItem],
        selectedIds: ["i1"],
        proposal: { fixedPrice: 25, percentReduction: 10 },
      });
      expect(conflictingTwo.items[0]).toMatchObject({
        status: "invalid",
        reasonCode: "conflicting_proposal",
      });

      // fixedPrice = 0 é valor preenchido (não ausente), logo entra em conflito com amountReduction
      const conflictingWithZero = buildCashPriceBatchPreview({
        items: [baseItem],
        selectedIds: ["i1"],
        proposal: { fixedPrice: 0, amountReduction: 5 },
      });
      expect(conflictingWithZero.items[0]).toMatchObject({
        status: "invalid",
        reasonCode: "conflicting_proposal",
      });
    });

    it("rejeita preço regular ausente, zero, negativo, NaN, Infinity ou com fração de centavo", () => {
      const badRegulars: Array<number | null | undefined> = [
        null,
        undefined,
        0,
        -0,
        -10,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        10.123,
        19.995,
        0.005,
        1e-12,
      ];

      const items = badRegulars.map((regularPrice, index) =>
        makeItem({ id: `reg-${index}`, regularPrice })
      );

      const result = buildCashPriceBatchPreview({
        items,
        selectedIds: items.map((item) => item.id),
        proposal: { fixedPrice: 5 },
      });

      for (const item of result.items) {
        expect(item).toMatchObject({
          status: "invalid",
          applicable: false,
          reasonCode: "invalid_regular_price",
          regularPrice: null,
          proposedCashPrice: null,
          savings: null,
        });
      }
      // Mensagem específica para fração de centavo nos últimos 4 casos
      for (const fractionalItem of result.items.slice(-4)) {
        expect(fractionalItem.reasonMessage).toContain("fração de centavo");
      }
      expect(result.auditRecord.entries).toHaveLength(0);
    });

    it("rejeita propostas inválidas nas bordas (0, -0, negativo, >= regular, NaN, Infinity, >= 100%)", () => {
      const item = makeItem({ id: "alvo", regularPrice: 20 });

      const fixedCases: Array<{ value: number; code: string }> = [
        { value: 0, code: "proposed_price_not_positive" },
        { value: -0, code: "proposed_price_not_positive" },
        { value: -5, code: "proposed_price_not_positive" },
        { value: 20, code: "proposed_price_not_less_than_regular" },
        { value: 25, code: "proposed_price_not_less_than_regular" },
        { value: Number.NaN, code: "invalid_fixed_price" },
        { value: Number.POSITIVE_INFINITY, code: "invalid_fixed_price" },
        { value: Number.NEGATIVE_INFINITY, code: "invalid_fixed_price" },
      ];

      for (const { value, code } of fixedCases) {
        const res = buildCashPriceBatchPreview({
          items: [item],
          selectedIds: ["alvo"],
          proposal: { fixedPrice: value },
        });
        expect(res.items[0].status).toBe("invalid");
        expect(res.items[0].reasonCode).toBe(code);
        expect(res.items[0].proposedCashPrice).toBeNull();
        expect(res.items[0].savings).toBeNull();
      }

      for (const badAmount of [
        0,
        -0,
        -2,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ]) {
        const res = buildCashPriceBatchPreview({
          items: [item],
          selectedIds: ["alvo"],
          proposal: { amountReduction: badAmount },
        });
        expect(res.items[0]).toMatchObject({
          status: "invalid",
          reasonCode: "invalid_amount_reduction",
        });
      }

      for (const badPercent of [
        0,
        -0,
        -5,
        100,
        120,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ]) {
        const res = buildCashPriceBatchPreview({
          items: [item],
          selectedIds: ["alvo"],
          proposal: { percentReduction: badPercent },
        });
        expect(res.items[0]).toMatchObject({
          status: "invalid",
          reasonCode: "invalid_percent_reduction",
        });
      }
    });

    it("rejeita unidade inválida, rótulo vazio, id vazio, id duplicado, variante sem productId e previousCashPrice inválido/fracionário", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({
            id: "unit-bad",
            unit: "caixa" as unknown as CashPriceBatchItemInput["unit"],
          }),
          makeItem({ id: "label-bad", label: "   " }),
          makeItem({ id: "", label: "Sem ID" }),
          makeItem({ id: "dup", label: "Duplicado 1" }),
          makeItem({ id: "dup", label: "Duplicado 2" }),
          makeItem({
            id: "var-sem-prod",
            variantId: "var-azul",
            productId: undefined,
          }),
          makeItem({ id: "prev-nan", previousCashPrice: Number.NaN }),
          makeItem({ id: "prev-neg", previousCashPrice: -1 }),
          makeItem({ id: "prev-frac", previousCashPrice: 12.345 }),
          makeItem({ id: "prev-tiny", previousCashPrice: 1e-12 }),
        ],
        selectedIds: [
          "unit-bad",
          "label-bad",
          "",
          "dup",
          "var-sem-prod",
          "prev-nan",
          "prev-neg",
          "prev-frac",
          "prev-tiny",
        ],
        proposal: { fixedPrice: 40 },
      });

      expect(result.items.map((item) => item.reasonCode)).toEqual([
        "invalid_unit",
        "invalid_item_label",
        "invalid_item_id",
        "duplicate_item_id",
        "duplicate_item_id",
        "invalid_product_id",
        "invalid_previous_cash_price",
        "invalid_previous_cash_price",
        "invalid_previous_cash_price",
        "invalid_previous_cash_price",
      ]);
      expect(result.items[5].productId).toBe("");
      expect(result.items[8].reasonMessage).toContain("fração de centavo");
      expect(result.items[9].reasonMessage).toContain("fração de centavo");
      expect(result.auditRecord.entries).toHaveLength(0);
      expect(result.summary.invalidCount).toBe(10);
      expect(result.summary.validCount).toBe(0);
    });

    it("reporta IDs selecionados inexistentes em unmatchedSelectedIds e trata entradas nulas sem lançar exceção", () => {
      const withMissing = buildCashPriceBatchPreview({
        items: [makeItem({ id: "existe-1", regularPrice: 30 })],
        selectedIds: ["existe-1", "fantasma-1", "fantasma-2", "fantasma-1"],
        proposal: { fixedPrice: 25 },
      });

      expect(withMissing.unmatchedSelectedIds).toEqual([
        "fantasma-1",
        "fantasma-2",
      ]);
      expect(withMissing.summary.validCount).toBe(1);

      const nullItems = buildCashPriceBatchPreview({
        items: null as unknown as CashPriceBatchItemInput[],
        selectedIds: ["a"],
        proposal: { fixedPrice: 10 },
      });
      expect(nullItems.items).toEqual([]);
      expect(nullItems.unmatchedSelectedIds).toEqual(["a"]);
      expect(nullItems.summary.totalItems).toBe(0);

      const withNullElement = buildCashPriceBatchPreview({
        items: [
          null as unknown as CashPriceBatchItemInput,
          undefined as unknown as CashPriceBatchItemInput,
          makeItem({ id: "valido", regularPrice: 20 }),
        ],
        selectedIds: ["valido", ""],
        proposal: { fixedPrice: 15 },
      });
      expect(withNullElement.items).toHaveLength(3);
      expect(withNullElement.items[0]).toMatchObject({
        status: "unselected",
        applicable: false,
      });
      expect(withNullElement.items[1]).toMatchObject({
        status: "unselected",
        applicable: false,
      });
      expect(withNullElement.items[2]).toMatchObject({
        status: "valid",
        proposedCashPrice: 15,
      });
      expect(withNullElement.unmatchedSelectedIds).toEqual([""]);
      expect(withNullElement.auditRecord.entries).toHaveLength(1);
      expect(withNullElement.summary).toMatchObject({
        totalItems: 3,
        selectedCount: 1,
        validCount: 1,
        unselectedCount: 2,
      });

      const nullInput = buildCashPriceBatchPreview(
        null as unknown as CashPriceBatchPreviewInput
      );
      expect(nullInput.items).toEqual([]);
      expect(nullInput.unmatchedSelectedIds).toEqual([]);
      expect(nullInput.proposalMode).toBeNull();
      expect(nullInput.auditRecord.proposalValue).toBeNull();
    });
  });

  describe("registro auditável antes/depois e resumo consolidado", () => {
    it("inclui no registro auditável apenas itens válidos, selecionados e sem conflito", () => {
      const result = buildCashPriceBatchPreview({
        items: [
          makeItem({
            id: "valido-1",
            productId: "prod-1",
            variantId: null,
            label: "Fita Fictícia 1",
            unit: "closed_roll",
            regularPrice: 30,
            previousCashPrice: null,
          }),
          makeItem({
            id: "valido-2",
            productId: "prod-2",
            variantId: "var-rosa",
            label: "Balão Fictício — Rosa",
            unit: "unit",
            regularPrice: 20,
            previousCashPrice: 19,
          }),
          makeItem({
            id: "invalido-1",
            label: "Inválido",
            unit: "meter",
            regularPrice: 10,
          }),
          makeItem({
            id: "conflito-1",
            label: "Conflito",
            unit: "closed_roll",
            regularPrice: 40,
            previousCashPrice: 38,
            currentCashPrice: 36,
          }),
          makeItem({
            id: "nao-selecionado-1",
            label: "Não Selecionado",
            unit: "unit",
            regularPrice: 50,
          }),
        ],
        selectedIds: [
          "valido-1",
          "valido-2",
          "invalido-1",
          "conflito-1",
          "valido-1", // id repetido na seleção não duplica contagem
        ],
        proposal: { fixedPrice: 15 },
      });

      expect(result.unmatchedSelectedIds).toEqual([]);
      expect(result.summary).toEqual({
        totalItems: 5,
        selectedCount: 4,
        validCount: 2,
        invalidCount: 1,
        conflictCount: 1,
        unselectedCount: 1,
        totalSavings: 20, // (30 - 15) + (20 - 15)
        totalSavingsByUnit: {
          closed_roll: 15,
          meter: 0,
          unit: 5,
        },
        applicableCountByUnit: {
          closed_roll: 1,
          meter: 0,
          unit: 1,
        },
      });

      expect(result.auditRecord).toEqual({
        proposalMode: "fixed",
        proposalValue: 15,
        entries: [
          {
            id: "valido-1",
            productId: "prod-1",
            variantId: null,
            label: "Fita Fictícia 1",
            unit: "closed_roll",
            regularPrice: 30,
            beforeCashPrice: null,
            afterCashPrice: 15,
            savings: 15,
          },
          {
            id: "valido-2",
            productId: "prod-2",
            variantId: "var-rosa",
            label: "Balão Fictício — Rosa",
            unit: "unit",
            regularPrice: 20,
            beforeCashPrice: 19,
            afterCashPrice: 15,
            savings: 5,
          },
        ],
        summary: result.summary,
      });
    });
  });

  describe("imutabilidade da entrada", () => {
    it("não muta itens, campos extras (originalPrice, estoque, variações), seleção nem proposta", () => {
      const extraVariant = Object.freeze({ id: "v1", name: "Azul", stock: 12 });
      const rawItem = Object.freeze({
        id: "prod-imutavel",
        productId: "prod-imutavel",
        label: "Produto Fictício Imutável",
        unit: "unit" as const,
        regularPrice: 40,
        previousCashPrice: 38,
        originalPrice: 48,
        stock: 25,
        variants: Object.freeze([extraVariant]),
      });

      const items = Object.freeze([rawItem]);
      const selectedIds = Object.freeze(["prod-imutavel"]);
      const proposal = Object.freeze({ amountReduction: 4 });

      const input: CashPriceBatchPreviewInput = Object.freeze({
        items,
        selectedIds,
        proposal,
      });

      const snapshotBefore = JSON.stringify(input);
      const result = buildCashPriceBatchPreview(input);
      const snapshotAfter = JSON.stringify(input);

      expect(snapshotAfter).toBe(snapshotBefore);
      expect(rawItem.regularPrice).toBe(40);
      expect(rawItem.originalPrice).toBe(48);
      expect(rawItem.stock).toBe(25);
      expect(rawItem.variants[0]).toEqual({ id: "v1", name: "Azul", stock: 12 });
      expect(result.items[0]).toMatchObject({
        status: "valid",
        regularPrice: 40,
        previousCashPrice: 38,
        proposedCashPrice: 36,
        savings: 4,
      });
    });
  });
});
