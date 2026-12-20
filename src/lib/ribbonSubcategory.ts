// Categoria única das fitas de laço (#453, decisão do dono de 28/11): tudo em
// "Fitas para laço", com a subcategoria pelo ACABAMENTO. Quando existe, vale
// a classificação do fabricante (Albano separa a Fita Maxi em Lisa, Laminada,
// Decorada e Paper Look, lojaalbano.com.br, 28/11).

export const RIBBON_CATEGORY = "Fitas para laço";

export const RIBBON_SUBCATEGORIES = [
  "Lisa",
  "Decorada",
  "Paper Look",
  "Laminada",
  "Listrada",
  "Glitter",
  "Textura",
  "Nacarado",
] as const;
export type RibbonSubcategory = (typeof RIBBON_SUBCATEGORIES)[number];

// Da mais específica para a mais geral: Metal Shine antes de Select,
// Paper Look e Listrada antes da regra de cor.
const RULES: { test: RegExp; sub: RibbonSubcategory }[] = [
  { test: /\bMETAL ?SHINE\b/, sub: "Laminada" },
  { test: /\bPAPER ?LOOK\b/, sub: "Paper Look" },
  { test: /\bLISTRAD[AO]S?\b/, sub: "Listrada" },
  { test: /\bGLITT?ER\b/, sub: "Glitter" },
  { test: /\bTEXTURA\b/, sub: "Textura" },
  { test: /\bNACARAD[AO]\b/, sub: "Nacarado" },
  {
    test: /\b(DECORAD[AO]|FLORAL|FM ?03D|LINE|NOVA EVA|TRAMA|LOVE|PRA VOCE|AMOR SEM FIM|VALENTINE|BUNNIES|BLOSSOM|FLORES COM AMOR|PRIMAVERA|CECILIA|FIORELLA|BELLA FLORA|POIS|PRA TE VER SORRIR|COM AMOR)\b/,
    sub: "Decorada",
  },
  // Linhas de cor única: Maxi de cor, FM 100L, Select, Master Xingo,
  // Plástica Cromus de cor.
  { test: /\b(SELECT|FM ?100L|MAXI|MASTER|PLASTICA|CROMUS|XINGO)\b/, sub: "Lisa" },
];

const normalize = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "");

export interface RibbonSubcategoryGuess {
  subcategory: RibbonSubcategory;
  // false = nenhuma regra casou; caiu em "Decorada" e a prévia avisa.
  matched: boolean;
}

export function ribbonSubcategory(name: string): RibbonSubcategoryGuess {
  const n = normalize(name).toUpperCase();
  const rule = RULES.find((r) => r.test.test(n));
  return rule ? { subcategory: rule.sub, matched: true } : { subcategory: "Decorada", matched: false };
}

// Nome antigo com erro de digitação, no doc da categoria e nos produtos.
export const LEGACY_SUBCATEGORY_RENAMES: Record<string, RibbonSubcategory> = {
  Nacorado: "Nacarado",
};

const taxonomyKey = (value: string) =>
  normalize(value).trim().replace(/\s+/g, " ").toLowerCase();

const categoryKey = taxonomyKey(RIBBON_CATEGORY);
const subcategoriesByKey = new Map<string, RibbonSubcategory>();
for (const sub of RIBBON_SUBCATEGORIES) {
  subcategoriesByKey.set(taxonomyKey(sub), sub);
}
for (const [legacy, sub] of Object.entries(LEGACY_SUBCATEGORY_RENAMES)) {
  subcategoriesByKey.set(taxonomyKey(legacy), sub);
}

// Categoria e subcategoria de uma fita que entra por cadastro avulso ou
// importação em lote: o que veio preenchido vale; o que faltou nasce no padrão
// (#453; revisão do #466: a importação em lote gravava sem subcategoria).
export function ribbonTaxonomy(
  name: string,
  category?: string | null,
  subcategory?: string | null
): { category: string; subcategory?: string } {
  const trimmed = category?.trim();
  const cat = trimmed && taxonomyKey(trimmed) !== categoryKey ? trimmed : RIBBON_CATEGORY;
  const sub = subcategory?.trim();
  if (sub) return { category: cat, subcategory: subcategoriesByKey.get(taxonomyKey(sub)) ?? sub };
  return cat === RIBBON_CATEGORY ? { category: cat, subcategory: ribbonSubcategory(name).subcategory } : { category: cat };
}
