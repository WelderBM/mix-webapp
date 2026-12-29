import type { RibbonSubcategory } from "./ribbonSubcategory";

export type RibbonLineName = "Maxi" | "Master" | "Plástica";

// Mesmo conjunto oficial de acabamentos de `ribbonSubcategory.ts`, sem importar
// as regras de inferência por linha/modelo.
export type RibbonFinish = RibbonSubcategory;

export interface RibbonAttributes {
  /** Linha do fabricante explícita na descrição ("Maxi", "Master" ou "Plástica"). */
  line: RibbonLineName | null;
  /** Largura em milímetros (ex.: 32 em "32MMX100M" ou "32mm"). */
  widthMm: number | null;
  /** Comprimento do rolo em metros (ex.: 100 em "32MMX100M", "32MMX100" ou "32mm 100m"). */
  lengthM: number | null;
  /** Acabamento explícito no texto (nunca inferido da linha ou do modelo). */
  finish: RibbonFinish | null;
  /** Modelo ou coleção identificável (ex.: "Nova Eva", "Select", "FM 03D"). */
  model: string | null;
  /** Cor explícita com grafia legível (ex.: "Lilás", "Azul Royal", "Azul Petróleo/Ouro"). */
  color: string | null;
}

// Convenção de grafia alinhada a `ribbonName.ts` (que não exporta `pretty`/tabelas
// internas), acrescida dos acentos de cores comuns sem acento no Noturno.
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
  bebe: "Bebê",
  bordo: "Bordô",
  salmao: "Salmão",
  fucsia: "Fúcsia",
  perola: "Pérola",
  ceu: "Céu",
  fluor: "Flúor",
  canario: "Canário",
  salvia: "Sálvia",
  hortela: "Hortelã",
  citrico: "Cítrico",
  aco: "Aço",
  indigo: "Índigo",
};

// Ligações mantidas em minúscula no meio do nome ("Jardim de Carinho").
const LOWER = new Set(["de", "da", "do", "das", "dos", "e"]);

// Siglas e códigos de modelo preservados em caixa alta ("FM", "03D", "100L").
const KEEP_UPPER = /^(fm|03d|100l|[0-9]+[a-z]*)$/i;

const BASE_COLORS = new Set([
  "azul",
  "vermelho",
  "vermelha",
  "rosa",
  "pink",
  "lilas",
  "verde",
  "amarelo",
  "amarela",
  "branco",
  "branca",
  "preto",
  "preta",
  "ouro",
  "dourado",
  "dourada",
  "prata",
  "prateado",
  "prateada",
  "laranja",
  "roxo",
  "roxa",
  "marrom",
  "bege",
  "beige",
  "nude",
  "caqui",
  "ameixa",
  "merlot",
  "rose",
  "barbante",
  "lavanda",
  "cinza",
  "tiffany",
  "turquesa",
  "vinho",
  "bordo",
  "borgonha",
  "marsala",
  "coral",
  "salmao",
  "fucsia",
  "creme",
  "perola",
  "natural",
  "areia",
  "petroleo",
  "cherry",
  "cereja",
  "grafite",
  "chumbo",
  "kraft",
  "champagne",
  "bronze",
  "cobre",
  "violeta",
  "purpura",
  "terracota",
  "mostarda",
  "pessego",
  "cafe",
  "menta",
  "esmeralda",
  "rubi",
  "caramelo",
]);

// Compostos inteiros do catálogo. Não combinar bases e qualificadores livremente.
const COMPOUND_COLORS = new Set([
  "azul claro", "azul marinho", "azul petroleo", "azul royal",
  "rosa bale", "rosa bebe", "rosa petala", "rosa po",
  "verde bruma", "verde cha", "verde escuro",
]);

const KNOWN_MODELS = new Set([
  "select",
  "select metal shine",
  "nova eva",
  "line",
  "trama",
  "modern love",
  "kraft love",
  "true love",
  "love",
  "my valentine",
  "valentine",
  "amor sem fim",
  "pra te ver sorrir",
  "chocolate pra voce",
  "pra voce",
  "bunnies",
  "cecilia",
  "fiorella",
  "bella flora",
  "flores com amor",
  "com amor",
  "primavera",
  "blossom",
  "floral",
  "pois",
  "chevron",
  "escamas",
  "amore",
  "jardim de carinho",
  "para alguem especial",
  "hana",
  "fiori",
  "urso natal",
  "dupla face",
  // Rastreável a `src/lib/ribbonPhotos/match.test.ts:68` ("FITA PLASTICA 32X100 RIZZO LILI VERDE").
  "lili",
]);

function normKey(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function parsePositiveNumber(raw: string): number | null {
  const n = Number(raw.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function formatWord(word: string, first: boolean): string {
  if (!word) return word;
  if (KEEP_UPPER.test(word)) return word.toUpperCase();
  if (ACCENTS[word] != null) return ACCENTS[word];
  if (!first && LOWER.has(word)) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function label(value: string) {
  return value.split(" ").map((word, i) => formatWord(word, i === 0)).join(" ");
}

const LINES = new Map<string, RibbonLineName>([
  ["maxi", "Maxi"], ["master", "Master"], ["plastica", "Plástica"],
]);

const FINISHES = new Map<string, RibbonFinish>([
  ["lisa", "Lisa"], ["liso", "Lisa"], ["decorada", "Decorada"],
  ["laminada", "Laminada"], ["glitter", "Glitter"], ["listrada", "Listrada"],
  ["textura", "Textura"], ["nacarado", "Nacarado"], ["nacarada", "Nacarado"],
  ["paperlook", "Paper Look"],
]);

function unique<T>(values: Set<T>): T | null {
  return values.size === 1 ? [...values][0] : null;
}

function modelName(text: string) {
  if (KNOWN_MODELS.has(text)) return label(text);
  const fm = /^fm *(\d+[a-z]?)$/.exec(text);
  return fm ? "FM " + fm[1].toUpperCase() : null;
}

function names(text: string, requireKnownPrefix = false) {
  const unknown = { model: null, color: null };
  const words = text.replace(/ *\/ */g, "/").split(" ");
  // A cor final ocupa no máximo quatro palavras (dois compostos com barra).
  for (let size = Math.min(4, words.length); size > 0; size--) {
    const sides = words.slice(-size).join(" ").split("/");
    if (sides.length > 2 || !sides.every(s => BASE_COLORS.has(s) || COMPOUND_COLORS.has(s))) continue;
    const prefix = words.slice(0, -size);
    const model = modelName(prefix.join(" "));
    if (requireKnownPrefix && prefix.length && model == null) return unknown;
    if (model == null && prefix.some(w => BASE_COLORS.has(w) || /[\/()]|^ou$/.test(w))) return unknown;
    return { model, color: sides.map(label).join("/") };
  }
  return { model: modelName(text), color: null };
}

const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const PAIR = new RegExp("^" + NUMBER + "(mm)? *[x×] *" + NUMBER + "m?$");
const SEPARATE = new RegExp("^" + NUMBER + "mm(?: " + NUMBER + "(?:m|mts| metros))?$");

function dimensions(text: string, hasLine: boolean) {
  const none = { widthMm: null, lengthM: null };
  const pair = PAIR.exec(text);
  if (pair && (pair[2] != null || hasLine)) {
    return { widthMm: parsePositiveNumber(pair[1]), lengthM: parsePositiveNumber(pair[3]) };
  }
  const separate = SEPARATE.exec(text);
  if (separate) {
    return {
      widthMm: parsePositiveNumber(separate[1]),
      lengthM: separate[2] != null ? parsePositiveNumber(separate[2]) : null,
    };
  }
  // Em 30mmx100mm o segundo operando não é metragem. Já duas
  // larguras independentes ou uma cadeia não definem largura única.
  const width = /^(\d+(?:[.,]\d+)?)mm(?= |[x×])/.exec(text);
  if (width) {
    const rest = text.slice(width[0].length).trim();
    if (/^[x×] *\d+mm$/.test(rest) || (!/\d *mm|^ou\b/.test(rest) && !/[x×].*[x×]/.test(rest))) {
      return { widthMm: parsePositiveNumber(width[1]), lengthM: null };
    }
  }
  return none;
}

const BRAND = /^(fita|xingo|cromus|albano|rizzo|diversos)$/;

function isDescription(tokens: string[]) {
  const words = tokens.filter(t => !FINISHES.has(t) && !LINES.has(t) && !BRAND.test(t));
  if (!words.length) return true;
  const { model, color } = names(words.join(" "), true);
  return model != null || color != null;
}

function measureText(tokens: string[], indices: number[]) {
  if (!indices.length) return "";
  const [first, second] = indices;
  const last = indices[indices.length - 1];
  // Preservar os conectores originais impede que "x ou" vire "x".
  const raw = tokens.slice(first, last + 1).join(" ");
  // Após um segundo operando sem unidade, só aceitar uma descrição conhecida.
  // Assim "32mm x 100 kg" não se transforma em um rolo de 100 metros.
  if (/[x×] *\d+(?:[.,]\d+)?$/.test(raw) && !isDescription(tokens.slice(last + 1))) {
    return tokens.slice(first).join(" ");
  }
  // A metragem separada pode vir depois do nome, como "32mm Glitter Azul 25m".
  if (second != null && second > first + 1 && /^\d+(?:[.,]\d+)?mm$/.test(tokens[first])
      && /^\d+(?:[.,]\d+)?(?:m|mts)?$/.test(tokens[second])
      && isDescription(tokens.slice(first + 1, second))) {
    return tokens[first] + " " + tokens.slice(second, last + 1).join(" ");
  }
  return raw;
}

export function parseRibbonAttributes(descricao: string): RibbonAttributes {
  const text = normKey(typeof descricao === "string" ? descricao : "").trim().replace(/\s+/g, " ")
    .replace(/(?:^| )(?:c\/\d+ un|\(cod\. \d+\)|ref \d+|p\/ *metro|p metro|por metro)(?= |$)/g, " ")
    .replace(/\bpaper look\b/g, "paperlook")
    .replace(/ +/g, " ").trim();

  const lines = new Set<RibbonLineName>();
  const finishes = new Set<RibbonFinish>();
  const description: string[] = [];
  const measures: number[] = [];
  const tokens = text.split(" ");
  for (const [i, token] of tokens.entries()) {
    const line = LINES.get(token);
    const finish = FINISHES.get(token);
    if (line != null) lines.add(line);
    else if (finish != null) {
      if (!/^(sem|nao|s\/|exceto)$/.test(tokens[i - 1])) finishes.add(finish);
    } else if (BRAND.test(token)) continue;
    else if (/^fm\d+[a-z]?$/.test(token) || (tokens[i - 1] === "fm" && /^\d+[a-z]?$/.test(token))) {
      description.push(token);
    } else if (/^(x|×|metros|mm|m|cm|ml|pecas|%)$/.test(token)) {
      measures.push(i);
    } else if (/\d/.test(token)) {
      measures.push(i);
      // Um código avulso não pode unir fragmentos de um nome ou de uma cor.
      if (/[()]/.test(token) || (/^[a-z]/.test(token) && !/^x\d/.test(token))) {
        description.push(token);
      }
    } else {
      description.push(token);
    }
  }
  const line = unique(lines);
  const measure = measureText(tokens, measures);
  return {
    line,
    finish: unique(finishes),
    ...dimensions(measure, line != null),
    ...names(description.join(" ")),
  };
}
