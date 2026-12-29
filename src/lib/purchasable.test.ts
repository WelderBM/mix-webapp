import { describe, it, expect } from "vitest";
import type { Product, ProductVariant } from "@/types/product";
import {
  describePurchaseBlock,
  getPurchaseBlock,
  isMarkedOutOfStock,
  isPurchasable,
} from "./purchasable";

const product = (overrides: Partial<Product> = {}): Product => ({
  id: "p1",
  name: "Caneca",
  price: 20,
  type: "STANDARD_ITEM",
  category: "x",
  unit: "un",
  inStock: true,
  disabled: false,
  ...overrides,
});

const variant = (overrides: Partial<ProductVariant> = {}): ProductVariant => ({
  id: "v1",
  type: "Cor",
  name: "Azul",
  inStock: true,
  ...overrides,
});

describe("getPurchaseBlock — item 5", () => {
  it("produto simples em estoque e com preço é comprável", () => {
    expect(getPurchaseBlock(product())).toBeNull();
    expect(isPurchasable(product())).toBe(true);
  });

  it("inStock === false bloqueia; inStock ausente NÃO bloqueia", () => {
    expect(getPurchaseBlock(product({ inStock: false }))).toBe("out_of_stock");
    const legacy = product();
    delete (legacy as Partial<Product>).inStock;
    expect(getPurchaseBlock(legacy)).toBeNull();
  });

  it("preço 0 é preço válido; sem preço efetivo bloqueia", () => {
    expect(isPurchasable(product({ price: 0 }))).toBe(true);
    expect(getPurchaseBlock(product({ price: undefined }))).toBe("price_unavailable");
  });

  it.each([NaN, Infinity, -Infinity, -1])("bloqueia produto com preço %s", (price) => {
    expect(getPurchaseBlock(product({ price }))).toBe("price_unavailable");
  });

  it.each([NaN, Infinity, -Infinity, -1])("bloqueia variação com preço %s", (price) => {
    const v = variant({ price });
    expect(getPurchaseBlock(product({ variants: [v] }), v)).toBe("price_unavailable");
  });

  it("variação com preço 0 é comprável mesmo sem preço no produto pai", () => {
    const v = variant({ price: 0 });
    expect(isPurchasable(product({ price: undefined, variants: [v] }), v)).toBe(true);
  });

  it("variação esgotada bloqueia; variação em estoque libera, com preço próprio", () => {
    const p = product({ price: undefined, variants: [variant({ price: 30 })] });
    expect(getPurchaseBlock(p, variant({ price: 30 }))).toBeNull();
    expect(getPurchaseBlock(p, variant({ inStock: false, price: 30 }))).toBe(
      "variant_out_of_stock"
    );
  });

  it("produto pai esgotado bloqueia qualquer variação", () => {
    const p = product({ inStock: false, variants: [variant()] });
    expect(getPurchaseBlock(p, variant())).toBe("out_of_stock");
  });

  it("com variações e nenhuma escolhida: exige escolha, ou esgotado se todas estão esgotadas", () => {
    const some = product({ variants: [variant({ inStock: false }), variant({ id: "v2" })] });
    expect(getPurchaseBlock(some)).toBe("variant_required");
    const none = product({
      variants: [variant({ inStock: false }), variant({ id: "v2", inStock: false })],
    });
    expect(getPurchaseBlock(none)).toBe("out_of_stock");
  });

  it("rolo fechado de fita sem rollPrice bloqueia; com rollPrice libera", () => {
    const roll = product({
      type: "RIBBON",
      unit: "m",
      price: 2,
      ribbonInventory: { status: "FECHADO", remainingMeters: 50, totalRollMeters: 50 },
    });
    expect(getPurchaseBlock(roll)).toBe("price_unavailable");
    expect(getPurchaseBlock({ ...roll, rollPrice: 40 })).toBeNull();
    expect(getPurchaseBlock({ ...roll, rollPrice: 40, inStock: false })).toBe("out_of_stock");
  });

  it("kit pronto fica fora da regra (preço e peças no montador)", () => {
    expect(getPurchaseBlock(product({ type: "ASSEMBLED_KIT", price: undefined, inStock: false }))).toBeNull();
  });

  it("isMarkedOutOfStock só reage a false explícito", () => {
    expect(isMarkedOutOfStock({ inStock: false })).toBe(true);
    expect(isMarkedOutOfStock({ inStock: true })).toBe(false);
    expect(isMarkedOutOfStock({})).toBe(false);
    expect(isMarkedOutOfStock(null)).toBe(false);
  });
});

describe("describePurchaseBlock — copy", () => {
  it("não promete reposição nem inventa urgência", () => {
    const texts = [
      describePurchaseBlock("out_of_stock", "Caneca"),
      describePurchaseBlock("variant_out_of_stock", "Caneca", "Azul"),
      describePurchaseBlock("variant_required", "Caneca"),
      describePurchaseBlock("variant_missing", "Caneca", "Azul"),
      describePurchaseBlock("price_unavailable", "Caneca"),
    ];
    for (const t of texts) {
      expect(t).not.toMatch(/últim|corra|em breve|volta|reposi|promo/i);
    }
    expect(texts[0]).toBe("Caneca está esgotado no momento.");
    expect(texts[1]).toContain("Azul");
  });
});
