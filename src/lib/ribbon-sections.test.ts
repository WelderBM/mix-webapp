import { describe, it, expect } from "vitest";
import { filterRibbons, ribbonSectionOf, ribbonSections } from "./ribbon-sections";

const p = (name: string, extra: { width?: number; subcategory?: string; total?: number } = {}) => ({
  name,
  width: extra.width,
  subcategory: extra.subcategory,
  ribbonInventory: extra.total
    ? { status: "FECHADO" as const, remainingMeters: extra.total, totalRollMeters: extra.total }
    : undefined,
});

describe("seções das fitas no admin: faixa de preço, não linha (dono, 01/12)", () => {
  it("medida × acabamento pela tabela; Maxi e Master da mesma medida juntas", () => {
    expect(ribbonSectionOf(p("Fita Master 16mmx50m Lisa Prata")).label).toBe("16mm × 50m · Lisa");
    expect(ribbonSectionOf(p("Fita Maxi Select 16mmx50m Lil")).label).toBe("16mm × 50m · Lisa");
    expect(ribbonSectionOf(p("Fita Maxi Pois 16mmx50m Rosa")).label).toBe("16mm × 50m · Estampada / Decorada");
    // Nome novo (#455), sem linha: subcategoria e metragem do cadastro.
    expect(ribbonSectionOf(p("Fita Glitter Ouro 18mm × 25m", { subcategory: "Glitter", width: 18, total: 25 })).label).toBe(
      "18mm × 25m · Glitter",
    );
    expect(ribbonSectionOf(p("Fita Paper Look Ameixa 32mm × 100m", { subcategory: "Paper Look" })).label).toBe(
      "32mm × 100m · Padrão",
    );
    // Medida da tabela, acabamento fora dela; medida fora da tabela; sem medida.
    expect(ribbonSectionOf(p("Fita Lisa Vermelho 18mm × 25m", { subcategory: "Lisa" })).label).toBe(
      "18mm × 25m · outros acabamentos",
    );
    expect(ribbonSectionOf(p("Fita Lisa Rosa 22mm × 50m", { subcategory: "Lisa" })).label).toBe("22mm × 50m");
    expect(ribbonSectionOf(p("Fita de cetim vermelha")).label).toBe("Outras fitas");
  });

  it("ordem da tabela: largura, metragem, preço; Outras no fim", () => {
    const s = ribbonSections([
      p("Fita de cetim"),
      p("Fita Rosa 32mm × 100m", { subcategory: "Lisa" }),
      p("Fita Decorada A 16mm × 50m", { subcategory: "Decorada" }),
      p("Fita Lisa A 16mm × 50m", { subcategory: "Lisa" }),
      p("Fita Lisa B 16mm × 50m", { subcategory: "Lisa" }),
    ]);
    expect(s.map((x) => `${x.label}:${x.count}`)).toEqual([
      "16mm × 50m · Lisa:2",
      "16mm × 50m · Estampada / Decorada:1",
      "32mm × 100m · Padrão:1",
      "Outras fitas:1",
    ]);
  });

  it("filtra por seção e busca sem acento", () => {
    const list = [
      p("Fita Lisa Rosa 16mm × 50m", { subcategory: "Lisa" }),
      p("Fita Rosa Pink 32mm × 100m", { subcategory: "Lisa" }),
      p("Fita Lisa Prata 16mm × 50m", { subcategory: "Lisa" }),
    ];
    const lisa16 = ribbonSectionOf(list[0]).key;
    expect(filterRibbons(list, lisa16, "")).toHaveLength(2);
    expect(filterRibbons(list, "", "rosa")).toHaveLength(2);
    expect(filterRibbons(list, lisa16, "ROSA")).toEqual([list[0]]);
    expect(filterRibbons([p("Fita Plástica 32mm Xadrez")], "", "plastica")).toHaveLength(1);
  });
});
