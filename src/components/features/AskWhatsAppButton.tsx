"use client";

import { MessageCircle } from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { cn } from "@/lib/utils";
import { storeWhatsAppUrl } from "@/lib/whatsapp";

// "Perguntar no WhatsApp" no lugar de decisão (#460): quem quer certeza de
// estoque pergunta antes de pôr no carrinho, com a mensagem já pronta.
export function AskWhatsAppButton({
  text,
  label = "Perguntar no WhatsApp",
  className,
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const number = useSettingsStore((s) => s.settings.whatsappNumber);
  return (
    <a
      href={storeWhatsAppUrl(number, text)}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-green-700 bg-white px-4 text-sm font-semibold text-green-800 transition-colors hover:bg-green-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-700",
        className
      )}
    >
      <MessageCircle size={18} aria-hidden="true" />
      {label}
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  );
}
