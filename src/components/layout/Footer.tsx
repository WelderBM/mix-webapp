"use client";
import { usePathname } from "next/navigation";
import { SITE_URL } from "@/lib/siteUrl";
import {
  STORE_ADDRESS,
  STORE_CITY_LINE,
  STORE_MAPS_URL,
} from "@/lib/storeAddress";
import { pageHelloText, storeWhatsAppUrl } from "@/lib/whatsapp";
import {
  MapPin,
  Phone,
  Clock,
  Package,
  Scissors,
  Home,
  PartyPopper,
  Gift,
  Lock,
  Info,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useSettingsStore } from "@/store/settingsStore";
import { STORE_HOURS_DISPLAY } from "@/lib/storeHours";
import { ThirdPartyBrandNotice } from "@/components/layout/ThirdPartyBrandNotice";
import { StoreMapEmbed } from "@/components/layout/StoreMapEmbed";
import { STORE_CNPJ, STORE_LEGAL_NAME } from "@/lib/storeIdentity";

export function Footer() {
  const pathname = usePathname() ?? "/";
  const storeName = useSettingsStore((state) => state.settings.storeName);
  const whatsappNumber = useSettingsStore(
    (state) => state.settings.whatsappNumber
  );
  const whatsappUrl = storeWhatsAppUrl(
    whatsappNumber,
    pageHelloText(`${SITE_URL}${pathname}`)
  );

  return (
    <footer className="bg-[#FDECEC] text-[#6B0F1A] py-12 border-t border-[#6B0F1A]/15">
      <div className="max-w-6xl mx-auto px-4 grid min-w-0 [&>*]:min-w-0 md:grid-cols-3 gap-12">
        {/* Coluna 1: Sobre */}
        <div className="space-y-6">
          <div>
            <Image
              src="/brand/logo.svg"
              alt={storeName}
              width={172}
              height={112}
              className="h-auto w-[172px] max-w-full mb-3"
            />
            <p className="text-[#6B0F1A] text-sm">
              Sua loja de presentes, Natura e utilidades em Boa Vista.
            </p>
          </div>

          {/* Links Rápidos */}
          <div className="flex flex-col text-sm">
            <h3 className="font-bold text-[#6B0F1A] uppercase text-xs tracking-wider mb-1">
              Acesso Rápido
            </h3>
            <Link
              href="/"
              className="group text-[#6B0F1A] hover:text-[#B30F1F] flex min-h-11 items-center gap-2 transition-colors"
            >
              <Home
                aria-hidden="true"
                size={14}
                className="text-[#B30F1F] group-hover:text-[#E3141E] transition-colors"
              />{" "}
              Início
            </Link>
            <Link
              href="/fitas"
              className="group text-[#6B0F1A] hover:text-[#B30F1F] flex min-h-11 items-center gap-2 transition-colors"
            >
              <Scissors
                aria-hidden="true"
                size={14}
                className="text-[#B30F1F] group-hover:text-[#E3141E] transition-colors"
              />{" "}
              Central de Fitas
            </Link>
            <Link
              href="/baloes"
              className="group text-[#6B0F1A] hover:text-[#B30F1F] flex min-h-11 items-center gap-2 transition-colors"
            >
              <PartyPopper
                aria-hidden="true"
                size={14}
                className="text-[#B30F1F] group-hover:text-[#E3141E] transition-colors"
              />{" "}
              Orçamento de Balões
            </Link>
            <Link
              href="/fitas?aba=service" // Atalho direto
              className="group text-[#6B0F1A] hover:text-[#B30F1F] flex min-h-11 items-center gap-2 transition-colors"
            >
              <Gift
                aria-hidden="true"
                size={14}
                className="text-[#B30F1F] group-hover:text-[#E3141E] transition-colors"
              />{" "}
              Criar Laço Personalizado
            </Link>
            <Link
              href="/meu-pedido"
              className="group text-[#6B0F1A] hover:text-[#B30F1F] flex min-h-11 items-center gap-2 transition-colors"
            >
              <Package
                aria-hidden="true"
                size={14}
                className="text-[#B30F1F] group-hover:text-[#E3141E] transition-colors"
              />{" "}
              Rastrear Pedido
            </Link>
            <Link
              href="/sobre"
              className="group text-[#6B0F1A] hover:text-[#B30F1F] flex min-h-11 items-center gap-2 transition-colors"
            >
              <Info
                aria-hidden="true"
                size={14}
                className="text-[#B30F1F] group-hover:text-[#E3141E] transition-colors"
              />{" "}
              Sobre a Mix Novidades
            </Link>
          </div>
        </div>

        {/* Coluna 2: Contato */}
        <div className="space-y-4">
          <h3 className="text-lg font-bold text-[#6B0F1A]">Contato</h3>
          <a
            href={STORE_MAPS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-start gap-3 group cursor-pointer text-[#6B0F1A] hover:text-[#B30F1F] transition-colors"
          >
            <div className="bg-white border border-[#6B0F1A]/15 p-2 rounded-lg text-[#B30F1F] group-hover:bg-[#E3141E] group-hover:border-[#E3141E] group-hover:text-white transition-colors shadow-sm">
              <MapPin aria-hidden="true" className="shrink-0" size={20} />
            </div>
            <p className="text-sm leading-relaxed mt-1">
              {STORE_ADDRESS.street}
              <br />
              {STORE_ADDRESS.neighborhood}
              <br />
              {STORE_CITY_LINE} — CEP {STORE_ADDRESS.postalCode}
            </p>
            <span className="sr-only"> (abre em nova aba)</span>
          </a>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-center gap-3 group cursor-pointer text-[#6B0F1A] hover:text-green-800 transition-colors"
          >
            <div className="bg-green-700 p-2 rounded-lg text-white group-hover:bg-green-800 transition-colors shadow-sm">
              <Phone aria-hidden="true" className="shrink-0" size={20} />
            </div>
            <p className="text-sm mt-1 font-medium">+55 95 98424-4194</p>
            <span className="sr-only"> (abre em nova aba)</span>
          </a>
          <div className="flex items-start gap-3 text-[#6B0F1A]">
            <div className="bg-white border border-[#6B0F1A]/15 p-2 rounded-lg text-[#B30F1F] shadow-sm">
              <Clock aria-hidden="true" className="shrink-0" size={20} />
            </div>
            <div className="text-sm mt-1">
              {STORE_HOURS_DISPLAY.map((row) => (
                <p key={row.label}>
                  <span className="font-semibold text-[#B30F1F]">
                    {row.label}:
                  </span>{" "}
                  {row.open} às {row.close}
                </p>
              ))}
            </div>
          </div>
        </div>

        {/* Coluna 3: Mapa */}
        <div className="w-full min-w-0 max-w-full rounded-2xl overflow-hidden shadow-md border border-[#6B0F1A]/15 bg-white flex flex-col">
          <StoreMapEmbed
            zoom={16}
            allowFullScreen
            className="aspect-[4/3] w-full min-w-0 max-w-full sm:aspect-[16/10] md:aspect-auto md:min-h-64 md:flex-1"
            overlay={
              <div className="absolute top-3 left-3 z-20 bg-white/95 backdrop-blur text-[#6B0F1A] border border-[#6B0F1A]/15 px-3 py-1 rounded-full text-xs font-bold shadow-sm pointer-events-none flex items-center gap-1.5">
                <MapPin aria-hidden="true" size={14} className="text-[#B30F1F] shrink-0" />
                <span>Mix Novidades</span>
              </div>
            }
          />
          <div className="p-4 bg-white border-t border-[#6B0F1A]/10 flex flex-col sm:flex-row md:flex-col lg:flex-row sm:items-center md:items-start lg:items-center justify-between gap-3">
            <p className="text-xs text-[#6B0F1A] leading-relaxed">
              <span className="font-semibold block">{STORE_ADDRESS.street}</span>
              {STORE_ADDRESS.neighborhood} — {STORE_CITY_LINE}
            </p>
            <a
              href={STORE_MAPS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-[#B30F1F] hover:bg-[#E3141E] text-white px-4 py-2 text-sm font-semibold transition-colors shadow-sm sm:w-auto md:w-full lg:w-auto"
            >
              <MapPin aria-hidden="true" size={16} className="shrink-0" />
              Como chegar
              <span className="sr-only"> (abre em nova aba)</span>
            </a>
          </div>
        </div>
      </div>
      <div className="max-w-6xl mx-auto px-4 mt-12">
        <ThirdPartyBrandNotice className="text-[#6B0F1A]/85" />
      </div>
      <div className="border-t border-[#6B0F1A]/15 mt-8 pt-8 px-4 text-center">
        <p className="max-w-6xl mx-auto text-xs text-[#6B0F1A] flex flex-wrap justify-center items-center gap-x-2 gap-y-1">
          <span>
            © {new Date().getFullYear()} {storeName}. Todos os direitos reservados.
          </span>
          <span>
            {STORE_LEGAL_NAME} —{" "}
            <span className="whitespace-nowrap">CNPJ: {STORE_CNPJ}.</span>
          </span>
          <Link
            href="/admin"
            className="sm:ml-1 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center text-[#6B0F1A]/75 hover:text-[#B30F1F] transition-colors"
            aria-label="Acesso Administrativo"
          >
            <Lock aria-hidden="true" size={12} />
          </Link>
        </p>
      </div>
    </footer>
  );
}
