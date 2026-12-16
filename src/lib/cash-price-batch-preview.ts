// Lógica pura de prévia/simulação do lote de preços à vista (#521, fatia 1 — #782).
//
// Contrato de referência (#520):
// - Preço à vista é valor fechado exato por produto/variante, separado de `originalPrice`.
// - Rolo fechado (`closed_roll`), metro (`meter`) e unidade comum (`unit`) nunca são
//   misturados nem derivados um do outro.
// - A proposta é sempre opção manual de ferramenta acionada pelo dono (valor fixo,
//   redução em reais ou redução percentual), nunca política automática nem desconto
//   global implícito.
// - Este módulo é 100% puro, sem UI, sem Firestore, sem persistência e sem mutação da entrada.
//
// Regra determinística de precisão monetária e arredondamento (BRL / centavos inteiros):
// - Todo valor monetário de entrada em reais (`regularPrice`, `previousCashPrice`,
//   `currentCashPrice`, `currentRegularPrice`, `fixedPrice`, `amountReduction`) deve ser
//   múltiplo exato de centavo (R$ 0,01). Frações de centavo (ex.: `12.345`, `0.005`, `10.001`)
//   são REJEITADAS com motivo explícito, sem arredondamento silencioso.
// - Para evitar falsos positivos causados por ruído binário IEEE-754 (ex.: `0.1 + 0.2`,
//   `19.99 - 2`, `10.1 - 10.09`, `0.29`), a validação quantiza em centavos inteiros com
//   tolerância estrita (`max(1e-9, |centavos| * Number.EPSILON * 16)`, até R$ 100.000.000,00)
//   e rejeita qualquer valor estritamente positivo menor que 1 centavo.
// - Valor fixo (`fixedPrice`): preservado exatamente nos centavos informados (sem arredondar).
// - Redução em reais (`amountReduction`): subtração inteira exata em centavos (`regular - amount`).
// - Redução percentual (`percentReduction`): arredondamento determinístico meio-para-cima
//   (half-up) em centavos (2 casas decimais, R$ 0,01), usando aritmética inteira exata
//   para evitar erro binário de ponto flutuante (ex.: 10,05 com 10% -> 9,045 -> 9,05;
//   2,01 com 50% -> 1,005 -> 1,01; 33,33 com 15% -> 28,3305 -> 28,33).

export type CashPriceBatchUnit = "closed_roll" | "meter" | "unit";

export const CASH_PRICE_BATCH_UNITS: readonly CashPriceBatchUnit[] = [
  "closed_roll",
  "meter",
  "unit",
] as const;

export const CASH_PRICE_BATCH_UNIT_LABELS: Readonly<
  Record<CashPriceBatchUnit, string>
> = {
  closed_roll: "Rolo fechado",
  meter: "Metro",
  unit: "Unidade",
};

export type CashPriceBatchProposalMode =
  | "fixed"
  | "amount_reduction"
  | "percent_reduction";

export interface CashPriceBatchProposal {
  readonly fixedPrice?: number | null;
  readonly amountReduction?: number | null;
  readonly percentReduction?: number | null;
}

export interface CashPriceBatchItemInput {
  /** Identificador único do alvo no lote (produto ou par produto/variante). */
  readonly id: string;
  /** Identificação legível do produto/variante para prévia e registro auditável. */
  readonly label: string;
  /**
   * Identificador do produto base.
   * Obrigatório quando `variantId` estiver preenchido; quando omitido em produto sem variante, usa `id`.
   */
  readonly productId?: string | null;
  /** Identificador da variante, quando o alvo for uma variação específica. */
  readonly variantId?: string | null;
  /** Unidade comercial do item; rolo fechado e metro nunca derivam um do outro. */
  readonly unit: CashPriceBatchUnit;
  /** Preço regular atual em reais, múltiplo exato de centavo (somente leitura; nunca alterado). */
  readonly regularPrice: number | null | undefined;
  /** Preço à vista anterior esperado na leitura inicial (`null`/`undefined` = ausente). */
  readonly previousCashPrice?: number | null;
  /**
   * Preço à vista atual relido antes da aplicação para detecção de conflito de concorrência.
   * Quando a propriedade está presente (inclusive com `null` ou `undefined`), é comparada com
   * `previousCashPrice`; se mudou ou vier inválido/com fração de centavo, marca conflito e exclui do lote.
   */
  readonly currentCashPrice?: number | null;
  /**
   * Preço regular atual relido antes da aplicação (opcional).
   * Quando a propriedade está presente e diverge de `regularPrice` (ou vier inválido), marca conflito de concorrência.
   */
  readonly currentRegularPrice?: number | null;
}

export interface CashPriceBatchPreviewInput {
  readonly items: readonly CashPriceBatchItemInput[];
  readonly selectedIds: readonly string[] | ReadonlySet<string>;
  readonly proposal: CashPriceBatchProposal | null | undefined;
}

export type CashPriceBatchItemStatus =
  | "valid"
  | "invalid"
  | "conflict"
  | "unselected";

export type CashPriceBatchReasonCode =
  | "not_selected"
  | "invalid_item_id"
  | "duplicate_item_id"
  | "invalid_product_id"
  | "invalid_item_label"
  | "invalid_unit"
  | "invalid_regular_price"
  | "invalid_previous_cash_price"
  | "concurrency_conflict"
  | "missing_proposal"
  | "conflicting_proposal"
  | "invalid_fixed_price"
  | "invalid_amount_reduction"
  | "invalid_percent_reduction"
  | "proposed_price_not_positive"
  | "proposed_price_not_less_than_regular";

export interface CashPriceBatchPreviewItem {
  readonly id: string;
  readonly productId: string;
  readonly variantId: string | null;
  readonly label: string;
  readonly unit: CashPriceBatchUnit | null;
  readonly selected: boolean;
  readonly applicable: boolean;
  readonly status: CashPriceBatchItemStatus;
  readonly reasonCode: CashPriceBatchReasonCode | null;
  readonly reasonMessage: string | null;
  readonly regularPrice: number | null;
  readonly previousCashPrice: number | null;
  readonly currentCashPrice: number | null;
  readonly proposedCashPrice: number | null;
  readonly savings: number | null;
}

export interface CashPriceBatchAuditEntry {
  readonly id: string;
  readonly productId: string;
  readonly variantId: string | null;
  readonly label: string;
  readonly unit: CashPriceBatchUnit;
  readonly regularPrice: number;
  readonly beforeCashPrice: number | null;
  readonly afterCashPrice: number;
  readonly savings: number;
}

export interface CashPriceBatchSummary {
  readonly totalItems: number;
  readonly selectedCount: number;
  readonly validCount: number;
  readonly invalidCount: number;
  readonly conflictCount: number;
  readonly unselectedCount: number;
  /**
   * Soma das reduções unitárias de todos os itens aplicáveis no lote.
   * Para evitar misturar unidades comerciais distintas, prefira `totalSavingsByUnit`.
   */
  readonly totalSavings: number;
  /** Soma das reduções unitárias separada por unidade comercial (`closed_roll`, `meter`, `unit`). */
  readonly totalSavingsByUnit: Readonly<Record<CashPriceBatchUnit, number>>;
  readonly applicableCountByUnit: Readonly<Record<CashPriceBatchUnit, number>>;
}

export interface CashPriceBatchAuditRecord {
  readonly proposalMode: CashPriceBatchProposalMode | null;
  /** Valor numérico válido da proposta aplicada (`fixedPrice`, `amountReduction` ou `percentReduction`), ou `null` se ausente/inválida. */
  readonly proposalValue: number | null;
  readonly entries: readonly CashPriceBatchAuditEntry[];
  readonly summary: CashPriceBatchSummary;
}

export interface CashPriceBatchPreviewResult {
  readonly proposalMode: CashPriceBatchProposalMode | null;
  readonly items: readonly CashPriceBatchPreviewItem[];
  /** IDs presentes em `selectedIds` que não corresponderam a nenhum item na lista de entrada. */
  readonly unmatchedSelectedIds: readonly string[];
  readonly auditRecord: CashPriceBatchAuditRecord;
  readonly summary: CashPriceBatchSummary;
}

interface ParsedDecimal {
  readonly int: number;
  readonly scale: number;
}

type ExactCentsParseResult =
  | { readonly ok: true; readonly cents: number }
  | {
      readonly ok: false;
      readonly error:
        | "not_finite"
        | "negative"
        | "not_positive"
        | "out_of_range"
        | "fractional_cent";
    };

type OptionalPriceSnapshot =
  | { readonly kind: "absent" }
  | { readonly kind: "number"; readonly cents: number; readonly value: number }
  | {
      readonly kind: "invalid";
      readonly reason:
        | "not_finite_or_negative"
        | "out_of_range"
        | "fractional_cent";
    };

type ResolvedProposal =
  | {
      readonly ok: true;
      readonly mode: "fixed";
      readonly cents: number;
      readonly value: number;
    }
  | {
      readonly ok: true;
      readonly mode: "amount_reduction";
      readonly cents: number;
      readonly value: number;
    }
  | {
      readonly ok: true;
      readonly mode: "percent_reduction";
      readonly value: number;
    }
  | {
      readonly ok: false;
      readonly mode: CashPriceBatchProposalMode | null;
      readonly reasonCode: CashPriceBatchReasonCode;
      readonly reasonMessage: string;
    };

/**
 * Tolerância determinística em centavos para absorver exclusivamente ruído binário
 * IEEE-754 (ex.: `0.1 + 0.2`, `10.1 - 10.09`, `19.99 - 2`, `0.29 * 100`), mantendo
 * rejeição estrita de frações reais de centavo (ex.: `12.345`, `0.005`, `10.001`).
 */
const CENT_FLOAT_ABS_TOLERANCE = 1e-9;

/**
 * Teto seguro em centavos (R$ 100.000.000,00) que garante precisão sub-milésimo de
 * centavo em IEEE-754 e evita overflow nas multiplicações inteiras de percentual.
 */
const MAX_EXACT_MONETARY_CENTS = 10_000_000_000;

export function isCashPriceBatchUnit(
  value: unknown
): value is CashPriceBatchUnit {
  return value === "closed_roll" || value === "meter" || value === "unit";
}

function centsToReais(cents: number): number {
  return cents === 0 ? 0 : cents / 100;
}

function parseExactCents(
  value: unknown,
  options: { readonly allowZero: boolean }
): ExactCentsParseResult {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { ok: false, error: "not_finite" };
  }
  if (value < 0) {
    return {
      ok: false,
      error: options.allowZero ? "negative" : "not_positive",
    };
  }
  if (value === 0) {
    return options.allowZero
      ? { ok: true, cents: 0 }
      : { ok: false, error: "not_positive" };
  }

  const scaled = value * 100;
  const roundedCents = Math.round(scaled);
  if (
    !Number.isSafeInteger(roundedCents) ||
    roundedCents > MAX_EXACT_MONETARY_CENTS
  ) {
    return { ok: false, error: "out_of_range" };
  }

  // Qualquer número estritamente positivo que arredondaria para 0 centavos
  // (ex.: 0.001, 0.004, 1e-12) tem fração de centavo e não pode virar 0.
  if (roundedCents <= 0) {
    return { ok: false, error: "fractional_cent" };
  }

  const tolerance = Math.max(
    CENT_FLOAT_ABS_TOLERANCE,
    Math.abs(roundedCents) * Number.EPSILON * 16
  );
  if (Math.abs(scaled - roundedCents) > tolerance) {
    return { ok: false, error: "fractional_cent" };
  }

  return { ok: true, cents: roundedCents };
}

function classifyOptionalPrice(value: unknown): OptionalPriceSnapshot {
  if (value == null) {
    return { kind: "absent" };
  }
  const parsed = parseExactCents(value, { allowZero: true });
  if (parsed.ok) {
    return {
      kind: "number",
      cents: parsed.cents,
      value: centsToReais(parsed.cents),
    };
  }
  if (parsed.error === "fractional_cent") {
    return { kind: "invalid", reason: "fractional_cent" };
  }
  if (parsed.error === "out_of_range") {
    return { kind: "invalid", reason: "out_of_range" };
  }
  return { kind: "invalid", reason: "not_finite_or_negative" };
}

function parseNonNegativeDecimal(value: number): ParsedDecimal | null {
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  if (value === 0) {
    return { int: 0, scale: 0 };
  }

  const raw = value.toString();
  const [mantissa, expStr] = raw.split(/[eE]/);
  const exponent = expStr != null ? Number.parseInt(expStr, 10) : 0;
  if (!Number.isFinite(exponent)) {
    return null;
  }

  const parts = mantissa.split(".");
  const intPart = parts[0] != null ? parts[0] : "";
  const fracPart = parts[1] != null ? parts[1] : "";
  let digits = `${intPart}${fracPart}`;
  let scale = fracPart.length - exponent;

  if (scale < 0) {
    if (-scale > 15) {
      return null;
    }
    digits = `${digits}${"0".repeat(-scale)}`;
    scale = 0;
  }

  while (scale > 0 && digits.endsWith("0")) {
    digits = digits.slice(0, -1);
    scale -= 1;
  }

  digits = digits.replace(/^0+/, "");
  if (digits.length === 0) {
    return { int: 0, scale: 0 };
  }

  const intVal = Number(digits);
  if (!Number.isSafeInteger(intVal)) {
    return null;
  }
  return { int: intVal, scale };
}

function calculatePercentReducedCashPriceCents(
  regularCents: number,
  percentReduction: number
): number | null {
  if (
    !Number.isSafeInteger(regularCents) ||
    regularCents <= 0 ||
    regularCents > MAX_EXACT_MONETARY_CENTS ||
    typeof percentReduction !== "number" ||
    !Number.isFinite(percentReduction) ||
    percentReduction <= 0 ||
    percentReduction >= 100
  ) {
    return null;
  }

  const parsedPercent = parseNonNegativeDecimal(percentReduction);

  if (parsedPercent != null && parsedPercent.scale <= 10) {
    const percentFactor = 10 ** parsedPercent.scale;
    const complement = 100 * percentFactor - parsedPercent.int;
    const denom = 100 * percentFactor;
    const numerator = regularCents * complement;

    if (
      Number.isSafeInteger(complement) &&
      Number.isSafeInteger(denom) &&
      Number.isSafeInteger(numerator) &&
      numerator <= Math.floor((Number.MAX_SAFE_INTEGER - denom) / 2) &&
      denom <= Math.floor(Number.MAX_SAFE_INTEGER / 2)
    ) {
      return Math.floor((numerator * 2 + denom) / (denom * 2));
    }
  }

  const rawCents = (regularCents * (100 - percentReduction)) / 100;
  return Math.floor(rawCents + 0.5 + 1e-12);
}

/**
 * Arredondamento monetário determinístico meio-para-cima (half-up) em centavos
 * (R$ 0,01) para redução percentual sobre um preço regular positivo em centavos exatos.
 */
export function calculatePercentReducedCashPrice(
  regularPrice: number,
  percentReduction: number
): number {
  const parsedRegular = parseExactCents(regularPrice, { allowZero: false });
  if (!parsedRegular.ok) {
    return Number.NaN;
  }

  const cents = calculatePercentReducedCashPriceCents(
    parsedRegular.cents,
    percentReduction
  );
  if (cents == null) {
    return Number.NaN;
  }
  return cents <= 0 ? 0 : centsToReais(cents);
}

function resolveProposal(
  proposal: CashPriceBatchProposal | null | undefined
): ResolvedProposal {
  if (proposal == null || typeof proposal !== "object") {
    return {
      ok: false,
      mode: null,
      reasonCode: "missing_proposal",
      reasonMessage: "Proposta de preço à vista ausente.",
    };
  }

  const hasFixed = proposal.fixedPrice != null;
  const hasAmount = proposal.amountReduction != null;
  const hasPercent = proposal.percentReduction != null;
  const activeCount =
    (hasFixed ? 1 : 0) + (hasAmount ? 1 : 0) + (hasPercent ? 1 : 0);

  if (activeCount === 0) {
    return {
      ok: false,
      mode: null,
      reasonCode: "missing_proposal",
      reasonMessage:
        "Proposta de preço à vista ausente: informe valor fixo, redução em reais ou redução percentual.",
    };
  }

  if (activeCount > 1) {
    return {
      ok: false,
      mode: null,
      reasonCode: "conflicting_proposal",
      reasonMessage:
        "Proposta conflitante: informe apenas uma opção por lote (valor fixo, redução em reais ou redução percentual).",
    };
  }

  if (hasFixed) {
    const parsedFixed = parseExactCents(proposal.fixedPrice, {
      allowZero: false,
    });
    if (!parsedFixed.ok) {
      if (parsedFixed.error === "not_positive") {
        return {
          ok: false,
          mode: "fixed",
          reasonCode: "proposed_price_not_positive",
          reasonMessage: "Preço à vista proposto deve ser maior que zero.",
        };
      }
      if (parsedFixed.error === "fractional_cent") {
        return {
          ok: false,
          mode: "fixed",
          reasonCode: "invalid_fixed_price",
          reasonMessage:
            "Valor fixo proposto inválido: possui fração de centavo (informe múltiplo exato de R$ 0,01).",
        };
      }
      if (parsedFixed.error === "out_of_range") {
        return {
          ok: false,
          mode: "fixed",
          reasonCode: "invalid_fixed_price",
          reasonMessage:
            "Valor fixo proposto inválido: excede o limite monetário suportado.",
        };
      }
      return {
        ok: false,
        mode: "fixed",
        reasonCode: "invalid_fixed_price",
        reasonMessage:
          "Valor fixo proposto inválido: informe um número finito.",
      };
    }
    return {
      ok: true,
      mode: "fixed",
      cents: parsedFixed.cents,
      value: centsToReais(parsedFixed.cents),
    };
  }

  if (hasAmount) {
    const parsedAmount = parseExactCents(proposal.amountReduction, {
      allowZero: false,
    });
    if (!parsedAmount.ok) {
      if (parsedAmount.error === "fractional_cent") {
        return {
          ok: false,
          mode: "amount_reduction",
          reasonCode: "invalid_amount_reduction",
          reasonMessage:
            "Redução em reais inválida: possui fração de centavo (informe múltiplo exato de R$ 0,01).",
        };
      }
      if (parsedAmount.error === "out_of_range") {
        return {
          ok: false,
          mode: "amount_reduction",
          reasonCode: "invalid_amount_reduction",
          reasonMessage:
            "Redução em reais inválida: excede o limite monetário suportado.",
        };
      }
      return {
        ok: false,
        mode: "amount_reduction",
        reasonCode: "invalid_amount_reduction",
        reasonMessage:
          "Redução em reais inválida: informe um número finito maior que zero.",
      };
    }
    return {
      ok: true,
      mode: "amount_reduction",
      cents: parsedAmount.cents,
      value: centsToReais(parsedAmount.cents),
    };
  }

  const percent = proposal.percentReduction;
  if (
    typeof percent !== "number" ||
    !Number.isFinite(percent) ||
    percent <= 0 ||
    percent >= 100
  ) {
    return {
      ok: false,
      mode: "percent_reduction",
      reasonCode: "invalid_percent_reduction",
      reasonMessage:
        "Redução percentual inválida: informe um número finito maior que 0% e menor que 100%.",
    };
  }

  return {
    ok: true,
    mode: "percent_reduction",
    value: percent,
  };
}

function detectConcurrencyConflict(
  item: CashPriceBatchItemInput,
  previousSnapshot: OptionalPriceSnapshot,
  regularCents: number
): {
  readonly conflicted: boolean;
  readonly currentCashPrice: number | null;
  readonly reasonMessage: string | null;
} {
  const hasCurrentCashProp = Object.prototype.hasOwnProperty.call(
    item,
    "currentCashPrice"
  );
  const hasCurrentRegularProp = Object.prototype.hasOwnProperty.call(
    item,
    "currentRegularPrice"
  );

  const fallbackCashPrice =
    previousSnapshot.kind === "number" ? previousSnapshot.value : null;

  let currentCashPrice: number | null = fallbackCashPrice;
  let cashChanged = false;

  if (hasCurrentCashProp) {
    const currentCashSnapshot = classifyOptionalPrice(item.currentCashPrice);
    if (currentCashSnapshot.kind === "invalid") {
      currentCashPrice = null;
      cashChanged = true;
    } else {
      currentCashPrice =
        currentCashSnapshot.kind === "number"
          ? currentCashSnapshot.value
          : null;
      if (previousSnapshot.kind !== currentCashSnapshot.kind) {
        cashChanged = true;
      } else if (
        previousSnapshot.kind === "number" &&
        currentCashSnapshot.kind === "number" &&
        previousSnapshot.cents !== currentCashSnapshot.cents
      ) {
        cashChanged = true;
      }
    }
  }

  let regularChanged = false;
  if (hasCurrentRegularProp) {
    const parsedCurrentRegular = parseExactCents(item.currentRegularPrice, {
      allowZero: false,
    });
    if (
      !parsedCurrentRegular.ok ||
      parsedCurrentRegular.cents !== regularCents
    ) {
      regularChanged = true;
    }
  }

  if (cashChanged && regularChanged) {
    return {
      conflicted: true,
      currentCashPrice,
      reasonMessage:
        "Conflito de concorrência: preço regular e preço à vista mudaram desde a leitura inicial; item não será sobrescrito.",
    };
  }

  if (cashChanged) {
    return {
      conflicted: true,
      currentCashPrice,
      reasonMessage:
        "Conflito de concorrência: preço à vista mudou desde a leitura inicial; item não será sobrescrito.",
    };
  }

  if (regularChanged) {
    return {
      conflicted: true,
      currentCashPrice,
      reasonMessage:
        "Conflito de concorrência: preço regular mudou desde a leitura inicial; item não será sobrescrito.",
    };
  }

  return {
    conflicted: false,
    currentCashPrice,
    reasonMessage: null,
  };
}

function buildSelectedIdList(
  selectedIds: readonly string[] | ReadonlySet<string> | null | undefined
): readonly string[] {
  if (
    selectedIds == null ||
    typeof (selectedIds as Iterable<unknown>)[Symbol.iterator] !== "function"
  ) {
    return [];
  }
  const seen = new Set<string>();
  const list: string[] = [];
  for (const id of selectedIds) {
    if (typeof id === "string" && !seen.has(id)) {
      seen.add(id);
      list.push(id);
    }
  }
  return list;
}

function resolveProductId(
  item: CashPriceBatchItemInput,
  variantId: string | null
): string {
  if (typeof item.productId === "string" && item.productId.trim().length > 0) {
    return item.productId;
  }
  if (variantId != null) {
    return "";
  }
  return typeof item.id === "string" ? item.id : "";
}

function resolveVariantId(item: CashPriceBatchItemInput): string | null {
  if (typeof item.variantId === "string" && item.variantId.trim().length > 0) {
    return item.variantId;
  }
  return null;
}

/**
 * Gera a prévia/simulação pura de um lote de preços à vista, sem qualquer escrita
 * ou mutação dos objetos de entrada.
 */
export function buildCashPriceBatchPreview(
  input: CashPriceBatchPreviewInput
): CashPriceBatchPreviewResult {
  const safeInput =
    input != null && typeof input === "object" ? input : null;
  const rawItems: readonly CashPriceBatchItemInput[] =
    safeInput != null && Array.isArray(safeInput.items) ? safeInput.items : [];
  const selectedIdList = buildSelectedIdList(
    safeInput != null ? safeInput.selectedIds : null
  );
  const selectedIdSet = new Set<string>(selectedIdList);
  const resolvedProposal = resolveProposal(
    safeInput != null ? safeInput.proposal : null
  );

  // Conta ocorrências de cada id válido na entrada para detectar duplicidade no lote.
  const idOccurrences = new Map<string, number>();
  for (const item of rawItems) {
    if (
      item != null &&
      typeof item === "object" &&
      typeof item.id === "string" &&
      item.id.trim().length > 0
    ) {
      const current = idOccurrences.get(item.id);
      idOccurrences.set(item.id, current != null ? current + 1 : 1);
    }
  }

  const matchedSelectedIds = new Set<string>();
  const previewItems: CashPriceBatchPreviewItem[] = [];
  const auditEntries: CashPriceBatchAuditEntry[] = [];

  let selectedCount = 0;
  let validCount = 0;
  let invalidCount = 0;
  let conflictCount = 0;
  let unselectedCount = 0;
  let totalSavingsCents = 0;

  const applicableCountByUnit: Record<CashPriceBatchUnit, number> = {
    closed_roll: 0,
    meter: 0,
    unit: 0,
  };

  const savingsCentsByUnit: Record<CashPriceBatchUnit, number> = {
    closed_roll: 0,
    meter: 0,
    unit: 0,
  };

  for (const item of rawItems) {
    const isObjectItem = item != null && typeof item === "object";
    const rawId = isObjectItem && typeof item.id === "string" ? item.id : "";
    const hasValidId = rawId.trim().length > 0;
    const variantId = isObjectItem ? resolveVariantId(item) : null;
    const productId = isObjectItem ? resolveProductId(item, variantId) : "";
    const label =
      isObjectItem && typeof item.label === "string" ? item.label : "";
    const unit: CashPriceBatchUnit | null =
      isObjectItem && isCashPriceBatchUnit(item.unit) ? item.unit : null;

    const parsedRegular: ExactCentsParseResult = isObjectItem
      ? parseExactCents(item.regularPrice, { allowZero: false })
      : { ok: false, error: "not_finite" };
    const regularPrice: number | null = parsedRegular.ok
      ? centsToReais(parsedRegular.cents)
      : null;

    const previousSnapshot: OptionalPriceSnapshot = isObjectItem
      ? classifyOptionalPrice(item.previousCashPrice)
      : { kind: "absent" };
    const previousCashPrice: number | null =
      previousSnapshot.kind === "number" ? previousSnapshot.value : null;

    const hasCurrentCashProp =
      isObjectItem &&
      Object.prototype.hasOwnProperty.call(item, "currentCashPrice");
    const currentCashSnapshot = hasCurrentCashProp
      ? classifyOptionalPrice(item.currentCashPrice)
      : previousSnapshot;
    const displayCurrentCashPrice: number | null =
      currentCashSnapshot.kind === "number" ? currentCashSnapshot.value : null;

    const isSelected = isObjectItem && selectedIdSet.has(rawId);

    // 1. Seleção explícita: item fora da seleção nunca entra no lote nem no registro.
    if (!isSelected) {
      unselectedCount += 1;
      previewItems.push({
        id: rawId,
        productId,
        variantId,
        label,
        unit,
        selected: false,
        applicable: false,
        status: "unselected",
        reasonCode: "not_selected",
        reasonMessage: "Item fora da seleção explícita.",
        regularPrice,
        previousCashPrice,
        currentCashPrice: displayCurrentCashPrice,
        proposedCashPrice: null,
        savings: null,
      });
      continue;
    }

    matchedSelectedIds.add(rawId);
    selectedCount += 1;

    const pushInvalid = (
      reasonCode: CashPriceBatchReasonCode,
      reasonMessage: string
    ) => {
      invalidCount += 1;
      previewItems.push({
        id: rawId,
        productId,
        variantId,
        label,
        unit,
        selected: true,
        applicable: false,
        status: "invalid",
        reasonCode,
        reasonMessage,
        regularPrice,
        previousCashPrice,
        currentCashPrice: displayCurrentCashPrice,
        proposedCashPrice: null,
        savings: null,
      });
    };

    // 2. Validação estrutural do item selecionado.
    if (!hasValidId) {
      pushInvalid(
        "invalid_item_id",
        "Identificador do item ausente ou vazio."
      );
      continue;
    }
    const occurrences = idOccurrences.get(rawId);
    if (occurrences != null && occurrences > 1) {
      pushInvalid(
        "duplicate_item_id",
        "Identificador duplicado no lote; cada produto/variante deve aparecer uma única vez."
      );
      continue;
    }

    if (variantId != null && productId.trim().length === 0) {
      pushInvalid(
        "invalid_product_id",
        "Item de variante exige productId explícito do produto base."
      );
      continue;
    }

    if (label.trim().length === 0) {
      pushInvalid(
        "invalid_item_label",
        "Identificação legível do item ausente ou vazia."
      );
      continue;
    }

    if (unit == null) {
      pushInvalid(
        "invalid_unit",
        "Unidade do item inválida (esperado rolo fechado, metro ou unidade)."
      );
      continue;
    }

    if (!parsedRegular.ok || regularPrice == null) {
      const message =
        !parsedRegular.ok && parsedRegular.error === "fractional_cent"
          ? "Preço regular inválido: possui fração de centavo (esperado múltiplo exato de R$ 0,01)."
          : !parsedRegular.ok && parsedRegular.error === "out_of_range"
            ? "Preço regular inválido: excede o limite monetário suportado."
            : "Preço regular ausente ou inválido (deve ser número finito maior que zero em centavos exatos).";
      pushInvalid("invalid_regular_price", message);
      continue;
    }

    if (previousSnapshot.kind === "invalid") {
      const message =
        previousSnapshot.reason === "fractional_cent"
          ? "Preço à vista anterior inválido na leitura: possui fração de centavo (esperado múltiplo exato de R$ 0,01)."
          : previousSnapshot.reason === "out_of_range"
            ? "Preço à vista anterior inválido na leitura: excede o limite monetário suportado."
            : "Preço à vista anterior inválido na leitura (valor não finito ou negativo).";
      pushInvalid("invalid_previous_cash_price", message);
      continue;
    }

    // 3. Conflito de concorrência: nunca sobrescrever se mudou desde a leitura.
    const concurrency = detectConcurrencyConflict(
      item,
      previousSnapshot,
      parsedRegular.cents
    );
    if (concurrency.conflicted) {
      conflictCount += 1;
      previewItems.push({
        id: rawId,
        productId,
        variantId,
        label,
        unit,
        selected: true,
        applicable: false,
        status: "conflict",
        reasonCode: "concurrency_conflict",
        reasonMessage: concurrency.reasonMessage,
        regularPrice,
        previousCashPrice,
        currentCashPrice: concurrency.currentCashPrice,
        proposedCashPrice: null,
        savings: null,
      });
      continue;
    }

    // 4. Validação da proposta do dono (nunca política automática).
    if (!resolvedProposal.ok) {
      pushInvalid(resolvedProposal.reasonCode, resolvedProposal.reasonMessage);
      continue;
    }

    // 5. Cálculo determinístico do preço à vista proposto em centavos inteiros.
    let proposedCents: number | null;
    if (resolvedProposal.mode === "fixed") {
      // Valor fixo exato preservado sem arredondamento.
      proposedCents = resolvedProposal.cents;
    } else if (resolvedProposal.mode === "amount_reduction") {
      proposedCents = parsedRegular.cents - resolvedProposal.cents;
    } else {
      proposedCents = calculatePercentReducedCashPriceCents(
        parsedRegular.cents,
        resolvedProposal.value
      );
    }

    if (proposedCents == null || !Number.isSafeInteger(proposedCents) || proposedCents <= 0) {
      pushInvalid(
        "proposed_price_not_positive",
        "Preço à vista proposto deve ser maior que zero."
      );
      continue;
    }

    if (proposedCents >= parsedRegular.cents) {
      pushInvalid(
        "proposed_price_not_less_than_regular",
        "Preço à vista proposto deve ser estritamente menor que o preço regular."
      );
      continue;
    }

    const savingsCents = parsedRegular.cents - proposedCents;
    const proposedCashPrice = centsToReais(proposedCents);
    const savings = centsToReais(savingsCents);

    validCount += 1;
    applicableCountByUnit[unit] += 1;
    totalSavingsCents += savingsCents;
    savingsCentsByUnit[unit] += savingsCents;

    previewItems.push({
      id: rawId,
      productId,
      variantId,
      label,
      unit,
      selected: true,
      applicable: true,
      status: "valid",
      reasonCode: null,
      reasonMessage: null,
      regularPrice,
      previousCashPrice,
      currentCashPrice: concurrency.currentCashPrice,
      proposedCashPrice,
      savings,
    });

    auditEntries.push({
      id: rawId,
      productId,
      variantId,
      label,
      unit,
      regularPrice,
      beforeCashPrice: previousCashPrice,
      afterCashPrice: proposedCashPrice,
      savings,
    });
  }

  const unmatchedSelectedIds = selectedIdList.filter(
    (id) => !matchedSelectedIds.has(id)
  );

  const totalSavingsByUnit: Record<CashPriceBatchUnit, number> = {
    closed_roll: centsToReais(savingsCentsByUnit.closed_roll),
    meter: centsToReais(savingsCentsByUnit.meter),
    unit: centsToReais(savingsCentsByUnit.unit),
  };

  const summary: CashPriceBatchSummary = {
    totalItems: rawItems.length,
    selectedCount,
    validCount,
    invalidCount,
    conflictCount,
    unselectedCount,
    totalSavings: centsToReais(totalSavingsCents),
    totalSavingsByUnit,
    applicableCountByUnit,
  };

  const auditRecord: CashPriceBatchAuditRecord = {
    proposalMode: resolvedProposal.mode,
    proposalValue: resolvedProposal.ok ? resolvedProposal.value : null,
    entries: auditEntries,
    summary: {
      ...summary,
      totalSavingsByUnit: { ...totalSavingsByUnit },
      applicableCountByUnit: { ...applicableCountByUnit },
    },
  };

  return {
    proposalMode: resolvedProposal.mode,
    items: previewItems,
    unmatchedSelectedIds,
    auditRecord,
    summary,
  };
}
