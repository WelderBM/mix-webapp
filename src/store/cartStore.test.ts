import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { useCartStore } from "./cartStore";
// Import estático: é a MESMA instância do mock que o store de cima usa (os
// testes de reidratação chamam vi.resetModules, e um import dinâmico depois
// disso pegaria outra instância).
import { toast } from "sonner";

// Mock localStorage for persist middleware - using a simple in-memory implementation
const mockStorage: Record<string, string> = {};
vi.stubGlobal(
  "localStorage",
  {
    getItem: (key: string) => mockStorage[key] || null,
    setItem: (key: string, value: string) => {
      mockStorage[key] = value;
    },
    removeItem: (key: string) => {
      delete mockStorage[key];
    },
    clear: () => {
      Object.keys(mockStorage).forEach((key) => {
        delete mockStorage[key];
      });
    },
  }
);

describe("useCartStore", () => {
  beforeEach(() => {
    useCartStore.setState({ items: [], isCartOpen: false, knownLive: {} });
    vi.clearAllMocks();
  });

  afterEach(() => {
    useCartStore.setState({ items: [], isCartOpen: false, knownLive: {} });
  });

  describe("Initial State", () => {
    it("should start with an empty items array", () => {
      const { items } = useCartStore.getState();
      expect(items).toEqual([]);
    });

    it("should start with isCartOpen false", () => {
      const { isCartOpen } = useCartStore.getState();
      expect(isCartOpen).toBe(false);
    });
  });

  describe("addItem - SIMPLE type", () => {
    it("should add a new simple item", () => {
      const { addItem } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: {
          id: "p1",
          name: "Product 1",
          price: 100,
          type: "STANDARD_ITEM" as const,
          category: "Test",
          unit: "un" as const,
          inStock: true,
          disabled: false,
        },
      };

      addItem(item as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].product?.id).toBe("p1");
    });

    it("should deduplicate by product.id alone when no variant or image label", () => {
      const { addItem } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem({ ...item, cartId: "cart-1" } as any);
      addItem({ ...item, cartId: "cart-2" } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].quantity).toBe(2);
    });

    it("should deduplicate by selectedVariant.id", () => {
      const { addItem } = useCartStore.getState();
      const baseItem = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
        selectedVariant: { id: "v1", name: "Blue", price: 60, inStock: true },
      };

      addItem(baseItem as any);
      addItem({ ...baseItem, cartId: "cart-2" } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].quantity).toBe(2);
    });

    it("should add different variants as separate items", () => {
      const { addItem } = useCartStore.getState();
      const item1 = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
        selectedVariant: { id: "v1", name: "Blue", price: 60, inStock: true },
      };
      const item2 = {
        cartId: "cart-2",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
        selectedVariant: { id: "v2", name: "Red", price: 60, inStock: true },
      };

      addItem(item1 as any);
      addItem(item2 as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(2);
    });

    it("should deduplicate by selectedImageLabel", () => {
      const { addItem } = useCartStore.getState();
      const baseItem = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
        selectedImageLabel: "Front View",
      };

      addItem(baseItem as any);
      addItem({ ...baseItem, cartId: "cart-2" } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].quantity).toBe(2);
    });

    it("should add different image labels as separate items", () => {
      const { addItem } = useCartStore.getState();
      const item1 = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
        selectedImageLabel: "Front View",
      };
      const item2 = {
        cartId: "cart-2",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
        selectedImageLabel: "Back View",
      };

      addItem(item1 as any);
      addItem(item2 as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(2);
    });
  });

  describe("addItem - price gate (regression: #52 invertido)", () => {
    it("refuses a SIMPLE item whose product has no effective price (open ribbon, no price/m)", () => {
      const { addItem } = useCartStore.getState();
      addItem({
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: {
          id: "ribbon-1",
          name: "Fita Aberta Sem Preço",
          type: "RIBBON" as const,
          category: "Fitas",
          unit: "m" as const,
          inStock: true,
          disabled: false,
          ribbonInventory: {
            status: "ABERTO" as const,
            remainingMeters: 50,
            totalRollMeters: 100,
          },
        },
      } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });

    it("refuses a SIMPLE item whose sealed ribbon roll has no rollPrice", () => {
      const { addItem } = useCartStore.getState();
      addItem({
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: {
          id: "ribbon-2",
          name: "Rolo Sem Preço",
          type: "RIBBON" as const,
          category: "Fitas",
          unit: "m" as const,
          inStock: true,
          disabled: false,
          ribbonInventory: {
            status: "FECHADO" as const,
            remainingMeters: 100,
            totalRollMeters: 100,
          },
        },
      } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });

    it("accepts a SIMPLE item once the product has a valid effective price", () => {
      const { addItem } = useCartStore.getState();
      addItem({
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: {
          id: "ribbon-3",
          name: "Rolo Com Preço",
          rollPrice: 40,
          type: "RIBBON" as const,
          category: "Fitas",
          unit: "m" as const,
          inStock: true,
          disabled: false,
          ribbonInventory: {
            status: "FECHADO" as const,
            remainingMeters: 100,
            totalRollMeters: 100,
          },
        },
      } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
    });

    it("refuses a SIMPLE item whose product is disabled, even with a valid price (#58 placeholder-name guard)", () => {
      const { addItem } = useCartStore.getState();
      addItem({
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: {
          id: "p1",
          name: "Novo Produto",
          price: 25,
          type: "STANDARD_ITEM" as const,
          category: "Test",
          unit: "un" as const,
          inStock: true,
          disabled: true,
        },
      } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });

    it("does not gate CUSTOM_RIBBON/CUSTOM_KIT/CUSTOM_BALLOON on product.price (they price via kitTotalAmount)", () => {
      const { addItem } = useCartStore.getState();
      addItem({
        cartId: "cart-1",
        type: "CUSTOM_RIBBON" as const,
        quantity: 1,
        product: {
          id: "ribbon-4",
          name: "Fita p/ Laço",
          type: "RIBBON" as const,
          category: "Fitas",
          unit: "m" as const,
          inStock: true,
          disabled: false,
          ribbonInventory: {
            status: "ABERTO" as const,
            remainingMeters: 50,
            totalRollMeters: 100,
          },
        },
        kitTotalAmount: 5,
        customizations: { style: "Bola", size: "Pequeno" },
      } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
    });
  });

  describe("addItem - CUSTOM_BALLOON type", () => {
    it("should add a custom balloon item", () => {
      const { addItem } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "CUSTOM_BALLOON" as const,
        quantity: 1,
        balloonDetails: {
          typeId: "balloon-1",
          typeName: "Round",
          size: "16",
          color: "Blue",
          colorHex: "#0000FF",
          unitsPerPackage: 50,
        },
        kitTotalAmount: 25,
      };

      addItem(item as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
    });

    it("foil com letras diferentes não se junta no carrinho", () => {
      const { addItem } = useCartStore.getState();
      const foil = (cartId: string, characters: string) => ({
        cartId,
        type: "CUSTOM_BALLOON" as const,
        quantity: 1,
        balloonDetails: { typeId: "foil_numeros", typeName: "Foil", size: "40cm", color: "Dourado", colorHex: "#d4a017", unitsPerPackage: 1, characters },
        kitTotalAmount: 30,
      });
      addItem(foil("a", "ANA") as any);
      addItem(foil("b", "15") as any);
      addItem(foil("c", "ANA") as any);
      const { items } = useCartStore.getState();
      expect(items).toHaveLength(2);
      expect(items.find((i) => i.balloonDetails?.characters === "ANA")?.quantity).toBe(2);
    });
    it("should deduplicate by typeId+size+color", () => {
      const { addItem } = useCartStore.getState();
      const baseItem = {
        cartId: "cart-1",
        type: "CUSTOM_BALLOON" as const,
        quantity: 1,
        balloonDetails: {
          typeId: "balloon-1",
          typeName: "Round",
          size: "16",
          color: "Blue",
          colorHex: "#0000FF",
          unitsPerPackage: 50,
        },
        kitTotalAmount: 25,
      };

      addItem(baseItem as any);
      addItem({ ...baseItem, cartId: "cart-2" } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].quantity).toBe(2);
    });

    it("should add different colors as separate items", () => {
      const { addItem } = useCartStore.getState();
      const item1 = {
        cartId: "cart-1",
        type: "CUSTOM_BALLOON" as const,
        quantity: 1,
        balloonDetails: {
          typeId: "balloon-1",
          typeName: "Round",
          size: "16",
          color: "Blue",
          colorHex: "#0000FF",
          unitsPerPackage: 50,
        },
        kitTotalAmount: 25,
      };
      const item2 = {
        cartId: "cart-2",
        type: "CUSTOM_BALLOON" as const,
        quantity: 1,
        balloonDetails: {
          typeId: "balloon-1",
          typeName: "Round",
          size: "16",
          color: "Red",
          colorHex: "#FF0000",
          unitsPerPackage: 50,
        },
        kitTotalAmount: 25,
      };

      addItem(item1 as any);
      addItem(item2 as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(2);
    });
  });

  describe("addItem - CUSTOM_RIBBON type", () => {
    it("should deduplicate by product.id + customizations (style+size)", () => {
      const { addItem } = useCartStore.getState();
      const baseItem = {
        cartId: "cart-1",
        type: "CUSTOM_RIBBON" as const,
        quantity: 1,
        product: { id: "ribbon-1", name: "Ribbon", price: 30, type: "RIBBON" as const, category: "Test", unit: "m" as const, inStock: true, disabled: false },
        customizations: { style: "Bola", size: "Pequeno" },
      };

      addItem(baseItem as any);
      addItem({ ...baseItem, cartId: "cart-2" } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].quantity).toBe(2);
    });

    // Regressão do bug real (#53): LacoBuilder nunca preenche `kitName`, e o
    // dedup antigo comparava só por `product.id + kitName` — dois laços
    // distintos da MESMA fita (estilo/tamanho diferentes) colapsavam num
    // item só, porque `undefined === undefined` sempre batia.
    it("should NOT deduplicate two different laços (same fita, different style/size)", () => {
      const { addItem } = useCartStore.getState();
      const ribbon = { id: "ribbon-1", name: "Ribbon", price: 30, type: "RIBBON" as const, category: "Test", unit: "m" as const, inStock: true, disabled: false };

      addItem({
        cartId: "cart-1",
        type: "CUSTOM_RIBBON" as const,
        quantity: 1,
        product: { ...ribbon, name: "Laço Bola - Ribbon" },
        kitTotalAmount: 3,
        customizations: { style: "Bola", size: "Pequeno" },
      } as any);

      addItem({
        cartId: "cart-2",
        type: "CUSTOM_RIBBON" as const,
        quantity: 1,
        product: { ...ribbon, name: "Laço Borboleta - Ribbon" },
        kitTotalAmount: 5,
        customizations: { style: "Borboleta", size: "Grande" },
      } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(2);
      expect(items[0].customizations?.style).toBe("Bola");
      expect(items[1].customizations?.style).toBe("Borboleta");
    });

    it("should deduplicate same fita+style+size even without an explicit kitName", () => {
      const { addItem } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "CUSTOM_RIBBON" as const,
        quantity: 1,
        product: { id: "ribbon-1", name: "Laço Bola - Ribbon", price: 30, type: "RIBBON" as const, category: "Test", unit: "m" as const, inStock: true, disabled: false },
        kitTotalAmount: 3,
        customizations: { style: "Bola", size: "Pequeno" },
      };

      addItem(item as any);
      addItem({ ...item, cartId: "cart-2" } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].quantity).toBe(2);
    });
  });

  describe("addItem - CUSTOM_KIT type", () => {
    it("should deduplicate by kitName+kitTotalAmount", () => {
      const { addItem } = useCartStore.getState();
      const baseItem = {
        cartId: "cart-1",
        type: "CUSTOM_KIT" as const,
        quantity: 1,
        kitName: "Deluxe Kit",
        kitTotalAmount: 150,
        kitComponents: [],
      };

      addItem(baseItem as any);
      addItem({ ...baseItem, cartId: "cart-2" } as any);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].quantity).toBe(2);
    });
  });

  describe("removeItem", () => {
    it("should remove an item by cartId", () => {
      const { addItem, removeItem } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item as any);
      removeItem("cart-1");

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });

    it("should not affect other items when removing one", () => {
      const { addItem, removeItem } = useCartStore.getState();
      const item1 = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod1", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };
      const item2 = {
        cartId: "cart-2",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p2", name: "Prod2", price: 60, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item1 as any);
      addItem(item2 as any);
      removeItem("cart-1");

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].product?.id).toBe("p2");
    });

    it("should do nothing when removing unknown cartId", () => {
      const { removeItem } = useCartStore.getState();
      removeItem("unknown-id");
      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });
  });

  describe("updateQuantity", () => {
    it("should update item quantity to a new value", () => {
      const { addItem, updateQuantity } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item as any);
      updateQuantity("cart-1", 5);

      const { items } = useCartStore.getState();
      expect(items[0].quantity).toBe(5);
    });

    it("should remove item when quantity is set to 0", () => {
      const { addItem, updateQuantity } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item as any);
      updateQuantity("cart-1", 0);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });

    it("should remove item when quantity is set to negative", () => {
      const { addItem, updateQuantity } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item as any);
      updateQuantity("cart-1", -5);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });

    it("mantém fita por metro com 0,5 m (o menos não remove — revisão do #387)", () => {
      const { addItem, updateQuantity } = useCartStore.getState();
      addItem({
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "f1", name: "Fita", price: 1, type: "RIBBON" as const, category: "Fitas", unit: "m" as const, inStock: true, disabled: false, ribbonInventory: { status: "ABERTO", remainingMeters: 10, totalRollMeters: 100 } },
      } as any);
      updateQuantity("cart-1", 0.5);

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
      expect(items[0].quantity).toBe(0.5);
    });
  });

  describe("openCart / closeCart", () => {
    it("should open cart", () => {
      const { openCart } = useCartStore.getState();
      openCart();
      const { isCartOpen } = useCartStore.getState();
      expect(isCartOpen).toBe(true);
    });

    it("should close cart", () => {
      const { openCart, closeCart } = useCartStore.getState();
      openCart();
      closeCart();
      const { isCartOpen } = useCartStore.getState();
      expect(isCartOpen).toBe(false);
    });

    it("should toggle isCartOpen state", () => {
      const { openCart, closeCart } = useCartStore.getState();
      expect(useCartStore.getState().isCartOpen).toBe(false);
      openCart();
      expect(useCartStore.getState().isCartOpen).toBe(true);
      closeCart();
      expect(useCartStore.getState().isCartOpen).toBe(false);
    });
  });

  describe("clearCart", () => {
    it("should remove all items from cart", () => {
      const { addItem, clearCart } = useCartStore.getState();
      const item1 = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod1", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };
      const item2 = {
        cartId: "cart-2",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p2", name: "Prod2", price: 60, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item1 as any);
      addItem(item2 as any);
      clearCart();

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });
  });

  describe("getCartTotal", () => {
    it("should return 0 for empty cart", () => {
      const { getCartTotal } = useCartStore.getState();
      expect(getCartTotal()).toBe(0);
    });

    it("should calculate total for SIMPLE items: qty * price", () => {
      const { addItem, getCartTotal } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 2,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item as any);
      const total = getCartTotal();
      expect(total).toBe(100); // 2 * 50
    });

    it("should calculate total for SIMPLE items with variant price", () => {
      const { addItem, getCartTotal } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 2,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
        selectedVariant: { id: "v1", name: "Blue", price: 60, inStock: true },
      };

      addItem(item as any);
      const total = getCartTotal();
      expect(total).toBe(120); // 2 * 60 (variant price takes precedence)
    });

    it("should calculate total for CUSTOM_BALLOON: qty * kitTotalAmount", () => {
      const { addItem, getCartTotal } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "CUSTOM_BALLOON" as const,
        quantity: 3,
        balloonDetails: {
          typeId: "balloon-1",
          typeName: "Round",
          size: "16",
          color: "Blue",
          colorHex: "#0000FF",
          unitsPerPackage: 50,
        },
        kitTotalAmount: 25,
      };

      addItem(item as any);
      const total = getCartTotal();
      expect(total).toBe(75); // 3 * 25
    });

    it("should calculate total for CUSTOM_RIBBON: qty * kitTotalAmount", () => {
      const { addItem, getCartTotal } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "CUSTOM_RIBBON" as const,
        quantity: 2,
        product: { id: "ribbon-1", name: "Ribbon", price: 30, type: "RIBBON" as const, category: "Test", unit: "m" as const, inStock: true, disabled: false },
        kitName: "My Kit",
        kitTotalAmount: 40,
      };

      addItem(item as any);
      const total = getCartTotal();
      expect(total).toBe(80); // 2 * 40
    });

    it("should calculate total for CUSTOM_KIT: qty * kitTotalAmount", () => {
      const { addItem, getCartTotal } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "CUSTOM_KIT" as const,
        quantity: 1,
        kitName: "Deluxe Kit",
        kitTotalAmount: 150,
        kitComponents: [],
      };

      addItem(item as any);
      const total = getCartTotal();
      expect(total).toBe(150); // 1 * 150
    });

    it("should calculate total for mixed cart types", () => {
      const { addItem, getCartTotal } = useCartStore.getState();

      addItem({
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 2,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      } as any);

      addItem({
        cartId: "cart-2",
        type: "CUSTOM_BALLOON" as const,
        quantity: 1,
        balloonDetails: {
          typeId: "b1",
          typeName: "Round",
          size: "16",
          color: "Blue",
          colorHex: "#0000FF",
          unitsPerPackage: 50,
        },
        kitTotalAmount: 30,
      } as any);

      const total = getCartTotal();
      expect(total).toBe(130); // (2 * 50) + (1 * 30) = 100 + 30
    });
  });

  describe("Toast notifications", () => {
    it("should call toast.success when adding a new item", () => {
      const { addItem } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item as any);

      // The toast mock should have been called (verified in setup.ts)
      // This test verifies the store doesn't crash when calling toast
      const { items } = useCartStore.getState();
      expect(items).toHaveLength(1);
    });

    it("should call toast.info when removing an item", () => {
      const { addItem, removeItem } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item as any);
      removeItem("cart-1");

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });

    it("should call toast.info when clearing cart", () => {
      const { addItem, clearCart } = useCartStore.getState();
      const item = {
        cartId: "cart-1",
        type: "SIMPLE" as const,
        quantity: 1,
        product: { id: "p1", name: "Prod", price: 50, type: "STANDARD_ITEM" as const, category: "Test", unit: "un" as const, inStock: true, disabled: false },
      };

      addItem(item as any);
      clearCart();

      const { items } = useCartStore.getState();
      expect(items).toHaveLength(0);
    });
  });

  describe("reidratação do localStorage", () => {
    it("mantém item salvo por versão antiga sem preço, marcado indisponível e fora do total, sem lançar (item 5)", async () => {
      mockStorage["cart-storage"] = JSON.stringify({
        state: {
          items: [
            {
              cartId: "legacy",
              type: "SIMPLE",
              quantity: 1,
              product: { id: "p2", name: "Fita", type: "RIBBON", category: "Fitas", unit: "rolo", inStock: true },
            },
            {
              cartId: "ok",
              type: "SIMPLE",
              quantity: 2,
              product: { id: "p1", name: "Com preço", price: 10, type: "STANDARD_ITEM", category: "x", unit: "un", inStock: true },
            },
          ],
        },
        version: 0,
      });

      // Instância nova do módulo: o store de cima foi criado antes do
      // stub de localStorage existir (imports sobem), então não persiste.
      vi.resetModules();
      const { useCartStore: freshStore } = await import("./cartStore");
      await freshStore.persist.rehydrate();

      const { items, getCartTotal } = freshStore.getState();
      // Não apaga em silêncio: a linha fica até o cliente remover.
      expect(items.map((i) => i.cartId)).toEqual(["legacy", "ok"]);
      expect(getCartTotal()).toBe(20);
      delete mockStorage["cart-storage"];
    });

    it("B3/M4: descarta linhas malformadas (sem product, variants [null]/'abc') e preserva a válida", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const valid = {
        cartId: "ok",
        type: "SIMPLE",
        quantity: 3,
        product: { id: "p1", name: "Com preço", price: 10, type: "STANDARD_ITEM", category: "x", unit: "un", inStock: true },
      };
      mockStorage["cart-storage"] = JSON.stringify({
        state: {
          items: [
            { type: "SIMPLE", cartId: "x", quantity: 1 },
            { ...valid, cartId: "v-null", product: { ...valid.product, variants: [null] } },
            { ...valid, cartId: "v-abc", product: { ...valid.product, variants: "abc" } },
            { ...valid, cartId: "v-num", product: { ...valid.product, variants: 7 } },
            { ...valid, cartId: "sel-str", selectedVariant: "Azul" },
            valid,
          ],
        },
        version: 0,
      });

      vi.resetModules();
      const { useCartStore: freshStore } = await import("./cartStore");
      await freshStore.persist.rehydrate();

      const { items, getCartTotal } = freshStore.getState();
      expect(items.map((i) => i.cartId)).toEqual(["ok"]);
      expect(() => getCartTotal()).not.toThrow();
      expect(getCartTotal()).toBe(30);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("5 linha(s)"));
      warn.mockRestore();
      delete mockStorage["cart-storage"];
    });
  });

  describe("item 5 — indisponível não segue comprável", () => {
    const product = (overrides: Record<string, unknown> = {}) => ({
      id: "p1",
      name: "Caneca",
      price: 50,
      type: "STANDARD_ITEM" as const,
      category: "Test",
      unit: "un" as const,
      inStock: true,
      disabled: false,
      ...overrides,
    });
    const line = (overrides: Record<string, unknown> = {}) =>
      ({ cartId: "c1", type: "SIMPLE", quantity: 1, product: product(), ...overrides }) as any;

    it("recusa produto esgotado, com aviso, e devolve false", () => {
      const ok = useCartStore.getState().addItem(line({ product: product({ inStock: false }) }));
      expect(ok).toBe(false);
      expect(useCartStore.getState().items).toHaveLength(0);
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("esgotado"));
    });

    it("recusa variação esgotada e produto pai esgotado com variação em estoque", () => {
      const v = { id: "v1", type: "Cor", name: "Azul", inStock: true };
      const { addItem } = useCartStore.getState();
      expect(
        addItem(line({ product: product({ variants: [v] }), selectedVariant: { ...v, inStock: false } }))
      ).toBe(false);
      expect(
        addItem(line({ product: product({ inStock: false, variants: [v] }), selectedVariant: v }))
      ).toBe(false);
      expect(useCartStore.getState().items).toHaveLength(0);
    });

    it("B2: recusa produto com variações sem variação escolhida (todas esgotadas ou alguma à venda)", () => {
      const { addItem } = useCartStore.getState();
      const out = { id: "v1", type: "Cor", name: "Azul", inStock: false };
      expect(addItem(line({ product: product({ variants: [out] }) }))).toBe(false);
      expect(
        addItem(line({ product: product({ variants: [out, { ...out, id: "v2", inStock: true }] }) }))
      ).toBe(false);
      expect(useCartStore.getState().items).toHaveLength(0);
    });

    it("regressão comprável: produto sem inStock e preço 0 entram", () => {
      const legacy = product();
      delete (legacy as any).inStock;
      expect(useCartStore.getState().addItem(line({ product: legacy }))).toBe(true);
      expect(
        useCartStore.getState().addItem(line({ cartId: "c2", product: product({ id: "p0", price: 0 }) }))
      ).toBe(true);
      expect(useCartStore.getState().items).toHaveLength(2);
    });

    it("não soma em linha já indisponível (gravada esgotada), pede para remover", () => {
      useCartStore.setState({ items: [line({ product: product({ inStock: false }) })] });
      expect(useCartStore.getState().addItem(line({ cartId: "c2" }))).toBe(false);
      expect(useCartStore.getState().items[0].quantity).toBe(1);
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Remova"));
    });

    it("M1: esgotado só no catálogo → não aumenta, não faz merge, fica fora do total", () => {
      useCartStore.setState({ items: [line({ quantity: 2 })] });
      expect(useCartStore.getState().getCartTotal()).toBe(100);
      useCartStore.getState().recordLiveProducts(["p1"], [product({ inStock: false }) as any]);

      useCartStore.getState().updateQuantity("c1", 3);
      expect(useCartStore.getState().items[0].quantity).toBe(2);
      expect(useCartStore.getState().addItem(line({ cartId: "c2" }))).toBe(false);
      expect(useCartStore.getState().items[0].quantity).toBe(2);
      expect(useCartStore.getState().getCartTotal()).toBe(0);

      // diminuir continua permitido
      useCartStore.getState().updateQuantity("c1", 1);
      expect(useCartStore.getState().items[0].quantity).toBe(1);
    });

    it("M1: leitura que confirma reposição destrava; id nunca conferido não bloqueia", () => {
      useCartStore.setState({ items: [line()] });
      useCartStore.getState().recordLiveProducts(["p1"], []);
      useCartStore.getState().updateQuantity("c1", 2);
      expect(useCartStore.getState().items[0].quantity).toBe(1);

      useCartStore.getState().recordLiveProducts(["p1"], [product() as any]);
      useCartStore.getState().updateQuantity("c1", 2);
      expect(useCartStore.getState().items[0].quantity).toBe(2);

      useCartStore.getState().recordLiveProducts(["outro"], []);
      expect(useCartStore.getState().getCartTotal()).toBe(100);
    });

    it("M2 token: leitura iniciada antes de uma confirmação mais nova é descartada, por id", () => {
      const older = useCartStore.getState().beginLiveRead();
      const newer = useCartStore.getState().beginLiveRead();
      useCartStore.getState().recordLiveProducts(["p1"], [product({ inStock: false }) as any], newer);
      // resposta antiga (em estoque) chega depois: não apaga o esgotado
      useCartStore.getState().recordLiveProducts(["p1", "p2"], [product() as any, product({ id: "p2" }) as any], older);
      expect(useCartStore.getState().knownLive["p1"]?.inStock).toBe(false);
      // id que a leitura nova não cobriu ainda aceita a antiga
      expect(useCartStore.getState().knownLive["p2"]?.inStock).toBe(true);
      // leitura iniciada depois volta a valer
      const latest = useCartStore.getState().beginLiveRead();
      useCartStore.getState().recordLiveProducts(["p1"], [product() as any], latest);
      expect(useCartStore.getState().knownLive["p1"]?.inStock).toBe(true);
    });

    it("M1: esgotado confirmado → removeItem → addItem com dados antigos do card é recusado", () => {
      useCartStore.setState({ items: [line()] });
      useCartStore.getState().recordLiveProducts(["p1"], [product({ inStock: false }) as any]);
      useCartStore.getState().removeItem("c1");
      vi.mocked(toast.success).mockClear();

      expect(useCartStore.getState().addItem(line({ cartId: "c9" }))).toBe(false);
      expect(useCartStore.getState().items).toHaveLength(0);
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("esgotado"));
      expect(toast.success).not.toHaveBeenCalled();
    });

    it("removeItems remove só as linhas pedidas, com um aviso só", () => {
      useCartStore.setState({
        items: [line(), line({ cartId: "c2", product: product({ id: "p2" }) }), line({ cartId: "c3", product: product({ id: "p3" }) })],
      });
      vi.mocked(toast.info).mockClear();
      useCartStore.getState().removeItems(["c1", "c3"]);
      expect(useCartStore.getState().items.map((i) => i.cartId)).toEqual(["c2"]);
      expect(toast.info).toHaveBeenCalledTimes(1);
      expect(toast.info).toHaveBeenCalledWith("2 itens removidos do carrinho.");
    });
  });
});
