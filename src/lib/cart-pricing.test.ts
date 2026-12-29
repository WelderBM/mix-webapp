import { describe, it, expect, vi } from "vitest";
import {
  buildKnownLiveProducts,
  getUnavailableCartItems,
  isRenderableCartItem,
  restorePersistedCartItems,
  getCartItemTotalOrNull,
  getCartItemTotal,
  getCartItemUnitPrice,
  getCartItemUnavailableReason,
  sumCartItemTotals,
  countCartItems,
  describeCartAddition,
  getCartItemCount,
  isPerMeterCartItem,
} from "./cart-pricing";
import { CartItem } from "@/types/cart";
import { Product } from "@/types/product";

function makeRibbon(overrides: Partial<Product> = {}): Product {
  return {
    id: "ribbon-1",
    name: "Fita Laminada",
    price: 0.5,
    rollPrice: 40,
    type: "RIBBON",
    category: "Fitas",
    unit: "m",
    inStock: true,
    disabled: false,
    ribbonInventory: {
      status: "ABERTO",
      remainingMeters: 50,
      totalRollMeters: 100,
    },
    ...overrides,
  };
}

describe("getCartItemTotal", () => {
  it("charges an open ribbon by meter, not by roll price (production incident regression)", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 99,
      product: makeRibbon({
        price: 0.4,
        ribbonInventory: { status: "ABERTO", remainingMeters: 100, totalRollMeters: 100 },
      }),
    };
    expect(getCartItemTotal(item)).toBeCloseTo(39.6);
  });

  it("charges a sealed ribbon roll at rollPrice regardless of quantity semantics", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 1,
      product: makeRibbon({
        ribbonInventory: { status: "FECHADO", remainingMeters: 100, totalRollMeters: 100 },
      }),
    };
    expect(getCartItemTotal(item)).toBe(40);
  });

  it("SIMPLE item uses selectedVariant price over product price", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 2,
      product: {
        id: "p1",
        name: "Prod",
        price: 50,
        type: "STANDARD_ITEM",
        category: "Test",
        unit: "un",
        inStock: true,
        disabled: false,
      },
      selectedVariant: { id: "v1", name: "Blue", price: 60, inStock: true } as any,
    };
    expect(getCartItemTotal(item)).toBe(120);
  });

  it.each([NaN, Infinity, -5])("rejects variant price %s without using the product price", (price) => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 2,
      product: makeSimpleProduct(),
      selectedVariant: { id: "v1", type: "Cor", name: "Azul", price, inStock: true },
    };
    expect(getCartItemUnitPrice(item)).toBeNull();
    expect(() => getCartItemTotal(item)).toThrow(/sem preço efetivo/);
  });

  it("honors a selectedVariant price of exactly 0 instead of falling back to product price", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 3,
      product: {
        id: "p1",
        name: "Prod",
        price: 50,
        type: "STANDARD_ITEM",
        category: "Test",
        unit: "un",
        inStock: true,
        disabled: false,
      },
      selectedVariant: { id: "v1", name: "Free sample", price: 0, inStock: true } as any,
    };
    expect(getCartItemUnitPrice(item)).toBe(0);
    expect(getCartItemTotal(item)).toBe(0);
    expect(getCartItemTotalOrNull(item)).toBe(0);
  });

  it("CUSTOM_KIT/CUSTOM_RIBBON/CUSTOM_BALLOON use kitTotalAmount x quantity, not unit price x quantity", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "CUSTOM_RIBBON",
      quantity: 2,
      product: makeRibbon(),
      kitTotalAmount: 40,
    };
    expect(getCartItemTotal(item)).toBe(80);
  });

  it("returns 0 for a SIMPLE item with no product and no variant (nothing to charge)", () => {
    const item: CartItem = { cartId: "c1", type: "SIMPLE", quantity: 1 };
    expect(getCartItemUnitPrice(item)).toBe(null);
    expect(() => getCartItemTotal(item)).toThrow();
  });

  // Rede de segurança: por construção, cartStore.addItem já recusa um item
  // SIMPLE sem preço efetivo (ver cartStore.test.ts), então este caminho só
  // seria atingido por um carrinho legado (localStorage anterior a esse
  // portão). Lançar em vez de "?? 0" é intencional — 0 aqui venderia o
  // pedido de graça, exatamente o incidente que este arquivo existe pra
  // evitar, só que na ponta do total em vez da ponta do preço unitário.
  it("throws instead of silently charging 0 for a SIMPLE item with an unpriced ribbon", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 99,
      product: makeRibbon({
        price: undefined,
        ribbonInventory: { status: "ABERTO", remainingMeters: 100, totalRollMeters: 100 },
      }),
    };
    expect(() => getCartItemTotal(item)).toThrow();
  });
});

function makeSimpleProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "p1",
    name: "Prod",
    price: 50,
    type: "STANDARD_ITEM",
    category: "Test",
    unit: "un",
    inStock: true,
    disabled: false,
    ...overrides,
  };
}

describe("getCartItemUnavailableReason", () => {
  it("flags a stale cart item whose product is no longer in the live catalog (deleted or disabled)", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 1,
      product: makeSimpleProduct(),
    };
    expect(getCartItemUnavailableReason(item, [])).toMatch(/não está mais disponível/);
  });

  it("flags a stale cart item whose live product lost its price", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 1,
      product: makeSimpleProduct(),
    };
    const liveProducts = [makeSimpleProduct({ price: undefined })];
    expect(getCartItemUnavailableReason(item, liveProducts)).toMatch(
      /sem preço configurado/
    );
  });

  it("returns null when the product is still live with a valid price", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 1,
      product: makeSimpleProduct(),
    };
    const liveProducts = [makeSimpleProduct()];
    expect(getCartItemUnavailableReason(item, liveProducts)).toBeNull();
  });

  it("ignores CUSTOM_KIT/CUSTOM_RIBBON/CUSTOM_BALLOON items (priced via kitTotalAmount, not catalog lookup)", () => {
    const item: CartItem = {
      cartId: "c1",
      type: "CUSTOM_RIBBON",
      quantity: 1,
      product: makeSimpleProduct(),
      kitTotalAmount: 40,
    };
    expect(getCartItemUnavailableReason(item, [])).toBeNull();
  });
});

describe("sumCartItemTotals", () => {
  it("sums valid items and silently skips an item that would otherwise throw", () => {
    const validItem: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      quantity: 2,
      product: makeSimpleProduct({ price: 50 }),
    };
    const staleItem: CartItem = {
      cartId: "c2",
      type: "SIMPLE",
      quantity: 1,
      product: makeSimpleProduct({ id: "p2", price: undefined }),
    };
    expect(sumCartItemTotals([validItem, staleItem])).toBe(100);
  });

  it("returns 0 for an empty cart", () => {
    expect(sumCartItemTotals([])).toBe(0);
  });
});

describe("restorePersistedCartItems — reidratação (item 5)", () => {
  const priced = {
    cartId: "ok",
    type: "SIMPLE",
    quantity: 1,
    product: { id: "p1", name: "Com preço", price: 10, type: "STANDARD_ITEM", category: "x", unit: "un", inStock: true },
  } as CartItem;
  // Fita RIBBON de rolo fechado sem rollPrice — formato salvo antes do #65.
  const legacyUnpriced = {
    cartId: "legacy",
    type: "SIMPLE",
    quantity: 1,
    product: { id: "p2", name: "Fita", type: "RIBBON", category: "Fitas", unit: "rolo", inStock: true },
  } as unknown as CartItem;
  const kit = { cartId: "kit", type: "CUSTOM_KIT", quantity: 1, kitTotalAmount: 50 } as CartItem;

  it("linha válida sem preço NÃO é apagada em silêncio: fica, marcada indisponível e fora do total", () => {
    const result = restorePersistedCartItems([priced, legacyUnpriced, kit]);
    expect(result.map((i) => i.cartId)).toEqual(["ok", "legacy", "kit"]);
    expect(getCartItemUnavailableReason(result[1])).toMatch(/sem preço configurado/);
    expect(sumCartItemTotals(result)).toBe(60);
  });

  it("tolera storage corrompido (não-array ou entradas nulas)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(restorePersistedCartItems(undefined)).toEqual([]);
    expect(restorePersistedCartItems("lixo")).toEqual([]);
    expect(restorePersistedCartItems([null, priced])).toEqual([priced]);
    warn.mockRestore();
  });

  it("B3: descarta {type:'SIMPLE', cartId, quantity} sem product, com aviso, e o total não lança", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = restorePersistedCartItems([
      { type: "SIMPLE", cartId: "x", quantity: 1 },
      priced,
    ]);
    expect(result.map((i) => i.cartId)).toEqual(["ok"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("1 linha(s)"));
    expect(() => sumCartItemTotals(result)).not.toThrow();
    warn.mockRestore();
  });

  it("M4: descarta variants/selectedVariant malformados e preserva as linhas válidas", () => {
    const base = priced.product!;
    const bad = [
      { ...priced, cartId: "b1", product: { ...base, variants: [null] } },
      { ...priced, cartId: "b2", product: { ...base, variants: "abc" } },
      { ...priced, cartId: "b3", product: { ...base, variants: 3 } },
      { ...priced, cartId: "b4", product: { ...base, variants: [{ name: "sem id" }] } },
      { ...priced, cartId: "b5", selectedVariant: "Azul" },
      { ...priced, cartId: "b6", quantity: Number.NaN },
      { ...priced, cartId: "" },
      { ...priced, cartId: "b8", type: "OUTRO" },
    ];
    const withVariants = {
      ...priced,
      cartId: "good-var",
      product: { ...base, variants: [{ id: "v1", type: "Cor", name: "Azul", inStock: true }] },
      selectedVariant: { id: "v1", type: "Cor", name: "Azul", inStock: true },
    };
    for (const b of bad) expect(isRenderableCartItem(b)).toBe(false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = restorePersistedCartItems([...bad, priced, withVariants]);
    expect(result.map((i) => i.cartId)).toEqual(["ok", "good-var"]);
    expect(() => getUnavailableCartItems(result, [])).not.toThrow();
    expect(sumCartItemTotals(result)).toBe(20);
    warn.mockRestore();
  });
});

describe("getCartItemUnavailableReason — item 5 (estoque, variação, catálogo conhecido)", () => {
  const line = (overrides: Partial<CartItem> = {}): CartItem => ({
    cartId: "c1",
    type: "SIMPLE",
    quantity: 1,
    product: makeSimpleProduct(),
    ...overrides,
  });
  const blue = { id: "v1", type: "Cor", name: "Azul", price: 60, inStock: true };

  it("dados gravados esgotados bloqueiam mesmo sem leitura do catálogo", () => {
    const item = line({ product: makeSimpleProduct({ inStock: false }) });
    expect(getCartItemUnavailableReason(item)).toMatch(/esgotado/);
    expect(getCartItemUnavailableReason(item, null)).toMatch(/esgotado/);
  });

  it("inStock ausente não bloqueia (carrinho antigo comprável)", () => {
    const p = makeSimpleProduct();
    delete (p as Partial<Product>).inStock;
    expect(getCartItemUnavailableReason(line({ product: p }), [p])).toBeNull();
  });

  it("variação gravada esgotada bloqueia; divergência: basta um lado dizer esgotada", () => {
    const parent = makeSimpleProduct({ variants: [blue] });
    const snapshotOut = line({ product: parent, selectedVariant: { ...blue, inStock: false } });
    expect(getCartItemUnavailableReason(snapshotOut, [parent])).toMatch(/Azul.*esgotada/);

    const liveOut = makeSimpleProduct({ variants: [{ ...blue, inStock: false }] });
    const snapshotOk = line({ product: parent, selectedVariant: blue });
    expect(getCartItemUnavailableReason(snapshotOk, [liveOut])).toMatch(/Azul.*esgotada/);
    expect(getCartItemUnavailableReason(snapshotOk, [parent])).toBeNull();
  });

  it("produto pai esgotado no catálogo bloqueia a variação", () => {
    const parent = makeSimpleProduct({ variants: [blue] });
    const item = line({ product: parent, selectedVariant: blue });
    expect(
      getCartItemUnavailableReason(item, [makeSimpleProduct({ inStock: false, variants: [blue] })])
    ).toMatch(/esgotado/);
  });

  it("M2: variação que sumiu do catálogo (leitura OK) bloqueia e fica fora do total", () => {
    const item = line({ product: makeSimpleProduct({ variants: [blue] }), selectedVariant: blue });
    const live = [makeSimpleProduct({ variants: [{ ...blue, id: "v-nova" }] })];
    expect(getCartItemUnavailableReason(item, live)).toMatch(/opção Azul.*não está mais disponível/);
    expect(sumCartItemTotals([item], live)).toBe(0);
  });

  it("B2: linha de produto com variações sem variação escolhida não passa só pelo pai", () => {
    const item = line({ product: makeSimpleProduct({ variants: [blue] }) });
    expect(getCartItemUnavailableReason(item)).toMatch(/tem opções/);
    const allOut = line({
      product: makeSimpleProduct({ variants: [{ ...blue, inStock: false }] }),
    });
    expect(getCartItemUnavailableReason(allOut)).toMatch(/esgotado/);
  });

  it("mapa conhecido: null = confirmado fora de venda; id ausente = não conferido", () => {
    const item = line();
    expect(getCartItemUnavailableReason(item, { p1: null })).toMatch(/não está mais disponível/);
    expect(getCartItemUnavailableReason(item, {})).toBeNull();
    expect(
      getCartItemUnavailableReason(item, { p1: makeSimpleProduct({ inStock: false }) })
    ).toMatch(/esgotado/);
    expect(getCartItemUnavailableReason(item, { p1: makeSimpleProduct() })).toBeNull();
  });

  it("buildKnownLiveProducts marca id lido e ausente como null", () => {
    const p = makeSimpleProduct({ id: "a" });
    expect(buildKnownLiveProducts(["a", "b"], [p])).toEqual({ a: p, b: null });
  });

  it("linha sem product (que escapou da reidratação) aparece indisponível, sem lançar", () => {
    const item = { cartId: "x", type: "SIMPLE", quantity: 1 } as CartItem;
    expect(getCartItemUnavailableReason(item)).toMatch(/não está mais disponível/);
    expect(sumCartItemTotals([item])).toBe(0);
  });

  it("rolo fechado esgotado no catálogo bloqueia", () => {
    const roll = makeRibbon({
      rollPrice: 40,
      ribbonInventory: { status: "FECHADO", remainingMeters: 50, totalRollMeters: 50 },
    });
    const item = line({ product: roll });
    expect(getCartItemUnavailableReason(item, [roll])).toBeNull();
    expect(getCartItemUnavailableReason(item, [{ ...roll, inStock: false }])).toMatch(/esgotado/);
  });
});

describe("sumCartItemTotals — linha indisponível fora do total (item 5)", () => {
  it("exclui linha esgotada (gravada ou confirmada pelo catálogo) e mantém as compráveis", () => {
    const ok: CartItem = { cartId: "a", type: "SIMPLE", quantity: 2, product: makeSimpleProduct() };
    const other: CartItem = {
      cartId: "b",
      type: "SIMPLE",
      quantity: 1,
      product: makeSimpleProduct({ id: "p2", price: 30 }),
    };
    const kit: CartItem = { cartId: "k", type: "CUSTOM_KIT", quantity: 1, kitTotalAmount: 5 };
    expect(sumCartItemTotals([ok, other, kit])).toBe(135);
    expect(sumCartItemTotals([ok, other, kit], { p2: null })).toBe(105);
    expect(
      sumCartItemTotals([ok, other, kit], { p2: makeSimpleProduct({ id: "p2", inStock: false }) })
    ).toBe(105);
  });
});

describe("getCartItemTotalOrNull", () => {
  it("devolve null em vez de lançar para item gravado sem preço", () => {
    const legacy = {
      cartId: "legacy",
      type: "SIMPLE",
      quantity: 1,
      product: { id: "p2", name: "Fita", type: "RIBBON", category: "Fitas", unit: "rolo", inStock: true },
    } as unknown as CartItem;
    expect(getCartItemTotalOrNull(legacy)).toBeNull();
  });

  it("devolve o total normal quando há preço", () => {
    const kit = { cartId: "kit", type: "CUSTOM_KIT", quantity: 2, kitTotalAmount: 50 } as CartItem;
    expect(getCartItemTotalOrNull(kit)).toBe(100);
  });
});

describe("contagem do ícone do carrinho (#340)", () => {
  const meter = (q: number): CartItem => ({
    cartId: "m",
    type: "SIMPLE",
    product: makeRibbon(),
    quantity: q,
  });

  it("fita por metro conta 1 item, não a metragem", () => {
    expect(isPerMeterCartItem(meter(2.5))).toBe(true);
    expect(getCartItemCount(meter(2.5))).toBe(1);
  });

  it.each([NaN, Infinity])("quantidade %s conta 1 item", (quantity) => {
    const item: CartItem = {
      cartId: "c1",
      type: "SIMPLE",
      product: makeSimpleProduct(),
      quantity,
    };
    expect(getCartItemCount(item)).toBe(1);
  });

  it("rolo fechado e laço contam unidades", () => {
    const roll: CartItem = {
      cartId: "r",
      type: "SIMPLE",
      product: makeRibbon({
        ribbonInventory: { status: "FECHADO", remainingMeters: 100, totalRollMeters: 100 },
      }),
      quantity: 2,
    };
    const bow: CartItem = {
      cartId: "b",
      type: "CUSTOM_RIBBON",
      product: makeRibbon(),
      quantity: 1,
      kitTotalAmount: 7,
    };
    expect(isPerMeterCartItem(roll)).toBe(false);
    expect(isPerMeterCartItem(bow)).toBe(false);
    expect(countCartItems([meter(2.5), roll, bow])).toBe(4);
  });

  it("aviso de fita por metro mostra a metragem com vírgula", () => {
    expect(describeCartAddition(meter(2.5))).toBe("2,5 m de Fita Laminada");
  });
});
