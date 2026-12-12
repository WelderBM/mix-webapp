import type { Product } from "@/types";
import { balloonSizeForSpec } from "@/lib/intake/publish";

// Prévia do tamanho dos balões já publicados sem `balloonSizeLabel` (#455).
// A medida sai do nome original do Noturno (intake_items/{sourceCode}) pelo
// mesmo parser da publicação. Só monta o plano; a tela do admin grava o que a
// pessoa aprovar.

export interface IntakeBalloonSource {
  name: string;
  family: string | null;
}

export interface BalloonSizeRow {
  id: string;
  name: string;
  sourceName: string;
  sizeLabel: string;
}

// Produto que a prévia precisa olhar: publicado de um item só do Noturno e
// ainda sem tamanho. Grupo (com variações) fica fora: cada cor pode ter uma
// medida e o grupo não herda a do primeiro item.
export function needsBalloonSize(p: Product): boolean {
  // Balão publicado é STANDARD_ITEM; fita e kit nem são buscados no Noturno.
  if (p.type !== "STANDARD_ITEM") return false;
  if (p.sourceCode == null || p.sourceCode === "") return false;
  if (p.balloonSizeLabel != null) return false;
  if (p.variants != null && p.variants.length > 0) return false;
  return true;
}

export function balloonSizePlan(
  products: Product[],
  intake: Record<string, IntakeBalloonSource | undefined>
): BalloonSizeRow[] {
  const rows: BalloonSizeRow[] = [];
  for (const p of products) {
    if (!p.id || !needsBalloonSize(p)) continue;
    const source = intake[p.sourceCode as string];
    if (source == null || source.family !== "BALAO") continue;
    const sizeLabel = balloonSizeForSpec(source.name);
    if (sizeLabel == null) continue;
    rows.push({ id: p.id, name: p.name, sourceName: source.name, sizeLabel });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id));
}
