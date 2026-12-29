"use client";

import { usePathname } from "next/navigation";
import { SITE_URL } from "@/lib/siteUrl";
import { STORE_ADDRESS, STORE_CITY_LINE, STORE_MAPS_URL } from "@/lib/storeAddress";
import { pageHelloText, storeWhatsAppUrl } from "@/lib/whatsapp";
import { MapPin, MessageCircle } from "lucide-react";
import { StoreStatusBadge } from "./StoreStatusBadge";
import { SafeImage } from "../ui/SafeImage";
import { useSettingsStore } from "@/store/settingsStore";

// `compact`: telas internas (/fitas, /baloes, /categoria). No celular (<md)
// o cartão some para a ação principal aparecer sem rolar (#670); no desktop
// mantém a faixa reduzida e o nome da loja deixa de ser <h1> (#307).
export function StoreHeader({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname() ?? "/";
  const storeName = useSettingsStore((state) => state.settings.storeName);
  const whatsappNumber = useSettingsStore((s) => s.settings.whatsappNumber);
  const Title = compact ? "p" : "h1";
  const whatsappUrl = storeWhatsAppUrl(
    whatsappNumber,
    pageHelloText(`${SITE_URL}${pathname}`)
  );

  return (
    <div
      className={
        compact
          ? "hidden md:block max-w-6xl mx-auto px-4 md:mt-6 md:mb-8"
          : "max-w-6xl mx-auto px-4 mt-6 mb-8"
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-2 overflow-hidden rounded-3xl border border-[#6B0F1A]/15 bg-[#FDECEC] text-[#6B0F1A] shadow-sm">
        <div
          className={`order-1 md:order-2 relative w-full overflow-hidden bg-[#FDECEC] ${
            compact
              ? "aspect-[12/5] md:aspect-auto md:h-[160px] md:self-center"
              : "aspect-[3/2] md:aspect-auto md:min-h-[320px] lg:min-h-[340px] xl:min-h-[360px] md:h-full"
          }`}
        >
          {/* Enquadramento desktop (#631): janela mais alta, foco em
              42%/35% e zoom fechado na fachada (origin 48%/32%, scale
              1.18/1.28/1.30 por breakpoint) para letreiro e toldos
              caberem inteiros, vizinhos saírem de quadro, a Mix dominar
              a foto e a calçada ficar abaixo de 13% em telas >850px.
              Mobile (<md) preservado byte a byte. */}
          <SafeImage
            src="/loja-fachada.webp"
            alt="Fachada da loja de presentes Mix Novidades"
            name="Fachada da loja de presentes Mix Novidades"
            width={1200}
            height={800}
            sizes={
              compact
                ? "(min-width: 1152px) 560px, (min-width: 768px) 50vw, 100vw"
                : "(min-width: 1152px) 730px, (min-width: 768px) 65vw, 100vw"
            }
            className={`h-full w-full md:absolute md:inset-0 object-cover transition-transform duration-700 hover:scale-105 ${
              compact
                ? "object-[50%_90%] md:object-bottom lg:object-[50%_72%]"
                : "object-[50%_30%] md:object-[42%_35%] md:origin-[48%_32%] md:scale-[1.18] md:hover:scale-[1.23] lg:scale-[1.28] lg:hover:scale-[1.33] xl:scale-[1.30] xl:hover:scale-[1.35]"
            }`}
            priority
          />
        </div>

        <div
          className={`order-2 md:order-1 flex flex-col justify-center ${
            compact ? "p-4 md:p-5" : "p-5 md:p-6 lg:p-8"
          }`}
        >
          <Title
            className={`${
              compact
                ? "text-xl md:text-3xl mb-2"
                : "text-3xl md:text-4xl lg:text-5xl mb-3"
            } font-extrabold tracking-tight text-[#6B0F1A]`}
          >
            {storeName}
          </Title>

          <div className="flex flex-wrap items-center gap-3 text-sm font-medium text-[#6B0F1A]">
            <a
              href={STORE_MAPS_URL}
              target="_blank"
              rel="noopener noreferrer"
              // Compacto no celular: o endereço sai (já está no rodapé) para o
              // nome e o horário caberem sem alongar o topo (revisão do #434).
              className={`${
                compact ? "hidden sm:flex" : "flex"
              } min-h-11 items-center gap-2 rounded-full border border-[#6B0F1A]/15 bg-white px-3.5 py-2 text-[#6B0F1A] transition-colors hover:border-[#E3141E]/40 hover:text-[#B30F1F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6B0F1A]`}
            >
              <MapPin size={16} className="shrink-0 text-[#E3141E]" aria-hidden="true" />
              <span>
                {STORE_ADDRESS.neighborhood}, {STORE_CITY_LINE}
              </span>
              <span className="sr-only"> (abre em nova aba)</span>
            </a>
            <StoreStatusBadge />
          </div>

          {!compact && (
            <div className="mt-5 flex flex-wrap gap-3">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-green-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-green-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6B0F1A]"
              >
                <MessageCircle size={18} className="shrink-0" aria-hidden="true" />
                Chamar no WhatsApp
                <span className="sr-only"> (abre em nova aba)</span>
              </a>
              <a
                href="#vitrines"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#E3141E] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#B30F1F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6B0F1A]"
              >
                Ver produtos
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
