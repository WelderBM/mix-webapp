"use client";

import { useEffect, useId, useRef, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { db } from "@/lib/firebase";
import { SafeImage } from "@/components/ui/SafeImage";
import { Button } from "@/components/ui/button";
import {
  readRibbonUsagePhotos,
  RIBBON_USAGE_PHOTOS_DOC,
  selectRibbonUsagePhotos,
  type RibbonUsagePhoto,
} from "@/lib/ribbonUsagePhotos";

const boaVistaDay = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Boa_Vista" });

export function RibbonUsageCarousel({
  page,
  finish,
  productName,
  filterByFinish,
}: {
  page: string;
  finish?: string;
  productName?: string;
  filterByFinish?: boolean;
}) {
  const [photos, setPhotos] = useState<RibbonUsagePhoto[]>([]);
  const track = useRef<HTMLUListElement>(null);
  const titleId = useId();

  useEffect(() => {
    let active = true;
    getDoc(doc(db, "settings", RIBBON_USAGE_PHOTOS_DOC))
      .then((snapshot) => {
        if (active) setPhotos(readRibbonUsagePhotos(snapshot.data()?.photos));
      })
      .catch((error) => console.error("Erro ao carregar fotos de uso das fitas:", error));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    track.current?.scrollTo({ left: 0 });
  }, [finish]);

  const visible = selectRibbonUsagePhotos(photos, {
    day: boaVistaDay.format(new Date()),
    page,
    finish,
    productName,
    filterByFinish,
  });
  if (!visible.length) return null;

  const move = (direction: -1 | 1) => {
    const list = track.current;
    const first = list?.children[0];
    const second = list?.children[1];
    if (!list || !first || !second) return;
    const step = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
    list.scrollBy({ left: direction * step });
  };

  const alignment =
    visible.length <= 2
      ? " justify-center"
      : visible.length === 3
        ? " sm:justify-center"
        : visible.length === 4
          ? " lg:justify-center"
          : "";

  const arrowVisibility =
    visible.length === 3 ? " sm:hidden" : visible.length === 4 ? " lg:hidden" : "";

  const itemClassName =
    visible.length === 1
      ? "w-full max-w-[18rem] shrink-0 snap-start"
      : visible.length === 2
        ? "w-[44%] shrink-0 snap-start sm:w-[calc((100%-0.75rem)/2)] sm:max-w-[16rem]"
        : visible.length === 3
          ? "w-[44%] shrink-0 snap-start sm:w-[calc((100%-1.5rem)/3)] sm:max-w-[15rem]"
          : visible.length === 4
            ? "w-[44%] shrink-0 snap-start sm:w-[calc((100%-1.5rem)/3)] lg:w-[calc((100%-2.25rem)/4)] lg:max-w-[15rem]"
            : "w-[44%] shrink-0 snap-start sm:w-[calc((100%-1.5rem)/3)] lg:w-[calc((100%-2.25rem)/4)] xl:w-[calc((100%-3rem)/5)]";

  const sizes =
    visible.length === 1
      ? "(max-width: 319px) calc(100vw - 32px), 288px"
      : visible.length === 2
        ? "(max-width: 639px) calc(44vw - 14px), 256px"
        : visible.length === 3
          ? "(max-width: 639px) calc(44vw - 14px), (max-width: 775px) calc(33.34vw - 18.67px), 240px"
          : visible.length === 4
            ? "(max-width: 639px) calc(44vw - 14px), (max-width: 1023px) calc(33.34vw - 18.67px), 240px"
            : "(max-width: 639px) calc(44vw - 14px), (max-width: 1023px) calc(33.34vw - 18.67px), (max-width: 1151px) calc(25vw - 17px), (max-width: 1279px) 271px, 216px";

  return (
    <section className="my-4 min-w-0 px-4" aria-labelledby={titleId}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-lg font-bold text-slate-800">Ideias com fitas</h2>
        {visible.length > 2 && (
          <div className={`flex shrink-0 gap-2${arrowVisibility}`}>
            <Button type="button" variant="outline" className="size-11 p-0" aria-label="Foto anterior" onClick={() => move(-1)}>
              <ChevronLeft aria-hidden="true" />
            </Button>
            <Button type="button" variant="outline" className="size-11 p-0" aria-label="Próxima foto" onClick={() => move(1)}>
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
      <ul
        ref={track}
        aria-labelledby={titleId}
        tabIndex={0}
        className={`flex snap-x snap-mandatory gap-3 overflow-x-auto${alignment}`}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          move(event.key === "ArrowLeft" ? -1 : 1);
        }}
      >
        {visible.map((photo) => (
          <li key={photo.id} className={itemClassName}>
            <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-slate-100 ring-1 ring-inset ring-slate-200/70">
              <SafeImage
                src={photo.url}
                alt={photo.description}
                name="RIBBON"
                fill
                sizes={sizes}
                className="object-contain"
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
