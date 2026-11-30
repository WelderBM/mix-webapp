import type { Product } from "@/types";
import { ribbonDisplayName, looksAutoNamed } from "@/lib/ribbonName";
import { ribbonSubcategory } from "@/lib/ribbonSubcategory";

// Prévia de nome e marca das fitas já publicadas (#455 fatia 1 / #449).
// Só monta o plano; a tela do admin grava o que a pessoa aprovar.

export interface RibbonRename {
  id: string;
  from: { name: string; brand?: string };
  to: { name: string; brand?: string };
  // Nome fora do padrão antigo gerado pelo sistema: provavelmente editado à
  // mão. A prévia avisa e não marca para trocar.
  manual: boolean;
  // Nome final repetido: desempatado pela marca e, em último caso, pelo código.
  tieBreak?: "marca" | "código";
}

// `brands`: marca de cada fita pelo código do Noturno (sourceCode → marca),
// já passada por `brandForProduct`.
export function ribbonNamePlan(
  products: Product[],
  brands: Record<string, string | undefined> = {}
): RibbonRename[] {
  const rows = products
    .filter((p) => p.type === "RIBBON" && p.id && p.name)
    .map((p) => {
      const sub = p.subcategory && p.subcategory !== "Fita para laço" ? p.subcategory : ribbonSubcategory(p.name).subcategory;
      const brand = p.brand ?? (p.sourceCode ? brands[p.sourceCode] : undefined);
      return {
        p,
        brand,
        name: ribbonDisplayName(p.name, p.ribbonInventory?.totalRollMeters, sub, brand),
        tieBreak: undefined as RibbonRename["tieBreak"],
      };
    });

  // Desempate dos nomes repetidos: marca, depois código.
  const byName = new Map<string, typeof rows>();
  for (const r of rows) byName.set(r.name, [...(byName.get(r.name) ?? []), r]);
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const brandsInGroup = new Set(group.map((r) => r.brand ?? ""));
    for (const r of group) {
      const sameBrand = group.filter((o) => (o.brand ?? "") === (r.brand ?? "")).length > 1;
      if (brandsInGroup.size > 1 && r.brand && !sameBrand) {
        r.name = `${r.name} (${r.brand})`;
        r.tieBreak = "marca";
      } else if (r.p.sourceCode) {
        r.name = `${r.name} (cód. ${r.p.sourceCode})`;
        r.tieBreak = "código";
      }
    }
  }

  return rows
    .filter((r) => r.name !== r.p.name || (r.brand ?? undefined) !== (r.p.brand ?? undefined))
    .map((r) => ({
      id: r.p.id,
      from: { name: r.p.name, brand: r.p.brand },
      to: { name: r.name, brand: r.brand },
      manual: !looksAutoNamed(r.p.name),
      ...(r.tieBreak ? { tieBreak: r.tieBreak } : {}),
    }))
    .sort((a, b) => a.to.name.localeCompare(b.to.name));
}
