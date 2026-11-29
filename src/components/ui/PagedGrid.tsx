"use client";

import type { ReactNode } from "react";
import { useShowMore } from "@/hooks/useShowMore";
import { ShowMoreButton } from "@/components/ui/ShowMoreButton";

// Grade paginada com "Mostrar mais" (#451), para listas dentro de outra
// lista (ex.: itens de cada categoria do montador de kit), onde o hook não
// pode ser chamado direto no componente pai.
export function PagedGrid<T>({
  items,
  pageSize,
  resetKey,
  getKey,
  render,
  className,
}: {
  items: T[];
  pageSize: number;
  resetKey: unknown;
  getKey: (item: T) => string;
  render: (item: T) => ReactNode;
  className?: string;
}) {
  const page = useShowMore(items, pageSize, resetKey);
  return (
    <>
      <div className={className}>
        {page.visible.map((item, i) => (
          <div key={getKey(item)} ref={page.itemRef(i)}>
            {render(item)}
          </div>
        ))}
      </div>
      <ShowMoreButton
        remaining={page.remaining}
        pageSize={pageSize}
        onClick={page.showMore}
        shown={page.shown}
        total={page.total}
      />
    </>
  );
}
