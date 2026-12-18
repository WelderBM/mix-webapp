// Limpeza de tags explícitas de modo de venda no nome de exibição (#793, fatia base da #522).
// A mesma fita pode existir fechada e aberta (por metro); o modo de venda pertence
// ao mecanismo visual da UI, não ao texto do nome do produto. Esta função remove
// apenas a tag redundante ("p/ metro" e variantes) sem reformatar o restante.

// Núcleo da tag explícita de venda por metro, coerente com o padrão já existente
// em `ribbonNameParts` (`p.? ?/? ?metro`), cobrindo também "por metro" e variantes
// de caixa, espaço, ponto e hífen (ex.: "P/ Metro", "p. metro", "por-metro").
// Exige conector entre "p"/"por" e "metro" para não atingir palavras ou códigos
// sem separador (ex.: "pmetro") nem fragmentos isolados ("p/", "por", "metro").
const SALE_MODE_TAG_CORE = String.raw`(?:p(?:\.\s*[/\-–]?\s*|\s*[/\-–]\s*|\s+)|por(?:\s*[/\-–]\s*|\s+))metro`;

// Lookarounds Unicode (\p{L}\p{N}\p{M}) no lugar de \b porque \b em JS é ASCII-only
// e trataria letras acentuadas como fronteira de palavra (ex.: "p/ metroção");
// \p{M} cobre marcas combinantes em Unicode decomposto (NFD), evitando cortar
// antes de um acento combinante (ex.: "p/ metrô" em NFD → "p/ metro\u0302").
// Também casa a tag inteiramente envolvida por parênteses/colchetes para não deixar
// delimitadores vazios ("()" ou "[]") onde a tag saiu.
const SALE_MODE_TAG_RE = new RegExp(
  String.raw`\(\s*${SALE_MODE_TAG_CORE}\s*\)|\[\s*${SALE_MODE_TAG_CORE}\s*\]|(?<![\p{L}\p{N}\p{M}])${SALE_MODE_TAG_CORE}(?![\p{L}\p{N}\p{M}])`,
  "iu"
);

// Separadores que podem ficar pendurados no ponto exato de onde a tag foi removida.
// No início do lado direito, `-` e `–` colados a valor numérico (`-20`, `-0,5`, `-.5`, `–20`)
// representam sinal negativo de medida, não separador estrutural — por isso não são consumidos.
// O sinal matemático Unicode `−` (U+2212) já não integra o conjunto de separadores.
const LEADING_SEP_CHAR = String.raw`(?:[|·,—]|[\-–](?!\d|[.,]\d))`;

const ONLY_SPACE_OR_SEP = /^[\s\-–—|·,]*$/;
const TRAILING_SPACE_OR_SEP = /[\s\-–—|·,]+$/;
const LEADING_SPACE_OR_SEP = new RegExp(String.raw`^(?:\s|${LEADING_SEP_CHAR})+`);
const TRAILING_SEP = /(\s*)([\-–—|·,])[\s\-–—|·,]*$/;
const LEADING_SEP = new RegExp(
  String.raw`^\s*(${LEADING_SEP_CHAR})((?:\s|${LEADING_SEP_CHAR})*)`
);

const OPEN_GROUP_END = /^([\s\S]*?)([(\[])[\s\-–—|·,]*$/;
const CLOSE_GROUP_START = /^[\s\-–—|·,]*([)\]])([\s\S]*)$/;

// Inclui \p{M} para reconhecer palavras em NFD terminadas em marca combinante
// (ex.: "Café(p/ metro)32mm" em NFD) e não fundir acento órfão no lado direito.
const ENDS_WITH_ALNUM = new RegExp(String.raw`[\p{L}\p{N}\p{M}]$`, "u");
const STARTS_WITH_ALNUM = new RegExp(String.raw`^[\p{L}\p{N}\p{M}]`, "u");

function formatKeptSeparator(
  leftBase: string,
  sep: string,
  rightBase: string,
  hadSpace: boolean
): string {
  if (sep === ",") {
    return `${leftBase}, ${rightBase}`;
  }
  return hadSpace ? `${leftBase} ${sep} ${rightBase}` : `${leftBase}${sep}${rightBase}`;
}

// Recompõe os dois lados ao redor de uma tag removida, eliminando apenas
// separadores pendurados e espaços duplicados no ponto da remoção.
function spliceAroundRemovedTag(left: string, right: string): string {
  // Se a tag era o único conteúdo dentro de (...) ou [...], remove o par vazio.
  const openMatch = OPEN_GROUP_END.exec(left);
  const closeMatch = CLOSE_GROUP_START.exec(right);
  if (
    openMatch &&
    closeMatch &&
    ((openMatch[2] === "(" && closeMatch[1] === ")") ||
      (openMatch[2] === "[" && closeMatch[1] === "]"))
  ) {
    return spliceAroundRemovedTag(openMatch[1], closeMatch[2]);
  }

  // Tag no início de um grupo entre parênteses/colchetes: ex. "(p/ metro, claro)".
  if (openMatch) {
    return `${openMatch[1]}${openMatch[2]}${right.replace(LEADING_SPACE_OR_SEP, "")}`;
  }

  // Tag no fim de um grupo entre parênteses/colchetes: ex. "(claro, p/ metro)".
  if (closeMatch) {
    return `${left.replace(TRAILING_SPACE_OR_SEP, "")}${closeMatch[1]}${closeMatch[2]}`;
  }

  // Tag no início do nome (ou só precedida por separadores/espaços).
  if (ONLY_SPACE_OR_SEP.test(left)) {
    return right.replace(LEADING_SPACE_OR_SEP, "");
  }

  // Tag no fim do nome (ou só seguida por separadores/espaços).
  if (ONLY_SPACE_OR_SEP.test(right)) {
    return left.replace(TRAILING_SPACE_OR_SEP, "");
  }

  // Tag no meio do nome: evita separador duplicado ("- -") ou espaço duplo.
  const leftSep = TRAILING_SEP.exec(left);
  const rightSep = LEADING_SEP.exec(right);

  if (leftSep && rightSep) {
    const leftBase = left.slice(0, leftSep.index);
    const rightBase = right.slice(rightSep[0].length);
    const hadSpace = leftSep[1].length > 0 || /\s/.test(rightSep[2]);
    return formatKeptSeparator(leftBase, leftSep[2], rightBase, hadSpace);
  }

  if (leftSep) {
    const leftBase = left.slice(0, leftSep.index);
    const rightBase = right.trimStart();
    const hadSpace = leftSep[1].length > 0 || /^\s/.test(right) || /\s$/.test(left);
    return formatKeptSeparator(leftBase, leftSep[2], rightBase, hadSpace);
  }

  if (rightSep) {
    const leftBase = left.trimEnd();
    const rightBase = right.slice(rightSep[0].length);
    const hadSpace = /\s$/.test(left) || /\s/.test(rightSep[2]);
    return formatKeptSeparator(leftBase, rightSep[1], rightBase, hadSpace);
  }

  const leftBase = left.trimEnd();
  const rightBase = right.trimStart();
  const needsSpace =
    /\s$/.test(left) ||
    /^\s/.test(right) ||
    (ENDS_WITH_ALNUM.test(leftBase) && STARTS_WITH_ALNUM.test(rightBase));

  return needsSpace ? `${leftBase} ${rightBase}` : `${leftBase}${rightBase}`;
}

/**
 * Remove do nome de exibição de um produto apenas a tag explícita de venda por metro
 * ("p/ metro", "p/metro", "por metro" e variantes de caixa/espaço/ponto/hífen),
 * preservando todo o restante do nome exatamente como veio.
 *
 * Caso-limite: se o nome for composto apenas pela tag (e eventuais separadores ou
 * espaços), não devolve string vazia silenciosa — devolve o nome original aparado,
 * preservando um rótulo legível e mantendo idempotência (`f(f(x)) === f(x)`).
 */
export function stripSaleModeTagFromName(name: string): string {
  const trimmedOriginal = name.trim();
  if (!trimmedOriginal) return "";

  let current = trimmedOriginal;
  let changed = false;

  // Remove ocorrência por ocorrência (também cobre tags repetidas).
  // Cada iteração reduz o tamanho da string em pelo menos 5 caracteres,
  // garantindo terminação finita sem risco de laço infinito.
  while (true) {
    const match = SALE_MODE_TAG_RE.exec(current);
    if (!match) break;

    changed = true;
    const left = current.slice(0, match.index);
    const right = current.slice(match.index + match[0].length);
    current = spliceAroundRemovedTag(left, right);
  }

  if (!changed) {
    return trimmedOriginal;
  }

  const cleaned = current.trim();
  // Nunca devolver string vazia silenciosa quando o nome original tinha só a tag.
  return cleaned.length > 0 ? cleaned : trimmedOriginal;
}
