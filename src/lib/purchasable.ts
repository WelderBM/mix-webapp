// Regra única de "comprável" (item 5: indisponível não pode seguir comprável).
//
// Toda barreira de compra (card, página do produto, /fitas, carrinho,
// checkout) pergunta aqui, em vez de cada tela reinventar o critério. Pura:
// sem store, sem rede.
//
// - `inStock === false` bloqueia (produto ou variação). `undefined` NÃO
//   bloqueia: produto legado sem o campo continua vendável.
// - Produto pai esgotado bloqueia todas as variações.
// - Produto com variações exige uma variação escolhida; se todas estão
//   esgotadas, o produto inteiro conta como esgotado.
// - Preço efetivo (variação primeiro, depois o produto) ausente, não finito
//   ou negativo bloqueia. Preço 0 é válido.
// - Kit pronto (ASSEMBLED_KIT) fica fora: o preço e as peças dele são
//   conferidos no próprio montador.
import type { Product, ProductVariant } from "@/types/product";
import { getEffectiveUnitPrice } from "./ribbon-pricing";

export type PurchaseBlock =
  | "out_of_stock"
  | "variant_out_of_stock"
  | "variant_required"
  | "variant_missing"
  | "price_unavailable";

export function isMarkedOutOfStock(
  entity: { inStock?: unknown } | null | undefined
): boolean {
  return entity?.inStock === false;
}

export function productHasVariants(product: Product): boolean {
  return Array.isArray(product.variants) && product.variants.length > 0;
}

// `variant` = a opção escolhida (ou `undefined` quando nenhuma foi escolhida).
export function getPurchaseBlock(
  product: Product,
  variant?: ProductVariant | null
): PurchaseBlock | null {
  if (product.type === "ASSEMBLED_KIT") return null;
  if (isMarkedOutOfStock(product)) return "out_of_stock";

  if (variant) {
    if (isMarkedOutOfStock(variant)) return "variant_out_of_stock";
  } else if (productHasVariants(product)) {
    const variants = product.variants as ProductVariant[];
    return variants.every((v) => isMarkedOutOfStock(v))
      ? "out_of_stock"
      : "variant_required";
  }

  const price = variant?.price ?? getEffectiveUnitPrice(product);
  if (price == null || !Number.isFinite(price) || price < 0) {
    return "price_unavailable";
  }
  return null;
}

export function isPurchasable(
  product: Product,
  variant?: ProductVariant | null
): boolean {
  return getPurchaseBlock(product, variant) == null;
}

// Texto do bloqueio para o cliente. Sem urgência, sem promessa de reposição.
export function describePurchaseBlock(
  block: PurchaseBlock,
  productName: string | undefined,
  variantName?: string
): string {
  const name = productName || "Este item";
  switch (block) {
    case "out_of_stock":
      return `${name} está esgotado no momento.`;
    case "variant_out_of_stock":
      return `A opção ${variantName || "escolhida"} de ${name} está esgotada no momento.`;
    case "variant_required":
      return `${name} tem opções. Escolha uma na página do produto.`;
    case "variant_missing":
      return `A opção ${variantName || "escolhida"} de ${name} não está mais disponível.`;
    case "price_unavailable":
      return `${name} está sem preço configurado no momento.`;
  }
}
