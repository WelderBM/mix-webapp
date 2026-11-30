import { describe, expect, it } from "vitest";
import type { Product } from "@/types";
import { productSpecs } from "./productSpecs";

describe("productSpecs (#455 fatia 2)", () => {
  it("fita: marca, largura, comprimento, acabamento, venda e código", () => {
    const specs = productSpecs({
      id: "a", name: "Fita Nova Eva Lilás 32mm × 100m", type: "RIBBON", brand: "Albano", width: 32,
      subcategory: "Decorada", sourceCode: "10903",
      ribbonInventory: { status: "FECHADO", totalRollMeters: 100, remainingMeters: 100 },
    } as unknown as Product);
    expect(specs).toEqual([
      { label: "Marca", value: "Albano" },
      { label: "Largura", value: "32 mm" },
      { label: "Comprimento do rolo", value: "100 m" },
      { label: "Acabamento", value: "Decorada" },
      { label: "Venda", value: "Rolo fechado" },
      { label: "Código", value: "10903" },
    ]);
  });

  it("produto comum mostra só o que tem", () => {
    expect(productSpecs({ id: "b", name: "Caixa", type: "SIMPLE", packQty: 10 } as unknown as Product)).toEqual([
      { label: "Embalagem", value: "10 unidades" },
    ]);
    expect(productSpecs({ id: "c", name: "X", type: "SIMPLE" } as unknown as Product)).toEqual([]);
  });

  it("balão mostra a dimensão cadastrada com a unidade (#455)", () => {
    expect(productSpecs({ balloonSizeLabel: "40 cm" } as Product)).toEqual([
      { label: "Tamanho", value: "40 cm" },
    ]);
  });

  it("fita sem estoque cadastrado não afirma forma de venda", () => {
    const specs = productSpecs({ id: "d", name: "Fita", type: "RIBBON", width: 32 } as unknown as Product);
    expect(specs.find((s) => s.label === "Venda")).toBeUndefined();
  });
});
