// Índice público enxuto da fila do Lançamento (#477).
//
// A busca vazia da loja pode dizer "podemos verificar na loja física"
// quando o item existe no Noturno, com estoque, e ainda não foi publicado.
// Mas `intake_items` guarda custo e estoque e é só admin. A importação
// gera então só a lista de NOMES (sem custo, quantidade, código ou marca)
// em `settings/catalogHints`, que já é de leitura pública como o
// `settings/stockMeta` do #460. A loja só lê esse documento quando uma
// busca volta vazia (#399, #462).

import type { IntakeItem } from "@/types/intake";
import { matchesQuery, normalizeText, tokenize } from "@/lib/intake/search";

export const CATALOG_HINTS_DOC = { collection: "settings", id: "catalogHints" } as const;

// Teto do documento: o Firestore aceita 1 MiB; a folga cobre os metadados.
export const MAX_HINTS_BYTES = 800_000;
export const MAX_SUGGESTIONS = 3;

// Mesmas famílias da limpeza do Noturno: lixo, datado ou que não é da loja.
const EXCLUDED_FLAGS = new Set(["placeholder", "ean_invalido", "estoque_suspeito", "datado", "obsoleto", "perecivel"]);

type HintSource = Pick<IntakeItem, "name" | "stock" | "status" | "suggestedStatus" | "flags">;

export function isHintEligible(item: HintSource): boolean {
  if (item.status !== "pendente") return false; // publicado já aparece; pulado/fora não entra
  if (!(item.stock > 0)) return false;
  if (item.suggestedStatus === "bloqueado" || item.suggestedStatus === "revisar") return false;
  return !item.flags.some((f) => EXCLUDED_FLAGS.has(f));
}

// Unidades e siglas que ficam como estão depois de tirar a caixa alta.
const KEEP_UPPER = new Set(["pvc", "eva", "tnt", "led", "usb", "a4", "a3", "a5"]);
const KEEP_LOWER = new Set(["de", "da", "do", "das", "dos", "e", "com", "para", "c/", "em"]);

// "FITA CETIM AZUL 22MM C/10M" → "Fita cetim azul 22mm c/10m". O Noturno
// grava tudo em caixa alta; a loja mostra só a primeira letra maiúscula.
export function hintDisplayName(raw: string): string {
  const words = raw.replace(/\s+/g, " ").trim().toLowerCase().split(" ").filter(Boolean);
  let firstContent = true;
  const out = words.map((w) => {
    // A pontuação fica no nome, mas não faz parte da sigla.
    const word = w.replace(/^\p{P}+|\p{P}+$/gu, "");
    if (!word || KEEP_LOWER.has(w) || KEEP_LOWER.has(word)) return w;
    const capitalize = firstContent;
    firstContent = false;
    if (KEEP_UPPER.has(word)) return w.toUpperCase();
    return capitalize ? w.replace(word, word.charAt(0).toUpperCase() + word.slice(1)) : w;
  });
  return out.join(" ");
}

// Lista ordenada, sem repetição e dentro do teto de tamanho. Os nomes vêm
// na ordem da prioridade da fila, então o corte por tamanho, se um dia
// acontecer, deixa de fora o que importa menos.
export function buildCatalogHints(items: Iterable<HintSource & Partial<Pick<IntakeItem, "priority">>>): string[] {
  const eligible = [...items]
    .filter(isHintEligible)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const seen = new Set<string>();
  const names: string[] = [];
  let bytes = 0;
  for (const item of eligible) {
    const name = hintDisplayName(item.name);
    const key = normalizeText(name);
    if (!key || seen.has(key)) continue;
    const size = new TextEncoder().encode(name).length + 4; // aspas e vírgula
    if (bytes + size > MAX_HINTS_BYTES) continue; // um nome menor ainda pode caber
    seen.add(key);
    names.push(name);
    bytes += size;
  }
  return names;
}

// Até 3 nomes do índice em que todo termo buscado começa alguma palavra
// (mesma regra da busca da fila). Termos de uma letra não buscam nada.
export function matchCatalogHints(names: readonly string[], query: string, limit = MAX_SUGGESTIONS): string[] {
  // Só cabem sugestões inteiras; NaN e infinito deixariam a busca sem teto.
  const max = Math.floor(limit);
  if (!Number.isFinite(max) || max < 1) return [];
  const terms = tokenize(query).filter((t) => t.length >= 2);
  if (terms.length === 0) return [];
  const out: string[] = [];
  for (const name of names) {
    if (matchesQuery(name, terms)) {
      out.push(name);
      if (out.length >= max) break;
    }
  }
  return out;
}
