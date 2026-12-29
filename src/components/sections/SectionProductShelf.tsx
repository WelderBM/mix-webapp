"use client";

import { useEffect, useId } from "react";
import { Product, StoreSection } from "@/types";
import { ProductCard } from "@/components/features/ProductCard";
import { useCartStore } from "@/store/cartStore";
import { useCategoryStore } from "@/store/categoryStore";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { normalizeSectionSource, resolveSectionProducts } from "@/lib/sections";

// Carrossel da home e de /natura (#451): vitrine de categoria mostra no máximo
// 12 cards, e o último é "Ver todos". Vitrine manual, de tag ou de estoque
// baixo não tem página de destino, então não corta (revisão do #470).
const SHELF_MAX = 12;

interface SectionProductShelfProps {
  section: StoreSection;
  allProducts: Product[];
  /** `allProducts` já é a lista desta prateleira (resolvida no servidor). */
  preResolved?: boolean;
}

export const SectionProductShelf = ({
  section,
  allProducts,
  preResolved,
}: SectionProductShelfProps) => {
  const titleId = useId();
  const { openCart, addItem } = useCartStore();
  // `source: { mode: "category" }` precisa resolver categoryId -> nome
  // (mesma convenção de nome-vs-id das issues #69/#70) — mesma fonte já
  // compartilhada com a Navbar/página de categoria, subscribe() é
  // idempotente.
  const categories = useCategoryStore((state) => state.categories);
  const subscribeToCategories = useCategoryStore((state) => state.subscribe);

  useEffect(() => {
    if (!preResolved) subscribeToCategories();
  }, [preResolved, subscribeToCategories]);

  // Resolve os produtos desta seção a partir de `source` (curadoria manual
  // OU vitrine autodidata por categoria/tag/estoque baixo — issue #71).
  const sectionProducts = preResolved
    ? allProducts
    : resolveSectionProducts(section, allProducts, categories);

  if (sectionProducts.length === 0) return null;
  const source = normalizeSectionSource(section);
  const seeAllHref =
    source?.mode === "category" && source.categoryId
      ? `/categoria/${source.categoryId}${source.subcategoryId ? `?sub=${source.subcategoryId}` : ""}`
      : null;
  const shown = seeAllHref ? sectionProducts.slice(0, SHELF_MAX) : sectionProducts;

  // Lógica de adição direta (movida do HomeClient para cá)
  const handleDirectAdd = (product: Product) => {
    addItem({
      cartId: crypto.randomUUID(),
      type: "SIMPLE",
      product: product,
      quantity: 1,
      kitTotalAmount: 0,
    });
    openCart();
  };

  return (
    <div className="flex flex-col h-full justify-between py-4">
      {section.title && (
        <h2
          id={titleId}
          className="text-xl font-bold text-slate-800 pl-3 border-l-4 border-[#E3141E] mb-4 shrink-0"
        >
          {section.title}
        </h2>
      )}
      <div className="flex-1 flex flex-col justify-center">
        <div
          role={section.title ? "region" : undefined}
          aria-labelledby={section.title ? titleId : undefined}
          className="flex gap-4 overflow-x-auto pb-4 -mx-4 px-4 scrollbar-hide snap-x md:mx-0 md:px-0 items-stretch h-full"
        >
          {shown.map((product) => (
            <div
              key={product.id}
              className="min-w-[200px] w-[200px] md:w-[220px] snap-center h-full shrink-0"
            >
              <ProductCard
                product={product}
                // onSelect: Adição direta para produtos simples, undefined para Kits (ProductCard abre modal)
                onSelect={
                  product.type === "ASSEMBLED_KIT"
                    ? undefined
                    : () => handleDirectAdd(product)
                }
                actionLabel={
                  product.type === "ASSEMBLED_KIT" ? "Montar Kit" : "Adicionar"
                }
              />
            </div>
          ))}
          {seeAllHref && (
            <Link
              href={seeAllHref}
              aria-label={section.title ? `Ver todos os produtos de ${section.title}` : undefined}
              className="min-w-[160px] w-[160px] snap-center shrink-0 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:border-[#B30F1F] hover:text-[#B30F1F] focus-visible:outline-2 focus-visible:outline-[#B30F1F]"
            >
              <ArrowRight aria-hidden="true" />
              Ver todos
              {sectionProducts.length > SHELF_MAX && (
                <span className="text-xs font-normal text-slate-500">
                  +{sectionProducts.length - SHELF_MAX} produtos
                </span>
              )}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
