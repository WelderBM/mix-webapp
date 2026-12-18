import type { PaymentMethod } from "@/types/order";
import type { Product, ProductVariant } from "@/types/product";
import { productHasVariants } from "./purchasable";
import { getEffectiveUnitPrice } from "./ribbon-pricing";

// Fonte única de resolução de preço à vista (#520).
// - Reusa `getEffectiveUnitPrice` (src/lib/ribbon-pricing.ts) para o preço
//   regular efetivo, sem duplicar regras de fita aberta vs. rolo fechado.
// - Valor exato em reais (sem porcentagem em lote e sem arredondamento).
// - Separado de `originalPrice` (promoção).
// - Apenas valores finitos, positivos e estritamente menores que o preço
//   regular efetivo concedem desconto; ausência ou valor inválido mantém o
//   preço normal.

export const CASH_PAYMENT_METHODS: readonly PaymentMethod[] = [
  "pix",
  "debit_card",
  "cash",
];

export function isCashPaymentMethod(
  method: PaymentMethod | null | undefined
): boolean {
  return method === "pix" || method === "debit_card" || method === "cash";
}

// Preço regular efetivo de uma unidade: variação tem prioridade quando possui
// `price` próprio; caso contrário delega para `getEffectiveUnitPrice(product)`.
// Rejeita valores não finitos ou negativos sem cair silenciosamente para outro
// campo.
export function getRegularUnitPrice(
  product: Product,
  variant?: ProductVariant | null
): number | null {
  if (variant != null && variant.price != null) {
    return typeof variant.price === "number" &&
      Number.isFinite(variant.price) &&
      variant.price >= 0
      ? variant.price
      : null;
  }
  const base = getEffectiveUnitPrice(product);
  if (
    base == null ||
    typeof base !== "number" ||
    !Number.isFinite(base) ||
    base < 0
  ) {
    return null;
  }
  return base;
}

// Único predicado de validade para preço à vista (#520): só valores finitos,
// estritamente positivos e estritamente menores que o preço regular efetivo
// concedem desconto.
export function isValidCashPrice(
  candidate: unknown,
  regularPrice: number | null | undefined
): candidate is number {
  if (
    regularPrice == null ||
    typeof regularPrice !== "number" ||
    !Number.isFinite(regularPrice) ||
    regularPrice <= 0
  ) {
    return false;
  }
  return (
    typeof candidate === "number" &&
    Number.isFinite(candidate) &&
    candidate > 0 &&
    candidate < regularPrice
  );
}

function getRawCandidateCashPrice(
  product: Product,
  variant?: ProductVariant | null
): number | undefined {
  // Builders (kit pronto) nunca recebem preço à vista.
  if (product.type === "ASSEMBLED_KIT") {
    return undefined;
  }

  const isClosedRoll =
    product.type === "RIBBON" && product.ribbonInventory?.status === "FECHADO";

  // A variante não tem cashRollPrice próprio e nunca herda o do pai.
  if (variant != null) {
    return isClosedRoll ? undefined : variant.cashPrice;
  }

  // Produto com variações sem variante selecionada não anuncia `cashPrice` do
  // pai, pois nenhuma variante herdará esse valor na seleção/checkout.
  if (productHasVariants(product)) {
    return undefined;
  }

  if (product.type === "RIBBON") {
    // Rolo fechado usa apenas `cashRollPrice` e nunca cai para `cashPrice`.
    if (isClosedRoll) {
      return product.cashRollPrice;
    }
    // Fita aberta (por metro) só aceita `cashPrice` explícito e nunca cai para
    // `cashRollPrice` nem deriva valor por metro automaticamente.
    if (product.ribbonInventory?.status === "ABERTO") {
      return product.cashPrice;
    }
    return undefined;
  }

  // Demais produtos: apenas `cashPrice` (nunca `cashRollPrice` nem `originalPrice`).
  return product.cashPrice;
}

export interface CashPricing {
  regularPrice: number | null;
  // Preço unitário efetivo quando o pagamento for à vista: valor exato com
  // desconto quando válido, ou o `regularPrice` quando ausente/inválido.
  effectiveCashPrice: number | null;
  // Valor exato com desconto à vista quando concedido; `null` quando não há
  // desconto válido (vitrine permanece inalterada quando `null`).
  cashDiscountPrice: number | null;
  hasCashDiscount: boolean;
}

export function resolveCashPricing(
  product: Product,
  variant?: ProductVariant | null
): CashPricing {
  const regularPrice = getRegularUnitPrice(product, variant);
  const candidate = getRawCandidateCashPrice(product, variant);
  if (isValidCashPrice(candidate, regularPrice)) {
    return {
      regularPrice,
      effectiveCashPrice: candidate,
      cashDiscountPrice: candidate,
      hasCashDiscount: true,
    };
  }
  return {
    regularPrice,
    effectiveCashPrice: regularPrice,
    cashDiscountPrice: null,
    hasCashDiscount: false,
  };
}

// Retorna o preço com desconto à vista apenas quando válido e elegível; `null`
// se ausente, inválido ou inelegível.
export function getCashDiscountPrice(
  product: Product,
  variant?: ProductVariant | null
): number | null {
  return resolveCashPricing(product, variant).cashDiscountPrice;
}

// Retorna o preço unitário efetivo para pagamento à vista: o valor com desconto
// quando válido, ou o preço regular efetivo quando ausente/inválido (`null` se
// o próprio produto não tiver preço regular efetivo).
export function getEffectiveCashPrice(
  product: Product,
  variant?: ProductVariant | null
): number | null {
  return resolveCashPricing(product, variant).effectiveCashPrice;
}

// Preço unitário efetivo conforme o método de pagamento escolhido. Sem método
// selecionado (`null`/`undefined`) ou no crédito, sempre retorna o preço normal.
export function getUnitPriceForPaymentMethod(
  product: Product,
  paymentMethod: PaymentMethod | null | undefined,
  variant?: ProductVariant | null
): number | null {
  const pricing = resolveCashPricing(product, variant);
  return isCashPaymentMethod(paymentMethod)
    ? pricing.effectiveCashPrice
    : pricing.regularPrice;
}
