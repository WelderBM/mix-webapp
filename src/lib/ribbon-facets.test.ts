import { describe, expect, it } from "vitest";
import { filterRibbonsBy, ribbonFacets, ribbonFinishOf, ribbonSizeOf } from "./ribbon-facets";

const f = (name: string, width: number, meters: number, subcategory?: string) =>
  ({ name, width, subcategory, ribbonInventory: { status: "FECHADO", totalRollMeters: meters, remainingMeters: meters } }) as never;

const list = [
  f("Fita Maxi 32mm Select Vermelho", 32, 50, "Lisa"),
  f("Fita Maxi 32mm Nova Eva Lilas", 32, 100, "Decorada"),
  f("Fita Maxi 16mm FM 100L Rosa", 16, 50, "Lisa"),
  f("Fita Maxi 32mm Paperlook Rose", 32, 100, "Fita para laço"), // registro antigo
  f("Fita Plástica 32mm Cromus Glitter Ouro", 32, 25, "Glitter"),
];
const none = { size: "", finish: "", query: "" };

describe("filtros de /fitas (#454)", () => {
  it("tamanho do rolo: largura × comprimento; por metro só a largura", () => {
    expect(ribbonSizeOf(list[0], "roll")?.label).toBe("32mm × 50m");
    expect(ribbonSizeOf(list[0], "meter")?.label).toBe("32mm");
  });

  it("acabamento pela subcategoria, e pelo nome no registro antigo", () => {
    expect(ribbonFinishOf(list[1])).toBe("Decorada");
    expect(ribbonFinishOf(list[3])).toBe("Paper Look");
    expect(ribbonFinishOf(f("Fita X", 32, 25, "Nacorado"))).toBe("Nacarado");
    expect(ribbonFinishOf(f("Fita Cetim", 10, 10, "Cetim e tecido"))).toBeNull();
  });

  it("chips ordenados por largura e comprimento, sem nome de linha", () => {
    const { sizes, finishes } = ribbonFacets(list, none, "roll");
    expect(sizes.map((s) => `${s.label}:${s.count}`)).toEqual(["16mm × 50m:1", "32mm × 25m:1", "32mm × 50m:1", "32mm × 100m:2"]);
    expect(finishes.map((s) => s.label)).toEqual(["Lisa", "Decorada", "Paper Look", "Glitter"]);
    expect([...sizes, ...finishes].some((c) => /maxi|master|pl[aá]stica|line|xingo|cromus/i.test(c.label))).toBe(false);
  });

  it("os dois filtros se combinam e a contagem é cruzada", () => {
    const sel = { size: "32x100", finish: "Decorada", query: "" };
    expect(filterRibbonsBy(list, sel, "roll").map((p: any) => p.name)).toEqual(["Fita Maxi 32mm Nova Eva Lilas"]);
    const { sizes, finishes } = ribbonFacets(list, { ...none, finish: "Lisa" }, "roll");
    expect(sizes.map((s) => s.key)).toEqual(["16x50", "32x50"]);
    expect(finishes.find((x) => x.key === "Decorada")?.count).toBe(1);
  });

  it("busca sem acento continua", () => {
    expect(filterRibbonsBy(list, { ...none, query: "LILÁS" }, "roll")).toHaveLength(1);
  });

  it("registro antigo sem regra conhecida fica sem acabamento (revisão do #469)", () => {
    expect(ribbonFinishOf(f("Fita Cetim 10mm", 10, 10, "Fita para laço"))).toBeNull();
  });

  it("o chip escolhido continua na linha mesmo com zero", () => {
    const { finishes } = ribbonFacets(list, { size: "", finish: "Decorada", query: "zzz" }, "roll");
    expect(finishes.find((x) => x.key === "Decorada")?.count).toBe(0);
  });
});
