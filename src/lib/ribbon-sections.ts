import type { Product } from "@/types/product";
import { normalizeText } from "@/lib/intake/search";
import { ribbonPriceTier, ribbonSizeInTable } from "@/lib/ribbonPriceTable";
import { ribbonSubcategory } from "@/lib/ribbonSubcategory";

// Seções das fitas no admin (#345, #366). Desde 01/12 (dono) a seção é a
// FAIXA DE PREÇO: medida × acabamento ("16mm × 50m · Lisa"), e não mais a
// linha Maxi/Master/Plástica, que não separa preço. Sem medida no cadastro
// vai para "Outras fitas".
export interface RibbonSection {
  key: string;
  label: string;
  count: number;
}

export const OTHER_SECTION = "outras";

type SectionInput = Pick<Product, "name" | "width"> &
  Partial<Pick<Product, "subcategory" | "ribbonInventory">>;

// Mesma leitura do `widthMm` de intake/ribbonLines.ts: em "32mmx100m" o mm
// vem colado no x. Não importo de lá para não levar a regra de lançamento
// para o bundle.
function sizeOf(p: SectionInput): { w: number | null; m: number | null } {
  const name = normalizeText(p.name);
  const w = p.width || Number(/(\d{1,3}) ?mm(?=\s*[x×]|\b)/.exec(name)?.[1]) || null;
  const m =
    p.ribbonInventory?.totalRollMeters ||
    Number(/\d ?mm ?[x×] ?(\d{1,3}) ?m?\b/.exec(name)?.[1]) ||
    null;
  return { w, m };
}

interface SectionInfo {
  key: string;
  label: string;
  w: number;
  m: number;
  price: number;
}

function sectionInfo(p: SectionInput): SectionInfo {
  const { w, m } = sizeOf(p);
  if (!w || !m) return { key: OTHER_SECTION, label: "Outras fitas", w: Infinity, m: Infinity, price: Infinity };
  const finish = p.subcategory || ribbonSubcategory(p.name).subcategory;
  const tier = ribbonPriceTier(w, m, finish);
  const size = `${w}mm × ${m}m`;
  const label = tier ? `${size} · ${tier.label}` : ribbonSizeInTable(w, m) ? `${size} · outros acabamentos` : size;
  return { key: normalizeText(label), label, w, m, price: tier?.rollPrice ?? Infinity };
}

export function ribbonSectionOf(p: SectionInput): { key: string; label: string } {
  const { key, label } = sectionInfo(p);
  return { key, label };
}

// Seções na ordem da tabela de preço: largura, metragem, preço; "Outras" no fim.
export function ribbonSections(products: SectionInput[]): RibbonSection[] {
  const map = new Map<string, SectionInfo & { count: number }>();
  for (const p of products) {
    const s = sectionInfo(p);
    const cur = map.get(s.key) ?? { ...s, count: 0 };
    cur.count++;
    map.set(s.key, cur);
  }
  return [...map.values()]
    .sort((a, b) => a.w - b.w || a.m - b.m || a.price - b.price || a.label.localeCompare(b.label, "pt-BR"))
    .map(({ key, label, count }) => ({ key, label, count }));
}

// Filtro da tela: seção escolhida ("" = todas) e busca pelo nome, sem acento.
export function filterRibbons<T extends SectionInput>(products: T[], section: string, query: string): T[] {
  const q = normalizeText(query);
  return products.filter(
    (p) => (!section || ribbonSectionOf(p).key === section) && (!q || normalizeText(p.name).includes(q)),
  );
}
