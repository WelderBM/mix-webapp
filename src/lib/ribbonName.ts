// Nome das fitas a partir de atributos (#455 fatia 1, absorve o #449).
// Modelo confirmado pelo dono (28/11): "Fita {Modelo} {Cor} {Largura} × {Comprimento}",
// ex.: "Fita Nova Eva Lilás 32mm × 100m". Sem o nome técnico da linha
// (Maxi, Master, Plástica) nem a marca (Xingo, Cromus: vão para `brand`).

const LINE_OR_BRAND = /\b(maxi|master|pl[aá]stica|xingo|cromus)\b/gi;

// Grafia correta das palavras que o Noturno grava sem acento.
const ACCENTS: Record<string, string> = {
  lilas: "Lilás",
  po: "Pó",
  petala: "Pétala",
  limao: "Limão",
  cha: "Chá",
  petroleo: "Petróleo",
  bale: "Balé",
  voce: "Você",
  cecilia: "Cecília",
  agua: "Água",
  pessego: "Pêssego",
  cafe: "Café",
  purpura: "Púrpura",
  alguem: "Alguém",
};

// Ligações que ficam minúsculas no meio do nome ("Jardim de Carinho").
const LOWER = new Set(["de", "da", "do", "das", "dos", "e"]);

// Palavras que ficam como no fabricante (siglas e códigos de modelo).
const KEEP = /^(fm|03d|100l|[0-9]+[a-z]*)$/i;

const SPECIAL: [RegExp, string][] = [[/\bpaper ?look\b/gi, "Paper Look"]];

function prettyWord(w: string, first: boolean): string {
  if (!w) return w;
  if (KEEP.test(w)) return w.toUpperCase();
  const key = w.toLowerCase();
  if (ACCENTS[key]) return ACCENTS[key];
  if (!first && LOWER.has(key)) return key;
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function pretty(s: string): string {
  let out = s;
  for (const [re, v] of SPECIAL) out = out.replace(re, v);
  let first = true;
  return out
    .trim()
    .split(/(\s+|\/)/)
    .map((part) => {
      if (/^\s*$|^\/$/.test(part)) return part;
      const w = part === "Paper" || part === "Look" ? part : prettyWord(part, first);
      first = false;
      return w;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

export interface RibbonNameParts {
  // Modelo e cor juntos, já legíveis: "Nova Eva Lilás", "Select Vermelho".
  label: string;
  widthMm: number | null;
  perMeter: boolean;
}

// Tira do nome atual (ou da DESCRICAO) o que vira atributo: "Fita", linha,
// marca, largura, comprimento, "p/ metro" e "(cód. N)".
const KNOWN_BRANDS = /^(albano|xingo|cromus|rizzo|diversos)$/i;
function isBrandWord(word: string, brand?: string): boolean {
  const w = word.trim();
  return KNOWN_BRANDS.test(w) || (!!brand && w.toLowerCase() === brand.trim().toLowerCase());
}

export function ribbonNameParts(name: string, brand?: string): RibbonNameParts {
  let s = ` ${name} `;
  const perMeter = /\bp\.? ?\/? ?metro\b/i.test(s);
  s = s.replace(/\bp\.? ?\/? ?metro\b/gi, " ");
  s = s.replace(/\(c[oó]d\.?\s*\d+\)/gi, " ");
  // Desempate por marca de uma rodada anterior ("… 32mm × 100m (Xingo)"):
  // sai do nome para a padronização ser idempotente (revisão do #468). Só
  // parêntese que é marca: "(claro)" editado à mão fica (revisão do #468).
  s = s.replace(/\(\s*([^()]*)\)\s*$/, (all, inner: string) =>
    isBrandWord(inner, brand) ? " " : all
  );
  const wm = /(\d{1,3}) ?mm(?=\s*[x×]|\b)/i.exec(s);
  const widthMm = wm ? Number(wm[1]) : null;
  s = s
    .replace(/(\d{1,3}) ?mm ?(x|×) ?(\d{1,3}) ?m?\b/gi, " ")
    .replace(/(\d{1,3}) ?mm\b/gi, " ")
    .replace(/\b\d{1,3} ?m\b/gi, " ")
    .replace(/\bc\/ ?\d+ ?un\b/gi, " ")
    .replace(/^\s*fita\b/i, " ")
    .replace(LINE_OR_BRAND, " ");
  return { label: pretty(s), widthMm, perMeter };
}

export function composeRibbonName(
  parts: Pick<RibbonNameParts, "label" | "widthMm" | "perMeter">,
  meters: number | null | undefined
): string {
  const size =
    parts.widthMm && meters
      ? ` ${parts.widthMm}mm × ${meters}m`
      : parts.widthMm
      ? ` ${parts.widthMm}mm`
      : "";
  const base = `Fita${parts.label ? ` ${parts.label}` : ""}${size}`;
  return parts.perMeter ? `${base} p/ metro` : base;
}

// Nome no padrão antigo, gerado pelo sistema: "Fita Maxi|Master|Plástica …".
// Fora disso, a atendente provavelmente editou à mão: a prévia avisa e não
// marca para trocar.
export function looksAutoNamed(name: string): boolean {
  return /^Fita (Maxi|Master|Pl[aá]stica)\b/i.test(name.trim());
}

// Modelos de fita lisa que já dizem o que é (não ganham "Lisa" na frente).
const LISA_MODELS = /^(Select|FM)\b/;

// Nome final de uma fita a partir do nome atual (ou da DESCRICAO) e do
// comprimento do rolo. Fita lisa só de cor ganha "Lisa": "Fita Lisa Azul
// Royal 32mm × 100m", e não "Fita Azul Royal".
export function ribbonDisplayName(
  name: string,
  meters: number | null | undefined,
  subcategory?: string,
  brand?: string
): string {
  const parts = ribbonNameParts(name, brand);
  const isLisa = subcategory === "Lisa";
  const label =
    isLisa && parts.label && !LISA_MODELS.test(parts.label) && !/^Lisa\b/.test(parts.label)
      ? `Lisa ${parts.label}`
      : parts.label;
  return composeRibbonName({ ...parts, label }, meters);
}
