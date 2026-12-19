"use client";

import { RibbonUsageCarousel } from "@/components/features/RibbonUsageCarousel";
import { ribbonFinishOf } from "@/lib/ribbon-facets";
import { useEffect, useState } from "react";
import { Product, ProductVariant, ProductImage, CartItem } from "@/types";
import { useCartStore } from "@/store/cartStore";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ShoppingCart, ShieldCheck } from "lucide-react";
import { ProductImageGallery } from "@/components/features/ProductImageGallery";
import { ProductCard } from "@/components/features/ProductCard";
import { BackButton } from "@/components/ui/BackButton";
import { cn } from "@/lib/utils";
import { getEffectiveUnitPrice, getEffectiveUnitLabel } from "@/lib/ribbon-pricing";
import { isMarkedOutOfStock } from "@/lib/purchasable";
import { useRecentlyViewed } from "@/hooks/useRecentlyViewed";
import { useProductNeighbors } from "@/hooks/useCatalogQueries";
import { StockNote } from "@/components/features/StockNote";
import { productQuestionText } from "@/lib/whatsapp";
import { SITE_URL } from "@/lib/siteUrl";
import { ShowMoreButton } from "@/components/ui/ShowMoreButton";
import { PAGE_OPTIONS } from "@/hooks/useShowMore";
import { ProductDetails } from "@/components/features/ProductDetails";

// Cap de exibição das duas vitrines novas (issue #168) — mesma ordem de
// grandeza de MAX_RECENTLY_VIEWED (useRecentlyViewed.ts), o bastante pra
// preencher 2 fileiras de grid sem virar uma lista longa abaixo do CTA
// principal.
const RELATED_PRODUCTS_LIMIT = 8;

// Uma dimensão "casa" só quando o valor existe dos dois lados e é igual —
// `variantAttrs?.[k] === selection[k]` sozinho deixaria `undefined ===
// undefined` passar como match (variação sem essa dimensão "combinando" com
// o cliente ainda não ter escolhido nada), permitindo considerar a seleção
// completa sem o cliente ter escolhido todas as dimensões visíveis.
function attributesMatch(
  variantAttrs: Record<string, string> | undefined,
  selection: Record<string, string>,
  keys: string[]
): boolean {
  return keys.every(
    (k) => variantAttrs?.[k] !== undefined && variantAttrs[k] === selection[k]
  );
}

function countMatchingAttributes(
  variantAttrs: Record<string, string> | undefined,
  selection: Record<string, string>,
  keys: string[]
): number {
  return keys.filter(
    (k) => variantAttrs?.[k] !== undefined && variantAttrs[k] === selection[k]
  ).length;
}

// Um valor de dimensão só aparece como opção se existir alguma variação com
// esse valor QUE TAMBÉM bata com as outras dimensões já escolhidas (a própria
// dimensão sendo avaliada não entra nessa checagem — é o candidato, não uma
// restrição). Ex: se "Azul" já está escolhido em Cor e não existe nenhuma
// variação "Tamanho: M, Cor: Azul", "M" não aparece em Tamanho.
function isOptionAvailable(
  variants: ProductVariant[],
  key: string,
  value: string,
  selection: Record<string, string>
): boolean {
  return variants.some(
    (v) =>
      v.attributes?.[key] === value &&
      Object.entries(selection).every(
        ([k, val]) => k === key || v.attributes?.[k] === val
      )
  );
}

// Mesma ideia aplicada às miniaturas: uma imagem vinculada a uma variação só
// aparece se essa variação (ou alguma outra que use a mesma foto) bater com
// tudo que já foi escolhido. Imagem sem variação nenhuma vinculada (foto
// genérica do produto) não é afetada, sempre aparece.
function isImageRelevant(
  image: ProductImage,
  variants: ProductVariant[],
  selection: Record<string, string>
): boolean {
  const linkedVariants = variants.filter((v) => v.imageUrl === image.url);
  if (linkedVariants.length === 0) return true;
  return linkedVariants.some((v) =>
    Object.entries(selection).every(([k, val]) => v.attributes?.[k] === val)
  );
}

interface ProductPageClientProps {
  product: Product;
  // Última importação do Noturno (ISO) e prazo das Configurações (#460).
  stockCheckedAt?: string | null;
  stockFreshDays?: number;
}

export default function ProductPageClient({
  product,
  stockCheckedAt = null,
  stockFreshDays,
}: ProductPageClientProps) {
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    null
  );
  // Modo "matriz" (dimensões combinadas, ex: Tamanho + Cor) — um valor
  // escolhido por dimensão, em vez de um único id de variação. Ver
  // `isMatrixMode` abaixo.
  const [selectedAttributes, setSelectedAttributes] = useState<
    Record<string, string>
  >({});
  const [showError, setShowError] = useState(false);
  const [animateButton, setAnimateButton] = useState(false);
  const { addItem, openCart } = useCartStore();

  // Item 1 — "vistos recentemente" (client-side puro, localStorage, sem
  // conta/login — ver useRecentlyViewed.ts). Registra a visita ATUAL a cada
  // troca de produto (navegação client-side entre duas páginas de produto
  // reaproveita esta mesma instância do componente, então depende de
  // `product.id`, não só do mount).
  const { recentIds, recordVisit } = useRecentlyViewed();

  useEffect(() => {
    recordVisit(product.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  // "Vistos recentemente" (sem o produto atual) e "relacionados" por
  // categoria/subcategoria. Sem baixar o catálogo inteiro: lê só esses
  // produtos, ou filtra a store se ela já estiver carregada (#399).
  const { recentlyViewedProducts: recentAll, relatedProducts } = useProductNeighbors(
    product,
    recentIds,
    RELATED_PRODUCTS_LIMIT
  );
  // Mesmo teto nas duas vitrines de apoio (#451): 8.
  const recentlyViewedProducts = recentAll.slice(0, RELATED_PRODUCTS_LIMIT);
  // Grupos de opções abertos por inteiro ("Ver todas as N opções", #451).
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  // Ao abrir um grupo, o foco vai para o primeiro chip que apareceu (padrão
  // do #451; revisão do #470).
  const [focusGroup, setFocusGroup] = useState<string | null>(null);
  useEffect(() => {
    if (!focusGroup) return;
    const el = document.querySelector<HTMLElement>(
      `[data-options-group="${CSS.escape(focusGroup)}"] button:nth-of-type(${PAGE_OPTIONS + 1})`
    );
    el?.focus();
    setFocusGroup(null);
  }, [focusGroup]);
  const capOptions = <T,>(group: string, list: T[], isSelected: (x: T) => boolean): T[] =>
    openGroups[group] || list.length <= PAGE_OPTIONS
      ? list
      : [...list.slice(0, PAGE_OPTIONS), ...list.slice(PAGE_OPTIONS).filter(isSelected)];
  const moreOptionsButton = (group: string, total: number, shown: number) =>
    !openGroups[group] && total > shown ? (
      <ShowMoreButton
        variant="options"
        remaining={total - shown}
        pageSize={total}
        total={total}
        onClick={() => {
          setOpenGroups((g) => ({ ...g, [group]: true }));
          setFocusGroup(group);
        }}
      />
    ) : null;

  // Deriva a seleção inicial a partir do produto já resolvido no servidor.
  // Mantém as dependências em `product.id` (equivalente ao antigo `[id]` do
  // useEffect de fetch) — navegação client-side entre dois produtos reaproveita
  // a mesma instância do componente, então precisa resetar a seleção quando o
  // produto muda, não só na primeira montagem.
  useEffect(() => {
    // Set initial image from images array (Cover)
    // BUT DO NOT AUTO-SELECT LABEL if there are variations
    if (product.images && product.images.length > 0) {
      const cover =
        product.images.find((img) => img.isCover) || product.images[0];
      setSelectedImage(cover.url);
      setSelectedLabel(null); // Always start with no selection
    } else {
      setSelectedImage(product.imageUrl || null);
    }

    // A variação padrão é a que bate com a capa escolhida pelo admin
    // (sinal mais forte de "isso é o que deve aparecer primeiro") —
    // sem cover correspondente, cai pra primeira variação da lista,
    // exibida antes de qualquer escolha do cliente, em vez de deixar
    // preço/imagem em branco até ele clicar numa opção (feedback:
    // "Selecione uma Variação" ficava travando a compra mesmo com
    // opções óbvias disponíveis; a ordem das variações é controlada
    // pelo admin).
    if (product.variants?.length) {
      const cover = product.images?.find((img) => img.isCover);
      const defaultVariant =
        (cover && product.variants.find((v) => v.imageUrl === cover.url)) ||
        product.variants[0];
      const matrixMode = product.variants.every(
        (v) => v.attributes && Object.keys(v.attributes).length > 0
      );
      if (matrixMode) {
        setSelectedAttributes(defaultVariant.attributes!);
      } else {
        setSelectedVariantId(defaultVariant.id);
      }
      if (defaultVariant.imageUrl) {
        setSelectedImage(defaultVariant.imageUrl);
      }
    } else {
      setSelectedAttributes({});
      setSelectedVariantId(null);
    }
  }, [product]);

  // Produto com variações estruturadas (Fatia C do addendum de variações) —
  // sistema novo, independente de imagem. Produto sem `variants` cai no
  // sistema antigo (label na imagem) sem nenhuma mudança de comportamento.
  const hasStructuredVariants = !!product?.variants?.length;

  // Modo "matriz": todas as variações têm `attributes` (dimensões
  // combinadas, ex: Tamanho + Cor). Checado pelo array inteiro, não só
  // `variants[0]` — um array misto (algumas com `attributes`, outras sem)
  // cai pro caminho legado inteiro em vez de esconder silenciosamente as
  // variações sem `attributes`.
  const isMatrixMode =
    !!product?.variants?.length &&
    product.variants.every(
      (v) => v.attributes && Object.keys(v.attributes).length > 0
    );

  // Caminho legado (sem `attributes`): agrupa por `.type`, um único
  // `selectedVariantId` — comportamento inalterado.
  const variantGroups = product?.variants?.reduce<
    Record<string, ProductVariant[]>
  >((acc, v) => {
    (acc[v.type] ||= []).push(v);
    return acc;
  }, {});

  // Caminho matriz: união ordenada (primeira aparição) das dimensões e, por
  // dimensão, os valores distintos disponíveis. A ordem das variações (que o
  // admin já controla via as setas de reordenar) controla a ordem de
  // exibição das dimensões.
  const dimensionKeys: string[] = [];
  const dimensionOptions: Record<string, string[]> = {};
  if (isMatrixMode) {
    product?.variants?.forEach((v) => {
      Object.entries(v.attributes || {}).forEach(([key, value]) => {
        if (!dimensionKeys.includes(key)) {
          dimensionKeys.push(key);
          dimensionOptions[key] = [];
        }
        if (!dimensionOptions[key].includes(value)) {
          dimensionOptions[key].push(value);
        }
      });
    });
  }

  const selectedVariant = hasStructuredVariants
    ? isMatrixMode
      ? product?.variants?.find((v) =>
          attributesMatch(v.attributes, selectedAttributes, dimensionKeys)
        )
      : product?.variants?.find((v) => v.id === selectedVariantId)
    : undefined;

  // Determine the cover image consistently (match useEffect logic)
  const coverImage =
    product?.images?.find((img) => img.isCover) || product?.images?.[0];

  // Miniaturas seguem a mesma regra dos chips de dimensão: uma foto
  // vinculada a uma variação incompatível com a seleção atual (ex: "M" numa
  // foto de Cor Vermelho enquanto Cor Azul já está escolhido) não aparece.
  const galleryImages = isMatrixMode
    ? (product?.images || []).filter((img) =>
        isImageRelevant(img, product?.variants || [], selectedAttributes)
      )
    : product?.images || [];

  // Clique em QUALQUER imagem (thumbnail, seta do carrossel ou tela cheia)
  // passa por aqui — a ligação com variação/rótulo é centralizada nesta
  // função, então navegar pelo carrossel ou clicar numa thumbnail vinculada
  // a uma variação seleciona essa variação, do mesmo jeito que clicar no
  // próprio chip da variação já troca a imagem.
  const handleImageSelect = (url: string) => {
    setSelectedImage(url);
    setShowError(false);

    if (isMatrixMode) {
      // Mais de uma combinação pode compartilhar a mesma foto (ex: uma foto
      // genérica de "GG" usada em GG-Vermelho e GG-Azul). Em vez do primeiro
      // match — que poderia sobrescrever uma dimensão já escolhida pelo
      // cliente — usa a combinação que mais concorda com a seleção atual.
      const candidates =
        product?.variants?.filter((v) => v.imageUrl === url) || [];
      const linkedVariant = candidates.reduce<ProductVariant | undefined>(
        (best, v) => {
          const score = countMatchingAttributes(
            v.attributes,
            selectedAttributes,
            dimensionKeys
          );
          const bestScore = best
            ? countMatchingAttributes(
                best.attributes,
                selectedAttributes,
                dimensionKeys
              )
            : -1;
          return score > bestScore ? v : best;
        },
        undefined
      );
      if (linkedVariant) {
        setSelectedAttributes(linkedVariant.attributes!);
      }
      return;
    }

    if (hasStructuredVariants) {
      const linkedVariant = product?.variants?.find(
        (v) => v.imageUrl === url
      );
      if (linkedVariant) {
        setSelectedVariantId(linkedVariant.id);
      }
      // Imagem sem variação vinculada (ex: capa): só troca a foto em
      // exibição, não mexe na variação já escolhida.
      return;
    }

    // Sistema antigo (produtos sem `variants`) — comportamento inalterado.
    const img = product?.images?.find((i) => i.url === url);
    const isCover = coverImage && img?.id === coverImage.id;
    if (img && !isCover && img.label) {
      setSelectedLabel(img.label);
    } else {
      setSelectedLabel(null);
    }
  };

  const handleVariantSelect = (variant: ProductVariant) => {
    setSelectedVariantId(variant.id);
    setShowError(false);
    if (variant.imageUrl) {
      setSelectedImage(variant.imageUrl);
    }
  };

  // Escolher um valor de dimensão nunca mexe nas outras dimensões já
  // escolhidas — esse é o fix do bug de "trocar a cor desmarca o tamanho".
  // Resolve o variant sincronamente (não dentro do updater funcional do
  // setState) só pra poder também atualizar a imagem exibida.
  const handleDimensionSelect = (key: string, value: string) => {
    const next = { ...selectedAttributes, [key]: value };
    setSelectedAttributes(next);
    setShowError(false);
    const resolved = product?.variants?.find((v) =>
      attributesMatch(v.attributes, next, dimensionKeys)
    );
    if (resolved?.imageUrl) {
      setSelectedImage(resolved.imageUrl);
    }
  };

  // Helper to determine if product has variations (images with labels that are NOT cover)
  // strict check: ignore the determined cover image by ID — só relevante pro
  // sistema antigo, produto com `variants` nunca usa isso.
  const hasVariations =
    !hasStructuredVariants &&
    product?.images?.some((img) => img.id !== coverImage?.id && !!img.label);

  // Toda dimensão visível tem um valor escolhido — ainda não garante que a
  // COMBINAÇÃO resultante existe como variação (ver `combinationUnavailable`
  // abaixo), só que o cliente não deixou nenhuma em branco.
  const allDimensionsChosen =
    !isMatrixMode ||
    dimensionKeys.every((k) => selectedAttributes[k] !== undefined);

  // Falta escolher: modo matriz exige toda dimensão preenchida; modo legado
  // exige um id; sistema antigo exige um label.
  const missingSelection = hasStructuredVariants
    ? isMatrixMode
      ? !allDimensionsChosen
      : !selectedVariantId
    : hasVariations && !selectedLabel;

  // Cliente escolheu um valor pra cada dimensão, mas essa combinação
  // específica nunca foi cadastrada (ex: só "P + Azul" existe, "M + Azul"
  // não) — diferente de "faltou escolher", não pode usar a mesma mensagem
  // "Selecione uma Variação" (o cliente já escolheu tudo que via na tela).
  const combinationUnavailable =
    isMatrixMode && allDimensionsChosen && !selectedVariant;

  // Variação escolhida mas esgotada especificamente nessa opção.
  const variantOutOfStock = selectedVariant?.inStock === false;

  const isSelectionMissing =
    missingSelection || combinationUnavailable || variantOutOfStock;

  const effectivePrice = product
    ? selectedVariant?.price ?? getEffectiveUnitPrice(product)
    : null;
  const priceUnavailable = effectivePrice == null;
  // Produto pai esgotado bloqueia a compra de qualquer variação (item 5).
  // `undefined` (produto legado sem o campo) continua vendável.
  const productOutOfStock = isMarkedOutOfStock(product);
  const isActionBlocked =
    productOutOfStock || isSelectionMissing || priceUnavailable;

  const handleAddToCart = () => {
    if (!product) return;

    if (isActionBlocked) {
      // Trigger Visual Feedback
      setShowError(true);
      setAnimateButton(true);
      setTimeout(() => setAnimateButton(false), 500); // Reset animation class
      return;
    }

    const item: CartItem = {
      cartId: crypto.randomUUID(),
      type: "SIMPLE",
      quantity: 1,
      product: product,
      selectedVariant: selectedVariant,
      selectedImageLabel: !hasStructuredVariants
        ? selectedLabel || undefined
        : undefined,
      selectedImageUrl: selectedImage || undefined,
    };
    // Só abre o carrinho se o item entrou de fato (addItem recusa indisponível).
    if (addItem(item)) openCart();
  };

  const details = (
    <>
      {product.description && (
        <p className="mt-6 border-t pt-4 leading-relaxed text-slate-600">{product.description}</p>
      )}
      <ProductDetails product={product} />
    </>
  );

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-5xl mx-auto">
        <BackButton className="text-slate-500 hover:text-slate-800 mb-6 px-0" />

        <div className="bg-white rounded-3xl shadow-sm border overflow-hidden flex flex-col md:flex-row">
          {/* IMAGEM E GALERIA */}
          <div className="md:w-1/2 bg-slate-100 flex flex-col">
            <ProductImageGallery
              images={galleryImages}
              productName={product.name}
              selectedImageUrl={selectedImage}
              onSelectImage={handleImageSelect}
              coverImageId={coverImage?.id}
              showError={showError && isSelectionMissing}
              imageLabel={selectedLabel}
            />
          </div>

          {/* DETALHES */}
          <div className="md:w-1/2 p-6 md:p-12 flex flex-col justify-center">
            <div className="mb-2">
              <Badge variant="secondary" className="mb-2">
                {product.category || "Geral"}
              </Badge>
              <h1 className="text-3xl md:text-4xl font-bold text-slate-900 leading-tight">
                {product.name}
              </h1>
              {selectedLabel && (
                <span className="text-slate-500 text-lg font-medium mt-1 block">
                  {selectedLabel}
                </span>
              )}
            </div>

            <div className="text-3xl font-bold text-brand-secondary mt-4">
              {effectivePrice != null ? (
                <>
                  R$ {effectivePrice.toFixed(2)}
                  {getEffectiveUnitLabel(product) !== "un" && (
                    <span className="text-sm text-slate-400 font-normal ml-1">
                      /{getEffectiveUnitLabel(product)}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-xl text-slate-400">
                  Preço indisponível
                </span>
              )}
            </div>

            {hasStructuredVariants && isMatrixMode && (
              <div className="mt-4 space-y-4">
                {dimensionKeys.map((key) => (
                  <div key={key}>
                    <p id={`product-dim-${encodeURIComponent(key)}`} className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">
                      {key}
                    </p>
                    <div
                      role="group"
                      aria-labelledby={`product-dim-${encodeURIComponent(key)}`}
                      className="flex flex-wrap gap-2"
                      data-options-group={`dim:${key}`}
                    >
                      {(() => {
                        const values = dimensionOptions[key].filter((value) =>
                          isOptionAvailable(
                            product?.variants || [],
                            key,
                            value,
                            selectedAttributes
                          )
                        );
                        const shownValues = capOptions(
                          `dim:${key}`,
                          values,
                          (v) => selectedAttributes[key] === v
                        );
                        return (
                          <>
                            {shownValues.map((value) => {
                          const isSelected = selectedAttributes[key] === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => handleDimensionSelect(key, value)}
                              className={cn(
                                "px-4 py-2 rounded-lg border-2 text-sm font-medium transition-all",
                                isSelected
                                  ? "border-brand bg-brand-soft text-brand-accent"
                                  : "border-slate-200 hover:border-slate-300 text-slate-600"
                              )}
                            >
                              {value}
                            </button>
                          );
                            })}
                            {moreOptionsButton(`dim:${key}`, values.length, shownValues.length)}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {hasStructuredVariants && !isMatrixMode && variantGroups && (
              <div className="mt-4 space-y-4">
                {Object.entries(variantGroups).map(([type, options]) => (
                  <div key={type}>
                    <p id={`product-var-${encodeURIComponent(type)}`} className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">
                      {type}
                    </p>
                    <div
                      role="group"
                      aria-labelledby={`product-var-${encodeURIComponent(type)}`}
                      className="flex flex-wrap gap-2"
                      data-options-group={`var:${type}`}
                    >
                      {capOptions(`var:${type}`, options, (v) => selectedVariantId === v.id).map((variant) => {
                        const isSelected = selectedVariantId === variant.id;
                        const outOfStock = variant.inStock === false;
                        return (
                          <button
                            key={variant.id}
                            type="button"
                            aria-pressed={isSelected}
                            aria-label={outOfStock ? `${variant.name} (esgotado)` : undefined}
                            onClick={() => handleVariantSelect(variant)}
                            className={cn(
                              "px-4 py-2 rounded-lg border-2 text-sm font-medium transition-all",
                              isSelected
                                ? "border-brand bg-brand-soft text-brand-accent"
                                : "border-slate-200 hover:border-slate-300 text-slate-600",
                              outOfStock &&
                                "opacity-40 line-through decoration-slate-400"
                            )}
                          >
                            {variant.name}
                          </button>
                        );
                      })}
                      {moreOptionsButton(
                        `var:${type}`,
                        options.length,
                        capOptions(`var:${type}`, options, (v) => selectedVariantId === v.id).length
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {product.type !== "RIBBON" && details}

            <div id={product.type === "RIBBON" ? "comprar-fita" : undefined} className="relative mt-8 scroll-mt-24 space-y-4">
              {" "}
              {/* Relative for absolute alerts */}
              {/* Alert Message */}
              {showError && (productOutOfStock || isSelectionMissing) && (
                <div className="absolute -top-12 left-0 w-full z-50 animate-in fade-in slide-in-from-bottom-2 duration-300">
                  <div className="bg-red-50 text-red-600 px-4 py-2 rounded-lg text-sm font-medium border border-red-100 flex items-center gap-2 shadow-sm">
                    <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                    {productOutOfStock
                      ? "Este produto está esgotado no momento."
                      : variantOutOfStock
                      ? "Essa opção está esgotada. Escolha outra."
                      : combinationUnavailable
                      ? "Essa combinação não está disponível. Escolha outra opção."
                      : "Por favor, escolha uma das variações para continuar."}
                  </div>
                  {/* Little arrow down */}
                  <div className="w-3 h-3 bg-red-50 border-r border-b border-red-100 rotate-45 absolute -bottom-1.5 left-8"></div>
                </div>
              )}
              <Button
                key={animateButton ? "shaking" : "idle"}
                onClick={handleAddToCart}
                size="lg"
                className={cn(
                  "w-full h-14 text-lg gap-2 shadow-lg transition-all relative overflow-hidden",
                  // If missing selection: Grey styling but NOT disabled interactive-wise
                  isActionBlocked
                    ? "bg-slate-100 text-slate-400 hover:bg-slate-200 shadow-none border border-slate-200"
                    : "bg-slate-900 hover:bg-slate-800 text-white shadow-slate-200",
                  animateButton && "animate-shake" // Simple shake animation class
                )}
              >
                <ShoppingCart
                  className={cn(isActionBlocked ? "opacity-50" : "")}
                />
                {productOutOfStock
                  ? "Esgotado no Momento"
                  : priceUnavailable
                  ? "Preço Indisponível"
                  : variantOutOfStock
                  ? "Esgotado Nessa Opção"
                  : combinationUnavailable
                  ? "Combinação Indisponível"
                  : missingSelection
                  ? "Selecione uma Variação"
                  : "Adicionar ao Carrinho"}
              </Button>
              {/* Sem selo fixo de "Estoque Disponível" (#460): ele aparecia
                  até em produto esgotado. O texto depende da idade da
                  última importação do Noturno. */}
              <StockNote
                checkedAt={stockCheckedAt}
                freshDays={stockFreshDays}
                soldOut={productOutOfStock || variantOutOfStock}
                question={productQuestionText(
                  product.name,
                  `${SITE_URL}/produto/${product.id}`
                )}
              />
              <div className="flex items-center justify-center gap-6 text-xs text-slate-500 mt-4">
                <span className="flex items-center gap-1">
                  <ShieldCheck size={14} /> Compra Segura
                </span>
              </div>
            </div>
          </div>
        </div>

        {product.type === "RIBBON" && (
          <>
            <RibbonUsageCarousel
              page={`produto:${product.id}`}
              productName={product.name}
              finish={ribbonFinishOf(product) ?? undefined}
            />
            <div className="mt-6 rounded-2xl border bg-white p-6">
              {details}
              <a href="#comprar-fita" className="mt-4 inline-flex min-h-11 items-center font-semibold text-slate-800 underline">
                Voltar às opções de compra
              </a>
            </div>
          </>
        )}

        {/* Item 2 (#168) — relacionados por categoria/subcategoria.
            Independente do histórico de navegação: funciona pra visitante
            novo (lista vazia -> seção não renderiza, sem erro). */}
        {relatedProducts.length > 0 && (
          <section className="mt-10">
            <h2 className="text-xl font-bold text-slate-800 mb-4">
              Você também pode gostar
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
              {relatedProducts.map((related) => (
                <ProductCard key={related.id} product={related} />
              ))}
            </div>
          </section>
        )}

        {/* Item 1 (#168) — "vistos recentemente" (localStorage, sem conta).
            Lista vazia (primeira visita do navegador) -> seção não
            renderiza, sem erro. */}
        {recentlyViewedProducts.length > 0 && (
          <section className="mt-10">
            <h2 className="text-xl font-bold text-slate-800 mb-4">
              Vistos recentemente
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
              {recentlyViewedProducts.map((recent) => (
                <ProductCard key={recent.id} product={recent} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
