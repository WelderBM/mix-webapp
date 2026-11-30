// Produtos "ao vivo" dos itens do carrinho (#399).
//
// O carrinho só precisa saber se OS SEUS produtos ainda estão à venda e
// com preço. Antes ele baixava o catálogo inteiro ao abrir (~140 leituras
// hoje, crescendo com cada produto publicado); agora lê só os ids dos
// itens, em lotes de 30 (limite do `in` do Firestore).
//
// Kit pronto usa as próprias receitas e peças, seguindo a Venda Garantida.
import type { Product } from "@/types";
import type { CartItem } from "@/types/cart";
import { fetchByIds, filterLiveKitProducts } from "@/lib/liveKitProducts";

// Ids (sem repetição) que a conferência do carrinho precisa: só itens SIMPLE
// (getCartItemUnavailableReason ignora os demais).
export function cartProductIds(items: CartItem[]): string[] {
  const ids = new Set<string>();
  for (const i of items) {
    if (i.type === "SIMPLE" && i.product?.id) ids.add(i.product.id);
  }
  return [...ids].sort();
}

// Lança erro se a leitura falhar: quem chama decide (o carrinho segue sem
// conferir e a atendente confirma no WhatsApp, #419).
export async function fetchLiveCartProducts(ids: string[]): Promise<Product[]> {
  return filterLiveKitProducts(await fetchByIds<Product>("products", ids));
}
