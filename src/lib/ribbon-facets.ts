import type { Product } from "@/types/product";
import { normalizeText } from "@/lib/intake/search";
import { RIBBON_SUBCATEGORIES, ribbonSubcategory } from "@/lib/ribbonSubcategory";

// Filtros da loja de fitas (#454, decisão do dono de 28/11): quem compra
// escolhe pelo TAMANHO do rolo e pelo ACABAMENTO, não pela linha técnica do
// fabricante (Maxi, Master…). Rolo fechado: largura × comprimento. Por metro:
// só a largura (o comprimento do rolo não importa para quem compra o metro).

export type RibbonFacetMode = "roll" | "meter";
type P = Pick<Product, "name" | "width" | "subcategory" | "ribbonInventory">;

export interface RibbonFacet {
  key: string;
  label: string;
  count: number;
}

function widthOf(p: P): number | null {
  if (typeof p.width === "number" && p.width > 0) return p.width;
  const m = /(\d{1,3}) ?mm(?=\s*[x×]|\b)/i.exec(p.name ?? "");
  return m ? Number(m[1]) : null;
}

function lengthOf(p: P): number | null {
  const t = p.ribbonInventory?.totalRollMeters;
  if (typeof t === "number" && t > 0) return t;
  const m = /mm ?[x×] ?(\d{1,3}) ?m?\b/i.exec(p.name ?? "");
  return m ? Number(m[1]) : null;
}

export function ribbonSizeOf(p: P, mode: RibbonFacetMode): { key: string; label: string; w: number; l: number } | null {
  const w = widthOf(p);
  if (!w) return null;
  const l = mode === "roll" ? lengthOf(p) : null;
  return l
    ? { key: `${w}x${l}`, label: `${w}mm × ${l}m`, w, l }
    : { key: `${w}`, label: `${w}mm`, w, l: 0 };
}

const FINISHES: readonly string[] = RIBBON_SUBCATEGORIES;

// Acabamento: a subcategoria (#453). Fita ainda no registro antigo
// ("Fita para laço") é classificada pelo nome, para o filtro funcionar antes
// da migração. Fora da lista: sem acabamento (aparece só em "Todos").
export function ribbonFinishOf(p: P): string | null {
  if (p.subcategory && FINISHES.includes(p.subcategory)) return p.subcategory;
  if (p.subcategory === "Nacorado") return "Nacarado";
  if (p.subcategory === "Fita para laço") {
    // Só quando uma regra casou: o "Decorada" de reserva fica sem chip
    // (revisão do #469).
    const g = ribbonSubcategory(p.name ?? "");
    return g.matched ? g.subcategory : null;
  }
  return null;
}

export interface RibbonFilter {
  size: string; // "" = todos
  finish: string; // "" = todos
  query: string;
}

function matches(p: P, f: RibbonFilter, mode: RibbonFacetMode, skip?: "size" | "finish"): boolean {
  const q = normalizeText(f.query);
  if (q && !normalizeText(p.name ?? "").includes(q)) return false;
  if (skip !== "size" && f.size && ribbonSizeOf(p, mode)?.key !== f.size) return false;
  if (skip !== "finish" && f.finish && ribbonFinishOf(p) !== f.finish) return false;
  return true;
}

export function filterRibbonsBy<T extends P>(products: T[], f: RibbonFilter, mode: RibbonFacetMode): T[] {
  return products.filter((p) => matches(p, f, mode));
}

// Chips com contagem cruzada: o número de cada tamanho já respeita o
// acabamento escolhido (e vice-versa), para não oferecer chip que dá zero.
export function ribbonFacets(
  products: P[],
  f: RibbonFilter,
  mode: RibbonFacetMode
): { sizes: RibbonFacet[]; finishes: RibbonFacet[] } {
  const sizes = new Map<string, RibbonFacet & { w: number; l: number }>();
  const finishes = new Map<string, RibbonFacet>();
  for (const p of products) {
    if (matches(p, f, mode, "size")) {
      const s = ribbonSizeOf(p, mode);
      if (s) {
        const cur = sizes.get(s.key) ?? { key: s.key, label: s.label, count: 0, w: s.w, l: s.l };
        cur.count++;
        sizes.set(s.key, cur);
      }
    }
    if (matches(p, f, mode, "finish")) {
      const fin = ribbonFinishOf(p);
      if (fin) {
        const cur = finishes.get(fin) ?? { key: fin, label: fin, count: 0 };
        cur.count++;
        finishes.set(fin, cur);
      }
    }
  }
  // O chip escolhido nunca some da linha, mesmo com contagem 0 (busca que não
  // casa com nada): senão a linha ficaria sem nenhum chip marcado com o filtro
  // ainda ativo (revisão do #469).
  if (f.finish && !finishes.has(f.finish)) finishes.set(f.finish, { key: f.finish, label: f.finish, count: 0 });
  if (f.size && !sizes.has(f.size)) {
    const [w, l] = f.size.split("x").map(Number);
    sizes.set(f.size, { key: f.size, label: l ? `${w}mm × ${l}m` : `${w}mm`, count: 0, w: w || 0, l: l || 0 });
  }
  return {
    sizes: [...sizes.values()]
      .sort((a, b) => a.w - b.w || a.l - b.l)
      .map(({ key, label, count }) => ({ key, label, count })),
    finishes: [...finishes.values()].sort((a, b) => FINISHES.indexOf(a.key) - FINISHES.indexOf(b.key)),
  };
}
