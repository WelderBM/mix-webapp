import type { RibbonSubcategory } from "./ribbonSubcategory";

// Parser puro de atributos explícitos de fitas a partir da DESCRICAO do Noturno
// (#791, fatia base da #455).
//
// Regra central: extrair apenas o que está EXPLÍCITO no texto. Campo ausente ou
// ambíguo vira `null` e nunca é inferido — em particular:
// - `finish` só é preenchido quando há exatamente UM acabamento explícito no texto
//   (nunca deduzido da linha/modelo, diferente de `ribbonSubcategory.ts`; se houver
//   dois acabamentos distintos, retorna `null`).
// - Duas cores seguidas (ex.: "Amarelo Ouro", "Vermelho e Branco", "Rosa Pink")
//   tornam ambígua a fronteira entre modelo e cor: ambos ficam `null`.
// - Medida sem "mm" (ex.: "32X100") é aceita como largura×comprimento apenas com
//   linha explícita (Maxi/Master/Plástica); a unidade completa de cada lado
//   (colada ou separada por espaço) é lida antes da convenção sem unidade, de modo
//   que centímetros/ml/mm nunca viram `lengthM` nem vazam para `model`.
// - `model` exige evidência explícita de modelo/coleção identificável do catálogo
//   ou código FM; texto livre e indicações genéricas de finalidade (ex.: "para
//   presente", "para festa", "uso escolar") retornam `null` mesmo com linha e cor.
//
// Notas de escopo e limites conhecidos:
// - As tabelas de grafia/acentuação são mantidas localmente porque `ribbonName.ts`
//   não exporta seus mapas internos.
// - Comprimento isolado no formato `<N>m` assume descrição de fita: um token de
//   marca como `"3M"` em texto fora de contexto seria lido como 3 metros.

export type RibbonLineName = "Maxi" | "Master" | "Plástica";

// Mesmo conjunto oficial de acabamentos de `ribbonSubcategory.ts`, sem importar
// as regras de inferência por linha/modelo.
export type RibbonFinish = RibbonSubcategory;

export interface RibbonAttributes {
  /** Linha do fabricante explícita na descrição ("Maxi", "Master" ou "Plástica"). */
  line: RibbonLineName | null;
  /** Largura em milímetros (ex.: 32 em "32MMX100M" ou "32mm"). */
  widthMm: number | null;
  /** Comprimento do rolo em metros (ex.: 100 em "32MMX100M", "32MMX100" ou "100m"). */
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

const LINE_PATTERNS: [RegExp, RibbonLineName][] = [
  [/\bmaxi\b/i, "Maxi"],
  [/\bmaster\b/i, "Master"],
  [/\bpl[aá]stica\b/i, "Plástica"],
];

// Somente palavras explícitas de acabamento (nunca linha nem nome de coleção).
// Inclui grafias reais do Noturno/legado ("LISO", "GLITER", "NACORADA", "PAPERLOOK").
const FINISH_PATTERNS: [RegExp, RibbonFinish][] = [
  [/\bpaper\s*look\b/i, "Paper Look"],
  [/\blistrad[ao]s?\b/i, "Listrada"],
  [/\bglitt?er\b/i, "Glitter"],
  [/\btextura\b/i, "Textura"],
  [/\bnac[ao]rad[ao]s?\b/i, "Nacarado"],
  [/\blaminad[ao]s?\b/i, "Laminada"],
  [/\bdecorad[ao]s?\b/i, "Decorada"],
  [/\blis[ao]s?\b/i, "Lisa"],
];

interface Span {
  start: number;
  end: number;
}

const NEGATION = /\b(?:sem(?:\s+(?:o|a|nenhum|nenhuma))?|s\s*\/|exceto|n[aã]o(?:\s+(?:tem|possui|cont[eé]m|[eé]))?|livre de|aus[eê]ncia de)\s*[-(]?\s*$/i;

function classifyFinishes(text: string) {
  const spans: Span[] = [];
  const positive = new Set<RibbonFinish>();
  const negative = new Set<RibbonFinish>();
  for (const [pattern, finish] of FINISH_PATTERNS) {
    for (const match of text.matchAll(new RegExp(pattern.source, "gi"))) {
      const negated = NEGATION.exec(text.slice(0, match.index));
      if (negated != null) {
        // Preserva o parêntese de "sem (glitter)" para a limpeza de metadados.
        spans.push({ start: negated.index, end: negated.index + negated[0].replace(/\(\s*$/, "").length });
      }
      spans.push({ start: match.index, end: match.index + match[0].length });
      (negated ? negative : positive).add(finish);
    }
  }
  return { positive, negative, spans };
}

const RE_LINE_OR_BRAND = /\b(?:maxi|master|pl[aá]stica|xingo|cromus|albano|rizzo|diversos)\b/gi;

// "p/ metro", "p metro", "p. metro", "por metro": forma de venda, nunca comprimento.
const RE_PER_METER = /\b(?:p(?:\.\s*\/?\s*|\s*\/\s*|\s+)|por\s+)metros?\b/gi;

// Embalagem e referência técnica do Noturno que não são cor nem modelo.
const RE_PACK_OR_REF = /\bc\/\s*\d*\s*(?:un(?:d|id)?\.?)?(?=\s|$)|\b\d+\s*un(?:d|id)?\.?\b|\bref\.?\s*[a-z0-9-]+\b/gi;

// Expressões genéricas de finalidade que podem acompanhar um modelo real ou uma
// cor sem fazer parte do modelo (ex.: "Nova Eva para presente Lilás", "Azul para
// presente"). Nunca casa coleções reais como "Para Alguém Especial" ou "Pra Te Ver Sorrir".
const RE_GENERIC_PURPOSE =
  /\b(?:(?:(?:para|pra)\s+|p(?:\.\s*\/?\s*|\s*\/\s*|\s+))(?:presentes?|festas?|decora[cç][aã]o|embrulhos?|la[cç]os?|embalagens?)|uso\s+(?:escolar|geral|decorativo))\b/gi;

// Unidades dimensionais reconhecidas após números (alternativas mais longas primeiro).
// Inclui unidades de fita (mm, m/mt/mts/metro/metros) e unidades incompatíveis
// (cm/centímetros, ml/litros, peso, áreas, polegadas/jardas) para impedir que uma
// unidade separada por espaço seja ignorada, invente `lengthM` ou vaze para `model`.
// Nota: "l" isolado fica de fora para não colidir com códigos como "FM 100L".
const DIM_UNIT_SOURCE =
  "mm2|mm²|cm2|cm²|m2|m²|mil[ií]metros?|cent[ií]metros?|metros?|mts?|mm|cms?|ml|litros?|lts?|kg|mg|gramas?|grs?|polegadas?|pol|jardas?|yds?|km|dm|m";

// Uma única varredura de pares e medidas avulsas. A unidade à esquerda
// termina no separador x. À direita, lemos o token inteiro, inclusive expoentes.
const RE_MEASURE =
  /(?<![\p{L}\p{N}])(?:(\d+(?:[.,]\d+)?)\s*([\p{L}²³%]*?)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)(\s*)([\p{L}][\p{L}\p{N}]*|[%‰°″′"']|²|³)?/giu;
const RE_KNOWN_UNIT = new RegExp("^(?:" + DIM_UNIT_SOURCE + ")$", "iu");

const RE_PURE_NUMBER = /^\d+(?:[.,]\d+)?$/;

// Cores base (masculino/feminino preservados na saída; comparação normalizada).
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

// Modificadores de tom que só contam como cor quando qualificam uma cor base
// imediatamente anterior (ex.: "Verde Chá", "Rosa Pó", "Azul Royal").
const COLOR_MODIFIERS = new Set([
  "claro",
  "clara",
  "escuro",
  "escura",
  "royal",
  "marinho",
  "petroleo",
  "bebe",
  "baby",
  "tiffany",
  "turquesa",
  "po",
  "bale",
  "petala",
  "cha",
  "bruma",
  "limao",
  "lima",
  "folha",
  "bandeira",
  "agua",
  "menta",
  "musgo",
  "oliva",
  "militar",
  "pistache",
  "jade",
  "salvia",
  "hortela",
  "esmeralda",
  "pastel",
  "neon",
  "fluor",
  "gold",
  "uva",
  "canario",
  "seco",
  "antigo",
  "chiclete",
  "choque",
  "gelo",
  "neve",
  "perola",
  "ceu",
  "piscina",
  "noite",
  "aco",
  "indigo",
  "anil",
  "citrico",
]);

// Modelos/coleções conhecidos das linhas reais do catálogo, usados quando a
// linha não está na string (ex.: nome já formatado) ou quando não há cor para
// delimitar o modelo com segurança.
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

const RE_FM_MODEL = /^fm(?:\s+\d+[a-z]?)?$/i;

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normKey(s: string): string {
  return stripAccents(s).toLowerCase();
}

function parsePositiveNumber(raw: string): number | null {
  const n = Number(raw.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function formatWord(word: string, first: boolean): string {
  if (!word) return word;
  if (KEEP_UPPER.test(word)) return word.toUpperCase();
  const ascii = normKey(word);
  if (ACCENTS[ascii] != null) return ACCENTS[ascii];
  const lower = word.toLowerCase();
  if (!first && LOWER.has(ascii)) return lower;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function formatLabel(words: string[]): string {
  let first = true;
  return words
    .map((word) => {
      const formatted = formatWord(word, first);
      first = false;
      return formatted;
    })
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function isKnownModel(words: string[]): boolean {
  const key = words.map(normKey).join(" ");
  return RE_FM_MODEL.test(key) || KNOWN_MODELS.has(key);
}

// Verifica se algum token restante carrega cor explícita (base, bicolor com "/"
// ou "off white"), indicando fronteira ambígua entre modelo e cor.
function containsColorToken(words: string[]): boolean {
  for (let i = 0; i < words.length; i++) {
    const parts = words[i].split("/");
    if (parts.some((part) => BASE_COLORS.has(normKey(part)))) return true;
    if (i > 0 && normKey(words[i - 1]) === "off" && normKey(words[i]) === "white") return true;
  }
  return false;
}

// Remove números soltos que não pertencem a um código FM (ex.: "32" sem unidade),
// impedindo que medidas/quantidades vazem para `model`.
function stripNonModelNumbers(words: string[]): string[] {
  return words.filter((w, i) => !RE_PURE_NUMBER.test(w) || (i > 0 && normKey(words[i - 1]) === "fm"));
}

type DimUnitKind = "mm" | "m" | "other";

function classifyDimUnit(raw: string | undefined): DimUnitKind | null {
  if (raw == null) return null;
  const u = normKey(raw);
  if (u === "mm" || u === "milimetro" || u === "milimetros") return "mm";
  if (u === "m" || u === "mt" || u === "mts" || u === "metro" || u === "metros") return "m";
  return "other";
}

interface Measure {
  value: number | null;
  unit: DimUnitKind | "factor" | "ambiguous" | null;
}

interface DimensionEvidence extends Span {
  left: Measure | null;
  right: Measure;
}

// Só texto reconhecível do catálogo pode suceder um par sem unidade.
// "Mãe" é texto descritivo já aceito, sem promover a palavra a modelo.
function startsDescription(word: string, suffix: string): boolean {
  const key = normKey(word);
  if (BASE_COLORS.has(key) || key === "mae" || key === "fm") return true;
  if (/^off\s+white\b/i.test(suffix) || /^(?:(?:sem|exceto|n[aã]o)\b|s\s*\/)/i.test(suffix)) return true;
  if (new RegExp(RE_LINE_OR_BRAND.source, "i").test(word)) return true;
  if (FINISH_PATTERNS.some(([re]) => re.exec(suffix)?.index === 0)) return true;
  const prefix = normKey(suffix.slice(0, 40)).replace(/\s+/g, " ");
  for (const model of KNOWN_MODELS) {
    if (prefix.startsWith(model) && !/[\p{L}\p{N}]/u.test(prefix.slice(model.length, model.length + 1))) return true;
  }
  return false;
}

// Só separadores reconhecidos ligam medidas. Uma palavra desconhecida
// mantém a unidade incompatível, mesmo que outro número venha depois.
function linksAlternatives(gap: string): boolean {
  const separator = gap.trim();
  return /^(?:ou|a|e|vs\.?|at[eé]|versus|[-–—/,;~(&+|])$/iu.test(separator);
}

function classifyDimensions(text: string, hasLine: boolean): DimensionEvidence[] {
  // Máscara de mesmo tamanho preserva os índices e impede atravessar códigos
  // e quantidades, inclusive quando há pontuação antes deles.
  const masked = text
    .replace(RE_PACK_OR_REF, (s) => "#".repeat(s.length))
    .replace(/\b(?:fm|modelo|mod|ref(?:er[eê]ncia)?|c[oó]d(?:igo)?|pacote|kit|lote|n[º°])[\s.:#-]*\d+[a-z]?\b|\b\d+\s*(?:unidades?|rolos?|peças?|pçs?|pacotes?)\b/gi,
      (s) => "#".repeat(s.length));
  const evidence: DimensionEvidence[] = [];
  const suffixEnds = new Map<number, number>();
  const pending = new Set<number>();
  const scanner = new RegExp(RE_MEASURE);
  let match;
  while ((match = scanner.exec(masked)) != null) {
    const [full, first, firstUnit, last, space, token] = match;
    // O X unido à unidade precisa estar colado a pelo menos um número
    // (32MMX100). Em "100 MX 32MM", MX é uma palavra inteira.
    if (firstUnit && /^\s*[\p{L}²³%]+x\s*\d/iu.test(full.slice(first.length)) &&
        (!RE_KNOWN_UNIT.test(firstUnit) || /^\s+[\p{L}²³%]+x\s/iu.test(full.slice(first.length)))) {
      scanner.lastIndex = match.index + first.length;
      continue;
    }
    const left = first == null ? null : {
      value: parsePositiveNumber(first),
      unit: classifyDimUnit(firstUnit != null && firstUnit.length > 0 ? firstUnit : undefined),
    };
    let end = scanner.lastIndex;
    let unit = classifyDimUnit(token);
    // Não consumir o início da descrição nem códigos FM como unidade.
    if (token == null || (space && !RE_KNOWN_UNIT.test(token))) {
      end = match.index + full.length - space.length - (token?.length ?? 0);
      scanner.lastIndex = end;
      if (token != null && startsDescription(token, text.slice(end + space.length))) unit = null;
      if (left != null && unit === "other" && token != null && !linksAlternatives(token)) {
        suffixEnds.set(evidence.length, match.index + full.length);
      }
      // Um conectivo só vale se o intervalo inteiro ligar duas medidas.
      if (unit === "other" && token != null && linksAlternatives(token)) pending.add(evidence.length);
    }
    if (left == null && unit === "other" && !pending.has(evidence.length) && !RE_KNOWN_UNIT.test(token)) {
      end = match.index;
    }
    evidence.push({ left, right: { value: parsePositiveNumber(last), unit }, start: match.index, end });
  }

  // Cada extremidade de um par ancora apenas o seu lado. Nunca propagar
  // através do x nem usar o fator de quantidade de 2x50m como medida.
  const linked = evidence.map((item, i) => i > 0 &&
    linksAlternatives(masked.slice(suffixEnds.get(i - 1) ?? evidence[i - 1].end, item.start)));
  for (const i of pending) {
    const item = evidence[i];
    if (linked[i + 1]) item.right.unit = null;
    else if (item.left == null) item.end = item.start;
  }
  // A largura avulsa antes de N × M metros vale para toda a série
  // de metragens. Uma nova largura explícita encerra essa série.
  let factorSeries = false;
  for (const [i, item] of evidence.entries()) {
    const { left, right } = item;
    const prev = evidence[i - 1];
    if (!linked[i]) {
      factorSeries = prev != null && prev.left == null && prev.right.unit === "mm" &&
        !masked.slice(prev.end, item.start).trim() && right.unit === "m";
    }
    if (right.unit === "mm" || left?.unit != null) factorSeries = false;
    if (left == null) continue;
    if (factorSeries && right.unit === "m") left.unit = "factor";
    if (left.unit == null && right.unit !== "other" &&
        (hasLine || right.unit === "mm")) {
      left.unit = "mm";
    }
    if (left.unit === "mm" && right.unit == null) right.unit = "m";
  }

  // Uma alternativa disputa cada lado sem unidade confirmada. O fator
  // já classificado não é largura, mesmo com alternativas de metragem.
  for (const [i, { left, right }] of evidence.entries()) {
    if (left == null || !(linked[i] || linked[i + 1])) continue;
    if (left.unit == null) left.unit = "ambiguous";
    if (right.unit == null || right.unit === "other") right.unit = "ambiguous";
  }

  // Resolver o bloco inteiro de avulsos entre âncoras, inclusive quando
  // só o último termo tem unidade. Âncoras incompatíveis não desempatam.
  const bare = (item: DimensionEvidence) => item.left == null && item.right.unit == null;
  for (let i = 0; i < evidence.length; i++) {
    if (!bare(evidence[i])) continue;
    const start = i;
    while (linked[i + 1] && bare(evidence[i + 1])) i++;
    const before = linked[start] ? evidence[start - 1].right.unit : null;
    const next = evidence[i + 1];
    const after = linked[i + 1] ? (next.left ?? next.right).unit : null;
    const unit = before === "mm" || before === "m" ? before : after;
    if (unit !== "mm" && unit !== "m") continue;
    const conflict = (after === "mm" || after === "m") && after !== unit;
    for (let j = start; j <= i; j++) evidence[j].right.unit = conflict ? "ambiguous" : unit;
  }
  // mm × mm não confirma comprimento. Considere a cadeia inteira,
  // inclusive pares consecutivos separados apenas por espaço.
  for (let start = 0; start < evidence.length;) {
    let end = start + 1;
    while (end < evidence.length && (linked[end] ||
      (evidence[end - 1].left != null && evidence[end].left != null &&
        !masked.slice(evidence[end - 1].end, evidence[end].start).trim()))) end++;
    if (end > start + 1) {
      for (let i = start; i < end; i++) {
        const { left, right } = evidence[i];
        if (left?.unit === "mm" && right.unit === "mm") right.unit = "ambiguous";
      }
    }
    start = end;
  }

  for (let i = 1; i < evidence.length; i++) {
    const prev = evidence[i - 1];
    const next = evidence[i];
    const unit = prev.right.unit;
    const nextUnit = (next.left ?? next.right).unit;
    const sameWidth = nextUnit === "mm" && prev.left?.unit === "mm";
    if (linked[i] && (sameWidth || ((unit === "mm" || unit === "m") && nextUnit === unit))) {
      next.start = prev.end;
    }
  }
  // A barra antes de uma medida pertence à lista numérica, mesmo
  // quando o termo anterior era uma quantidade ou ficou sem âncora.
  for (const item of evidence) {
    let pos = item.start;
    while (pos > 0 && /\s/.test(masked[pos - 1])) pos--;
    if (masked[pos - 1] === "/" && item.end > item.start) item.start = pos - 1;
  }
  // Sem uma âncora, o número avulso continua sem dimensão.
  return evidence.filter(({ left, right }) => left != null || right.unit != null);
}

function unique<T>(values: Set<T>): T | null {
  return values.size === 1 ? [...values][0] : null;
}

function resolveDimensions(evidence: DimensionEvidence[]) {
  const widths = new Set<number | null>();
  const lengths = new Set<number | null>();
  for (const { left, right } of evidence) {
    if (left == null) {
      if (right.unit === "ambiguous") {
        widths.add(null);
        lengths.add(null);
      }
      if (right.unit === "mm") widths.add(right.value);
      if (right.unit === "m") lengths.add(right.value);
    } else if (left.unit === "ambiguous") {
      widths.add(null);
      if (right.unit === "ambiguous") lengths.add(null);
      if (right.unit === "m") lengths.add(right.value);
    } else if (left.unit === "mm") {
      if (right.unit === "ambiguous") lengths.add(null);
      widths.add(left.value);
      if (right.unit == null || right.unit === "m") lengths.add(right.value);
    } else if (left.unit === "m") {
      if (right.unit === "mm") widths.add(right.value);
      lengths.add(right.unit === "mm" || right.unit === "other" ? left.value : null);
    } else if (left.unit === "other" && right.unit === "mm") {
      widths.add(right.value);
    } else if (right.unit === "m") {
      lengths.add(right.value);
    }
  }
  return { widthMm: unique(widths), lengthM: unique(lengths) };
}

function removeEvidence(text: string, spans: Span[]): string {
  let result = "";
  let cursor = 0;
  for (const { start, end } of spans.sort((a, b) => a.start - b.start)) {
    result += text.slice(cursor, start) + " ";
    cursor = end;
  }
  return result + text.slice(cursor);
}

function cleanSegment(segment: string): string[] {
  const s = segment
    .replace(/^\s*fitas?\b/i, " ")
    .replace(RE_LINE_OR_BRAND, " ")
    // Mantém barras coladas às palavras para reconhecer bicolores ("Azul/Ouro").
    .replace(/\s*\/\s*/g, "/")
    .replace(/[^0-9A-Za-zÀ-ÖØ-öø-ÿ/]+/g, " ")
    .replace(/(^|\s)\/+|\/+(\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s ? s.split(" ") : [];
}

// Quantas palavras no final de `words` formam um termo de cor único (1 ou 2).
function matchTrailingColorTerm(words: string[]): number {
  const n = words.length;
  if (n === 0) return 0;
  const last = normKey(words[n - 1]);
  if (n >= 2) {
    const prev = normKey(words[n - 2]);
    if (prev === "off" && last === "white") return 2;
    if (BASE_COLORS.has(prev) && COLOR_MODIFIERS.has(last)) return 2;
  }
  if (BASE_COLORS.has(last)) return 1;
  return 0;
}

function extractTrailingColor(tokens: string[]): { color: string; restTokens: string[] } | null {
  if (tokens.length === 0) return null;

  // Tenta bicolor com "/" no último ou penúltimo token (ex.: "Azul Petróleo/Ouro",
  // "Rosa Pó/Rose", "Branco/Azul Marinho").
  const startIdx = Math.max(0, tokens.length - 2);
  for (let i = tokens.length - 1; i >= startIdx; i--) {
    if (!tokens[i].includes("/")) continue;
    const parts = tokens[i].split("/");
    if (parts.length !== 2 || !parts[0] || !parts[1]) continue;

    const leftTokens = [...tokens.slice(0, i), parts[0]];
    const rightTokens = [parts[1], ...tokens.slice(i + 1)];
    const rightCount = matchTrailingColorTerm(rightTokens);
    const leftCount = matchTrailingColorTerm(leftTokens);

    if (rightCount === rightTokens.length && leftCount > 0) {
      const leftColor = formatLabel(leftTokens.slice(-leftCount));
      const rightColor = formatLabel(rightTokens);
      return {
        color: `${leftColor}/${rightColor}`,
        restTokens: leftTokens.slice(0, -leftCount),
      };
    }
  }

  // Cor simples ou composta de duas palavras no final.
  const count = matchTrailingColorTerm(tokens);
  if (count > 0) {
    return {
      color: formatLabel(tokens.slice(-count)),
      restTokens: tokens.slice(0, -count),
    };
  }

  return null;
}

/**
 * Extrai atributos explícitos de uma descrição técnica de fita (ex.: DESCRICAO
 * do Noturno ou nome já padronizado). Qualquer atributo ausente ou ambíguo
 * retorna `null` — nunca inventado nem inferido da linha/modelo.
 */
export function parseRibbonAttributes(descricao: string): RibbonAttributes {
  const empty: RibbonAttributes = {
    line: null,
    widthMm: null,
    lengthM: null,
    finish: null,
    model: null,
    color: null,
  };

  if (typeof descricao !== "string") return empty;
  const normalized = descricao.normalize("NFC").trim();
  if (!normalized) return empty;

  const finishes = classifyFinishes(normalized);
  const dimensions = classifyDimensions(normalized, LINE_PATTERNS.some(([re]) => re.test(normalized)));
  const affirmative = unique(finishes.positive);
  const finish = affirmative != null && !finishes.negative.has(affirmative) ? affirmative : null;

  // Só agora remover medidas, metadados e negações para ler modelo e cor.
  const work = removeEvidence(normalized, [...dimensions, ...finishes.spans])
    .replace(/\([^)]*\)/g, " ")
    .replace(RE_PER_METER, " ")
    .replace(RE_PACK_OR_REF, " ")
    .replace(RE_GENERIC_PURPOSE, " ")
    // Separa código de modelo colado ("FM03D" → "FM 03D", "FM100L" → "FM 100L").
    .replace(/\bfm\s*(\d+[a-z]?)\b/gi, "FM $1")
    .replace(/\s+/g, " ")
    .trim();

  const lineMatch = LINE_PATTERNS.find(([re]) => re.test(work));
  const line: RibbonLineName | null = lineMatch != null ? lineMatch[1] : null;

  const { widthMm, lengthM } = resolveDimensions(dimensions);
  const tokens = cleanSegment(work);

  const colorResult = extractTrailingColor(tokens);
  const rawRestTokens = colorResult != null ? colorResult.restTokens : tokens;
  const filteredRestTokens = stripNonModelNumbers(rawRestTokens);

  // Se o restante que viraria modelo contém palavra de cor (e não é um modelo
  // conhecido como "Kraft Love"), a fronteira entre modelo e cor é ambígua
  // (ex.: "Select Amarelo Ouro", "Vermelho e Branco", "Rosa Pink"): na dúvida,
  // não inventa modelo nem trunca a cor — ambos ficam `null`.
  const ambiguousColorBoundary =
    filteredRestTokens.length > 0 &&
    !isKnownModel(filteredRestTokens) &&
    containsColorToken(filteredRestTokens);

  const color = ambiguousColorBoundary ? null : colorResult != null ? colorResult.color : null;

  // Regra conservadora: `model` só é preenchido quando há evidência explícita de
  // modelo/coleção identificável (`KNOWN_MODELS` ou código `FM`). Qualquer texto
  // livre ou finalidade genérica restante retorna `null` mesmo com linha e cor.
  const model =
    !ambiguousColorBoundary && filteredRestTokens.length > 0 && isKnownModel(filteredRestTokens)
      ? formatLabel(filteredRestTokens)
      : null;

  return {
    line,
    widthMm,
    lengthM,
    finish,
    model,
    color,
  };
}
