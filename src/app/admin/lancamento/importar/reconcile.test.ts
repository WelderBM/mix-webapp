import { describe, expect, it } from "vitest";
import { analyzeNoturnoRows, type NoturnoRow } from "@/lib/intake/noturno";
import { mergeIntake } from "@/lib/intake/merge";
import { applyWrites } from "@/lib/intake/summary";
import { surveyCatalog } from "@/lib/intake/balloonCatalog";
import { buildTaxonomyWrites, planTaxonomy } from "@/lib/intake/subcategories";
import { uniqueSlug } from "@/lib/migrateCategories";
import type { BalloonConfig } from "@/types/balloon";
import type { IntakeItem } from "@/types/intake";
import { pendingTaxonomyItems, reconciledImportItems } from "./reconcile";

const BALLOON_CONFIG: BalloonConfig = {
  allColors: ["Verde Folha", "Azul Turquesa Candy"],
  types: [
    {
      id: "simples",
      name: "Liso",
      brand: "SAO ROQUE",
      sizes: [{ size: "9", unitsPerPackage: 50, price: 1 }],
      colors: ["Verde Folha"],
    },
    {
      id: "foil_numeros",
      name: "Números & Letras",
      sizes: [{ size: "40cm", unitsPerPackage: 1, price: 5 }],
      colors: ["Azul Turquesa Candy"],
    },
  ],
};

function row(overrides: Partial<NoturnoRow> & Pick<NoturnoRow, "code" | "description">): NoturnoRow {
  return {
    ref: null,
    brand: "SAO ROQUE",
    stock: 5,
    unitCost: 2,
    ...overrides,
  };
}

describe("reconciledImportItems e pendingTaxonomyItems (#777)", () => {
  const fullLatex = "BALAO LISO 9 ART LATEX BASIC C/50 VERDE FOLHA";
  const cutLatex = fullLatex.slice(0, 44); // "...VERDE FOLH"
  const fullFoil = "BALAO METALIZADO 16 40CM AZUL TURQUESA CANDY 0";
  const cutFoil = fullFoil.slice(0, 44); // "...CANDY"
  const fullPaper = "PAPEL DECORATIVO ESTAMPADO VARIAS CORES 50CM SEDA";
  const cutPaper = fullPaper.slice(0, 44); // "...50CM"

  it("PDF sobre Excel com nomes cortados alimenta surveyCatalog e planTaxonomy com nomes reconciliados", () => {
    const excelItems = analyzeNoturnoRows([
      row({ code: "1001", description: fullLatex, stock: 5 }),
      row({ code: "1002", description: fullFoil, stock: 3 }),
      row({ code: "1003", description: fullPaper, brand: "TESTE", stock: 4 }),
    ]);
    const existing = applyWrites(new Map(), mergeIntake(new Map(), excelItems, true).writes);
    // Simula item foil devolvido manualmente para pendente (catalogChecked: true):
    // com nome cortado viraria "Balões personalizados" indevidamente.
    existing.set("1002", { ...existing.get("1002")!, status: "pendente", catalogChecked: true });

    const pdfItems = analyzeNoturnoRows([
      row({ code: "1001", description: cutLatex, stock: 12 }),
      row({ code: "1002", description: cutFoil, stock: 7 }),
      row({ code: "1003", description: cutPaper, brand: "TESTE", stock: 9 }),
    ]);
    const merge = mergeIntake(existing, pdfItems, true);
    const queue = applyWrites(existing, merge.writes);
    const reconciled = reconciledImportItems(pdfItems, queue);

    expect(reconciled.map((i) => i.name)).toEqual([fullLatex, fullFoil, fullPaper]);
    expect(reconciled.map((i) => i.stock)).toEqual([12, 7, 9]);

    const survey = surveyCatalog(reconciled, BALLOON_CONFIG);
    expect(survey.matched).toBe(2);
    expect(survey.notCatalog).toBe(0);
    expect(survey.newColors).toEqual([]);
    expect(survey.stock).toEqual({
      simples: { "9": { "Verde Folha": 12 } },
      foil_numeros: { "40cm": { "Azul Turquesa Candy": 7 } },
    });
    expect(survey.chars).toEqual({
      "40cm": { "Azul Turquesa Candy": { "0": 7 } },
    });

    const taxonomy = planTaxonomy(pendingTaxonomyItems(reconciled), []);
    expect(taxonomy.classified).toEqual([{ category: "Papéis", subcategory: "Seda", count: 1 }]);
    expect(taxonomy.unclassified).toEqual([]);
    expect(taxonomy.missingCategories).toEqual(["Papéis"]);
    expect(taxonomy.missingSubcategories).toEqual([{ category: "Papéis", subcategory: "Seda" }]);

    const writes = buildTaxonomyWrites(taxonomy, [], uniqueSlug);
    expect(writes).toHaveLength(1);
    expect(writes[0].data.name).toBe("Papéis");
    expect(writes[0].data.subcategories?.map((s) => s.name)).toEqual(["Seda"]);
  });

  it("mantém comportamento idêntico no fluxo Excel (novos e renomeados) e deduplica códigos", () => {
    const first = analyzeNoturnoRows([
      row({ code: "2001", description: "PAPEL COMUM BRANCO", brand: "TESTE", stock: 2 }),
    ]);
    const existing = applyWrites(new Map(), mergeIntake(new Map(), first, true).writes);

    const excelNext = analyzeNoturnoRows([
      row({ code: "2001", description: fullPaper, brand: "TESTE", stock: 6 }),
      row({ code: "2001", description: "DUPLICATA IGNORADA", brand: "TESTE", stock: 99 }),
      row({ code: "2002", description: fullLatex, stock: 8 }),
    ]);
    const merge = mergeIntake(existing, excelNext, true);
    const queue = applyWrites(existing, merge.writes);
    const reconciled = reconciledImportItems(excelNext, queue);

    expect(reconciled).toHaveLength(2);
    expect(reconciled[0].name).toBe(fullPaper);
    expect(reconciled[0].stock).toBe(6);
    expect(reconciled[1].name).toBe(fullLatex);
    expect(reconciled[1].stock).toBe(8);

    const survey = surveyCatalog(reconciled, BALLOON_CONFIG);
    expect(survey.stock).toEqual({ simples: { "9": { "Verde Folha": 8 } } });

    const taxonomy = planTaxonomy(pendingTaxonomyItems(reconciled), []);
    expect(taxonomy.classified).toEqual([{ category: "Papéis", subcategory: "Seda", count: 1 }]);
  });

  it("pendingTaxonomyItems aplica guard explícito quando status legado está ausente", () => {
    const [src] = analyzeNoturnoRows([row({ code: "3001", description: fullPaper, brand: "TESTE" })]);
    const legacy = { ...src, id: "3001", inLatestImport: true } as unknown as IntakeItem;
    const published = { ...src, id: "3002", status: "publicado" as const, inLatestImport: true };
    expect(pendingTaxonomyItems([legacy, published]).map((i) => i.id)).toEqual(["3001"]);
  });
});
