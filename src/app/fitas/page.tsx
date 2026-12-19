"use client";

import { RibbonUsageCarousel } from "@/components/features/RibbonUsageCarousel";
import { useEffect, useRef, useState, useMemo, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useRibbonProducts } from "@/hooks/useCatalogQueries";
import { useSettingsStore } from "@/store/settingsStore";
import { StoreHeader } from "@/components/layout/StoreHeader";
import { ProductCard } from "@/components/features/ProductCard";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Scissors,
  Package,
  Gift,
  ShoppingCart,
  Ruler,
  CheckCircle2,
  Lock,
  AlertCircle,
} from "lucide-react";
import { useCartStore } from "@/store/cartStore";
import { toast } from "sonner";
import { hexToRgb, getContrastColor } from "@/lib/utils";
import { resolveStorefrontColors } from "@/lib/storefront-theme";
import { LacoBuilder } from "@/components/features/LacoBuilder";
import { getProductImage } from "@/lib/image-utils";
import { SafeImage } from "@/components/ui/SafeImage";
import { getEffectiveUnitPrice } from "@/lib/ribbon-pricing";
import { getPurchaseBlock } from "@/lib/purchasable";
import type { Product } from "@/types";
import Link from "next/link";
import { filterRibbonsBy, ribbonFacets } from "@/lib/ribbon-facets";
import { PAGE_PRODUCTS, PAGE_SWATCHES, useShowMore } from "@/hooks/useShowMore";
import { ShowMoreButton } from "@/components/ui/ShowMoreButton";
import { RibbonSectionFilter } from "@/components/features/RibbonSectionFilter";
import { clampMeters, formatMeters, stepMeters } from "@/lib/meters";
import { AskWhatsAppButton } from "@/components/features/AskWhatsAppButton";
import { productQuestionText } from "@/lib/whatsapp";
import { EmptySearchHelp } from "@/components/features/EmptySearchHelp";

// Quantas fitas aparecem por vez (#345): celular simples sofre com 79 cards.
// Padrão de listas do #451: rolos são grade de produtos (12), fitas por
// metro são grade de amostras (18).
const ROLLS_PAGE = PAGE_PRODUCTS;
const METER_PAGE = PAGE_SWATCHES;

function FitasContent() {
  // Só as fitas, não o catálogo inteiro (#399).
  const { products: allProducts, loading: ribbonsLoading } = useRibbonProducts();
  const { addItem } = useCartStore();
  const { settings, fetchSettings } = useSettingsStore();
  const searchParams = useSearchParams();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState("rolls");
  const [selectedRibbonId, setSelectedRibbonId] = useState<string>("");
  const [meterAmount, setMeterAmount] = useState<number>(1);
  // Fita chegando via link da vitrine (ProductCard, issue #117): destacamos e
  // damos scroll até ela ao montar. Some depois do primeiro highlight pra não
  // ficar reaplicando ao trocar de aba manualmente.
  const [highlightedRibbonId, setHighlightedRibbonId] = useState<string>("");
  // Seção por linha e busca (#345), as mesmas nas duas abas.
  // Filtros por tamanho e acabamento (#454), compartilhados pelas duas abas.
  const [ribbonSize, setRibbonSize] = useState("");
  const [ribbonFinish, setRibbonFinish] = useState("");
  const [ribbonQuery, setRibbonQuery] = useState("");
  // Garante que o auto-scroll rode uma única vez para o deep-link inicial,
  // mesmo que o usuário troque de aba manualmente depois (o que também
  // dispara o mesmo efeito, já que ele depende de `activeTab`).
  const hasAutoScrolledRef = useRef(false);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  useEffect(() => {
    const tabParam = searchParams.get("aba");
    if (
      tabParam === "montador" ||
      tabParam === "laco" ||
      tabParam === "service"
    ) {
      setActiveTab("service");
    } else if (tabParam === "abertas" || tabParam === "meter") {
      setActiveTab("meter");
    } else if (tabParam === "fechados" || tabParam === "rolls") {
      setActiveTab("rolls");
    }

    const fitaParam = searchParams.get("fita");
    if (fitaParam) {
      setHighlightedRibbonId(fitaParam);
      if (tabParam === "abertas" || tabParam === "meter") {
        setSelectedRibbonId(fitaParam);
      }
    }
    // Só precisa rodar na montagem — não queremos reagir a mudanças
    // subsequentes de searchParams causadas por interação do usuário na página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Scroll até a fita destacada assim que a lista correspondente estiver
  // disponível (produtos carregam async, então esperamos allProducts também).
  // Depois do scroll inicial limpamos `fita` da URL (mantendo `aba`) pra o
  // destaque ser transitório — clicar em outros cards não deve reacender o
  // ring nem re-disparar scroll (issue #140).
  useEffect(() => {
    if (!highlightedRibbonId || hasAutoScrolledRef.current) return;
    const el = document.getElementById(`ribbon-${highlightedRibbonId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      hasAutoScrolledRef.current = true;

      const params = new URLSearchParams(searchParams.toString());
      params.delete("fita");
      const query = params.toString();
      router.replace(query ? `/fitas?${query}` : "/fitas", { scroll: false });
    }
    // Só depende dos gatilhos que fazem a fita ficar disponível pra scroll —
    // searchParams/router mudam a cada replace e não devem re-rodar isto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightedRibbonId, activeTab, allProducts]);

  const themeStyles = useMemo(() => {
    const { primary } = resolveStorefrontColors(settings.theme);
    return {
      "--primary": primary,
      "--primary-rgb": hexToRgb(primary),
      "--primary-contrast": getContrastColor(primary),
    } as React.CSSProperties;
  }, [settings]);

  const ribbonProducts = useMemo(
    () => allProducts.filter((p) => p.type === "RIBBON"),
    [allProducts]
  );

  const closedRolls = useMemo(
    () =>
      ribbonProducts.filter(
        (p) => p.ribbonInventory?.status === "FECHADO"
      ),
    [ribbonProducts]
  );

  const openRibbons = useMemo(
    () => ribbonProducts.filter((p) => p.ribbonInventory?.status === "ABERTO"),
    [ribbonProducts]
  );

  // Sem rolo fechado em estoque, a aba "Rolos" abriria vazia: começa em
  // "Por Metro" (#307). Só na primeira carga e só sem `?aba=` no link.
  const autoTabRef = useRef(false);
  useEffect(() => {
    if (autoTabRef.current || ribbonsLoading) return;
    autoTabRef.current = true;
    if (searchParams.get("aba")) return;
    const closedInStock = closedRolls.some((p) => p.inStock !== false);
    // Só troca se a cliente ainda está na aba de entrada: se ela já tocou em
    // outra enquanto carregava, fica onde escolheu (revisão do #434).
    if (!closedInStock && openRibbons.length > 0) {
      setActiveTab((t) => (t === "rolls" ? "meter" : t));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ribbonsLoading, closedRolls, openRibbons]);

  // Filtro + página (#345). A fita do link da vitrine vem primeiro, para
  // estar na primeira página e o scroll até ela funcionar.
  const highlightFirst = <T extends { id: string }>(list: T[]) => {
    const i = highlightedRibbonId ? list.findIndex((p) => p.id === highlightedRibbonId) : -1;
    return i > 0 ? [list[i], ...list.slice(0, i), ...list.slice(i + 1)] : list;
  };
  // Tamanho que não existe nesta aba (veio da outra: "32mm × 100m" no rolo,
  // "32mm" no metro) vale como "Todos".
  const rollFacetsAll = useMemo(
    () => ribbonFacets(closedRolls, { size: "", finish: "", query: "" }, "roll"),
    [closedRolls]
  );
  const meterFacetsAll = useMemo(
    () => ribbonFacets(openRibbons, { size: "", finish: "", query: "" }, "meter"),
    [openRibbons]
  );
  const rollFilter = {
    size: rollFacetsAll.sizes.some((x) => x.key === ribbonSize) ? ribbonSize : "",
    finish: rollFacetsAll.finishes.some((x) => x.key === ribbonFinish) ? ribbonFinish : "",
    query: ribbonQuery,
  };
  const meterFilter = {
    size: meterFacetsAll.sizes.some((x) => x.key === ribbonSize) ? ribbonSize : "",
    finish: meterFacetsAll.finishes.some((x) => x.key === ribbonFinish) ? ribbonFinish : "",
    query: ribbonQuery,
  };
  const rollFacets = ribbonFacets(closedRolls, rollFilter, "roll");
  const meterFacets = ribbonFacets(openRibbons, meterFilter, "meter");
  const filteredRolls = useMemo(
    () => highlightFirst(filterRibbonsBy(closedRolls, rollFilter, "roll")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [closedRolls, rollFilter.size, rollFilter.finish, ribbonQuery, highlightedRibbonId]
  );
  const filteredOpen = useMemo(
    () => highlightFirst(filterRibbonsBy(openRibbons, meterFilter, "meter")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openRibbons, meterFilter.size, meterFilter.finish, ribbonQuery, highlightedRibbonId]
  );
  const rollFiltered = Boolean(rollFilter.size || rollFilter.finish);
  const meterFiltered = Boolean(meterFilter.size || meterFilter.finish);
  // Contagem do "Todos" de cada linha: respeita o outro filtro e a busca.
  const countWithout = (list: typeof closedRolls, f: typeof rollFilter, mode: "roll" | "meter", skip: "size" | "finish") =>
    filterRibbonsBy(list, { ...f, [skip]: "" }, mode).length;
  const rollsPage = useShowMore(filteredRolls, ROLLS_PAGE, `${rollFilter.size}|${rollFilter.finish}|${ribbonQuery}`);
  const openPage = useShowMore(filteredOpen, METER_PAGE, `${meterFilter.size}|${meterFilter.finish}|${ribbonQuery}`, {
    // A fita escolhida continua visível mesmo além do corte (#451).
    pinned: (p) => p.id === selectedRibbonId,
  });

  const handleAddRoll = (product: Product) => {
    // Regra única de comprável (item 5): esgotado, com variação obrigatória
    // (/fitas não escolhe variação) ou sem preço não entram.
    const block = getPurchaseBlock(product);
    if (block === "out_of_stock") {
      toast.error("Esse rolo está esgotado no momento.");
      return;
    }
    if (block === "variant_required") {
      toast.error("Esse rolo tem opções. Escolha a opção na página do produto.");
      return;
    }
    const rollPrice = getEffectiveUnitPrice(product);
    if (block || rollPrice == null) {
      toast.error("Esse rolo ainda não tem preço configurado.");
      return;
    }

    addItem({
      cartId: crypto.randomUUID(),
      type: "SIMPLE",
      product: { ...product, name: `${product.name} (Rolo Fechado)` },
      quantity: 1,
      kitTotalAmount: rollPrice,
    });
  };

  const handleAddMeter = () => {
    const product = openRibbons.find((p) => p.id === selectedRibbonId);
    if (!product) return;
    // Bloqueio nunca limpa a seleção: o cliente vê o motivo na própria fita.
    const block = getPurchaseBlock(product);
    if (block === "out_of_stock") {
      toast.error("Essa fita está esgotada no momento.");
      return;
    }
    if (block === "variant_required") {
      toast.error("Essa fita tem opções. Escolha a opção na página do produto.");
      return;
    }
    const meterPrice = getEffectiveUnitPrice(product);
    if (block || meterPrice == null) {
      toast.error("Essa fita ainda não tem preço por metro configurado.");
      return;
    }
    // Sem teto pela metragem estimada do rolo aberto (#460): o número do site
    // é estimativa (o balcão vende sem lançar) e não pode barrar uma venda
    // que a loja consegue fazer. A metragem é conferida antes do corte.
    const meters = clampMeters(meterAmount);
    const totalPrice = meterPrice * meters;
    const added = addItem({
      cartId: crypto.randomUUID(),
      type: "SIMPLE",
      product: product,
      quantity: meters,
      kitTotalAmount: totalPrice,
    });
    // Store recusou (ex: esgotado já confirmado no carrinho): mantém a
    // seleção, o aviso já saiu do store.
    if (!added) return;
    setSelectedRibbonId("");
    setMeterAmount(1);

    // Scroll top no mobile para facilitar nova escolha
    if (window.innerWidth < 1024) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const selectedMeterProduct = openRibbons.find(
    (p) => p.id === selectedRibbonId
  );
  // Campo vazio no meio da digitação: mostra 0, não "NaN" (revisão do #387).
  const shownMeters = Number.isFinite(meterAmount) ? meterAmount : 0;
  const selectedMeterBlock = selectedMeterProduct
    ? getPurchaseBlock(selectedMeterProduct)
    : null;
  const selectedMeterPrice =
    selectedMeterProduct && !selectedMeterBlock
      ? getEffectiveUnitPrice(selectedMeterProduct)
      : null;
  // Fita bloqueada (ex: esgotada vinda por `?fita=`) fica sem total, e o
  // "Adicionar" trava.
  const meterTotalPrice =
    selectedMeterPrice != null ? selectedMeterPrice * shownMeters : null;
  // Motivo exibido no painel e na barra do celular quando a fita escolhida
  // não pode ser adicionada.
  const selectedMeterNotice =
    selectedMeterProduct && selectedMeterBlock === "out_of_stock" ? (
      <p className="text-sm font-medium text-[#6B0F1A] bg-[#FDECEC] rounded-lg px-3 py-2">
        Essa fita está esgotada no momento.
      </p>
    ) : selectedMeterProduct && selectedMeterBlock === "variant_required" ? (
      <p className="text-sm font-medium text-[#6B0F1A] bg-[#FDECEC] rounded-lg px-3 py-2">
        {selectedMeterProduct.name} tem opções.{" "}
        <Link
          href={`/produto/${selectedMeterProduct.id}`}
          className="font-semibold underline"
        >
          Escolher opção
        </Link>
      </p>
    ) : null;

  return (
    <main
      className="min-h-screen bg-slate-50 pb-32 lg:pb-20 transition-colors"
      style={themeStyles}
    >
      <StoreHeader compact />

      {/* Container Principal */}
      <div className="max-w-6xl mx-auto px-0 sm:px-4 mt-2 md:-mt-4 relative z-10">
        <div className="bg-white sm:rounded-3xl shadow-sm border-t sm:border border-slate-100 overflow-hidden min-h-[600px]">
          {/* Header da Página */}
          <div className="p-6 sm:p-8 border-b bg-linear-to-r from-slate-50 to-white">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-800 mb-2">
              Central de Fitas
            </h1>
            <p className="text-sm sm:text-base text-slate-500">
              Rolo fechado, fita por metro ou um laço feito por nós — escolha
              como prefere levar.
            </p>
          </div>

          <RibbonUsageCarousel
            page="fitas"
            finish={activeTab === "rolls" ? rollFilter.finish : activeTab === "meter" ? meterFilter.finish : undefined}
            filterByFinish
          />

          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full"
          >
            {/* Lista de Abas Sticky Mobile */}
            <div className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-100 px-4 sm:px-8 py-3 sm:py-6 shadow-sm sm:shadow-none sm:static">
              <TabsList className="w-full md:w-auto grid grid-cols-3 h-auto p-1 bg-slate-100 rounded-xl">
                <TabsTrigger
                  value="rolls"
                  className="min-h-11 py-2.5 sm:py-3 gap-2 data-[state=active]:bg-white data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all text-xs sm:text-sm font-medium"
                >
                  <Lock className="w-4 h-4" />{" "}
                  <span className="md:inline">
                    Rolos <span className="hidden sm:inline">Fechados</span>
                  </span>
                </TabsTrigger>
                <TabsTrigger
                  value="meter"
                  className="min-h-11 py-2.5 sm:py-3 gap-2 data-[state=active]:bg-white data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all text-xs sm:text-sm font-medium"
                >
                  <Scissors className="w-4 h-4" />{" "}
                  <span className="md:inline">Por Metro</span>
                </TabsTrigger>
                <TabsTrigger
                  value="service"
                  className="min-h-11 py-2.5 sm:py-3 gap-2 data-[state=active]:bg-white data-[state=active]:text-primary data-[state=active]:shadow-sm transition-all text-xs sm:text-sm font-medium"
                >
                  <Gift className="w-4 h-4" />{" "}
                  <span className="md:inline">Criar Laço</span>
                </TabsTrigger>
              </TabsList>
            </div>

            {/* CONTEÚDO: ROLOS FECHADOS */}
            <TabsContent
              value="rolls"
              className="p-4 sm:p-8 animate-in fade-in slide-in-from-bottom-2 duration-500 m-0"
            >
              <div className="flex items-center justify-between mb-4 sm:mb-6">
                <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
                  <Lock size={20} className="text-primary" /> Estoque Lacrado
                </h3>
                <span className="text-xs sm:text-sm text-slate-600 bg-slate-100 px-2 py-1 rounded-full">
                  {filteredRolls.length} {filteredRolls.length === 1 ? "opção" : "opções"}
                </span>
              </div>

              {closedRolls.length === 0 ? (
                <div className="text-center py-20 text-slate-500 bg-slate-50 rounded-xl border-2 border-dashed mx-4 sm:mx-0">
                  <Package size={48} className="mx-auto mb-4 opacity-20" />
                  <p>Nenhum rolo fechado disponível agora.</p>
                  {/* Estado vazio com saída: as outras abas (#285). */}
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab("meter")}
                      className="min-h-11 rounded-full border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:border-primary hover:text-primary"
                    >
                      Comprar por metro
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("service")}
                      className="min-h-11 rounded-full border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:border-primary hover:text-primary"
                    >
                      Criar um laço
                    </button>
                  </div>
                </div>
              ) : (
                <>
                <RibbonSectionFilter
                  sizes={rollFacets.sizes}
                  finishes={rollFacets.finishes}
                  sizeTotal={countWithout(closedRolls, rollFilter, "roll", "size")}
                  finishTotal={countWithout(closedRolls, rollFilter, "roll", "finish")}
                  size={rollFilter.size}
                  onSize={setRibbonSize}
                  finish={rollFilter.finish}
                  onFinish={setRibbonFinish}
                  query={ribbonQuery}
                  onQuery={setRibbonQuery}
                />
                {filteredRolls.length === 0 &&
                  (!rollFiltered && ribbonQuery.trim() ? (
                    // Busca vazia (#477): convida a verificar na loja física.
                    <EmptySearchHelp query={ribbonQuery} family="fita" />
                  ) : (
                    <p className="py-10 text-center text-sm text-slate-500">
                      {rollFiltered ? "Nenhuma fita com esse filtro." : "Nenhuma fita com esse nome."}
                    </p>
                  ))}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
                  {rollsPage.visible.map((product, i) => (
                    <div
                      key={product.id}
                      ref={rollsPage.itemRef(i)}
                      id={`ribbon-${product.id}`}
                      className={`relative rounded-xl transition-all ${
                        highlightedRibbonId === product.id
                          ? "ring-2 ring-primary ring-offset-2 animate-in zoom-in duration-300"
                          : ""
                      }`}
                    >
                      <ProductCard
                        product={product}
                        onSelect={() => handleAddRoll(product)}
                        actionLabel="Comprar"
                        disableRibbonRedirect
                      />
                      <div className="absolute top-2 right-2 bg-yellow-100 text-yellow-700 text-[10px] font-bold px-2 py-1 rounded-full flex items-center gap-1 shadow-sm z-10">
                        <Lock size={10} /> LACRADO
                      </div>
                    </div>
                  ))}
                </div>
                <ShowMoreButton
                  remaining={rollsPage.remaining}
                  pageSize={ROLLS_PAGE}
                  onClick={rollsPage.showMore}
                  shown={rollsPage.shown}
                  total={rollsPage.total}
                />
                </>
              )}
            </TabsContent>

            {/* CONTEÚDO: POR METRO (APENAS ABERTOS) */}
            <TabsContent
              value="meter"
              className="p-4 sm:p-8 animate-in fade-in slide-in-from-bottom-2 duration-500 m-0"
            >
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                <div className="lg:col-span-2 space-y-6 sm:space-y-8">
                  {/* SEÇÃO 1: ESCOLHA DA FITA */}
                  <section>
                    <h3 className="text-base sm:text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                      <span className="bg-slate-800 text-white w-6 h-6 rounded-full flex items-center justify-center text-xs shrink-0">
                        1
                      </span>{" "}
                      Escolha a Fita
                    </h3>

                    {openRibbons.length === 0 ? (
                      <div className="p-6 bg-yellow-50 text-yellow-800 rounded-xl border border-yellow-100 flex items-center gap-3 text-sm">
                        <AlertCircle size={20} className="shrink-0" />
                        <div>
                          Sem fitas abertas no momento.
                          <br />
                          Confira os <strong>Rolos Fechados</strong>!
                        </div>
                      </div>
                    ) : (
                      <>
                      <RibbonSectionFilter
                        sizes={meterFacets.sizes}
                        finishes={meterFacets.finishes}
                        sizeTotal={countWithout(openRibbons, meterFilter, "meter", "size")}
                        finishTotal={countWithout(openRibbons, meterFilter, "meter", "finish")}
                        size={meterFilter.size}
                        onSize={setRibbonSize}
                        finish={meterFilter.finish}
                        onFinish={setRibbonFinish}
                        query={ribbonQuery}
                        onQuery={setRibbonQuery}
                      />
                      {filteredOpen.length === 0 &&
                        (!meterFiltered && ribbonQuery.trim() ? (
                          <EmptySearchHelp query={ribbonQuery} family="fita" />
                        ) : (
                          <p className="py-6 text-center text-sm text-slate-500">
                            {meterFiltered ? "Nenhuma fita com esse filtro." : "Nenhuma fita com esse nome."}
                          </p>
                        ))}
                      {/* Grid responsivo ajustado para mobile e desktop */}
                      {/* Sem caixa com rolagem própria (#451): a página rola com um gesto só. */}
                      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3 p-1">
                        {openPage.visible.map((ribbon, i) => {
                          const imgUrl = getProductImage(
                            ribbon.imageUrl,
                            ribbon.type
                          );
                          const ribbonPrice = getEffectiveUnitPrice(ribbon);
                          // Esgotada ou sem preço: amostra travada. Com
                          // variação obrigatória: pode ser escolhida, mas o
                          // "Adicionar" trava e aponta a página do produto.
                          const ribbonBlock = getPurchaseBlock(ribbon);
                          const ribbonSoldOut = ribbonBlock === "out_of_stock";
                          const unavailable =
                            ribbonSoldOut || ribbonBlock === "price_unavailable";
                          return (
                            <div
                              key={ribbon.id}
                              ref={openPage.itemRef(i)}
                              id={`ribbon-${ribbon.id}`}
                              role="button"
                              tabIndex={unavailable ? -1 : 0}
                              aria-pressed={selectedRibbonId === ribbon.id}
                              aria-disabled={unavailable || undefined}
                              onClick={() =>
                                !unavailable && setSelectedRibbonId(ribbon.id)
                              }
                              onKeyDown={(e) => {
                                if (!unavailable && (e.key === "Enter" || e.key === " ")) {
                                  e.preventDefault();
                                  setSelectedRibbonId(ribbon.id);
                                }
                              }}
                              className={`rounded-lg border p-2 flex flex-col items-center gap-2 transition-all relative group ${
                                unavailable
                                  ? "opacity-50 grayscale cursor-not-allowed border-slate-200 bg-white"
                                  : `cursor-pointer hover:shadow-md ${
                                      selectedRibbonId === ribbon.id
                                        ? "border-primary ring-2 ring-primary ring-opacity-20 bg-[#FDECEC]"
                                        : "border-slate-200 bg-white hover:border-(--primary)/50"
                                    }`
                              }`}
                            >
                              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-slate-100 relative overflow-hidden shrink-0">
                                <SafeImage
                                  src={imgUrl}
                                  alt={ribbon.name}
                                  name={ribbon.name}
                                  fill
                                  sizes="(min-width: 640px) 48px, 40px"
                                  className="object-cover"
                                />
                              </div>
                              <span className="text-[10px] sm:text-xs text-center line-clamp-2 leading-tight font-medium text-slate-600 group-hover:text-slate-900">
                                {ribbon.name}
                              </span>
                              <span className="text-[10px] font-bold text-slate-600 mt-auto">
                                {ribbonSoldOut
                                  ? "Esgotada"
                                  : unavailable
                                  ? "Indisponível"
                                  : ribbonPrice == null
                                  ? "Com opções"
                                  : `R$ ${ribbonPrice.toFixed(2)}/m`}
                              </span>
                              {selectedRibbonId === ribbon.id && (
                                <div className="absolute top-1 right-1 bg-white rounded-full p-0.5 shadow-sm">
                                  <CheckCircle2 className="text-primary w-3 h-3 sm:w-4 sm:h-4" />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <ShowMoreButton
                        remaining={openPage.remaining}
                        pageSize={METER_PAGE}
                        onClick={openPage.showMore}
                        shown={openPage.shown}
                        total={openPage.total}
                      />
                      </>
                    )}
                  </section>

                  {/* SEÇÃO 2: QUANTIDADE */}
                  <section
                    className={`transition-opacity duration-300 ${
                      selectedRibbonId
                        ? "opacity-100"
                        : "opacity-40 pointer-events-none grayscale"
                    }`}
                  >
                    <h3 className="text-base sm:text-lg font-bold text-slate-800 mb-4 flex items-center gap-2">
                      <span className="bg-slate-800 text-white w-6 h-6 rounded-full flex items-center justify-center text-xs shrink-0">
                        2
                      </span>{" "}
                      Quantos Metros?
                    </h3>

                    <div className="bg-slate-50 p-4 sm:p-6 rounded-xl border border-slate-100 flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
                      <div className="flex items-center border rounded-xl bg-white overflow-hidden shadow-sm h-12 sm:h-14">
                        <button
                          onClick={() =>
                            setMeterAmount(stepMeters(meterAmount, -1))
                          }
                          aria-label="Menos meio metro"
                          className="w-12 sm:w-14 h-full hover:bg-slate-50 text-slate-500 border-r text-xl flex items-center justify-center active:bg-slate-100 touch-manipulation"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.5"
                          min={0.5}
                          aria-label="Metros"
                          value={Number.isNaN(meterAmount) ? "" : meterAmount}
                          onChange={(e) =>
                            setMeterAmount(parseFloat(e.target.value))
                          }
                          // Mínimo de 0,5 m (relatório 27/10): corrige ao
                          // sair do campo, para não brigar com a digitação.
                          onBlur={() =>
                            setMeterAmount(clampMeters(meterAmount))
                          }
                          className="w-20 sm:w-24 text-center border-none font-bold text-lg sm:text-xl focus:ring-0 outline-none text-slate-800"
                        />
                        <button
                          onClick={() =>
                            setMeterAmount(stepMeters(meterAmount, 1))
                          }
                          aria-label="Mais meio metro"
                          className="w-12 sm:w-14 h-full hover:bg-slate-50 text-slate-500 border-l text-xl flex items-center justify-center active:bg-slate-100 touch-manipulation"
                        >
                          +
                        </button>
                      </div>
                      <span className="text-sm font-medium text-slate-500 uppercase tracking-wide">
                        metros lineares
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-slate-600">
                      A metragem é conferida antes do corte.
                    </p>
                    <AskWhatsAppButton
                      className="mt-2 sm:w-auto"
                      text={
                        selectedMeterProduct
                          ? productQuestionText(
                              `${selectedMeterProduct.name} (${formatMeters(shownMeters)} m)`
                            )
                          : "Oi! Tenho uma dúvida sobre as fitas por metro."
                      }
                    />
                  </section>
                </div>

                {/* PAINEL LATERAL (DESKTOP SOMENTE) */}
                <div className="lg:col-span-1 hidden lg:block">
                  <div className="bg-white rounded-2xl shadow-lg border border-slate-100 p-6 sticky top-24">
                    <h3 className="text-xl font-bold text-slate-800 mb-6 text-center">
                      Resumo do Corte
                    </h3>
                    <div className="space-y-6">
                      <div className="w-full aspect-square bg-slate-50 rounded-xl border border-dashed border-slate-300 flex items-center justify-center relative overflow-hidden">
                        {selectedRibbonId ? (
                          <div className="text-center animate-in zoom-in duration-300 w-full p-4">
                            <div className="relative w-24 h-24 mx-auto mb-3 rounded-full overflow-hidden border-4 border-white shadow-md">
                              <SafeImage
                                src={getProductImage(
                                  selectedMeterProduct?.imageUrl,
                                  selectedMeterProduct?.type
                                )}
                                alt={selectedMeterProduct?.name || ""}
                                name={selectedMeterProduct?.name || ""}
                                fill
                                sizes="96px"
                                className="object-cover"
                              />
                            </div>
                            <p className="text-sm font-bold text-primary line-clamp-2 leading-tight px-2">
                              {selectedMeterProduct?.name}
                            </p>
                            <p className="text-xs text-slate-500 mt-1">
                              {shownMeters} metros
                            </p>
                          </div>
                        ) : (
                          <div className="text-slate-500 flex flex-col items-center">
                            <Ruler size={32} className="opacity-40 mb-2" />
                            <p className="text-sm">Selecione uma fita</p>
                          </div>
                        )}
                      </div>

                      <div className="space-y-3 text-sm">
                        <div className="flex justify-between py-2 border-b border-slate-100">
                          <span className="text-slate-500">Valor Unit.</span>
                          <span className="font-medium text-slate-800">
                            {selectedMeterPrice != null
                              ? `R$ ${selectedMeterPrice.toFixed(2)}/m`
                              : "Indisponível"}
                          </span>
                        </div>
                        <div className="flex justify-between py-2 border-b border-slate-100">
                          <span className="text-slate-500">Quantidade</span>
                          <span className="font-medium text-slate-800">
                            {shownMeters}m
                          </span>
                        </div>
                      </div>

                      <div className="pt-2">
                        <div className="flex justify-between items-end mb-4">
                          <span className="text-slate-500 font-medium">
                            Total
                          </span>
                          <span className="text-3xl font-bold text-[#6B0F1A]">
                            {meterTotalPrice != null
                              ? `R$ ${meterTotalPrice.toFixed(2)}`
                              : "—"}
                          </span>
                        </div>
                        {selectedMeterNotice && (
                          <div className="mb-3">{selectedMeterNotice}</div>
                        )}
                        <Button
                          onClick={handleAddMeter}
                          disabled={!selectedRibbonId || meterTotalPrice == null}
                          className="w-full h-12 text-lg font-bold shadow-md transition-transform hover:scale-[1.02]"
                          style={{
                            backgroundColor: selectedRibbonId
                              ? "var(--primary)"
                              : undefined,
                            color: "var(--primary-contrast)",
                          }}
                        >
                          <ShoppingCart className="mr-2 h-5 w-5" /> Adicionar
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* BARRA FIXA MOBILE (Para aba "Por Metro") */}
                <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 p-4 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] z-50 lg:hidden flex flex-wrap items-center justify-between gap-x-4 gap-y-2 safe-area-pb">
                  {selectedMeterNotice && (
                    <div className="w-full">{selectedMeterNotice}</div>
                  )}
                  <div className="flex flex-col">
                    <span className="text-xs text-slate-500 font-medium">
                      Total ({shownMeters}m)
                    </span>
                    <span className="text-xl font-bold text-[#6B0F1A]">
                      {meterTotalPrice != null
                        ? `R$ ${meterTotalPrice.toFixed(2)}`
                        : "—"}
                    </span>
                  </div>
                  <Button
                    onClick={handleAddMeter}
                    disabled={!selectedRibbonId || meterTotalPrice == null}
                    className="flex-1 h-12 text-base font-bold rounded-xl shadow-sm"
                    style={{
                      backgroundColor: selectedRibbonId
                        ? "var(--primary)"
                        : undefined,
                    }}
                  >
                    {!selectedRibbonId ? (
                      "Selecione..."
                    ) : selectedMeterBlock === "out_of_stock" ? (
                      "Esgotada"
                    ) : selectedMeterBlock === "variant_required" ? (
                      "Escolha a opção"
                    ) : meterTotalPrice == null ? (
                      "Indisponível"
                    ) : (
                      <>
                        <ShoppingCart className="mr-2 h-5 w-5" /> Adicionar
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* CONTEÚDO: MONTADOR DE LAÇO */}
            <TabsContent
              value="service"
              className="p-4 sm:p-8 animate-in fade-in slide-in-from-bottom-2 duration-500 m-0"
            >
              <LacoBuilder />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </main>
  );
}

export default function FitasPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <div className="w-8 h-8 border-4 border-slate-200 border-t-primary rounded-full animate-spin"></div>
        </div>
      }
    >
      <FitasContent />
    </Suspense>
  );
}
