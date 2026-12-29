import { describe, it, expect } from "vitest";
import type { Product, ProductVariant } from "@/types/product";
import {
  CASH_PAYMENT_METHODS,
  getCashDiscountPrice,
  getEffectiveCashPrice,
  getRegularUnitPrice,
  getUnitPriceForPaymentMethod,
  isCashPaymentMethod,
  isValidCashPrice,
  resolveCashPricing,
} from "./cash-pricing";
import { productJsonLd } from "./productJsonLd";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "prod-1",
    name: "Produto Exemplo",
    price: 50,
    type: "STANDARD_ITEM",
    category: "Presentes",
    unit: "un",
    inStock: true,
    disabled: false,
    ...overrides,
  };
}

function makeRibbon(overrides: Partial<Product> = {}): Product {
  return {
    id: "ribbon-1",
    name: "Fita Exemplo",
    price: 2.5,
    rollPrice: 60,
    type: "RIBBON",
    category: "Fitas para laço",
    unit: "m",
    inStock: true,
    disabled: false,
    ribbonInventory: {
      status: "FECHADO",
      remainingMeters: 50,
      totalRollMeters: 50,
    },
    ...overrides,
  };
}

function makeVariant(overrides: Partial<ProductVariant> = {}): ProductVariant {
  return {
    id: "var-1",
    type: "Tamanho",
    name: "G",
    inStock: true,
    ...overrides,
  };
}

describe("isCashPaymentMethod", () => {
  it("aceita pix, debit_card e cash como métodos à vista", () => {
    expect(CASH_PAYMENT_METHODS).toEqual(["pix", "debit_card", "cash"]);
    expect(isCashPaymentMethod("pix")).toBe(true);
    expect(isCashPaymentMethod("debit_card")).toBe(true);
    expect(isCashPaymentMethod("cash")).toBe(true);
  });

  it("recusa credit_card e ausência de método escolhido", () => {
    expect(isCashPaymentMethod("credit_card")).toBe(false);
    expect(isCashPaymentMethod(undefined)).toBe(false);
    expect(isCashPaymentMethod(null)).toBe(false);
  });
});

describe("isValidCashPrice", () => {
  it("aceita valor finito, positivo e estritamente menor que o regular, preservando valor exato", () => {
    expect(isValidCashPrice(45, 50)).toBe(true);
    expect(isValidCashPrice(45.37, 50)).toBe(true);
    expect(isValidCashPrice(0.01, 10)).toBe(true);
  });

  it("rejeita valor ausente, >= regular, zero, negativo, NaN, infinito ou não numérico", () => {
    expect(isValidCashPrice(undefined, 50)).toBe(false);
    expect(isValidCashPrice(null, 50)).toBe(false);
    expect(isValidCashPrice(50, 50)).toBe(false);
    expect(isValidCashPrice(50.01, 50)).toBe(false);
    expect(isValidCashPrice(0, 50)).toBe(false);
    expect(isValidCashPrice(-0, 50)).toBe(false);
    expect(isValidCashPrice(-10, 50)).toBe(false);
    expect(isValidCashPrice(Number.NaN, 50)).toBe(false);
    expect(isValidCashPrice(Number.POSITIVE_INFINITY, 50)).toBe(false);
    expect(isValidCashPrice(Number.NEGATIVE_INFINITY, 50)).toBe(false);
    expect(isValidCashPrice("45", 50)).toBe(false);
  });

  it("rejeita quando o preço regular é ausente, zero, negativo ou não finito", () => {
    expect(isValidCashPrice(10, undefined)).toBe(false);
    expect(isValidCashPrice(10, null)).toBe(false);
    expect(isValidCashPrice(10, 0)).toBe(false);
    expect(isValidCashPrice(10, -20)).toBe(false);
    expect(isValidCashPrice(10, Number.NaN)).toBe(false);
    expect(isValidCashPrice(10, Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe("resolveCashPricing — produto simples", () => {
  it("concede desconto exato quando cashPrice é válido (sem arredondar nem porcentagem)", () => {
    const product = makeProduct({ price: 50, cashPrice: 45.37 });
    expect(resolveCashPricing(product)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 45.37,
      cashDiscountPrice: 45.37,
      hasCashDiscount: true,
    });
    expect(getCashDiscountPrice(product)).toBe(45.37);
    expect(getEffectiveCashPrice(product)).toBe(45.37);
  });

  it("sem cashPrice configurado mantém preço normal sem desconto", () => {
    const product = makeProduct({ price: 50, cashPrice: undefined });
    expect(resolveCashPricing(product)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 50,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
    expect(getCashDiscountPrice(product)).toBeNull();
    expect(getEffectiveCashPrice(product)).toBe(50);
  });

  it("não concede desconto para cashPrice inválido (>= regular, zero, negativo, NaN, Infinity)", () => {
    const invalidValues = [
      50,
      60,
      0,
      -5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    for (const cashPrice of invalidValues) {
      const product = makeProduct({ price: 50, cashPrice });
      expect(resolveCashPricing(product)).toEqual({
        regularPrice: 50,
        effectiveCashPrice: 50,
        cashDiscountPrice: null,
        hasCashDiscount: false,
      });
    }
  });

  it("não reutiliza originalPrice (promoção) como preço à vista nem como referência de comparação", () => {
    const promoOnly = makeProduct({
      price: 50,
      originalPrice: 70,
      cashPrice: undefined,
    });
    expect(resolveCashPricing(promoOnly)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 50,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });

    // cashPrice menor que originalPrice (70), porém maior que o regular efetivo (50): inválido.
    const cashAboveRegular = makeProduct({
      price: 50,
      originalPrice: 70,
      cashPrice: 60,
    });
    expect(resolveCashPricing(cashAboveRegular)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 50,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });

    // cashPrice menor que o regular efetivo (50): válido.
    const promoWithValidCash = makeProduct({
      price: 50,
      originalPrice: 70,
      cashPrice: 46,
    });
    expect(resolveCashPricing(promoWithValidCash)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 46,
      cashDiscountPrice: 46,
      hasCashDiscount: true,
    });
  });

  it("ignora cashRollPrice em produto não-fita", () => {
    const product = makeProduct({
      price: 50,
      cashPrice: undefined,
      cashRollPrice: 40,
    });
    expect(resolveCashPricing(product)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 50,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });

  it("produto sem preço regular ou com preço 0 não concede desconto", () => {
    const unpriced = makeProduct({ price: undefined, cashPrice: 10 });
    expect(resolveCashPricing(unpriced)).toEqual({
      regularPrice: null,
      effectiveCashPrice: null,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });

    const freeItem = makeProduct({ price: 0, cashPrice: 0 });
    expect(resolveCashPricing(freeItem)).toEqual({
      regularPrice: 0,
      effectiveCashPrice: 0,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });

    const corruptRegular = makeProduct({ price: Number.NaN, cashPrice: 10 });
    expect(resolveCashPricing(corruptRegular)).toEqual({
      regularPrice: null,
      effectiveCashPrice: null,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });

  it("produto com array variants vazio usa o cashPrice do produto", () => {
    const product = makeProduct({ price: 50, cashPrice: 45, variants: [] });
    expect(resolveCashPricing(product)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 45,
      cashDiscountPrice: 45,
      hasCashDiscount: true,
    });
  });
});

describe("resolveCashPricing — variantes", () => {
  it("variante com preço próprio usa seu próprio cashPrice", () => {
    const variant = makeVariant({ price: 80, cashPrice: 72.5 });
    const product = makeProduct({
      price: 50,
      cashPrice: 45,
      variants: [variant],
    });
    expect(resolveCashPricing(product, variant)).toEqual({
      regularPrice: 80,
      effectiveCashPrice: 72.5,
      cashDiscountPrice: 72.5,
      hasCashDiscount: true,
    });
  });

  it("variante com preço próprio sem cashPrice NÃO herda desconto do produto", () => {
    const variant = makeVariant({ price: 80, cashPrice: undefined });
    const product = makeProduct({
      price: 50,
      cashPrice: 45,
      variants: [variant],
    });
    expect(resolveCashPricing(product, variant)).toEqual({
      regularPrice: 80,
      effectiveCashPrice: 80,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });

  it("variante sem preço próprio (herda price do produto) mas sem cashPrice NÃO herda cashPrice do produto", () => {
    const variant = makeVariant({ price: undefined, cashPrice: undefined });
    const product = makeProduct({
      price: 50,
      cashPrice: 45,
      variants: [variant],
    });
    expect(resolveCashPricing(product, variant)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 50,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });

  it("variante sem preço próprio com cashPrice próprio usa seu cashPrice contra o preço base do produto", () => {
    const variant = makeVariant({ price: undefined, cashPrice: 44 });
    const product = makeProduct({
      price: 50,
      cashPrice: undefined,
      variants: [variant],
    });
    expect(resolveCashPricing(product, variant)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 44,
      cashDiscountPrice: 44,
      hasCashDiscount: true,
    });
  });

  it("variante com cashPrice inválido (>= regular da variante, zero, negativo, NaN) não concede desconto nem cai pro produto", () => {
    const product = makeProduct({ price: 50, cashPrice: 45 });
    for (const invalid of [80, 85, 0, -1, Number.NaN]) {
      const variant = makeVariant({ price: 80, cashPrice: invalid });
      expect(resolveCashPricing(product, variant)).toEqual({
        regularPrice: 80,
        effectiveCashPrice: 80,
        cashDiscountPrice: null,
        hasCashDiscount: false,
      });
    }
  });

  it("variante com preço próprio corrompido (NaN/negativo/Infinity) não cai para product.price", () => {
    const product = makeProduct({ price: 50, cashPrice: 45 });
    for (const badPrice of [Number.NaN, -10, Number.POSITIVE_INFINITY]) {
      const variant = makeVariant({ price: badPrice, cashPrice: 40 });
      expect(getRegularUnitPrice(product, variant)).toBeNull();
      expect(resolveCashPricing(product, variant)).toEqual({
        regularPrice: null,
        effectiveCashPrice: null,
        cashDiscountPrice: null,
        hasCashDiscount: false,
      });
    }
  });

  it("produto com variantes chamado sem variante selecionada não vaza cashPrice do produto pai", () => {
    const variant = makeVariant({ price: 80, cashPrice: undefined });
    const product = makeProduct({
      price: 50,
      cashPrice: 45,
      variants: [variant],
    });
    expect(resolveCashPricing(product)).toEqual({
      regularPrice: 50,
      effectiveCashPrice: 50,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });
});

describe("resolveCashPricing — fitas (rolo fechado vs. aberta por metro)", () => {
  it.each([undefined, 55])(
    "rolo fechado com variante selecionada mantém o preço regular com cashRollPrice do pai = %s",
    (cashRollPrice) => {
      const variant = makeVariant({ price: 60, cashPrice: 2 });
      const product = makeRibbon({ variants: [variant], cashRollPrice });

      expect(resolveCashPricing(product, variant)).toEqual({
        regularPrice: 60,
        effectiveCashPrice: 60,
        cashDiscountPrice: null,
        hasCashDiscount: false,
      });
      expect(getUnitPriceForPaymentMethod(product, "pix", variant)).toBe(60);
      expect(getUnitPriceForPaymentMethod(product, "cash", variant)).toBe(60);
    }
  );

  it("fita aberta com variante selecionada usa o cashPrice da variante", () => {
    const variant = makeVariant({ price: 2.5, cashPrice: 2 });
    const product = makeRibbon({
      variants: [variant],
      ribbonInventory: { status: "ABERTO", remainingMeters: 40, totalRollMeters: 50 },
    });
    expect(resolveCashPricing(product, variant).cashDiscountPrice).toBe(2);
  });

  it("rolo fechado usa cashRollPrice válido contra rollPrice", () => {
    const roll = makeRibbon({
      rollPrice: 60,
      cashRollPrice: 54,
      ribbonInventory: { status: "FECHADO", remainingMeters: 50, totalRollMeters: 50 },
    });
    expect(resolveCashPricing(roll)).toEqual({
      regularPrice: 60,
      effectiveCashPrice: 54,
      cashDiscountPrice: 54,
      hasCashDiscount: true,
    });
  });

  it("rolo fechado sem cashRollPrice NUNCA cai para cashPrice (metro)", () => {
    const roll = makeRibbon({
      rollPrice: 60,
      cashRollPrice: undefined,
      price: 2.5,
      cashPrice: 2.0,
      ribbonInventory: { status: "FECHADO", remainingMeters: 50, totalRollMeters: 50 },
    });
    expect(resolveCashPricing(roll)).toEqual({
      regularPrice: 60,
      effectiveCashPrice: 60,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });

  it("rolo fechado sem rollPrice NUNCA cai para preço por metro nem concede desconto", () => {
    const roll = makeRibbon({
      rollPrice: undefined,
      cashRollPrice: 54,
      price: 2.5,
      cashPrice: 2.0,
      ribbonInventory: { status: "FECHADO", remainingMeters: 50, totalRollMeters: 50 },
    });
    expect(resolveCashPricing(roll)).toEqual({
      regularPrice: null,
      effectiveCashPrice: null,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });

  it("rolo fechado com cashRollPrice inválido (>= rollPrice, zero, negativo, NaN) mantém rollPrice", () => {
    for (const invalid of [60, 65, 0, -10, Number.NaN]) {
      const roll = makeRibbon({
        rollPrice: 60,
        cashRollPrice: invalid,
        ribbonInventory: { status: "FECHADO", remainingMeters: 50, totalRollMeters: 50 },
      });
      expect(resolveCashPricing(roll)).toEqual({
        regularPrice: 60,
        effectiveCashPrice: 60,
        cashDiscountPrice: null,
        hasCashDiscount: false,
      });
    }
  });

  it("fita aberta por metro sem cashPrice NÃO deriva desconto de cashRollPrice automaticamente", () => {
    const openRibbon = makeRibbon({
      price: 2.5,
      cashPrice: undefined,
      rollPrice: 60,
      cashRollPrice: 50,
      ribbonInventory: { status: "ABERTO", remainingMeters: 30, totalRollMeters: 50 },
    });
    expect(resolveCashPricing(openRibbon)).toEqual({
      regularPrice: 2.5,
      effectiveCashPrice: 2.5,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });

    // Mesmo que cashRollPrice fosse menor que price por algum dado legado, nunca cai pra ele.
    const openRibbonLowCashRoll = makeRibbon({
      price: 2.5,
      cashPrice: undefined,
      rollPrice: 60,
      cashRollPrice: 1.5,
      ribbonInventory: { status: "ABERTO", remainingMeters: 30, totalRollMeters: 50 },
    });
    expect(resolveCashPricing(openRibbonLowCashRoll)).toEqual({
      regularPrice: 2.5,
      effectiveCashPrice: 2.5,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });

  it("fita aberta por metro com cashPrice explícito e válido concede o valor exato", () => {
    const openRibbon = makeRibbon({
      price: 2.5,
      cashPrice: 2.25,
      ribbonInventory: { status: "ABERTO", remainingMeters: 30, totalRollMeters: 50 },
    });
    expect(resolveCashPricing(openRibbon)).toEqual({
      regularPrice: 2.5,
      effectiveCashPrice: 2.25,
      cashDiscountPrice: 2.25,
      hasCashDiscount: true,
    });
  });

  it("fita sem ribbonInventory não tem preço regular nem preço à vista", () => {
    const brokenRibbon = makeRibbon({
      ribbonInventory: undefined,
      cashPrice: 2,
      cashRollPrice: 50,
    });
    expect(resolveCashPricing(brokenRibbon)).toEqual({
      regularPrice: null,
      effectiveCashPrice: null,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });
});

describe("resolveCashPricing — builders (ASSEMBLED_KIT)", () => {
  it("nunca aplica preço à vista a ASSEMBLED_KIT mesmo com cashPrice/cashRollPrice/variante preenchidos", () => {
    const kit = makeProduct({
      type: "ASSEMBLED_KIT",
      price: 100,
      cashPrice: 85,
      cashRollPrice: 80,
      recipeId: "rec-1",
      kitBasePrice: 100,
    });
    expect(resolveCashPricing(kit)).toEqual({
      regularPrice: 100,
      effectiveCashPrice: 100,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });

    const variant = makeVariant({ price: 100, cashPrice: 85 });
    expect(resolveCashPricing(kit, variant)).toEqual({
      regularPrice: 100,
      effectiveCashPrice: 100,
      cashDiscountPrice: null,
      hasCashDiscount: false,
    });
  });
});

describe("getUnitPriceForPaymentMethod", () => {
  it("aplica preço à vista apenas em pix, debit_card e cash; crédito e indefinido usam preço normal", () => {
    const product = makeProduct({ price: 50, cashPrice: 45 });
    expect(getUnitPriceForPaymentMethod(product, "pix")).toBe(45);
    expect(getUnitPriceForPaymentMethod(product, "debit_card")).toBe(45);
    expect(getUnitPriceForPaymentMethod(product, "cash")).toBe(45);
    expect(getUnitPriceForPaymentMethod(product, "credit_card")).toBe(50);
    expect(getUnitPriceForPaymentMethod(product, undefined)).toBe(50);
    expect(getUnitPriceForPaymentMethod(product, null)).toBe(50);
  });

  it("respeita variante e rolo fechado conforme o método escolhido", () => {
    const variantWithCash = makeVariant({ price: 80, cashPrice: 74 });
    const variantNoCash = makeVariant({ id: "var-2", name: "M", price: 70 });
    const product = makeProduct({
      price: 50,
      cashPrice: 45,
      variants: [variantWithCash, variantNoCash],
    });

    expect(getUnitPriceForPaymentMethod(product, "pix", variantWithCash)).toBe(74);
    expect(getUnitPriceForPaymentMethod(product, "credit_card", variantWithCash)).toBe(80);
    expect(getUnitPriceForPaymentMethod(product, "pix", variantNoCash)).toBe(70);

    const roll = makeRibbon({
      rollPrice: 60,
      cashRollPrice: 55,
      ribbonInventory: { status: "FECHADO", remainingMeters: 50, totalRollMeters: 50 },
    });
    expect(getUnitPriceForPaymentMethod(roll, "cash")).toBe(55);
    expect(getUnitPriceForPaymentMethod(roll, "credit_card")).toBe(60);
  });
});

describe("productJsonLd — regressão de contrato (#520)", () => {
  it("continua emitindo o preço normal mesmo quando cashPrice ou cashRollPrice estão configurados", () => {
    const simple = makeProduct({ price: 50, cashPrice: 45 });
    const simpleLd = productJsonLd(simple) as { offers?: { price?: string } };
    expect(simpleLd.offers?.price).toBe("50.00");

    const roll = makeRibbon({
      rollPrice: 60,
      cashRollPrice: 54,
      ribbonInventory: { status: "FECHADO", remainingMeters: 50, totalRollMeters: 50 },
    });
    const rollLd = productJsonLd(roll) as { offers?: { price?: string } };
    expect(rollLd.offers?.price).toBe("60.00");
  });
});
