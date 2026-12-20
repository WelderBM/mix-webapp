// Tabela de preço do rolo fechado por MEDIDA e acabamento (dono, 01/12/2026,
// levantamento das etiquetas da loja). Linha (Maxi, Master, Plástica) não é
// critério: a mesma medida é o mesmo produto e o mesmo preço; o que muda o
// preço é a estampa (lisa, decorada, glitter…). Acabamento = subcategoria da
// loja (#453). O que não está na tabela fica sem preço sugerido: o sistema
// não chuta. Módulo leve: usado no lançamento e na edição do admin.

export interface RibbonPriceTier {
  key: string;
  label: string;
  // Subcategorias que caem nesta faixa; "resto" = qualquer acabamento que
  // não caiu nas outras faixas da mesma medida.
  finishes: string[] | "resto";
  rollPrice: number;
  cashRollPrice?: number; // à vista; o site ainda não tem esse campo
}

export const RIBBON_PRICE_TABLE: Record<string, RibbonPriceTier[]> = {
  "16x50": [
    { key: "lisa", label: "Lisa", finishes: ["Lisa"], rollPrice: 10 },
    // Dono, 01/12: fora a lisa, toda estampa da medida tem o mesmo preço.
    { key: "decorada", label: "Estampada / Decorada", finishes: "resto", rollPrice: 15 },
  ],
  "18x25": [
    { key: "listrada", label: "Listrada / Nacarada", finishes: ["Listrada", "Nacarado"], rollPrice: 12 },
    { key: "glitter", label: "Glitter", finishes: ["Glitter"], rollPrice: 15 },
  ],
  "32x25": [
    { key: "lisa", label: "Lisa", finishes: ["Lisa"], rollPrice: 18 },
    { key: "glitter", label: "Glitter", finishes: ["Glitter"], rollPrice: 20 },
  ],
  "32x50": [
    { key: "lisa", label: "Lisa", finishes: ["Lisa"], rollPrice: 22 },
    { key: "decorada", label: "Decorada", finishes: "resto", rollPrice: 25 },
  ],
  // Um preço para todas as estampas da medida (dono, 01/12).
  "32x100": [{ key: "padrao", label: "Padrão", finishes: "resto", rollPrice: 44, cashRollPrice: 42 }],
  "32x150": [{ key: "padrao", label: "Padrão", finishes: "resto", rollPrice: 55 }],
};

export const ribbonSizeKey = (widthMm: number | null | undefined, meters: number | null | undefined) =>
  widthMm && meters ? `${widthMm}x${meters}` : null;

function normalizeFinish(finish: string): string {
  const normalized = finish.trim().toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
  // Nome antigo em LEGACY_SUBCATEGORY_RENAMES (ribbonSubcategory.ts).
  return normalized === "nacorado" ? "nacarado" : normalized;
}

export function ribbonPriceTier(
  widthMm: number | null | undefined,
  meters: number | null | undefined,
  finish: string | null | undefined,
): RibbonPriceTier | null {
  const size = ribbonSizeKey(widthMm, meters);
  const tiers = size ? RIBBON_PRICE_TABLE[size] : undefined;
  if (!tiers) return null;
  const normalized = normalizeFinish(finish ?? "");
  return (
    tiers.find((t) => t.finishes !== "resto" && t.finishes.some((name) => normalizeFinish(name) === normalized)) ??
    tiers.find((t) => t.finishes === "resto") ??
    null
  );
}

export const ribbonSizeInTable = (widthMm: number | null | undefined, meters: number | null | undefined) => {
  const size = ribbonSizeKey(widthMm, meters);
  return !!size && !!RIBBON_PRICE_TABLE[size];
};
