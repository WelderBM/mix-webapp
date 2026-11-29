"use client";

import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { cn } from "@/lib/utils";
import { pageHelloText, storeWhatsAppUrl } from "@/lib/whatsapp";
import { SITE_URL } from "@/lib/siteUrl";

// Botão flutuante de WhatsApp em toda a loja (#460), fora do admin.
// Em /fitas há uma barra fixa no rodapé do celular (Por Metro e laço), então
// o botão sobe para não cobrir o "Adicionar". Em /meu-pedido não aparece: a
// página já fala do pedido no WhatsApp e tem o convite do grupo fixo no
// rodapé, que o botão cobriria (revisão do #465).
export function FloatingWhatsApp() {
  const pathname = usePathname() ?? "/";
  const number = useSettingsStore((s) => s.settings.whatsappNumber);
  if (pathname.startsWith("/admin") || pathname.startsWith("/meu-pedido")) return null;
  const lifted = pathname.startsWith("/fitas");
  return (
    <a
      href={storeWhatsAppUrl(number, pageHelloText(`${SITE_URL}${pathname}`))}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Falar com a Mix no WhatsApp"
      className={cn(
        "fixed right-4 z-40 flex size-14 items-center justify-center rounded-full bg-green-700 text-white shadow-lg transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700",
        "bottom-[calc(1rem+env(safe-area-inset-bottom))]",
        lifted && "bottom-[calc(6.5rem+env(safe-area-inset-bottom))] lg:bottom-6"
      )}
    >
      <MessageCircle size={28} aria-hidden="true" />
    </a>
  );
}
