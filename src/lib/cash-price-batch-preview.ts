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
// Regra determinística de arredondamento monetário:
// - Valor fixo (`fixedPrice`): preservado exatamente como informado (sem arredondamento).
// - Redução em reais (`amountReduction`): subtração decimal exata (`regularPrice - amountReduction`).
// - Redução percentual (`percentReduction`): arredondamento determinístico meio-para-cima
//   (half-up) em centavos (2 casas decimais, R$ 0,01), usando aritmética decimal exata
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
  /** Identificador do produto base (opcional; quando omitido usa `id`). */
  readonly productId?: string | null;
  /** Identificador da variante, quando o alvo for uma variação específica. */
  readonly variantId?: string | null;
  /** Unidade comercial do item; rolo fechado e metro nunca derivam um do outro. */
  readonly unit: CashPriceBatchUnit;
  /** Preço regular atual em reais (somente leitura; nunca alterado). */
  readonly regularPrice: number | null | undefined;
  /** Preço à vista anterior esperado na leitura inicial (`null`/`undefined` = ausente). */
  readonly previousCashPrice?: number | null;
  /**
   * Preço à vista atual relido antes da aplicação para detecção de conflito de concorrência.
   * Quando a propriedade está presente (inclusive com `null` ou `undefined`), é comparada com
   * `previousCashPrice`; se mudou, o item é marcado como conflito e excluído do lote.
   */
  readonly currentCashPrice?: number | null;
  /**
   * Preço regular atual relido antes da aplicação (opcional).
   * Quando a propriedade está presente e diverge de `regularPrice`, marca conflito de concorrência.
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
  readonly totalSavings: number;
  readonly applicableCountByUnit: Readonly<Record<CashPriceBatchUnit, number>>;
}

export interface CashPriceBatchAuditRecord {
  readonly proposalMode: CashPriceBatchProposalMode | null;
  readonly entries: readonly CashPriceBatchAuditEntry[];
  readonly summary: CashPriceBatchSummary;
}

export interface CashPriceBatchPreviewResult {
  readonly proposalMode: CashPriceBatchProposalMode | null;
  readonly items: readonly CashPriceBatchPreviewItem[];
  readonly auditRecord: CashPriceBatchAuditRecord;
  readonly summary: CashPriceBatchSummary;
}

interface ParsedDecimal {
  readonly int: number;
  readonly scale: number;
}

type OptionalPriceSnapshot =
  | { readonly kind: "absent" }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "invalid" };

type ResolvedProposal =
  | {
      readonly ok: true;
      readonly mode: CashPriceBatchProposalMode;
      readonly value: number;
    }
  | {
      readonly ok: false;
      readonly mode: CashPriceBatchProposalMode | null;
      readonly reasonCode: CashPriceBatchReasonCode;
      readonly reasonMessage: string;
    };

export function isCashPriceBatchUnit(
  value: unknown
): value is CashPriceBatchUnit {
  return value === "closed_roll" || value === "meter" || value === "unit";
}

function isFinitePositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function classifyOptionalPrice(value: unknown): OptionalPriceSnapshot {
  if (value == null) {
    return { kind: "absent" };
  }
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return { kind: "number", value: value === 0 ? 0 : value };
  }
  return { kind: "invalid" };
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

/**
 * Arredondamento monetário determinístico meio-para-cima (half-up) em centavos
 * (R$ 0,01) para redução percentual sobre um preço regular positivo.
 */
export function calculatePercentReducedCashPrice(
  regularPrice: number,
  percentReduction: number
): number {
  if (
    !isFinitePositiveNumber(regularPrice) ||
    typeof percentReduction !== "number" ||
    !Number.isFinite(percentReduction) ||
    percentReduction <= 0 ||
    percentReduction >= 100
  ) {
    return Number.NaN;
  }

  const parsedRegular = parseNonNegativeDecimal(regularPrice);
  const parsedPercent = parseNonNegativeDecimal(percentReduction);

  if (
    parsedRegular != null &&
    parsedPercent != null &&
    parsedPercent.scale <= 10 &&
    parsedRegular.scale + parsedPercent.scale <= 12
  ) {
    const percentFactor = 10 ** parsedPercent.scale;
    const complement = 100 * percentFactor - parsedPercent.int;
    const shift = parsedRegular.scale + parsedPercent.scale;
    const denom = 10 ** shift;
    const numerator = parsedRegular.int * complement;

    if (
      Number.isSafeInteger(complement) &&
      Number.isSafeInteger(denom) &&
      Number.isSafeInteger(numerator) &&
      numerator <= Math.floor((Number.MAX_SAFE_INTEGER - denom) / 2) &&
      denom <= Math.floor(Number.MAX_SAFE_INTEGER / 2)
    ) {
      const cents = Math.floor((numerator * 2 + denom) / (denom * 2));
      return cents === 0 ? 0 : cents / 100;
    }
  }

  const raw = (regularPrice * (100 - percentReduction)) / 100;
  const cents = Math.floor(raw * 100 + 0.5 + 1e-12);
  return cents <= 0 ? 0 : cents / 100;
}

function subtractExactNonNegative(a: number, b: number): number {
  const parsedA = parseNonNegativeDecimal(a);
  const parsedB = parseNonNegativeDecimal(b);

  if (parsedA != null && parsedB != null) {
    const scale = Math.max(parsedA.scale, parsedB.scale);
    if (scale <= 12) {
      const scaledA = parsedA.int * 10 ** (scale - parsedA.scale);
      const scaledB = parsedB.int * 10 ** (scale - parsedB.scale);
      if (Number.isSafeInteger(scaledA) && Number.isSafeInteger(scaledB)) {
        const diff = scaledA - scaledB;
        return diff === 0 ? 0 : diff / 10 ** scale;
      }
    }
  }

  const diff = a - b;
  return diff === 0 ? 0 : diff;
}

function sumExactNonNegative(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }

  const parsed: ParsedDecimal[] = [];
  let maxScale = 0;
  let canUseExact = true;

  for (const val of values) {
    const dec = parseNonNegativeDecimal(val);
    if (dec == null) {
      canUseExact = false;
      break;
    }
    if (dec.scale > maxScale) {
      maxScale = dec.scale;
    }
    parsed.push(dec);
  }

  if (canUseExact && maxScale <= 10) {
    let totalScaled = 0;
    let safe = true;
    for (const dec of parsed) {
      const term = dec.int * 10 ** (maxScale - dec.scale);
      if (
        !Number.isSafeInteger(term) ||
        !Number.isSafeInteger(totalScaled + term)
      ) {
        safe = false;
        break;
      }
      totalScaled += term;
    }
    if (safe) {
      return totalScaled === 0 ? 0 : totalScaled / 10 ** maxScale;
    }
  }

  const sum = values.reduce((acc, current) => acc + current, 0);
  return Math.round(sum * 100) / 100;
}

function resolveProposal(
  proposal: CashPriceBatchProposal | null | undefined
): ResolvedProposal {
  if (proposal == null) {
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
    const fixed = proposal.fixedPrice;
    if (typeof fixed !== "number" || !Number.isFinite(fixed)) {
      return {
        ok: false,
        mode: "fixed",
        reasonCode: "invalid_fixed_price",
        reasonMessage:
          "Valor fixo proposto inválido: informe um número finito.",
      };
    }
    if (fixed <= 0) {
      return {
        ok: false,
        mode: "fixed",
        reasonCode: "proposed_price_not_positive",
        reasonMessage: "Preço à vista proposto deve ser maior que zero.",
      };
    }
    return {
      ok: true,
      mode: "fixed",
      value: fixed,
    };
  }

  if (hasAmount) {
    const amount = proposal.amountReduction;
    if (!isFinitePositiveNumber(amount)) {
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
      value: amount,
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
  regularPrice: number
): { readonly conflicted: boolean; readonly currentCashPrice: number | null; readonly reasonMessage: string | null } {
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
        previousSnapshot.value !== currentCashSnapshot.value
      ) {
        cashChanged = true;
      }
    }
  }

  let regularChanged = false;
  if (hasCurrentRegularProp) {
    const currentRegularSnapshot = classifyOptionalPrice(
      item.currentRegularPrice
    );
    if (
      currentRegularSnapshot.kind !== "number" ||
      currentRegularSnapshot.value !== regularPrice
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

function buildSelectedIdSet(
  selectedIds: readonly string[] | ReadonlySet<string> | null | undefined
): ReadonlySet<string> {
  if (selectedIds == null) {
    return new Set<string>();
  }
  const set = new Set<string>();
  for (const id of selectedIds) {
    if (typeof id === "string") {
      set.add(id);
    }
  }
  return set;
}

function resolveProductId(item: CashPriceBatchItemInput): string {
  if (typeof item.productId === "string" && item.productId.trim().length > 0) {
    return item.productId;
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
  const selectedIdSet = buildSelectedIdSet(input.selectedIds);
  const resolvedProposal = resolveProposal(input.proposal);

  // Conta ocorrências de cada id válido na entrada para detectar duplicidade no lote.
  const idOccurrences = new Map<string, number>();
  for (const item of input.items) {
    if (typeof item.id === "string" && item.id.trim().length > 0) {
      const current = idOccurrences.get(item.id);
      idOccurrences.set(item.id, current != null ? current + 1 : 1);
    }
  }

  const previewItems: CashPriceBatchPreviewItem[] = [];
  const auditEntries: CashPriceBatchAuditEntry[] = [];
  const applicableSavings: number[] = [];

  let selectedCount = 0;
  let validCount = 0;
  let invalidCount = 0;
  let conflictCount = 0;
  let unselectedCount = 0;

  const applicableCountByUnit: Record<CashPriceBatchUnit, number> = {
    closed_roll: 0,
    meter: 0,
    unit: 0,
  };

  for (const item of input.items) {
    const rawId = typeof item.id === "string" ? item.id : "";
    const hasValidId = rawId.trim().length > 0;
    const productId = resolveProductId(item);
    const variantId = resolveVariantId(item);
    const label = typeof item.label === "string" ? item.label : "";
    const unit: CashPriceBatchUnit | null = isCashPriceBatchUnit(item.unit)
      ? item.unit
      : null;

    const regularPrice: number | null = isFinitePositiveNumber(
      item.regularPrice
    )
      ? item.regularPrice
      : null;
    const previousSnapshot = classifyOptionalPrice(item.previousCashPrice);
    const previousCashPrice: number | null =
      previousSnapshot.kind === "number" ? previousSnapshot.value : null;

    const hasCurrentCashProp = Object.prototype.hasOwnProperty.call(
      item,
      "currentCashPrice"
    );
    const currentCashSnapshot = hasCurrentCashProp
      ? classifyOptionalPrice(item.currentCashPrice)
      : previousSnapshot;
    const displayCurrentCashPrice: number | null =
      currentCashSnapshot.kind === "number" ? currentCashSnapshot.value : null;

    const isSelected = selectedIdSet.has(rawId);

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

    if (regularPrice == null) {
      pushInvalid(
        "invalid_regular_price",
        "Preço regular ausente ou inválido (deve ser número finito maior que zero)."
      );
      continue;
    }

    if (previousSnapshot.kind === "invalid") {
      pushInvalid(
        "invalid_previous_cash_price",
        "Preço à vista anterior inválido na leitura (valor não finito ou negativo)."
      );
      continue;
    }

    // 3. Conflito de concorrência: nunca sobrescrever se mudou desde a leitura.
    const concurrency = detectConcurrencyConflict(
      item,
      previousSnapshot,
      regularPrice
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

    // 5. Cálculo determinístico do preço à vista proposto.
    let proposedCashPrice: number;
    if (resolvedProposal.mode === "fixed") {
      // Valor fixo exato preservado sem arredondamento.
      proposedCashPrice = resolvedProposal.value;
    } else if (resolvedProposal.mode === "amount_reduction") {
      proposedCashPrice = subtractExactNonNegative(
        regularPrice,
        resolvedProposal.value
      );
    } else {
      proposedCashPrice = calculatePercentReducedCashPrice(
        regularPrice,
        resolvedProposal.value
      );
    }

    if (!Number.isFinite(proposedCashPrice) || proposedCashPrice <= 0) {
      pushInvalid(
        "proposed_price_not_positive",
        "Preço à vista proposto deve ser maior que zero."
      );
      continue;
    }

    if (proposedCashPrice >= regularPrice) {
      pushInvalid(
        "proposed_price_not_less_than_regular",
        "Preço à vista proposto deve ser estritamente menor que o preço regular."
      );
      continue;
    }

    const savings = subtractExactNonNegative(regularPrice, proposedCashPrice);

    validCount += 1;
    applicableCountByUnit[unit] += 1;
    applicableSavings.push(savings);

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

  const summary: CashPriceBatchSummary = {
    totalItems: input.items.length,
    selectedCount,
    validCount,
    invalidCount,
    conflictCount,
    unselectedCount,
    totalSavings: sumExactNonNegative(applicableSavings),
    applicableCountByUnit,
  };

  const auditRecord: CashPriceBatchAuditRecord = {
    proposalMode: resolvedProposal.mode,
    entries: auditEntries,
    summary: {
      ...summary,
      applicableCountByUnit: { ...applicableCountByUnit },
    },
  };

  return {
    proposalMode: resolvedProposal.mode,
    items: previewItems,
    auditRecord,
    summary,
  };
}
