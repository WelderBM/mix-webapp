// Produtos "ao vivo" dos itens do carrinho (#399).
//
// O carrinho só precisa saber se OS SEUS produtos ainda estão à venda e
// com preço. Antes ele baixava o catálogo inteiro ao abrir (~140 leituras
// hoje, crescendo com cada produto publicado); agora lê só os ids dos
// itens, em lotes de 30 (limite do `in` do Firestore).
//
// Mesma regra do catálogo do cliente (customerCatalog): produto desativado
// some. Kit pronto depende da receita e das peças, então, se o carrinho
// tiver um, cai no catálogo inteiro (como antes) só para decidir o kit.

import { collection, documentId, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Product } from "@/types";
import type { CartItem } from "@/types/cart";
import { useProductStore } from "@/store/productStore";

export const IN_LIMIT = 30;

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
  if (ids.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += IN_LIMIT) chunks.push(ids.slice(i, i + IN_LIMIT));
  const snaps = await Promise.all(
    chunks.map((c) => getDocs(query(collection(db, "products"), where(documentId(), "in", c)))),
  );
  const found = snaps
    .flatMap((s) => s.docs.map((d) => ({ id: d.id, ...d.data() }) as Product))
    .filter((p) => !p.disabled);

  const kits = found.filter((p) => p.type === "ASSEMBLED_KIT");
  if (kits.length === 0) return found;

  // Kit: a regra da Venda Garantida precisa das receitas e de todas as peças.
  const store = useProductStore.getState();
  await store.ensureProducts();
  const after = useProductStore.getState();
  if (after.error != null && after.allProducts.length === 0) {
    throw new Error(after.error);
  }
  const sellable = new Set(after.allProducts.map((p) => p.id));
  return found.filter((p) => p.type !== "ASSEMBLED_KIT" || sellable.has(p.id));
}
