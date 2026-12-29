import type { HTMLAttributeReferrerPolicy, ReactNode } from "react";
import { MapPin } from "lucide-react";
import {
  STORE_ADDRESS,
  STORE_ADDRESS_LINE,
  STORE_MAPS_URL,
  storeMapsEmbedUrl,
} from "@/lib/storeAddress";
import { cn } from "@/lib/utils";

export const DEFAULT_STORE_MAP_TITLE =
  "Mapa: localização da Mix Novidades em Boa Vista";

export const STORE_MAP_SHORT_ADDRESS = `${STORE_ADDRESS.street} — ${STORE_ADDRESS.neighborhood}`;

export interface StoreMapEmbedProps {
  zoom?: number;
  title?: string;
  allowFullScreen?: boolean;
  loading?: "lazy" | "eager";
  referrerPolicy?: HTMLAttributeReferrerPolicy;
  className?: string;
  iframeClassName?: string;
  overlay?: ReactNode;
}

export function StoreMapEmbed({
  zoom = 15,
  title = DEFAULT_STORE_MAP_TITLE,
  allowFullScreen = false,
  loading = "lazy",
  referrerPolicy = "no-referrer-when-downgrade",
  className,
  iframeClassName,
  overlay,
}: StoreMapEmbedProps) {
  const embedSrc = storeMapsEmbedUrl(zoom);

  return (
    <div className={cn("relative overflow-hidden bg-[#FFF5F5]", className)}>
      <div
        aria-hidden="true"
        data-map-layer="fallback"
        className={cn(
          "absolute inset-0 z-0 flex flex-col items-center justify-center gap-2 bg-[#FFF5F5] px-6 py-6 pb-24 text-center text-[#6B0F1A]",
          overlay != null && "pt-12"
        )}
      >
        <div className="rounded-full bg-[#FDECEC] p-2.5 text-[#B30F1F]">
          <MapPin size={20} className="shrink-0" />
        </div>
        <p className="max-w-md text-xs sm:text-sm font-medium leading-relaxed text-[#6B0F1A]">
          {STORE_ADDRESS_LINE}
        </p>
      </div>

      <iframe
        title={title}
        src={embedSrc}
        width="100%"
        height="100%"
        style={{ border: 0 }}
        allowFullScreen={allowFullScreen ? true : undefined}
        loading={loading}
        referrerPolicy={referrerPolicy}
        className={cn(
          "absolute inset-0 z-10 block h-full w-full min-w-0 max-w-full border-0",
          iframeClassName
        )}
      ></iframe>

      {overlay != null ? overlay : null}

      <div
        data-map-layer="bar"
        className="pointer-events-none absolute inset-x-2.5 bottom-2.5 z-20 flex justify-center"
      >
        <div className="pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-xl border border-[#6B0F1A]/15 bg-white/95 pl-3 pr-1.5 py-1.5 text-left shadow-md backdrop-blur-sm">
          <MapPin
            size={14}
            className="shrink-0 text-[#B30F1F]"
            aria-hidden="true"
          />
          <span
            className="min-w-0 break-words text-xs font-medium leading-snug text-[#6B0F1A]"
            title={STORE_ADDRESS_LINE}
          >
            {STORE_MAP_SHORT_ADDRESS}
          </span>
          <a
            href={STORE_MAPS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-[#B30F1F] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#E3141E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E3141E] focus-visible:ring-offset-2"
          >
            Abrir no mapa
            <span className="sr-only"> (abre em nova aba)</span>
          </a>
        </div>
      </div>
    </div>
  );
}
