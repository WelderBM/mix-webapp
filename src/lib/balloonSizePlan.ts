import type { Product } from "@/types";
import { balloonSizeForSpec } from "@/lib/intake/publish";

// Prévia do tamanho dos balões já publicados sem `balloonSizeLabel` (#455).
// A medida sai do nome original do Noturno (intake_items/{sourceCode}) pelo
// mesmo parser da publicação. Só monta o plano e decide se a gravação ainda
// vale; a tela do admin grava o que a pessoa aprovar.

export interface IntakeBalloonSource {
  name: string;
  family: string | null;
}

export interface BalloonSizeRow {
  id: string;
  name: string;
  sourceCode: string;
  sourceName: string;
  sizeLabel: string;
  ambiguous: boolean;
  ambiguityReason?: string;
}

export type BalloonSizeWriteDecision = "write" | "skip";

// Padrão de composto polegada+cm colado/pareado no Noturno ("1640 CM",
// "16 40CM", "32 75CM", "40 100CM") — alinhado ao parser de balões.
const COMPOUND_CM_RE = /\b(?:(?:16|32|40)\s?(?:40|75|100)|\d{4,})\s*CM\b/;

// Medida com unidade, sozinha ou em grupo com unidade compartilhada:
// "40 CM", "C70 CM", "9 POL", '9"', "C70-75 CM", "40 X 70 CM", "40/70 CM",
// "40 A 70 CM", "40, 70 CM". O número não pode começar colado a outro dígito
// nem logo depois de um separador decimal ("6,5" é um número só), mas pode vir
// depois de vírgula de lista ("40 CM,70 CM" são duas medidas).
const NUM = String.raw`\d+(?:[.,]\d+)?`;
const GROUP_SEP = String.raw`\s*(?:[-–—/X]|A|E|,(?=\s))\s*`;
const UNIT = String.raw`(CM(?![A-ZÀ-Ý])|["”″]|''|POL(?:EGADAS?)?\.?(?![A-ZÀ-Ý]))`;
const MEASURE_RE = new RegExp(
  String.raw`(?:(?<![A-Z\d])C)?(?<!\d)(?<!\d[.,])(${NUM}(?:${GROUP_SEP}${NUM})*)\s*${UNIT}`,
  "g"
);

interface ScannedMeasure {
  values: number[];
  isRange: boolean;
  label: string;
}

function toNumber(raw: string): number {
  return Number(raw.replace(",", "."));
}

function formatMeasureNumber(raw: string): string {
  const n = toNumber(raw);
  return Number.isFinite(n) ? String(n).replace(".", ",") : raw.replace(".", ",");
}

function scanMeasures(text: string): ScannedMeasure[] {
  const upper = text.toUpperCase().replace(/\s+/g, " ");
  const found: ScannedMeasure[] = [];
  for (const m of upper.matchAll(MEASURE_RE)) {
    const nums = m[1].match(/\d+(?:[.,]\d+)?/g) ?? [];
    const isCm = m[2].startsWith("CM");
    const isRange = /[-–—]/.test(m[1]);
    const joined = nums.map(formatMeasureNumber).join(isRange ? "–" : " x ");
    found.push({
      values: nums.map(toNumber),
      isRange,
      label: isCm ? `${joined} cm` : `${joined}"`,
    });
  }
  return found;
}

function canonicalizeSizeLabel(sizeLabel: string): string {
  const trimmed = sizeLabel.trim();
  const range = /^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*cm$/i.exec(trimmed);
  if (range) return `${formatMeasureNumber(range[1])}–${formatMeasureNumber(range[2])} cm`;
  const cm = /^(\d+(?:[.,]\d+)?)\s*cm$/i.exec(trimmed);
  if (cm) return `${formatMeasureNumber(cm[1])} cm`;
  const inch = /^(\d+(?:[.,]\d+)?)"$/.exec(trimmed);
  if (inch) return `${formatMeasureNumber(inch[1])}"`;
  return trimmed.toLowerCase();
}

// "0 cm" ("BALAO ... 00 CM") não é medida: nunca vira proposta.
export function isPositiveSizeLabel(sizeLabel: string): boolean {
  const nums = sizeLabel.match(/\d+(?:[.,]\d+)?/g);
  return nums != null && nums.every((n) => toNumber(n) > 0);
}

// Avalia se a medida proposta pelo nome do Noturno (e comparada ao nome atual
// do produto) exige conferência humana antes de gravar. Duplicidade de
// `sourceCode` entre produtos é checada no plano completo (`balloonSizePlan`).
export function balloonSizeAmbiguityReason(
  sourceName: string,
  sizeLabel: string,
  productName?: string
): string | undefined {
  const reasons: string[] = [];
  const upperSource = sourceName.toUpperCase().replace(/\s+/g, " ").trim();
  const proposed = canonicalizeSizeLabel(sizeLabel);
  const sourceMeasures = scanMeasures(sourceName);
  const sourceGroup = sourceMeasures.find((m) => m.values.length > 1);

  if (sizeLabel.includes("–") || sizeLabel.includes("-") || sourceGroup?.isRange === true) {
    reasons.push("faixa de medidas, não um tamanho único");
  } else if (COMPOUND_CM_RE.test(upperSource)) {
    reasons.push("números colados no nome do Noturno");
  } else if (sourceGroup != null) {
    reasons.push(`mais de uma medida junta no nome do Noturno (${sourceGroup.label})`);
  } else {
    if (!sourceMeasures.some((m) => m.label === proposed)) {
      reasons.push("medida inferida sem unidade no Noturno");
    }
    // O parser fica com uma das medidas; outra, diferente, no mesmo nome
    // ("40 CM,70 CM", "9 POL 23CM") deixa a proposta em dúvida.
    const otherInSource = sourceMeasures.find((m) => m.label !== proposed);
    if (otherInSource != null) {
      reasons.push(`nome do Noturno traz outra medida (${otherInSource.label})`);
    }
  }

  if (productName != null) {
    const productMeasures = scanMeasures(productName);
    const productGroup = productMeasures.find((m) => m.values.length > 1);
    const conflicting = productMeasures.find((m) => m.values.length === 1 && m.label !== proposed);
    if (productGroup != null) {
      reasons.push(`nome atual traz mais de uma medida (${productGroup.label})`);
    } else if (conflicting != null) {
      reasons.push(`nome atual traz outra medida (${conflicting.label})`);
    }
  }

  return reasons.length > 0 ? reasons.join("; ") : undefined;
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

// Decisão pura usada dentro da transação de gravação (TOCTOU): só grava se
// produto e item do Noturno relidos ao vivo continuarem batendo com a linha
// aprovada na prévia. Qualquer mudança em outra sessão resulta em "skip".
// Os nomes entram na comparação porque a ambiguidade mostrada à pessoa sai
// deles: nome mudado é proposta que ela não viu.
export function balloonSizeWriteDecision(
  row: Pick<BalloonSizeRow, "id" | "name" | "sourceCode" | "sourceName" | "sizeLabel">,
  product: Product | null | undefined,
  intake: IntakeBalloonSource | null | undefined
): BalloonSizeWriteDecision {
  if (product == null || intake == null) return "skip";
  if (product.id !== row.id) return "skip";
  if (!needsBalloonSize(product)) return "skip";
  if (product.sourceCode !== row.sourceCode) return "skip";
  if (product.name !== row.name) return "skip";
  if (intake.family !== "BALAO") return "skip";
  if (typeof intake.name !== "string") return "skip";
  if (intake.name !== row.sourceName) return "skip";
  if (!isPositiveSizeLabel(row.sizeLabel)) return "skip";
  if (balloonSizeForSpec(intake.name) !== row.sizeLabel) return "skip";
  return "write";
}

// --- Aprovação vinculada à proposta conferida (revisão cruzada do #603) ---
//
// A marcação vale para a proposta exata que a pessoa viu: produto, código,
// nomes, tamanho e a classificação de ambiguidade. Se qualquer um mudar com o
// diálogo aberto, a marcação positiva deixa de valer e a linha volta
// desmarcada até ser marcada de novo. Desmarcar é sempre preservado.

export interface BalloonSizeApproval {
  key: string;
  value: boolean;
}

export type BalloonSizeApprovals = Record<string, BalloonSizeApproval | undefined>;

export function balloonSizeRowKey(row: BalloonSizeRow): string {
  return JSON.stringify([
    row.id,
    row.sourceCode,
    row.name,
    row.sourceName,
    row.sizeLabel,
    row.ambiguous,
    row.ambiguityReason ?? null,
  ]);
}

export function balloonSizeRowChecked(
  row: BalloonSizeRow,
  approval: BalloonSizeApproval | undefined
): boolean {
  // Linha que acabou de aparecer: padrão pela ambiguidade (o registro do que
  // foi exibido entra logo em seguida, por `balloonSizeSeedApprovals`).
  if (approval == null) return !row.ambiguous;
  if (!approval.value) return false;
  return approval.key === balloonSizeRowKey(row);
}

// Marcação positiva que perdeu a validade porque a proposta mudou.
export function balloonSizeApprovalStale(
  row: BalloonSizeRow,
  approval: BalloonSizeApproval | undefined
): boolean {
  return approval != null && approval.value && approval.key !== balloonSizeRowKey(row);
}

// Registra o padrão de cada linha nova com a identidade exibida. Devolve o
// mesmo objeto quando não há linha nova (sem render extra).
export function balloonSizeSeedApprovals(
  plan: BalloonSizeRow[],
  approvals: BalloonSizeApprovals
): BalloonSizeApprovals {
  let next: BalloonSizeApprovals | null = null;
  for (const row of plan) {
    if (approvals[row.id] != null) continue;
    if (next == null) next = { ...approvals };
    next[row.id] = { key: balloonSizeRowKey(row), value: !row.ambiguous };
  }
  return next ?? approvals;
}

// Antes de cada transação pendente: a linha congelada no clique ainda é a
// mesma do plano atual (sem duplicidade nova, nomes iguais) e continua
// marcada? Se não, pula sem gravar.
export function balloonSizePendingStillValid(
  target: BalloonSizeRow,
  currentPlan: BalloonSizeRow[],
  approvals: BalloonSizeApprovals
): boolean {
  const current = currentPlan.find((r) => r.id === target.id);
  if (current == null) return false;
  if (balloonSizeRowKey(current) !== balloonSizeRowKey(target)) return false;
  return balloonSizeRowChecked(current, approvals[current.id]);
}

export function balloonSizePlan(
  products: Product[],
  intake: Record<string, IntakeBalloonSource | undefined>
): BalloonSizeRow[] {
  const drafts: Array<{
    id: string;
    name: string;
    sourceCode: string;
    sourceName: string;
    sizeLabel: string;
  }> = [];
  const codeCounts = new Map<string, number>();

  for (const p of products) {
    if (!p.id || !needsBalloonSize(p)) continue;
    const sourceCode = p.sourceCode as string;
    const source = intake[sourceCode];
    if (source == null || source.family !== "BALAO") continue;
    const sizeLabel = balloonSizeForSpec(source.name);
    if (sizeLabel == null || !isPositiveSizeLabel(sizeLabel)) continue;
    drafts.push({ id: p.id, name: p.name, sourceCode, sourceName: source.name, sizeLabel });
    codeCounts.set(sourceCode, (codeCounts.get(sourceCode) ?? 0) + 1);
  }

  const rows: BalloonSizeRow[] = drafts.map((d) => {
    const reasons: string[] = [];
    const nameReason = balloonSizeAmbiguityReason(d.sourceName, d.sizeLabel, d.name);
    if (nameReason != null) reasons.push(nameReason);
    if ((codeCounts.get(d.sourceCode) ?? 0) > 1) {
      reasons.push("mesmo código do Noturno em mais de um produto");
    }
    const ambiguityReason = reasons.length > 0 ? reasons.join("; ") : undefined;
    return {
      ...d,
      ambiguous: ambiguityReason != null,
      ...(ambiguityReason != null ? { ambiguityReason } : {}),
    };
  });

  return rows.sort((a, b) => a.name.localeCompare(b.name, "pt-BR") || a.id.localeCompare(b.id));
}
