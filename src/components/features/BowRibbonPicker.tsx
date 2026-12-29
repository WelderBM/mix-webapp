"use client";

import { useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { Product } from "@/types";
import { SafeImage } from "@/components/ui/SafeImage";
import { ShowMoreButton } from "@/components/ui/ShowMoreButton";
import { RibbonSectionFilter } from "@/components/features/RibbonSectionFilter";
import { PAGE_SWATCHES, useShowMore } from "@/hooks/useShowMore";
import { filterRibbonsBy, ribbonFacets } from "@/lib/ribbon-facets";
import { RIBBON_CATEGORY } from "@/lib/ribbonSubcategory";
import { getProductImage } from "@/lib/image-utils";
import { cn } from "@/lib/utils";

// Escolha da fita do laço (#436 e #451, decisões do dono de 28-29/11):
// - a loja só faz laço com fita PLÁSTICA ("Fitas para laço"; no registro
//   antigo, "Fita para laço"): ela vem primeiro, com busca e filtros;
// - as outras fitas abertas ficam recolhidas em "Ver outras fitas", com aviso
//   de que é sob consulta. Não bloqueia: a atendente confirma no WhatsApp;
// - 18 por vez, sem caixa com rolagem própria.

export const isBowRibbon = (p: Pick<Product, "category" | "subcategory">) =>
  p.category === RIBBON_CATEGORY || p.subcategory === "Fita para laço";

function Swatch({
  ribbon,
  selected,
  onSelect,
  refCb,
}: {
  ribbon: Product;
  selected: boolean;
  onSelect: (id: string) => void;
  refCb?: (el: HTMLElement | null) => void;
}) {
  return (
    <button
      type="button"
      ref={refCb}
      aria-pressed={selected}
      onClick={() => onSelect(ribbon.id)}
      className={cn(
        "relative flex min-h-11 flex-col items-center gap-2 rounded-lg border p-2 transition-all hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        selected ? "border-primary bg-[#FDECEC] ring-2 ring-primary/20" : "border-slate-200 bg-white hover:border-primary/50"
      )}
    >
      <span aria-hidden="true" className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-slate-100 shadow-sm sm:h-14 sm:w-14">
        <SafeImage
          src={getProductImage(ribbon.imageUrl, ribbon.type)}
          alt=""
          name={ribbon.name}
          fill
          sizes="(min-width: 640px) 56px, 48px"
          className="object-cover"
        />
      </span>
      <span className="line-clamp-2 text-center text-[11px] font-medium leading-tight text-slate-700 sm:text-xs">
        {ribbon.name}
      </span>
      {selected && (
        <span className="absolute right-1 top-1 rounded-full bg-white p-0.5 shadow-sm">
          <CheckCircle2 className="h-4 w-4 fill-white text-primary" aria-hidden="true" />
        </span>
      )}
    </button>
  );
}

export function BowRibbonPicker({
  ribbons,
  selectedId,
  onSelect,
}: {
  ribbons: Product[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const bow = useMemo(() => ribbons.filter(isBowRibbon), [ribbons]);
  const others = useMemo(() => ribbons.filter((r) => !isBowRibbon(r)), [ribbons]);
  const [query, setQuery] = useState("");
  const [size, setSize] = useState("");
  const [finish, setFinish] = useState("");

  const all = useMemo(() => ribbonFacets(bow, { size: "", finish: "", query: "" }, "meter"), [bow]);
  const filter = {
    size: all.sizes.some((x) => x.key === size) ? size : "",
    finish: all.finishes.some((x) => x.key === finish) ? finish : "",
    query,
  };
  const facets = ribbonFacets(bow, filter, "meter");
  const filtered = filterRibbonsBy(bow, filter, "meter");
  const page = useShowMore(filtered, PAGE_SWATCHES, `${filter.size}|${filter.finish}|${query}`, {
    pinned: (p) => p.id === selectedId,
  });
  const othersPage = useShowMore(others, PAGE_SWATCHES, others.length, {
    pinned: (p) => p.id === selectedId,
  });
  const selectedIsOther = others.some((r) => r.id === selectedId);

  return (
    <div className="space-y-4">
      {bow.length > 0 && (
        <>
          <RibbonSectionFilter
            sizes={facets.sizes}
            finishes={facets.finishes}
            sizeTotal={filterRibbonsBy(bow, { ...filter, size: "" }, "meter").length}
            finishTotal={filterRibbonsBy(bow, { ...filter, finish: "" }, "meter").length}
            size={filter.size}
            onSize={setSize}
            finish={filter.finish}
            onFinish={setFinish}
            query={query}
            onQuery={setQuery}
          />
          {filtered.length === 0 && (
            <p role="status" className="py-4 text-center text-sm text-slate-600">Nenhuma fita com esse filtro.</p>
          )}
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
            {page.visible.map((r, i) => (
              <Swatch key={r.id} ribbon={r} selected={r.id === selectedId} onSelect={onSelect} refCb={page.itemRef(i)} />
            ))}
          </div>
          <ShowMoreButton
            remaining={page.remaining}
            pageSize={PAGE_SWATCHES}
            onClick={page.showMore}
            shown={page.shown}
            total={page.total}
          />
        </>
      )}

      {others.length > 0 && (
        <details className="rounded-xl border border-slate-200" open={selectedIsOther || bow.length === 0}>
          <summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 text-sm font-semibold text-slate-800">
            Ver outras fitas
            <span className="font-normal text-slate-600">({others.length})</span>
          </summary>
          <div className="space-y-3 border-t p-3">
            <p className="text-sm text-slate-700">
              Laço com estas fitas é feito sob consulta: confirmamos pelo WhatsApp.
            </p>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5">
              {othersPage.visible.map((r, i) => (
                <Swatch key={r.id} ribbon={r} selected={r.id === selectedId} onSelect={onSelect} refCb={othersPage.itemRef(i)} />
              ))}
            </div>
            <ShowMoreButton
              remaining={othersPage.remaining}
              pageSize={PAGE_SWATCHES}
              onClick={othersPage.showMore}
              shown={othersPage.shown}
              total={othersPage.total}
            />
          </div>
        </details>
      )}
    </div>
  );
}
