import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { CartItem } from "@/types/cart";
import { Product } from "@/types/product";
import { toast } from "sonner";
import {
  buildKnownLiveProducts,
  getCartItemUnavailableReason,
  getCartItemUnitPrice,
  describeCartAddition,
  isPerMeterCartItem,
  restorePersistedCartItems,
  sumCartItemTotals,
  type KnownLiveProducts,
} from "@/lib/cart-pricing";

// Geração das leituras do catálogo (item 5): contador monotônico e, por id, a
// geração da última leitura que gravou esse id. Só da sessão, fora do estado
// persistido — não precisa re-renderizar ninguém.
let liveReadCounter = 0;
const knownLiveGen: Record<string, number> = {};

interface CartStore {
  items: CartItem[];
  isCartOpen: boolean;
  // O que as leituras do catálogo que DERAM CERTO já confirmaram, por id de
  // produto (ver KnownLiveProducts). Só da sessão — não vai pro localStorage.
  // É o que deixa o store recusar aumento/merge/nova linha de produto que o
  // carrinho já sabe indisponível, e tirar essa linha do total (item 5).
  knownLive: KnownLiveProducts;

  // `true` = entrou no carrinho; `false` = recusado (com aviso).
  addItem: (item: CartItem) => boolean;
  removeItem: (cartId: string) => void;
  // Remoção coletiva explícita (ex: "Remover itens indisponíveis").
  removeItems: (cartIds: string[]) => void;
  updateQuantity: (cartId: string, quantity: number) => void;
  // Token de geração de uma leitura do catálogo: tirar ANTES de ler e passar
  // para `recordLiveProducts`. Monotônico, só da sessão.
  beginLiveRead: () => number;
  // Grava o resultado de uma leitura bem-sucedida do catálogo: id lido e
  // ausente da resposta = confirmado fora de venda. Com `token`, cada id só é
  // gravado se nenhuma leitura INICIADA DEPOIS já tiver gravado esse id —
  // resposta antiga que chega atrasada é descartada (não apaga um esgotado
  // confirmado por leitura mais nova). Sem token = leitura iniciada agora.
  recordLiveProducts: (ids: string[], products: Product[], token?: number) => void;

  openCart: () => void;
  closeCart: () => void;
  clearCart: () => void;

  getCartTotal: () => number;
}

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],
      isCartOpen: false,
      knownLive: {},

      addItem: (item) => {
        // Portão único: nenhum item SIMPLE entra no carrinho sem preço
        // efetivo. Antes de existir isso, cada tela que chama addItem
        // (ProductCard, /fitas, /produto/[id], ...) precisaria checar por
        // conta própria — padrão que já falhou uma vez (#52) e falharia de
        // novo na próxima tela nova que esquecesse de checar. Botão
        // desabilitado nos componentes continua existindo como UX (evita o
        // usuário nem tentar), mas a garantia de verdade é aqui.
        if (item.type === "SIMPLE" && getCartItemUnitPrice(item) == null) {
          toast.error(
            `${item.product?.name || "Este item"} está sem preço configurado no momento.`
          );
          return false;
        }

        // Mesmo portão: produto desativado (ex: cadastro incompleto, nome
        // placeholder nunca editado — ver ProductFormDialog) não pode entrar
        // no carrinho mesmo se alguém chegar direto pela URL /produto/[id],
        // que busca o doc por id e não passa pelo filtro de `allProducts`.
        if (item.type === "SIMPLE" && item.product?.disabled) {
          toast.error(
            `${item.product?.name || "Este item"} não está disponível para venda no momento.`
          );
          return false;
        }

        const { items, knownLive } = get();

        // Mesmo portão, item 5: esgotado (produto ou variação), produto com
        // variações sem variação escolhida, e o que uma leitura do catálogo
        // já confirmou indisponível — mesmo que o card que chamou esteja
        // com dados antigos.
        if (item.type === "SIMPLE") {
          const reason = getCartItemUnavailableReason(item, knownLive);
          if (reason) {
            toast.error(reason);
            return false;
          }
        }

        let existingItem: CartItem | undefined;

        if (item.type === "SIMPLE" && item.product) {
          existingItem = items.find(
            (i) =>
              i.type === "SIMPLE" &&
              i.product?.id === item.product?.id &&
              i.selectedVariant?.id === item.selectedVariant?.id &&
              i.selectedImageLabel === item.selectedImageLabel
          );
        } else if (item.type === "CUSTOM_BALLOON" && item.balloonDetails) {
          existingItem = items.find(
            (i) =>
              i.type === "CUSTOM_BALLOON" &&
              i.balloonDetails?.typeId === item.balloonDetails?.typeId &&
              i.balloonDetails?.size === item.balloonDetails?.size &&
              i.balloonDetails?.color === item.balloonDetails?.color &&
              i.balloonDetails?.characters === item.balloonDetails?.characters
          );
        } else if (item.type === "CUSTOM_RIBBON") {
          // Dois laços são "o mesmo item" quando usam a mesma fita E o
          // mesmo estilo/tamanho — comparar só por `kitName` mesclava
          // qualquer par de laços da mesma fita num item só (LacoBuilder
          // nunca preenche `kitName`, então `undefined === undefined`
          // sempre batia, perdendo o estilo/tamanho do segundo laço). O
          // guard em `style !== undefined` evita cair na mesma armadilha
          // aqui: só considera duplicata quando os dois lados realmente
          // têm customização preenchida e igual, não quando ambos estão
          // vazios.
          existingItem = items.find(
            (i) =>
              i.type === "CUSTOM_RIBBON" &&
              i.product?.id === item.product?.id &&
              i.customizations?.style !== undefined &&
              i.customizations?.style === item.customizations?.style &&
              i.customizations?.size === item.customizations?.size
          );
        } else if (item.type === "CUSTOM_KIT") {
          // Kits são mais complexos, mas se tiverem o mesmo kitName e kitTotalAmount, tratamos como igual
          // (Isso assume que o nome do kit é gerado de forma única para sua composição)
          existingItem = items.find(
            (i) =>
              i.type === "CUSTOM_KIT" &&
              i.kitName === item.kitName &&
              i.kitTotalAmount === item.kitTotalAmount
          );
        }

        if (existingItem) {
          // Somar numa linha que já está indisponível (gravada esgotada ou
          // confirmada fora de venda pelo catálogo) é recusado: o cliente
          // remove a linha antes.
          const existingReason = getCartItemUnavailableReason(existingItem, knownLive);
          if (existingReason) {
            toast.error(`${existingReason} Remova esse item do carrinho para continuar.`);
            return false;
          }
          const targetId = existingItem.cartId;
          set((state) => ({
            items: state.items.map((i) =>
              i.cartId === targetId ? { ...i, quantity: i.quantity + item.quantity } : i
            ),
          }));
          // Único aviso de "adicionado" do app: as telas não avisam de novo.
          toast.success(
            isPerMeterCartItem(item)
              ? `Mais ${describeCartAddition(item)} adicionado!`
              : `Mais ${item.quantity}x ${describeCartAddition(item)} adicionado!`
          );
          return true;
        }

        set((state) => ({ items: [...state.items, item] }));
        toast.success(`${describeCartAddition(item)} adicionado!`);
        return true;
      },

      removeItem: (cartId) => {
        set((state) => {
          const updatedItems = state.items.filter(
            (item) => item.cartId !== cartId
          );
          toast.info("Item removido do carrinho.");
          return { items: updatedItems };
        });
      },

      removeItems: (cartIds) => {
        const drop = new Set(cartIds);
        const before = get().items;
        const after = before.filter((item) => !drop.has(item.cartId));
        const removed = before.length - after.length;
        if (removed === 0) return;
        set({ items: after });
        toast.info(
          removed === 1
            ? "1 item removido do carrinho."
            : `${removed} itens removidos do carrinho.`
        );
      },

      updateQuantity: (cartId, quantity) => {
        // Só zero (ou menos) remove: fita por metro vive com 0,5 m e o
        // "−" dela para em 0,5 (revisão do #387).
        if (quantity <= 0) return get().removeItem(cartId);

        const { items, knownLive } = get();
        const current = items.find((item) => item.cartId === cartId);
        if (!current) return;
        // Linha indisponível só diminui ou sai; aumentar é recusado.
        if (quantity > current.quantity) {
          const reason = getCartItemUnavailableReason(current, knownLive);
          if (reason) {
            toast.error(`${reason} Remova esse item do carrinho para continuar.`);
            return;
          }
        }

        set((state) => ({
          items: state.items.map((item) =>
            item.cartId === cartId ? { ...item, quantity: quantity } : item
          ),
        }));
      },

      beginLiveRead: () => ++liveReadCounter,

      recordLiveProducts: (ids, products, token) => {
        if (ids.length === 0) return;
        const gen = token ?? ++liveReadCounter;
        const built = buildKnownLiveProducts(ids, products);
        const accepted: KnownLiveProducts = {};
        for (const id of ids) {
          if ((knownLiveGen[id] ?? 0) >= gen) continue; // leitura mais nova já gravou
          knownLiveGen[id] = gen;
          accepted[id] = built[id];
        }
        if (Object.keys(accepted).length === 0) return;
        set((state) => ({ knownLive: { ...state.knownLive, ...accepted } }));
      },

      openCart: () => set({ isCartOpen: true }),
      closeCart: () => set({ isCartOpen: false }),
      clearCart: () => {
        set({ items: [] });
        toast.info("Carrinho limpo.");
      },

      // Linha indisponível fica fora do total (item 5).
      getCartTotal: () => {
        const { items, knownLive } = get();
        return sumCartItemTotals(items, knownLive);
      },
    }),
    {
      name: "cart-storage",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ items: state.items }),
      merge: (persisted, current) => ({
        ...current,
        items: restorePersistedCartItems(
          (persisted as Partial<CartStore> | undefined)?.items
        ),
      }),
    }
  )
);
