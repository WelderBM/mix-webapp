import { describe, expect, it } from "vitest";
import type { Product } from "@/types";
import { ribbonCategoryPlan, ribbonCategorySubcategories } from "./ribbonCategoryMigration";

const p = (o: Partial<Product>) => ({ type: "RIBBON", ...o }) as Product;

describe("ribbonCategoryPlan (#453)", () => {
  it("move as fitas de laço antigas para Fitas para laço com o acabamento", () => {
    const plan = ribbonCategoryPlan([
      p({ id: "a", name: "Fita Maxi 32mm Select Lilas", category: "Fitas", subcategory: "Fita para laço" }),
      p({ id: "b", name: "Fita Maxi 32mm Paperlook Azul", category: "Fitas", subcategory: "Fita para laço" }),
    ]);
    expect(plan.map((m) => [m.id, m.to])).toEqual([
      ["a", { category: "Fitas para laço", subcategory: "Lisa" }],
      ["b", { category: "Fitas para laço", subcategory: "Paper Look" }],
    ]);
  });

  it("corrige Nacorado para Nacarado nas que já estão na categoria nova", () => {
    const plan = ribbonCategoryPlan([
      p({ id: "n", name: "Fita Plástica Cromus Nacarada Branca", category: "Fitas para laço", subcategory: "Nacorado" }),
    ]);
    expect(plan).toHaveLength(1);
    expect(plan[0].to.subcategory).toBe("Nacarado");
  });

  it("não mexe no que já está no padrão, em cetim nem em quem não é fita", () => {
    expect(
      ribbonCategoryPlan([
        p({ id: "1", name: "Fita X Glitter", category: "Fitas para laço", subcategory: "Glitter" }),
        p({ id: "2", name: "Fita Cetim", category: "Fitas", subcategory: "Cetim e tecido" }),
        { id: "3", name: "Fita Maxi", type: "SIMPLE", category: "Fitas", subcategory: "Fita para laço" } as unknown as Product,
      ])
    ).toEqual([]);
  });

  it("nome sem regra cai em Decorada e marca para aviso", () => {
    const [m] = ribbonCategoryPlan([
      p({ id: "x", name: "Fita Gorgurão Azul", category: "Fitas", subcategory: "Fita para laço" }),
    ]);
    expect(m.to.subcategory).toBe("Decorada");
    expect(m.matched).toBe(false);
  });
});

describe("ribbonCategorySubcategories (#453)", () => {
  it("renomeia Nacorado mantendo o id e cria as que faltam", () => {
    const subs = ribbonCategorySubcategories(
      {
        subcategories: [
          { id: "textura", name: "Textura", order: 1 },
          { id: "nacorado", name: "Nacorado", order: 1 },
          { id: "glitter", name: "Glitter", order: 2 },
        ],
      },
      ["Lisa", "Decorada", "Nacarado", "Glitter"]
    );
    expect(subs.find((s) => s.id === "nacorado")?.name).toBe("Nacarado");
    expect(subs.map((s) => s.name)).toEqual(["Textura", "Nacarado", "Glitter", "Lisa", "Decorada"]);
    expect(subs.find((s) => s.name === "Lisa")).toEqual({ id: "lisa", name: "Lisa", order: 3 });
  });
});
