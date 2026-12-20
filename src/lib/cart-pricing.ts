import { CartItem } from "@/types/cart";
import { Product, ProductVariant } from "@/types/product";
import { getEffectiveUnitPrice, isSealedRibbonRoll } from "./ribbon-pricing";
import { describePurchaseBlock, getPurchaseBlock } from "./purchasable";

// Fita aberta vendida por metro: aqui `quantity` é a metragem (ex: 2,5),
// não um número de unidades.
export function isPerMeterCartItem(item: CartItem): boolean {
  return (
    item.type === "SIMPLE" &&
    item.product?.type === "RIBBON" &&
    !isSealedRibbonRoll(item.product)
  );
}

// Quantos itens o cliente vê no ícone do carrinho: fita por metro conta 1
// (não 2,5), balão conta conjuntos, o resto conta unidades.
export function getCartItemCount(item: CartItem): number {
  if (isPerMeterCartItem(item) || !Number.isFinite(item.quantity)) return 1;
  return Math.max(1, Math.round(item.quantity));
}

export function countCartItems(items: CartItem[]): number {
  return items.reduce((acc, item) => acc + getCartItemCount(item), 0);
}

// Texto do aviso "adicionado": metragem com vírgula para fita por metro.
export function describeCartAddition(item: CartItem): string {
  const name = item.product?.name || item.kitName || "Item personalizado";
  if (isPerMeterCartItem(item)) {
    return `${String(item.quantity).replace(".", ",")} m de ${name}`;
  }
  return name;
}

// Preço unitário de um item SIMPLE — variação tem prioridade sobre o
// produto; produto passa por getEffectiveUnitPrice pra respeitar o estado
// de fita (rolo fechado vs aberto) em vez de ler `.price` cru. `null`
// propaga "não dá pra vender isso" — nunca é convertido em 0 aqui.
export function getCartItemUnitPrice(item: CartItem): number | null {
  const price = item.selectedVariant?.price;
  if (price != null) {
    return Number.isFinite(price) && price >= 0 ? price : null;
  }
  if (item.product) return getEffectiveUnitPrice(item.product);
  return null;
}

// Fonte única do total de um item de carrinho — antes desta função existiam
// três fórmulas divergentes (cartStore.getCartTotal, mensagem de WhatsApp em
// CartSidebar, /meu-pedido/[id]), cada uma com sua própria interpretação de
// `kitTotalAmount`. Kits/laços/balões carregam o total já calculado em
// `kitTotalAmount` (não é um preço unitário — não multiplicar de novo por
// `quantity` além do que já foi considerado ao montá-lo). Itens SIMPLE nunca
// usam `kitTotalAmount`; o total vem sempre de preço unitário × quantidade.
//
// Preço unitário `null` (SIMPLE) nunca deveria chegar aqui: `cartStore.addItem`
// é o único portão de entrada e recusa adicionar um item SIMPLE sem preço
// efetivo. Linha antiga sem preço (carrinho salvo antes do portão) fica no
// carrinho marcada como indisponível (item 5) e nunca entra em total: quem
// soma passa por `sumCartItemTotals`, que pula linha indisponível. A rede de
// segurança aqui continua sendo lançar — não silenciar em `0`, que faria o
// pedido sair de graça.
export function getCartItemTotal(item: CartItem): number {
  if (
    item.type === "CUSTOM_KIT" ||
    item.type === "CUSTOM_RIBBON" ||
    item.type === "CUSTOM_BALLOON"
  ) {
    return (item.kitTotalAmount || 0) * item.quantity;
  }
  const unitPrice = getCartItemUnitPrice(item);
  if (unitPrice == null) {
    throw new Error(
      `Item de carrinho sem preço efetivo (cartId=${item.cartId}, product=${item.product?.id}). ` +
        `Isso não deveria ser possível — cartStore.addItem deveria ter recusado a entrada.`
    );
  }
  return unitPrice * item.quantity;
}

// Variante pra EXIBIÇÃO de item já gravado (ex: pedido antigo em
// /meu-pedido, salvo antes do portão de preço existir): `null` em vez de
// lançar, pra uma linha sem preço não derrubar a página de rastreio.
// Nunca usar pra montar pedido/total cobrado — aí o certo é lançar.
export function getCartItemTotalOrNull(item: CartItem): number | null {
  try {
    return getCartItemTotal(item);
  } catch {
    return null;
  }
}

const CART_ITEM_TYPES = new Set([
  "SIMPLE",
  "CUSTOM_KIT",
  "CUSTOM_RIBBON",
  "CUSTOM_BALLOON",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasStringId(value: unknown): boolean {
  return isPlainObject(value) && typeof value.id === "string" && value.id !== "";
}

// Forma mínima pra uma linha persistida poder ser exibida e somada sem
// derrubar a tela. Confere também os campos aninhados que a regra de compra
// percorre (`product.variants`, `selectedVariant`): `variants: [null]` ou
// `"abc"` passariam por um teste raso e lançariam no `.every` da renderização.
// NÃO confere disponibilidade nem preço: linha válida mas indisponível fica no
// carrinho, marcada, até o cliente remover (item 5).
export function isRenderableCartItem(item: unknown): item is CartItem {
  if (!isPlainObject(item)) return false;
  if (typeof item.cartId !== "string" || item.cartId === "") return false;
  if (typeof item.type !== "string" || !CART_ITEM_TYPES.has(item.type)) return false;
  if (typeof item.quantity !== "number" || !Number.isFinite(item.quantity) || item.quantity <= 0) {
    return false;
  }

  const product = item.product;
  if (item.type === "SIMPLE" && !hasStringId(product)) return false;
  if (product !== undefined && product !== null) {
    if (!isPlainObject(product)) return false;
    const variants = product.variants;
    if (variants !== undefined && variants !== null) {
      if (!Array.isArray(variants) || !variants.every(hasStringId)) return false;
    }
  }

  const selected = item.selectedVariant;
  if (selected !== undefined && selected !== null && !hasStringId(selected)) return false;
  return true;
}

// Reidratação do carrinho salvo no localStorage. Descarta só linha malformada
// (dado corrompido que derrubaria a tela), com aviso no console. Linha válida
// sem preço ou esgotada NÃO é apagada em silêncio: fica marcada indisponível,
// fora do total, até o cliente remover.
export function restorePersistedCartItems(items: unknown): CartItem[] {
  if (!Array.isArray(items)) return [];
  const kept = items.filter(isRenderableCartItem);
  const dropped = items.length - kept.length;
  if (dropped > 0) {
    console.warn(
      `Carrinho salvo: ${dropped} linha(s) malformada(s) descartada(s) na reidratação.`
    );
  }
  return kept;
}

// Leitura do catálogo atual que a tela já conhece, por id de produto:
// - `Product` = leitura confirmou à venda (com esses dados);
// - `null`    = leitura confirmou fora de venda (sumiu ou desativado);
// - id ausente = ninguém conferiu ainda — vale só o que o item gravou.
// Uma leitura que falha não grava nada, então falha de rede nunca apaga um
// "esgotado" já confirmado nem inventa um.
export type KnownLiveProducts = Record<string, Product | null>;

export function buildKnownLiveProducts(
  ids: string[],
  products: Product[]
): KnownLiveProducts {
  const byId = new Map<string, Product>(
    products.map((p): [string, Product] => [p.id, p])
  );
  const out: KnownLiveProducts = {};
  for (const id of ids) out[id] = byId.get(id) ?? null;
  return out;
}

function lookupLive(
  id: string,
  live: Product[] | KnownLiveProducts | null | undefined
): { known: false } | { known: true; product: Product | null } {
  if (live == null) return { known: false };
  if (Array.isArray(live)) {
    return { known: true, product: live.find((p) => p.id === id) ?? null };
  }
  if (!Object.prototype.hasOwnProperty.call(live, id)) return { known: false };
  return { known: true, product: live[id] };
}

// Por que uma linha do carrinho não pode seguir para o pedido; `null` =
// comprável. Usa sempre os dados gravados no próprio item e, quando há
// leitura do catálogo, também o catálogo atual — qualquer um dos dois dizendo
// "indisponível" bloqueia. `live`:
// - lista = leitura recém-feita (id fora dela = saiu de venda);
// - mapa  = `KnownLiveProducts` (id ausente = não conferido);
// - null/undefined = sem leitura, só os dados gravados.
// Não lança — inclusive para linha sem `product`, que aparece indisponível.
export function getCartItemUnavailableReason(
  item: CartItem,
  live?: Product[] | KnownLiveProducts | null
): string | null {
  if (item.type !== "SIMPLE") return null;
  if (!item.product || typeof item.product.id !== "string") {
    return "Este item não está mais disponível.";
  }

  const snapshot = item.product;
  const variant = item.selectedVariant ?? undefined;
  const name = snapshot.name || "Este item";

  // Item gravado já diz que não dá pra vender (esgotado, variação esgotada,
  // sem variação escolhida, sem preço).
  const snapshotBlock = getPurchaseBlock(snapshot, variant);
  if (snapshotBlock) return describePurchaseBlock(snapshotBlock, name, variant?.name);
  // Mesmo portão do addItem: produto desativado não se vende.
  if (snapshot.disabled === true) return `${name} não está mais disponível para venda.`;

  const found = lookupLive(snapshot.id, live);
  if (!found.known) return null;
  const current = found.product;
  // Produto desativado já não aparece em `liveProducts` (o filtro do
  // catálogo do cliente tira `disabled`) — "sumiu" e "está desativado" caem
  // no mesmo caso aqui.
  if (!current) return `${name} não está mais disponível para venda.`;

  // Variação gravada que sumiu do catálogo atual bloqueia: não volta para a
  // cópia antiga da variação (que poderia vender uma opção que não existe).
  let currentVariant: ProductVariant | undefined;
  if (variant) {
    currentVariant = Array.isArray(current.variants)
      ? current.variants.find((v) => v?.id === variant.id)
      : undefined;
    if (!currentVariant) return describePurchaseBlock("variant_missing", name, variant.name);
  }
  const liveBlock = getPurchaseBlock(current, currentVariant);
  if (liveBlock) return describePurchaseBlock(liveBlock, name, variant?.name);
  return null;
}

export function getUnavailableCartItems(
  items: CartItem[],
  live?: Product[] | KnownLiveProducts | null
): { item: CartItem; reason: string }[] {
  const out: { item: CartItem; reason: string }[] = [];
  for (const item of items) {
    const reason = getCartItemUnavailableReason(item, live);
    if (reason) out.push({ item, reason });
  }
  return out;
}

// Total do carrinho (rodapé, getCartTotal e o total gravado no pedido): linha
// indisponível fica FORA da soma, e uma linha que lançaria também é pulada em
// vez de derrubar a tela. Quem impede a venda da linha indisponível é o
// checkout; este total só nunca a cobra.
export function sumCartItemTotals(
  items: CartItem[],
  live?: Product[] | KnownLiveProducts | null
): number {
  return items.reduce((total, item) => {
    if (getCartItemUnavailableReason(item, live)) return total;
    try {
      return total + getCartItemTotal(item);
    } catch {
      return total;
    }
  }, 0);
}
