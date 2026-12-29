import type { IntakeItem, IntakeSourceFields } from "@/types/intake";

/**
 * Extrai da fila pós-merge (`applyWrites(existing, merge.writes)`) os itens
 * correspondentes à importação atual, na ordem do arquivo e deduplicados por
 * `sourceCode`. Assim `surveyCatalog`, `planTaxonomy` e a prévia usam nomes
 * completos e campos reconciliados pelo `mergeIntake` em vez dos nomes
 * cortados em 44 letras do PDF.
 */
export function reconciledImportItems(
  items: IntakeSourceFields[],
  queue: Map<string, IntakeItem>,
): IntakeItem[] {
  const seen = new Set<string>();
  const out: IntakeItem[] = [];
  for (const src of items) {
    const id = src.sourceCode;
    if (seen.has(id)) continue;
    seen.add(id);
    const merged = queue.get(id);
    if (merged != null) out.push(merged);
  }
  return out;
}

/**
 * Filtra os itens reconciliados que ainda estão pendentes para a varredura de
 * taxonomia (`planTaxonomy`), com guard explícito para status legado opcional.
 */
export function pendingTaxonomyItems(reconciled: IntakeItem[]): IntakeItem[] {
  return reconciled.filter((item) => (item.status ?? "pendente") === "pendente");
}
