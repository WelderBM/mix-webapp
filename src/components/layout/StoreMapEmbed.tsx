import type { HTMLAttributeReferrerPolicy, ReactNode } from "react";
import { MapPin } from "lucide-react";
import {
  STORE_ADDRESS_LINE,
  STORE_MAPS_URL,
  storeMapsEmbedUrl,
} from "@/lib/storeAddress";
import { cn } from "@/lib/utils";

export const DEFAULT_STORE_MAP_TITLE =
  "Mapa: localização da Mix Novidades em Boa Vista";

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
        className={cn(
          "absolute inset-0 z-0 flex flex-col items-center justify-center gap-2.5 bg-[#FFF5F5] px-6 py-6 text-center text-[#6B0F1A]",
          overlay != null && "pt-12"
        )}
      >
        <div className="rounded-full bg-[#FDECEC] p-2.5 text-[#B30F1F]">
          <MapPin size={20} className="shrink-0" aria-hidden="true" />
        </div>
        <p className="max-w-md text-xs sm:text-sm font-medium leading-relaxed text-[#6B0F1A]">
          {STORE_ADDRESS_LINE}
        </p>
        <a
          href={STORE_MAPS_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#6B0F1A]/20 bg-white px-4 py-2 text-sm font-semibold text-[#B30F1F] transition-colors shadow-sm hover:border-[#E3141E] hover:text-[#E3141E]"
        >
          <MapPin size={16} className="shrink-0" aria-hidden="true" />
          Abrir no mapa
        </a>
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
    </div>
  );
}
