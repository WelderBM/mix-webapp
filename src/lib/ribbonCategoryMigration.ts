import type { Product } from "@/types";
import type { Category, CategorySubcategory } from "@/types/category";
import { uniqueSlug } from "@/lib/migrateCategories";
import {
  LEGACY_SUBCATEGORY_RENAMES,
  RIBBON_CATEGORY,
  RIBBON_SUBCATEGORIES,
  ribbonSubcategory,
  type RibbonSubcategory,
} from "@/lib/ribbonSubcategory";

// Migração das fitas de laço publicadas para "Fitas para laço" › acabamento
// (#453). Só monta o plano: quem grava é a tela do admin, depois da prévia.

export const LEGACY_RIBBON_CATEGORY = "Fitas";
export const LEGACY_RIBBON_SUBCATEGORY = "Fita para laço";

export interface RibbonMove {
  id: string;
  name: string;
  from: { category?: string; subcategory?: string };
  to: { category: string; subcategory: RibbonSubcategory };
  matched: boolean;
}

export function ribbonCategoryPlan(products: Product[]): RibbonMove[] {
  const out: RibbonMove[] = [];
  for (const p of products) {
    if (p.type !== "RIBBON" || !p.id) continue;
    const legacy =
      p.category === LEGACY_RIBBON_CATEGORY && p.subcategory === LEGACY_RIBBON_SUBCATEGORY;
    const renamed =
      p.category === RIBBON_CATEGORY && p.subcategory != null
        ? LEGACY_SUBCATEGORY_RENAMES[p.subcategory]
        : undefined;
    if (!legacy && !renamed) continue;
    const guess = renamed
      ? { subcategory: renamed, matched: true }
      : ribbonSubcategory(p.name ?? "");
    out.push({
      id: p.id,
      name: p.name ?? "",
      from: { category: p.category, subcategory: p.subcategory },
      to: { category: RIBBON_CATEGORY, subcategory: guess.subcategory },
      matched: guess.matched,
    });
  }
  return out.sort((a, b) => a.to.subcategory.localeCompare(b.to.subcategory) || a.name.localeCompare(b.name));
}

// Subcategorias do doc da categoria depois da migração: corrige a grafia
// antiga ("Nacorado" → "Nacarado", mantendo o id para não quebrar link) e
// cria as que faltam, na ordem da lista oficial.
export function ribbonCategorySubcategories(
  category: Pick<Category, "subcategories">,
  needed: RibbonSubcategory[]
): CategorySubcategory[] {
  const subs = (category.subcategories ?? []).map((s) => {
    const fixed = LEGACY_SUBCATEGORY_RENAMES[s.name];
    return fixed ? { ...s, name: fixed } : { ...s };
  });
  const have = new Set(subs.map((s) => s.name));
  const maxOrder = subs.reduce((m, s) => Math.max(m, s.order ?? 0), 0);
  let order = maxOrder;
  for (const name of RIBBON_SUBCATEGORIES) {
    if (!needed.includes(name) || have.has(name)) continue;
    const id = uniqueSlug(name, subs.map((s) => s.id));
    subs.push({ id, name, order: ++order });
    have.add(name);
  }
  return subs;
}
