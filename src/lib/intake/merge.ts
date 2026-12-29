import type { IntakeItem, IntakeSourceFields } from "@/types/intake";
import { balloonTypeOf } from "./balloonCatalog";
import { analyzeNoturnoRows, cleanName, toNoturnoRow } from "./noturno";

// Balão de tipo do catálogo do montador (#259): não entra na fila como
// produto comum. Formatos (coração, estrela…) e temáticos: fila normal.
export function isCatalogBalloon(src: Pick<IntakeSourceFields, "family" | "name">): boolean {
  return src.family === "BALAO" && balloonTypeOf(src.name) != null;
}

// Fila de lançamento: balão do catálogo PENDENTE (ex.: devolvido à mão
// para pendentes, ou de antes da reimportação marcar) não aparece como
// produto; o estoque dele alimenta o montador de balões.
export function splitCatalogBalloons<T extends Pick<IntakeItem, "family" | "name" | "status">>(
  items: T[],
): { queue: T[]; balloons: T[] } {
  const queue: T[] = [];
  const balloons: T[] = [];
  for (const i of items) (i.status === "pendente" && isCatalogBalloon(i) ? balloons : queue).push(i);
  return { queue, balloons };
}

// Reimportação do Noturno sobre a fila existente (issue #198).
//  - Campos do Noturno são recalculados; campos da atendente (status,
//    productId) nunca são tocados.
//  - Relatório em PDF corta a descrição em 44 caracteres: se o nome novo
//    é só o começo do nome completo já salvo (vindo de um Excel), mantém
//    o completo. Assim o PDF serve pra reimportação rápida de estoque sem
//    estragar nomes.
//  - Só devolve escrita pro que mudou, pra não gastar cota do Firestore
//    regravando milhares de docs iguais.

export interface IntakeWrite {
  id: string;
  isNew: boolean;
  data: Partial<IntakeItem>;
}

export interface IntakeMergeResult {
  writes: IntakeWrite[];
  created: number;
  updated: number;
  unchanged: number;
  missing: number;
}

const SOURCE_KEYS: (keyof IntakeSourceFields)[] = [
  "sourceRef", "ean", "rawName", "name", "family", "brandRaw", "brand",
  "stock", "unitCost", "flags", "suggestedStatus", "priority", "isCoreFamily",
  "suggestedCategoryKey", "suggestedSubcategory", "suggestedType", "suggestedUnit", "packQty",
  "packEvidence", "duplicateGroup",
  "searchText", "searchTokens",
];

export function isTruncationOf(short: string, full: string): boolean {
  return short.length > 0 && short.length < full.length && full.startsWith(short);
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function mergeIntake(
  existing: Map<string, IntakeItem>,
  incoming: IntakeSourceFields[],
  complete = true,
): IntakeMergeResult {
  const result: IntakeMergeResult = {
    writes: [], created: 0, updated: 0, unchanged: 0, missing: 0,
  };
  const seen = new Set<string>();
  const uniqueIncoming: IntakeSourceFields[] = [];
  let hasTruncated = false;

  for (const src of incoming) {
    const id = src.sourceCode;
    if (seen.has(id)) continue;
    seen.add(id);
    uniqueIncoming.push(src);
    const prev = existing.get(id);
    if (prev != null && isTruncationOf(src.name, prev.name)) {
      hasTruncated = true;
    }
  }

  // Quando algum item chega com nome cortado (PDF RDPrint corta em 44 letras),
  // restauramos a descrição completa salva e recalculamos o lote inteiro em
  // analyzeNoturnoRows (#774). Recalcular o lote evita duplicado/grupo falso
  // (inclusive deslocamento de duplicateGroup em itens reais), mantém flags,
  // status sugerido, prioridade e sugestões fiéis ao nome completo e ainda
  // reflete mudanças reais de estoque, custo, marca ou referência do PDF.
  const resolvedIncoming = hasTruncated
    ? analyzeNoturnoRows(
        uniqueIncoming.map((src) => {
          const prev = existing.get(src.sourceCode);
          if (prev != null && isTruncationOf(src.name, prev.name)) {
            const fullDesc =
              prev.rawName != null && cleanName(prev.rawName) === prev.name
                ? prev.rawName
                : prev.name;
            return toNoturnoRow(src, fullDesc);
          }
          return toNoturnoRow(src);
        }),
      )
    : uniqueIncoming;

  for (let i = 0; i < uniqueIncoming.length; i++) {
    const id = uniqueIncoming[i].sourceCode;
    const next = resolvedIncoming[i];
    const prev = existing.get(id);

    if (!prev) {
      result.created++;
      result.writes.push({
        id,
        isNew: true,
        data: isCatalogBalloon(next)
          ? { ...next, id, status: "catalogo", catalogChecked: true, inLatestImport: true }
          : { ...next, id, status: "pendente", inLatestImport: true },
      });
      continue;
    }

    const changed: Partial<IntakeItem> = {};
    for (const k of SOURCE_KEYS) {
      if (!sameValue(next[k], prev[k])) {
        (changed as Record<string, unknown>)[k] = next[k];
      }
    }
    if (!prev.inLatestImport) changed.inLatestImport = true;
    // Balão do catálogo ainda não verificado (importado antes do #259):
    // marca como verificado em QUALQUER status, e só tira da fila se estava
    // pendente. Assim um pulado devolvido à mão para pendente depois não é
    // movido contra a escolha da atendente. Migração só num sentido: item
    // em "No catálogo" volta à fila só à mão ("Voltar para pendentes").
    // A regra do catálogo ficou mais estrita (temático, coração, gigante
    // não são do montador): o que estava "No catálogo" e não é mais volta
    // para a fila. "No catálogo" só é posto automaticamente, então é seguro.
    if (prev.status === "catalogo" && !isCatalogBalloon(next)) {
      changed.status = "pendente";
    }
    if (!prev.catalogChecked && isCatalogBalloon(next)) {
      changed.catalogChecked = true;
      if (prev.status === "pendente") changed.status = "catalogo";
    }

    if (Object.keys(changed).length === 0) {
      result.unchanged++;
    } else {
      result.updated++;
      result.writes.push({ id, isNew: false, data: changed });
    }
  }

  // Arquivo parcial não comprova que produtos ausentes saíram do cadastro.
  if (!complete) return result;
  for (const [id, prev] of existing) {
    if (!seen.has(id) && prev.inLatestImport) {
      result.missing++;
      result.writes.push({ id, isNew: false, data: { inLatestImport: false } });
    }
  }

  return result;
}
