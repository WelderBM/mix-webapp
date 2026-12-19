"use client";

import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { pageHelloText, storeWhatsAppUrl } from "@/lib/whatsapp";
import { SITE_URL } from "@/lib/siteUrl";

// No celular, o atalho ocupa espaço no fluxo para não cobrir campos e cartões (#488).
// Em /meu-pedido, o rodapé já oferece o convite do grupo (#465).
export function FloatingWhatsApp() {
  const pathname = usePathname() ?? "/";
  const number = useSettingsStore((s) => s.settings.whatsappNumber);
  if (pathname.startsWith("/admin") || pathname.startsWith("/meu-pedido")) return null;
  return (
    <a
      href={storeWhatsAppUrl(number, pageHelloText(`${SITE_URL}${pathname}`))}
      target="_blank"
      rel="noopener noreferrer"
      className="mx-auto my-2 flex w-fit min-h-11 items-center justify-center gap-2 rounded-full bg-green-700 px-4 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700 lg:fixed lg:right-4 lg:bottom-[calc(1rem+env(safe-area-inset-bottom))] lg:z-40 lg:m-0 lg:size-14 lg:p-0 lg:shadow-lg lg:transition-transform lg:hover:scale-105"
    >
      <MessageCircle className="size-5 lg:size-7" aria-hidden="true" />
      <span className="lg:sr-only">Falar com a Mix no WhatsApp</span>
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  );
}
