"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useCartStore } from "@/store/cartStore";
import { cartProductIds, fetchLiveCartProducts } from "@/lib/cartLiveProducts";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetFooter,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Trash2,
  ShoppingCart,
  MessageCircle,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { cn, formatCurrency, displayedCents } from "@/lib/utils";
import { balloonItemLabel } from "@/lib/balloonFoil";
import { collection, addDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { DeliveryMethod, PaymentMethod, PaymentTiming } from "@/types";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { rememberOrder } from "@/lib/orderTracking";
import { useSettingsStore } from "@/store/settingsStore";
import { waPhone } from "@/lib/orderMessage";
import { maskPhone } from "@/lib/phoneMask";
import { getProductImage } from "@/lib/image-utils";
import {
  getCartItemTotal,
  getUnavailableCartItems,
  sumCartItemTotals,
  countCartItems,
  isPerMeterCartItem,
} from "@/lib/cart-pricing";
import { isSealedRibbonRoll, getEffectiveUnitLabel } from "@/lib/ribbon-pricing";
import { SafeImage } from "../ui/SafeImage";
import { formatMeters, stepMeters } from "@/lib/meters";

// Corrida do motoboy terceirizado: varia com a distância (#346).
const DELIVERY_FEE_TEXT = "R$ 10 a R$ 15";


// Componente CartIcon EXPORTADO para uso no Navbar
export function CartIcon() {
  const { items, openCart } = useCartStore();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const count = isMounted
    ? countCartItems(items)
    : 0;

  return (
    <Button
      variant="ghost"
      size="icon"
      className="relative h-11 w-11"
      onClick={openCart}
      aria-label={count > 0 ? `Abrir carrinho, ${count} ${count === 1 ? "item" : "itens"}` : "Abrir carrinho"}
    >
      <ShoppingCart className="h-5 w-5 text-slate-700" aria-hidden="true" />
      {count > 0 && (
        <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-brand text-[10px] font-bold text-white">
          {count}
        </span>
      )}
    </Button>
  );
}

export function CartSidebar() {
  const router = useRouter();
  const {
    items,
    isCartOpen,
    closeCart,
    removeItem,
    removeItems,
    updateQuantity,
    clearCart,
    knownLive,
    recordLiveProducts,
    beginLiveRead,
  } = useCartStore();
  // Só os produtos dos itens do carrinho, lidos por id quando ele abre ou
  // muda (#399), em vez do catálogo inteiro. Lidos na hora, então produto
  // publicado depois de a loja abrir não aparece como "indisponível".
  const productIds = useMemo(() => cartProductIds(items), [items]);
  const idsKey = productIds.join(",");
  // Leitura que dá certo vai para o store (`knownLive`), que é a única fonte
  // do que o catálogo já confirmou. Leitura que falha (rede, cota do
  // Firestore) não grava nada: não marca item como "saiu de venda" (#419),
  // mas também não apaga um esgotado já confirmado (item 5).
  useEffect(() => {
    if (!isCartOpen || !idsKey) return;
    let alive = true;
    const ids = idsKey.split(",");
    // Token de geração tirado ANTES da leitura: se outra leitura (ex.: a do
    // checkout) começar depois e gravar primeiro, o store descarta esta.
    const token = beginLiveRead();
    fetchLiveCartProducts(ids)
      .then((products) => {
        // Efeito já limpo (carrinho fechou ou os ids mudaram): descarta. Com o
        // carrinho aberto, o token cobre a corrida com o checkout.
        if (alive) recordLiveProducts(ids, products, token);
      })
      .catch((err) => {
        if (alive) console.error("Erro ao conferir os produtos do carrinho:", err);
      });
    return () => {
      alive = false;
    };
  }, [isCartOpen, idsKey, recordLiveProducts, beginLiveRead]);

  // Linhas indisponíveis: dados gravados no item + o que o catálogo já
  // confirmou. Ficam fora do total e travam a finalização (item 5).
  const unavailableLines = useMemo(
    () => getUnavailableCartItems(items, knownLive),
    [items, knownLive]
  );
  const unavailableById = useMemo(
    () =>
      new Map<string, string>(
        unavailableLines.map(({ item, reason }): [string, string] => [item.cartId, reason])
      ),
    [unavailableLines]
  );
  const hasUnavailable = unavailableLines.length > 0;
  const displayTotal = sumCartItemTotals(items, knownLive);
  const unavailableSummaryRef = useRef<HTMLDivElement>(null);

  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const [isCheckingOut, setIsCheckingOut] = useState(false);

  // Address State
  const [cep, setCep] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [addressReference, setAddressReference] = useState("");
  const [city, setCity] = useState("Boa Vista");
  const [uf, setUf] = useState("RR");
  const [isInvalidLocation, setIsInvalidLocation] = useState(false);
  const [isLoadingCep, setIsLoadingCep] = useState(false);

  const [deliveryMethod, setDeliveryMethod] =
    useState<DeliveryMethod>("pickup");
  const [paymentTiming, setPaymentTiming] = useState<PaymentTiming>("prepaid");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("pix");
  const [cashChangeFor, setCashChangeFor] = useState("");

  const [pixPaymentDestination, setPixPaymentDestination] = useState<
    "store" | "carrier"
  >("store");

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [observation, setObservation] = useState("");
  const cartScrollRef = useRef<HTMLDivElement>(null);
  const contactRef = useRef<HTMLDivElement>(null);

  function returnToContact() {
    const cartScroll = cartScrollRef.current;
    const contact = contactRef.current;
    if (!cartScroll || !contact) return;

    // Foca o grupo, sem abrir o teclado no celular nem rolar a página atrás.
    contact.focus({ preventScroll: true });
    const top =
      cartScroll.scrollTop +
      contact.getBoundingClientRect().top -
      cartScroll.getBoundingClientRect().top -
      16;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    cartScroll.scrollTo({ top, behavior: reduceMotion ? "instant" : "smooth" });
  }

  // Regras da loja (#346): na Retirada vale qualquer forma de pagamento.
  // Na Entrega o motoboy é terceirizado e só aceita Pix ou dinheiro:
  // - Pix: o cliente paga à LOJA o pedido + a corrida, e a loja paga o motoboy;
  // - Dinheiro: o cliente paga ao MOTOBOY o pedido + a corrida.
  // Então "para quem paga" sai da forma de pagamento, sem pergunta na tela.
  // Sem cartão na entrega (#450): a corrida é oferecida em grupos de
  // motoboy no WhatsApp e quem pega varia, então a loja não sabe se haverá
  // maquininha. Cartão só na retirada.
  useEffect(() => {
    if (
      deliveryMethod === "delivery" &&
      (paymentMethod === "credit_card" || paymentMethod === "debit_card")
    ) {
      setPaymentMethod("pix");
    }
  }, [deliveryMethod, paymentMethod]);
  useEffect(() => {
    const want =
      deliveryMethod === "delivery" && paymentMethod === "cash" ? "carrier" : "store";
    if (pixPaymentDestination !== want) setPixPaymentDestination(want);
  }, [deliveryMethod, paymentMethod, pixPaymentDestination]);

  // "Troco para quanto?" só existe quando o método é Dinheiro — limpa o
  // valor ao trocar de método pra não sobrar residual escondido no payload.
  useEffect(() => {
    if (paymentMethod !== "cash" && cashChangeFor !== "") {
      setCashChangeFor("");
    }
  }, [paymentMethod, cashChangeFor]);

  const handleCepBlur = async () => {
    const cleanCep = cep.replace(/\D/g, "");
    if (cleanCep.length !== 8) return;

    setIsLoadingCep(true);
    setIsInvalidLocation(false);

    try {
      const response = await fetch(
        `https://viacep.com.br/ws/${cleanCep}/json/`
      );
      const data = await response.json();

      if (!data.erro) {
        if (data.localidade !== "Boa Vista" || data.uf !== "RR") {
          setIsInvalidLocation(true);
          setStreet("");
          setNeighborhood("");
          setCity(data.localidade);
          setUf(data.uf);
          toast.error("Entregas apenas para Boa Vista - RR");
        } else {
          setStreet(data.logradouro);
          setNeighborhood(data.bairro);
          setCity(data.localidade);
          setUf(data.uf);
          setIsInvalidLocation(false);
        }
      } else {
        toast.error("CEP não encontrado.");
      }
    } catch (error) {
      toast.error("Erro ao buscar CEP.");
    } finally {
      setIsLoadingCep(false);
    }
  };

  function showUnavailableSummary() {
    const box = unavailableSummaryRef.current;
    if (!box) return;
    box.focus({ preventScroll: true });
    box.scrollIntoView?.({ block: "nearest" });
  }

  // Trava síncrona contra clique duplo: o estado `isCheckingOut` só vale na
  // próxima renderização, então dois toques rápidos passariam os dois.
  const checkoutLockRef = useRef(false);

  const handleCheckout = async () => {
    // Ativa antes do primeiro `await` (releitura do estoque) e só libera
    // quando o fluxo inteiro termina — saída antecipada, erro ou sucesso.
    if (checkoutLockRef.current) return;
    checkoutLockRef.current = true;
    try {
      await runCheckout();
    } finally {
      checkoutLockRef.current = false;
    }
  };

  const runCheckout = async () => {
    // O que o cliente estava vendo no clique: linhas fora do total e o total.
    // Lido do store (não da renderização) pra comparar com o estado depois
    // da espera.
    const atClick = useCartStore.getState();
    if (atClick.items.length === 0) return;
    const shownUnavailable = new Set(
      getUnavailableCartItems(atClick.items, atClick.knownLive).map(({ item }) => item.cartId)
    );
    const shownTotal = sumCartItemTotals(atClick.items, atClick.knownLive);
    const shownCartIds = new Set(atClick.items.map((item) => item.cartId));

    // Carrinho pode ter sobrevivido de uma sessão anterior (persiste em
    // localStorage) com um item que ficou indisponível nesse meio tempo —
    // barra aqui, antes de gravar o pedido, em vez de deixar estourar depois
    // do addDoc (pedido já criado, mensagem de WhatsApp que quebra no meio).
    // No checkout sempre relê por id (#399): dado fresco e custo baixo (só os
    // itens do carrinho). Se falhar, tenta mais uma vez antes de desistir.
    const ids = cartProductIds(atClick.items);
    const read = async () => {
      const token = useCartStore.getState().beginLiveRead();
      const products = await fetchLiveCartProducts(ids).catch(() => null);
      return products == null ? null : { products, token };
    };
    let freshRead = await read();
    if (freshRead == null) freshRead = await read();
    const fresh = freshRead?.products ?? null;
    if (freshRead != null) {
      useCartStore.getState().recordLiveProducts(ids, freshRead.products, freshRead.token);
    }

    // Daqui até o addDoc não há outro `await`: validação, itens gravados e
    // total saem desta MESMA leitura do store, feita depois da espera. Assim
    // uma confirmação de esgotado que chegou durante a espera (leitura da
    // abertura) vale, e item adicionado/removido/aumentado no meio entra na
    // conta. Sem leitura nova, vale o que já foi confirmado antes (#419 +
    // item 5): esgotado confirmado continua barrando; nada confirmado, vende.
    const state = useCartStore.getState();
    const orderItems = state.items;
    if (orderItems.length === 0) return;
    const stockUnchecked = fresh == null;

    const blocked = getUnavailableCartItems(orderItems, state.knownLive);
    if (blocked.length > 0) {
      toast.error(`${blocked[0].reason} Remova esse item para continuar.`);
      showUnavailableSummary();
      return;
    }

    const orderTotal = sumCartItemTotals(orderItems, state.knownLive);
    // Linha que o cliente via fora do total voltou ao estoque na releitura:
    // não grava neste clique — a tela já mostra a linha e o total novo, e o
    // cliente confirma com um novo toque.
    const recovered = orderItems.some((item) => shownUnavailable.has(item.cartId));
    if (recovered) {
      toast.warning(
        `Um item voltou a ficar disponível e o total foi atualizado para ${formatCurrency(orderTotal)}. Confira e toque em "Finalizar Pedido" de novo.`
      );
      return;
    }
    // Total subiu durante a espera (item adicionado ou quantidade aumentada):
    // mesmo tratamento — nunca grava por valor maior que o mostrado no clique.
    // Compara os centavos EXIBIDOS: qualquer aumento de 1 centavo na tela já
    // exige novo clique.
    if (displayedCents(orderTotal) > displayedCents(shownTotal)) {
      toast.warning(
        `O total do pedido mudou para ${formatCurrency(orderTotal)}. Confira o carrinho e toque em "Finalizar Pedido" de novo.`
      );
      return;
    }
    // Linha que entrou durante a espera não foi revalidada (a leitura só
    // cobriu os ids do clique) nem vista pelo cliente — mesmo que uma remoção
    // compense o total. Pede nova confirmação; o próximo clique relê tudo.
    if (orderItems.some((item) => !shownCartIds.has(item.cartId))) {
      toast.warning(
        `O carrinho mudou e o total agora é ${formatCurrency(orderTotal)}. Confira e toque em "Finalizar Pedido" de novo.`
      );
      return;
    }

    if (!customerName.trim()) {
      toast.warning("Por favor, digite seu nome.");
      returnToContact();
      return;
    }

    // O telefone é o único jeito de a loja chamar o cliente (a atendente
    // manda o pedido pelo WhatsApp): precisa do DDD (revisão do #389).
    if (!waPhone(customerPhone)) {
      toast.warning("Digite seu WhatsApp com DDD, ex.: (95) 98424-4194.");
      returnToContact();
      return;
    }

    if (deliveryMethod === "delivery") {
      if (!street.trim() || !number.trim() || !neighborhood.trim()) {
        toast.warning(
          "Por favor, preencha o endereço completo (Rua, Número e Bairro)."
        );
        return;
      }

      if (isInvalidLocation) {
        toast.error(
          "Endereço fora da área de entrega permitida (Boa Vista - RR)."
        );
        return;
      }

      if (city !== "Boa Vista" || uf !== "RR") {
        setIsInvalidLocation(true);
        toast.error("Desculpe, realizamos entregas apenas em Boa Vista - RR.");
        return;
      }
    }

    if (stockUnchecked) {
      toast.info(
        "Não consegui conferir o estoque agora. A atendente confirma tudo pelo WhatsApp."
      );
    }
    setIsCheckingOut(true);

    try {
      const fullAddress = `${street}, ${number}, ${neighborhood} - ${city}`;
      const orderData = {
        createdAt: new Date().toISOString(),
        total: orderTotal,
        status: "pending",
        items: orderItems,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        deliveryMethod,
        address: deliveryMethod === "delivery" ? fullAddress : null,
        addressDetails:
          deliveryMethod === "delivery"
            ? {
                cep,
                street,
                number,
                neighborhood,
                city,
                reference: addressReference.trim() || null,
              }
            : null,
        paymentMethod,
        paymentTiming,
        // "Para quem paga" só existe em Entrega — na Retirada o estado já
        // fica travado em "store" pelo effect acima, mas o guard aqui é
        // explícito pra não depender só disso.
        pixPaymentDestination:
          paymentMethod === "pix" && deliveryMethod === "delivery"
            ? pixPaymentDestination
            : null,
        // "Troco para quanto" só existe quando o método é Dinheiro.
        changeFor:
          paymentMethod === "cash" ? cashChangeFor.trim() || null : null,
        observation: observation.trim() || null,
      };

      const cleanOrderData = JSON.parse(JSON.stringify(orderData));
      const docRef = await addDoc(collection(db, "orders"), cleanOrderData);

      // Pedido gravado = já está no admin, em tempo real. O WhatsApp NÃO
      // abre mais (relatório 27/10: no iPhone não abria e a venda se
      // perdia): a atendente manda a mensagem para o cliente. O cliente vai
      // direto para o rastreio, com o código em destaque.
      // Liga o destaque do ícone "Meu pedido" no topo do site.
      rememberOrder(docRef.id);

      clearCart();
      closeCart();
      router.push(`/meu-pedido?id=${docRef.id}&novo=1`);
      toast.success("Pedido enviado!");
    } catch (error: any) {
      console.error("Erro:", error);
      toast.error("Erro ao processar pedido.");
    } finally {
      setIsCheckingOut(false);
    }
  };


  if (!isMounted) return null;

  return (
    <>
      <Sheet open={isCartOpen} onOpenChange={(open) => !open && closeCart()}>
        <SheetContent className="flex flex-col w-full sm:max-w-md bg-slate-50 p-0 h-full">
          <SheetHeader className="p-6 bg-white border-b shrink-0">
            <SheetTitle className="flex items-center gap-2 text-xl">
              <ShoppingCart className="text-brand" /> Seu Carrinho
            </SheetTitle>
            {/* Só para leitor de tela: sem descrição o Radix avisa no console. */}
            <SheetDescription className="sr-only">
              Itens escolhidos, seus dados, entrega e forma de pagamento.
            </SheetDescription>
          </SheetHeader>

          {items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
              <ShoppingCart size={40} className="text-slate-400" />
              <h3 className="text-lg font-semibold text-slate-700">
                Carrinho vazio
              </h3>
              <Button
                variant="outline"
                onClick={closeCart}
                className="border-brand text-brand-secondary hover:bg-brand-soft hover:text-brand-secondary"
              >
                Voltar a Comprar
              </Button>
            </div>
          ) : (
            <>
              <div ref={cartScrollRef} className="flex-1 overflow-y-auto overscroll-contain bg-slate-50">
                <div className="p-6 space-y-4 pb-28">
                  {/* Resumo dos indisponíveis (item 5): contagem, lista com o
                      motivo e remoção coletiva explícita — nada sai do
                      carrinho sem o cliente pedir. */}
                  {hasUnavailable && (
                    <div
                      ref={unavailableSummaryRef}
                      id="cart-unavailable-summary"
                      tabIndex={-1}
                      role="status"
                      className="space-y-2 rounded-xl border border-[#E3141E]/30 bg-[#FDECEC] p-3 text-sm text-[#6B0F1A] outline-none focus-visible:ring-2 focus-visible:ring-[#6B0F1A]"
                    >
                      <p className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
                        {unavailableLines.length === 1
                          ? "1 item indisponível no carrinho"
                          : `${unavailableLines.length} itens indisponíveis no carrinho`}
                      </p>
                      <ul className="list-disc space-y-0.5 pl-5 text-xs">
                        {unavailableLines.map(({ item, reason }) => (
                          <li key={item.cartId}>{reason}</li>
                        ))}
                      </ul>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          removeItems(unavailableLines.map(({ item }) => item.cartId))
                        }
                        className="h-11 w-full border-[#6B0F1A]/40 bg-white font-semibold text-[#6B0F1A] hover:bg-white/80"
                      >
                        Remover itens indisponíveis
                      </Button>
                    </div>
                  )}
                  {items.map((item) => {
                    const imageUrl = getProductImage(
                      item.selectedVariant?.imageUrl ||
                        item.selectedImageUrl ||
                        item.product?.imageUrl,
                      item.product?.type || "DEFAULT"
                    );
                    const unavailableReason =
                      unavailableById.get(item.cartId) ?? null;
                    const itemPrice = unavailableReason
                      ? 0
                      : getCartItemTotal(item);

                    const isBow = item.type === "CUSTOM_RIBBON";
                    const isRibbon = !isBow && item.product?.type === "RIBBON";
                    const isSealed = isSealedRibbonRoll(item.product);
                    // Fita por metro: passo de 0,5 m; o "−" para em 0,5 m
                    // e não remove o item (relatório 27/10).
                    const perMeter = isPerMeterCartItem(item);
                    const unitLabel = item.product ? getEffectiveUnitLabel(item.product) : "un";

                    return (
                      <div
                        key={item.cartId}
                        className="bg-white p-3 rounded-xl border border-slate-100 shadow-sm flex items-start gap-3 relative"
                      >
                        <div className="relative w-16 h-16 bg-slate-100 rounded-lg overflow-hidden shrink-0 border">
                          <SafeImage
                            src={imageUrl}
                            name={item.product?.name}
                            alt=""
                            fill
                            sizes="64px"
                            className="object-cover"
                          />
                          {isRibbon && (
                            <div
                              className={cn(
                                "absolute bottom-0 inset-x-0 py-0.5 text-[9px] font-bold text-center backdrop-blur-xs truncate leading-none z-10",
                                isSealed
                                  ? "bg-brand-accent text-white"
                                  : "bg-brand-soft text-brand-accent border-t border-brand-accent/30"
                              )}
                            >
                              {isSealed ? "Rolo Fechado" : "Fita Aberta"}
                            </div>
                          )}
                          {isBow && (
                            <div className="absolute bottom-0 inset-x-0 py-0.5 text-[9px] font-bold text-center truncate leading-none z-10 bg-pink-950/80 text-pink-100">
                              Laço pronto
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0 pr-9">
                          <h4 className="font-medium text-slate-800 text-sm line-clamp-2">
                            {item.type === "CUSTOM_BALLOON" &&
                            item.balloonDetails
                              ? balloonItemLabel(item.balloonDetails)
                              : item.type === "CUSTOM_KIT"
                              ? `Kit: ${item.kitName}`
                              : item.product?.name}
                          </h4>
                          {isRibbon && (
                            <p
                              className={cn(
                                "text-xs font-semibold px-1.5 py-0.5 rounded-md inline-block mt-0.5",
                                isSealed
                                  ? "bg-brand-accent text-white border border-brand-accent"
                                  : "bg-brand-soft text-brand-accent border border-brand-accent/30"
                              )}
                            >
                              {isSealed
                                ? `Rolo fechado (${item.product?.ribbonInventory?.totalRollMeters || 0}m)`
                                : "Fita aberta (por metro)"}
                            </p>
                          )}
                          {isBow && (
                            <p className="text-xs font-semibold px-1.5 py-0.5 rounded-md inline-block mt-0.5 bg-pink-50 text-pink-800 border border-pink-200">
                              {[
                                "Laço",
                                item.customizations?.style?.replace(/^\s*laço\s*/i, ""),
                                item.customizations?.size,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          )}
                          {item.selectedVariant ? (
                            <p className="text-xs font-medium text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded-md inline-block mt-0.5">
                              {item.selectedVariant.type}:{" "}
                              {item.selectedVariant.name}
                            </p>
                          ) : (
                            item.selectedImageLabel && (
                              <p className="text-xs font-medium text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded-md inline-block mt-0.5">
                                Opção: {item.selectedImageLabel}
                              </p>
                            )
                          )}
                          {item.type === "CUSTOM_BALLOON" &&
                            item.balloonDetails && (
                              <p className="text-xs text-slate-500 mt-1">
                                Cor: {item.balloonDetails.color} |{" "}
                                {item.balloonDetails.unitsPerPackage} un/pac
                              </p>
                            )}
                          {unavailableReason && (
                            <p className="flex items-start gap-1 rounded-md bg-[#FDECEC] px-2 py-1 text-xs font-medium text-[#6B0F1A] mt-2">
                              <AlertTriangle size={13} className="mt-px shrink-0" aria-hidden="true" />
                              {unavailableReason} Remova pra continuar.
                            </p>
                          )}
                          <div className="flex items-center justify-between mt-2">
                            <p className="font-bold text-sm text-brand-secondary">
                              {unavailableReason
                                ? "—"
                                : formatCurrency(itemPrice)}
                            </p>
                            <div className="flex items-center gap-2">
                              {(item.type === "SIMPLE" ||
                                item.type === "CUSTOM_BALLOON") && (
                                <div className="flex items-center border rounded-md">
                                  <button
                                    onClick={() =>
                                      updateQuantity(
                                        item.cartId,
                                        perMeter
                                          ? stepMeters(item.quantity, -1)
                                          : item.quantity - 1
                                      )
                                    }
                                    aria-label={perMeter ? "Menos meio metro" : "Diminuir quantidade"}
                                    className="flex h-9 w-9 items-center justify-center hover:bg-slate-100"
                                  >
                                    -
                                  </button>
                                  <span className="text-xs px-1">
                                    {perMeter
                                      ? `${formatMeters(item.quantity)} m`
                                      : item.quantity}
                                  </span>
                                  <button
                                    onClick={() =>
                                      updateQuantity(
                                        item.cartId,
                                        perMeter
                                          ? stepMeters(item.quantity, 1)
                                          : item.quantity + 1
                                      )
                                    }
                                    aria-label={perMeter ? "Mais meio metro" : "Aumentar quantidade"}
                                    // Linha indisponível só diminui ou sai (item 5).
                                    disabled={!!unavailableReason}
                                    className="flex h-9 w-9 items-center justify-center hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                                  >
                                    +
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => removeItem(item.cartId)}
                          className="absolute top-0 right-0 flex h-9 w-9 items-center justify-center text-slate-300 hover:text-red-500"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="h-px bg-slate-200 mx-6 mb-6" />

                <div className="px-6 pb-28 space-y-4">
                  <div
                    ref={contactRef}
                    role="group"
                    aria-label="Dados de contato"
                    tabIndex={-1}
                    className="space-y-4 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-700"
                  >
                    <div className="space-y-2">
                      <Label htmlFor="checkout-name">Seu Nome *</Label>
                      <Input
                        id="checkout-name"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Digite seu nome"
                        className="bg-white"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="checkout-phone">
                        Seu Telefone / WhatsApp *
                      </Label>
                      <Input
                        id="checkout-phone"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(maskPhone(e.target.value))}
                        placeholder="(99) 99999-9999"
                        className="bg-white"
                        maxLength={15}
                        type="tel"
                        inputMode="numeric"
                      />
                    </div>
                  </div>

                  {/* Decisão-mãe: Retirar x Entrega decide se endereço e
                      "para quem paga" existem na tela. Sobe pra logo após
                      o contato e vira toggle segmentado (pill) — é a escolha
                      binária mais tocada da tela, alvo de toque grande (#72). */}
                  <div className="space-y-2">
                    <Label>Entrega</Label>
                    <div
                      role="radiogroup"
                      aria-label="Forma de entrega"
                      className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={deliveryMethod === "pickup"}
                        onClick={() => setDeliveryMethod("pickup")}
                        className={cn(
                          "h-11 rounded-md text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1",
                          deliveryMethod === "pickup"
                            ? "bg-white text-brand-secondary shadow-sm"
                            : "text-slate-500 hover:text-slate-700"
                        )}
                      >
                        Retirar
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={deliveryMethod === "delivery"}
                        onClick={() => setDeliveryMethod("delivery")}
                        className={cn(
                          "h-11 rounded-md text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1",
                          deliveryMethod === "delivery"
                            ? "bg-white text-brand-secondary shadow-sm"
                            : "text-slate-500 hover:text-slate-700"
                        )}
                      >
                        Entrega
                      </button>
                    </div>

                    {deliveryMethod === "delivery" && (
                      <div
                        className={cn(
                          "space-y-3 mt-3 p-3 rounded-lg border transition-colors",
                          isInvalidLocation
                            ? "bg-red-50 border-red-200"
                            : "bg-slate-50 border-slate-200"
                        )}
                      >
                        {isInvalidLocation && (
                          <div className="p-3 mb-2 space-y-2 text-xs text-red-700 bg-red-100 rounded border border-red-200 text-center">
                            <p className="font-medium">
                              Não entregamos nesse CEP, mas você pode retirar
                              na loja.
                            </p>
                            <Button
                              type="button"
                              onClick={() => setDeliveryMethod("pickup")}
                              className="h-11 w-full bg-white text-red-700 border border-red-300 hover:bg-red-50 font-semibold shadow-none"
                              variant="outline"
                            >
                              Retirar na loja
                            </Button>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                          <div className="col-span-1">
                            <Label htmlFor="checkout-cep" className="text-xs">
                              CEP
                            </Label>
                            <div className="relative">
                              <Input
                                id="checkout-cep"
                                value={cep}
                                onChange={(e) => {
                                  let value = e.target.value.replace(/\D/g, "");
                                  if (value.length > 8)
                                    value = value.slice(0, 8);
                                  if (value.length > 5) {
                                    value = `${value.slice(0, 5)}-${value.slice(
                                      5
                                    )}`;
                                  }
                                  setCep(value);
                                }}
                                onBlur={handleCepBlur}
                                placeholder="00000-000"
                                className={cn(
                                  "bg-white h-11",
                                  isInvalidLocation &&
                                    "border-red-300 ring-offset-red-100"
                                )}
                                maxLength={9}
                                inputMode="numeric"
                              />
                              {isLoadingCep && (
                                <>
                                  <Loader2 className="absolute right-2 top-3.5 h-4 w-4 animate-spin text-slate-400" aria-hidden="true" />
                                  <span className="sr-only" role="status">Buscando endereço…</span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="col-span-1">
                            <Label
                              htmlFor="checkout-number"
                              className="text-xs"
                            >
                              Número
                            </Label>
                            <Input
                              id="checkout-number"
                              value={number}
                              onChange={(e) => setNumber(e.target.value)}
                              placeholder="Nº"
                              disabled={isInvalidLocation}
                              className="bg-white h-11"
                              inputMode="numeric"
                            />
                          </div>
                        </div>

                        <div>
                          <Label htmlFor="checkout-street" className="text-xs">
                            Rua
                          </Label>
                          <Input
                            id="checkout-street"
                            value={street}
                            onChange={(e) => setStreet(e.target.value)}
                            placeholder="Nome da rua"
                            disabled={isInvalidLocation}
                            className="bg-white h-11"
                          />
                        </div>

                        <div>
                          <Label
                            htmlFor="checkout-neighborhood"
                            className="text-xs"
                          >
                            Bairro
                          </Label>
                          <Input
                            id="checkout-neighborhood"
                            value={neighborhood}
                            onChange={(e) => setNeighborhood(e.target.value)}
                            placeholder="Bairro"
                            disabled={isInvalidLocation}
                            className="bg-white h-11"
                          />
                        </div>
                        <div>
                          <Label htmlFor="checkout-city" className="text-xs">
                            Cidade (Fixo)
                          </Label>
                          <Input
                            id="checkout-city"
                            value={`${city} - ${uf}`}
                            readOnly
                            className={cn(
                              "h-11 bg-slate-100 text-slate-500 cursor-not-allowed",
                              isInvalidLocation && "text-red-500 font-medium"
                            )}
                          />
                        </div>
                        <div>
                          <Label
                            htmlFor="checkout-reference"
                            className="text-xs"
                          >
                            Ponto de referência (Opcional)
                          </Label>
                          <Input
                            id="checkout-reference"
                            value={addressReference}
                            onChange={(e) =>
                              setAddressReference(e.target.value)
                            }
                            placeholder="Ex: Perto do mercado, portão azul..."
                            disabled={isInvalidLocation}
                            className="bg-white h-11"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Entrega (#346): motoboy terceirizado, só Pix ou dinheiro.
                      Quem recebe sai da forma de pagamento. */}
                  {deliveryMethod === "delivery" && (
                    <div className="space-y-1.5 p-3 bg-blue-50 rounded-lg border border-blue-100 text-sm text-blue-900">
                      <p className="font-semibold">
                        Entrega por motoboy: corrida de {DELIVERY_FEE_TEXT}
                      </p>
                      <p className="text-xs">
                        O valor depende da distância (quase sempre R$ 10) e a
                        gente confirma pelo WhatsApp. Na entrega aceitamos
                        {" só Pix ou dinheiro:"}
                      </p>
                      <ul className="text-xs list-disc pl-4 space-y-0.5">
                        <li>
                          <b>Pix:</b> você paga para a loja o pedido + a corrida.
                        </li>
                        <li>
                          <b>Dinheiro:</b> você paga ao motoboy o pedido + a
                          corrida, na entrega.
                        </li>
                      </ul>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="checkout-payment">Forma de Pagamento</Label>
                    <Select
                      value={paymentMethod}
                      onValueChange={(v: any) => setPaymentMethod(v)}
                    >
                      <SelectTrigger id="checkout-payment" className="bg-white">
                        <SelectValue placeholder="Selecione..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="pix">💠 PIX</SelectItem>
                        <SelectItem
                          value="credit_card"
                          disabled={deliveryMethod === "delivery"}
                        >
                          💳 Cartão de Crédito
                        </SelectItem>
                        <SelectItem
                          value="debit_card"
                          disabled={deliveryMethod === "delivery"}
                        >
                          💳 Cartão de Débito
                        </SelectItem>
                        <SelectItem value="cash">💵 Dinheiro</SelectItem>
                      </SelectContent>
                    </Select>
                    {deliveryMethod === "delivery" && (
                      <p className="text-xs text-blue-600 mt-1">
                        * Na entrega: só <b>Pix</b> ou <b>Dinheiro</b>. Cartão
                        só na retirada.
                      </p>
                    )}
                    {paymentMethod === "cash" && (
                      <div className="space-y-1 mt-2">
                        <Label htmlFor="checkout-change" className="text-xs">
                          Troco para quanto? (Opcional)
                        </Label>
                        <Input
                          id="checkout-change"
                          value={cashChangeFor}
                          onChange={(e) => setCashChangeFor(e.target.value)}
                          placeholder="Ex: R$ 50"
                          className="bg-white h-9"
                          inputMode="numeric"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="checkout-observation">
                      Observação (Opcional)
                    </Label>
                    <Textarea
                      id="checkout-observation"
                      placeholder="Ex: Deixar na portaria, embrulhar pra presente..."
                      value={observation}
                      onChange={(e) => setObservation(e.target.value)}
                      className="bg-white min-h-[80px]"
                    />
                  </div>
                </div>
              </div>

              <SheetFooter className="p-6 bg-white border-t space-y-3 block shrink-0 z-10 shadow-lg">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-slate-500">Total</span>
                  <span className="text-2xl font-bold text-slate-900">
                    {formatCurrency(displayTotal)}
                  </span>
                </div>
                {hasUnavailable && (
                  <p
                    id="cart-checkout-blocked"
                    className="-mt-1 mb-2 rounded-md bg-[#FDECEC] px-2 py-1 text-xs font-medium text-[#6B0F1A]"
                  >
                    Remova os itens indisponíveis para finalizar.
                  </p>
                )}
                {deliveryMethod === "delivery" && (
                  <p className="-mt-2 mb-2 text-right text-xs text-slate-500">
                    + corrida do motoboy ({DELIVERY_FEE_TEXT}, a confirmar)
                  </p>
                )}
                <Button
                  onClick={handleCheckout}
                  disabled={isCheckingOut}
                  // Com indisponível conhecido o botão aparece desabilitado,
                  // mas o clique ainda revalida: se o item voltou, o total é
                  // atualizado e o cliente confirma com novo clique; se
                  // continua indisponível, avisa e leva ao resumo.
                  aria-disabled={hasUnavailable || undefined}
                  aria-describedby={hasUnavailable ? "cart-checkout-blocked" : undefined}
                  className={cn(
                    "w-full h-12 text-lg font-bold bg-brand hover:bg-brand-secondary text-white",
                    hasUnavailable && "opacity-50 hover:bg-brand"
                  )}
                >
                  {isCheckingOut ? (
                    <>
                      <Loader2 className="animate-spin" aria-hidden="true" />
                      Enviando pedido…
                    </>
                  ) : (
                    <>
                      <MessageCircle className="mr-2" /> Finalizar Pedido
                    </>
                  )}
                </Button>
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>

    </>
  );
}
