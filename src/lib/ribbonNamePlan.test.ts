import { describe, expect, it } from "vitest";
import type { Product } from "@/types";
import { ribbonNamePlan } from "./ribbonNamePlan";

const fita = (id: string, name: string, meters: number, sourceCode: string, extra: Partial<Product> = {}) =>
  ({ id, name, type: "RIBBON", sourceCode, ribbonInventory: { status: "FECHADO", totalRollMeters: meters, remainingMeters: meters }, ...extra }) as Product;

describe("ribbonNamePlan (#455 / #449)", () => {
  it("monta nome novo e marca pela fila do Noturno", () => {
    const [m] = ribbonNamePlan([fita("a", "Fita Maxi 32mm Nova Eva Lilas", 100, "1")], { "1": "Albano" });
    expect(m).toEqual({
      id: "a",
      from: { name: "Fita Maxi 32mm Nova Eva Lilas", brand: undefined },
      to: { name: "Fita Nova Eva Lilás 32mm × 100m", brand: "Albano" },
      manual: false,
    });
  });

  it("nome repetido: desempata pela marca e, na mesma marca, pelo código", () => {
    const plan = ribbonNamePlan(
      [
        fita("a", "Fita Maxi 32mm Verde Escuro", 100, "1", { subcategory: "Lisa" }),
        fita("b", "Fita Master 32mm Xingo Verde Escuro", 100, "2", { subcategory: "Lisa" }),
        fita("c", "Fita Maxi 32mm Modern Love Rose/ouro (cód. 12996)", 100, "12996"),
        fita("d", "Fita Maxi 32mm Modern Love Rose/ouro (cód. 13801)", 100, "13801"),
      ],
      { "1": "Albano", "2": "Xingo", "12996": "Albano", "13801": "Albano" }
    );
    const by = Object.fromEntries(plan.map((m) => [m.id, m]));
    expect(by.a.to.name).toBe("Fita Lisa Verde Escuro 32mm × 100m (Albano)");
    expect(by.b.to.name).toBe("Fita Lisa Verde Escuro 32mm × 100m (Xingo)");
    expect(by.c.to.name).toBe("Fita Modern Love Rose/Ouro 32mm × 100m (cód. 12996)");
    expect(by.c.tieBreak).toBe("código");
  });

  it("nome editado à mão vem marcado como manual", () => {
    const [m] = ribbonNamePlan([fita("a", "Fita vermelha da vitrine 32mm", 100, "1")]);
    expect(m.manual).toBe(true);
  });

  it("o que já está no padrão não entra", () => {
    expect(
      ribbonNamePlan([fita("a", "Fita Nova Eva Lilás 32mm × 100m", 100, "1", { brand: "Albano", subcategory: "Decorada" })], {
        "1": "Albano",
      })
    ).toEqual([]);
  });

  it("rodar de novo sobre o resultado não muda nada (revisão do #468)", () => {
    const brands = { "1": "Albano", "2": "Xingo", "12996": "Albano", "13801": "Albano" };
    const first = [
      fita("a", "Fita Maxi 32mm Verde Escuro", 100, "1", { subcategory: "Lisa" }),
      fita("b", "Fita Master 32mm Xingo Verde Escuro", 100, "2", { subcategory: "Lisa" }),
      fita("c", "Fita Maxi 32mm Modern Love Rose/ouro (cód. 12996)", 100, "12996", { subcategory: "Decorada" }),
      fita("d", "Fita Maxi 32mm Modern Love Rose/ouro (cód. 13801)", 100, "13801", { subcategory: "Decorada" }),
      fita("e", "Fita Maxi 32mm Nova Eva Lilas", 100, "1", { subcategory: "Decorada" }),
    ];
    const plan = ribbonNamePlan(first, brands);
    const after = first.map((p) => {
      const m = plan.find((x) => x.id === p.id);
      return m ? ({ ...p, name: m.to.name, brand: m.to.brand } as Product) : p;
    });
    expect(ribbonNamePlan(after, brands)).toEqual([]);
  });
});

