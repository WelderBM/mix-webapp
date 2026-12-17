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
//   linha explícita (Maxi/Master/Plástica); tokens residuais de medida ou números
//   soltos nunca entram em `model`.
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

// Conectores/ruído que sozinhos nunca formam um modelo válido.
const STOP_ONLY = new Set(["de", "da", "do", "das", "dos", "e", "com", "em", "para", "por", "p", "c"]);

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

const RE_FINISH_REMOVE =
  /\b(?:paper\s*look|listrad[ao]s?|glitt?er|textura|nac[ao]rad[ao]s?|laminad[ao]s?|decorad[ao]s?|lis[ao]s?)\b/gi;

const RE_LINE_OR_BRAND = /\b(?:maxi|master|pl[aá]stica|xingo|cromus|albano|rizzo|diversos)\b/gi;

// "p/ metro", "p metro", "p. metro", "por metro": forma de venda, nunca comprimento.
const RE_PER_METER = /\b(?:p(?:\.\s*\/?\s*|\s*\/\s*|\s+)|por\s+)metros?\b/gi;

// Embalagem e referência técnica do Noturno que não são cor nem modelo.
const RE_PACK_OR_REF = /\bc\/\s*\d*\s*(?:un(?:d|id)?\.?)?(?=\s|$)|\b\d+\s*un(?:d|id)?\.?\b|\bref\.?\s*[a-z0-9-]+\b/gi;

// Resquícios de medida não capturados por `extractDimensions` (ex.: "32x100" sem
// linha explícita, "20x30cm", "15cm", "300ml") que nunca podem vazar para `model`.
const RE_RESIDUAL_MEASURE =
  /\b\d+(?:[.,]\d+)?(?:\s*(?:mm|cm|m|mts?|ml)?\s*[x×]\s*\d+(?:[.,]\d+)?(?:\s*(?:mm|cm|m|mts?|metros?|ml))?|\s*(?:mm|cm|ml))\b/gi;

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

interface DimensionExtract {
  widthMm: number | null;
  lengthM: number | null;
  beforeDim: string;
  afterDim: string;
}

// Extrai largura (mm) e comprimento (m) mantendo a posição do corte para saber
// quais tokens vieram antes da medida (padrão Maxi: "MAXI <MODELO> 32MMX100M").
function extractDimensions(text: string, hasExplicitLine: boolean): DimensionExtract {
  // 1) Duas medidas em mm (ex.: "30MMX100MM", "48MMX40MM", "30X100MM"): segunda NÃO é metros.
  const mmByMm = /\b(\d+(?:[.,]\d+)?)(?:\s*mm)?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*mm\b/i.exec(text);
  if (mmByMm != null) {
    return {
      widthMm: parsePositiveNumber(mmByMm[1]),
      lengthM: null,
      beforeDim: text.slice(0, mmByMm.index),
      afterDim: text.slice(mmByMm.index + mmByMm[0].length),
    };
  }

  // 2) Largura × comprimento juntos: "32MMX100M", "32MMX100", "32mm × 100m", "22MMX10MTS".
  const wByL =
    /\b(\d+(?:[.,]\d+)?)\s*mm\s*[x×]\s*(\d+(?:[.,]\d+)?)(?:\s*m(?:ts?|etros?)?)?(?![a-z0-9]|[.,]\d)/i.exec(
      text,
    );
  if (wByL != null) {
    return {
      widthMm: parsePositiveNumber(wByL[1]),
      lengthM: parsePositiveNumber(wByL[2]),
      beforeDim: text.slice(0, wByL.index),
      afterDim: text.slice(wByL.index + wByL[0].length),
    };
  }

  // 3) Largura isolada ("32mm") + possível comprimento separado ("25m", "10 mts", "10 metros").
  const widthOnly = /\b(\d+(?:[.,]\d+)?)\s*mm(?=\s*[x×]|(?![a-z0-9]|[.,]\d))/i.exec(text);
  let widthMm: number | null = null;
  let beforeDim = "";
  let afterDim = text;
  if (widthOnly != null) {
    widthMm = parsePositiveNumber(widthOnly[1]);
    beforeDim = text.slice(0, widthOnly.index);
    afterDim = text.slice(widthOnly.index + widthOnly[0].length);
  }

  // 3b) Largura × comprimento sem "mm" (ex.: "32X100", "32X100M"): aceito apenas
  // quando há linha explícita de fita (Maxi/Master/Plástica), alinhado à
  // convenção de `ribbonPhotos/match.ts`.
  if (hasExplicitLine && widthMm == null) {
    const unitlessWByL =
      /\b(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)(?:\s*m(?:ts?|etros?)?)?(?![a-z0-9]|[.,]\d)/i.exec(
        text,
      );
    if (unitlessWByL != null) {
      return {
        widthMm: parsePositiveNumber(unitlessWByL[1]),
        lengthM: parsePositiveNumber(unitlessWByL[2]),
        beforeDim: text.slice(0, unitlessWByL.index),
        afterDim: text.slice(unitlessWByL.index + unitlessWByL[0].length),
      };
    }
  }

  // 4) Comprimento isolado com unidade explícita de metro (nunca mm nem ml).
  const reLength = /\b(\d+(?:[.,]\d+)?)\s*m(?:ts?|etros?)?(?![a-z0-9]|[.,]\d)/i;
  let lengthM: number | null = null;
  const afterLen = reLength.exec(afterDim);
  if (afterLen != null) {
    lengthM = parsePositiveNumber(afterLen[1]);
    afterDim = `${afterDim.slice(0, afterLen.index)} ${afterDim.slice(afterLen.index + afterLen[0].length)}`;
  } else if (beforeDim) {
    const beforeLen = reLength.exec(beforeDim);
    if (beforeLen != null) {
      lengthM = parsePositiveNumber(beforeLen[1]);
      beforeDim = `${beforeDim.slice(0, beforeLen.index)} ${beforeDim.slice(beforeLen.index + beforeLen[0].length)}`;
    }
  }

  return { widthMm, lengthM, beforeDim, afterDim };
}

function cleanSegment(segment: string, stripLeadingFita: boolean): string[] {
  let s = segment;
  if (stripLeadingFita) {
    s = s.replace(/^\s*fitas?\b/i, " ");
  }
  s = s
    .replace(RE_LINE_OR_BRAND, " ")
    .replace(RE_FINISH_REMOVE, " ")
    .replace(RE_RESIDUAL_MEASURE, " ")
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

  // Remove parênteses de metadados ("(cód. 13915)", "(Xingo)", "(claro)"),
  // modo de venda ("p/ metro") e embalagem/referência antes das demais leituras.
  const work = normalized
    .replace(/\([^)]*\)/g, " ")
    .replace(RE_PER_METER, " ")
    .replace(RE_PACK_OR_REF, " ")
    // Separa código de modelo colado ("FM03D" → "FM 03D", "FM100L" → "FM 100L").
    .replace(/\bfm\s*(\d+[a-z]?)\b/gi, "FM $1")
    .replace(/\s+/g, " ")
    .trim();

  if (!work) return empty;

  const lineMatch = LINE_PATTERNS.find(([re]) => re.test(work));
  const line: RibbonLineName | null = lineMatch != null ? lineMatch[1] : null;

  const finishMatches = FINISH_PATTERNS.filter(([re]) => re.test(work)).map(([, value]) => value);
  const finish: RibbonFinish | null = finishMatches.length === 1 ? finishMatches[0] : null;

  const { widthMm, lengthM, beforeDim, afterDim } = extractDimensions(work, line != null);

  const beforeTokens = cleanSegment(beforeDim, true);
  const afterTokens = cleanSegment(afterDim, beforeDim.trim().length === 0);
  const tokens = [...beforeTokens, ...afterTokens];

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

  // Descarta sobras que só têm conectores soltos ("de", "e", "p").
  const meaningfulModelTokens =
    ambiguousColorBoundary || filteredRestTokens.every((w) => STOP_ONLY.has(normKey(w)))
      ? []
      : filteredRestTokens;

  let model: string | null = null;
  if (meaningfulModelTokens.length > 0) {
    const allFromBeforeDim = beforeTokens.length > 0 && afterTokens.length === 0 && color == null;

    if (line != null) {
      // Com linha explícita (Maxi/Master/Plástica):
      // - Se a cor foi identificada, o prefixo restante é o modelo/coleção.
      // - Sem cor, só aceitamos modelo quando não há ambiguidade com cor
      //   desconhecida: posição antes da medida na Maxi, após "Decorada", ou
      //   modelo já conhecido do catálogo.
      if (
        color != null ||
        (line === "Maxi" && allFromBeforeDim) ||
        finish === "Decorada" ||
        isKnownModel(meaningfulModelTokens)
      ) {
        model = formatLabel(meaningfulModelTokens);
      }
    } else if (isKnownModel(meaningfulModelTokens)) {
      // Sem linha na descrição (ex.: nome já padronizado "Fita Nova Eva Lilás 32mm × 100m"):
      // só extrai modelos reconhecidos, para não confundir tecido ("Cetim", "Gorgurão")
      // ou texto livre com modelo.
      model = formatLabel(meaningfulModelTokens);
    }
  }

  return {
    line,
    widthMm,
    lengthM,
    finish,
    model,
    color,
  };
}
