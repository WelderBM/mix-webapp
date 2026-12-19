import { matchesQuery, normalizeText, tokenize } from "./search";

// Núcleo puro de busca código↔nome para a área interna da loja (#717).
// Reusa a normalização e a semântica de prefixo por termo de `./search`
// sem depender de Firestore, UI ou formato de origem (Excel/PDF).

export interface CodeNameItem {
  code: string;
  name: string;
  ref?: string | null;
  brand?: string | null;
}

export type CodeNameMatchKind =
  | "exact-code"
  | "code-prefix"
  | "code-partial"
  | "terms";

export interface CodeNameSearchResult<T extends CodeNameItem> {
  item: T;
  matchKind: CodeNameMatchKind;
}

export interface CodeNameSearchOptions {
  /** Quantidade máxima de resultados retornados. Padrão: {@link DEFAULT_CODE_NAME_LIMIT}. */
  limit?: number;
}

/** Limite padrão de resultados retornados por `searchCodeName`. */
export const DEFAULT_CODE_NAME_LIMIT = 50;

/** Tamanho mínimo da consulta normalizada para entrar em `code-prefix`/`code-partial`. */
const MIN_PARTIAL_CODE_LENGTH = 2;

/**
 * Normaliza um código removendo acentos, caixa e quaisquer separadores
 * não alfanuméricos ("AB-1", "ab1" e "AB 1" produzem "ab1").
 */
export function normalizeCode(value: string): string {
  return normalizeText(value).replace(/[^a-z0-9]+/g, "");
}

function resolveLimit(options: CodeNameSearchOptions | undefined): number {
  if (options == null || options.limit == null) {
    return DEFAULT_CODE_NAME_LIMIT;
  }
  const raw = options.limit;
  if (Number.isNaN(raw) || raw <= 0) {
    return 0;
  }
  if (raw === Infinity) {
    return Infinity;
  }
  return Math.floor(raw);
}

function stripLeadingZeros(code: string): string {
  return /^\d+$/.test(code) ? code.replace(/^0+(?=\d)/, "") : code;
}

function buildSearchText(
  item: CodeNameItem,
  itemCode: string,
  canonicalItemCode: string
): string {
  const parts: string[] = [item.name, item.code];
  if (itemCode.length > 0 && itemCode !== normalizeText(item.code)) {
    parts.push(itemCode);
  }
  if (canonicalItemCode.length > 0 && canonicalItemCode !== itemCode) {
    parts.push(canonicalItemCode);
  }
  if (item.ref != null && item.ref !== "") {
    parts.push(item.ref);
    const compactRef = normalizeCode(item.ref);
    if (compactRef.length > 0 && compactRef !== normalizeText(item.ref)) {
      parts.push(compactRef);
    }
  }
  if (item.brand != null && item.brand !== "") {
    parts.push(item.brand);
  }
  return parts.join(" ");
}

function matchesTermsWithCode(
  searchText: string,
  canonicalItemCode: string,
  terms: string[]
): boolean {
  if (matchesQuery(searchText, terms)) return true;
  if (canonicalItemCode.length === 0) return false;
  const words = tokenize(searchText);
  return terms.every(
    (t) =>
      words.some((w) => w.startsWith(t)) ||
      (/^0+\d+$/.test(t) && stripLeadingZeros(t) === canonicalItemCode)
  );
}

function classifyItem(
  item: CodeNameItem,
  queryCode: string,
  canonicalQueryCode: string,
  terms: string[]
): CodeNameMatchKind | null {
  const itemCode = normalizeCode(item.code);
  const canonicalItemCode = stripLeadingZeros(itemCode);

  if (itemCode.length > 0) {
    if (itemCode === queryCode || canonicalItemCode === canonicalQueryCode) {
      return "exact-code";
    }
    if (terms.length === 1 && queryCode.length >= MIN_PARTIAL_CODE_LENGTH) {
      if (
        itemCode.startsWith(queryCode) ||
        canonicalItemCode.startsWith(queryCode) ||
        (canonicalQueryCode.length >= MIN_PARTIAL_CODE_LENGTH &&
          canonicalItemCode.startsWith(canonicalQueryCode))
      ) {
        return "code-prefix";
      }
      if (itemCode.includes(queryCode)) return "code-partial";
    }
  }

  const searchText = buildSearchText(item, itemCode, canonicalItemCode);
  if (matchesTermsWithCode(searchText, canonicalItemCode, terms)) {
    return "terms";
  }

  return null;
}

/**
 * Busca itens por código ou nome com ranking determinístico:
 * 1. `exact-code` — igualdade de código ignorando caixa, acento e separadores
 * 2. `code-prefix` — código começa com a consulta (só termo único com ≥2 caracteres)
 * 3. `code-partial` — código contém a consulta no meio (só termo único com ≥2 caracteres)
 * 4. `terms` — todos os termos da consulta são prefixo de alguma palavra em nome/código/ref/marca
 *
 * Em consultas com 2+ termos, a junção de código só vale para `exact-code` (ex.: `"AB 1"` → `AB-1`);
 * consultas de 1 caractere também só entram em `exact-code` ou `terms`.
 * Dentro de cada faixa, o desempate é estável pela ordem original de `items`.
 * Códigos repetidos não são deduplicados. Consulta vazia ou só pontuação retorna vazio.
 */
export function searchCodeName<T extends CodeNameItem>(
  items: readonly T[],
  query: string,
  options?: CodeNameSearchOptions
): CodeNameSearchResult<T>[] {
  const limit = resolveLimit(options);
  if (limit <= 0) return [];

  const terms = tokenize(query);
  const queryCode = normalizeCode(query);
  if (terms.length === 0 || queryCode.length === 0) {
    return [];
  }
  const canonicalQueryCode = stripLeadingZeros(queryCode);

  const buckets: Record<CodeNameMatchKind, CodeNameSearchResult<T>[]> = {
    "exact-code": [],
    "code-prefix": [],
    "code-partial": [],
    terms: [],
  };

  for (const item of items) {
    const matchKind = classifyItem(item, queryCode, canonicalQueryCode, terms);
    if (matchKind != null) {
      buckets[matchKind].push({ item, matchKind });
    }
  }

  const combined: CodeNameSearchResult<T>[] = [
    ...buckets["exact-code"],
    ...buckets["code-prefix"],
    ...buckets["code-partial"],
    ...buckets.terms,
  ];

  return limit === Infinity ? combined : combined.slice(0, limit);
}
