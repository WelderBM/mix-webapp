"use client";

import type { Product } from "@/types";
import { useSubcategoryProducts } from "@/hooks/useCatalogQueries";
import { ProductCard } from "@/components/features/ProductCard";
import { ShowMoreButton } from "@/components/ui/ShowMoreButton";
import { PAGE_PRODUCTS, useShowMore } from "@/hooks/useShowMore";
import { normalizeText } from "@/lib/intake/search";
import { CUSTOM_BALLOON_SUBCATEGORY } from "@/lib/intake/subcategories";

// Página de balões: além do montador (lisos, metálicos, candy…), os balões
// que ele não vende — temáticos, de formato, gigantes — aparecem aqui
// juntos. São produtos comuns da subcategoria "Balões personalizados".
const SUB = normalizeText(CUSTOM_BALLOON_SUBCATEGORY);

const isCustomBalloon = (p: Product) =>
  !!p.subcategory && normalizeText(p.subcategory) === SUB;

export function CustomBalloonShelf() {
  // Só a subcategoria, não o catálogo inteiro (#399).
  const { products, loading } = useSubcategoryProducts(CUSTOM_BALLOON_SUBCATEGORY, isCustomBalloon);

  // Grade de produtos: 12 por vez (#451).
  const page = useShowMore(products, PAGE_PRODUCTS, products.length);
  if (loading) {
    return <span role="status" className="sr-only">Carregando balões personalizados…</span>;
  }
  if (products.length === 0) return null;
  return (
    <section aria-labelledby="baloes-personalizados" className="p-4 sm:p-8 border-t">
      <h2 id="baloes-personalizados" className="text-xl sm:text-2xl font-bold text-slate-800 mb-1">
        {CUSTOM_BALLOON_SUBCATEGORY}
      </h2>
      <p className="text-sm text-slate-500 mb-4">
        Temáticos, de formato e gigantes, prontos para levar.
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
        {page.visible.map((p, i) => (
          <div key={p.id} ref={page.itemRef(i)}>
            <ProductCard product={p} />
          </div>
        ))}
      </div>
      <ShowMoreButton
        remaining={page.remaining}
        pageSize={PAGE_PRODUCTS}
        onClick={page.showMore}
        shown={page.shown}
        total={page.total}
      />
    </section>
  );
}
