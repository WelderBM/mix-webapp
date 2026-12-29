"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { MessageCircle, X } from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { transitionBannerText } from "@/lib/transitionBanner";
import { pageHelloText, storeWhatsAppUrl } from "@/lib/whatsapp";
import { SITE_URL } from "@/lib/siteUrl";

// Faixa "site em transição" (#476), logo abaixo do menu, em toda a loja (não
// no admin). Ligar, texto e data de fim ficam nas Configurações; padrão
// desligado. Fechada, não volta durante a visita (sessionStorage).
// Lê o mesmo settings/general que o ThemeProvider já escuta: nenhuma
// consulta nova por página.

const CLOSED_KEY = "mix-transition-banner-closed";

function readClosed(): boolean {
  try {
    return sessionStorage.getItem(CLOSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function TransitionBanner() {
  const pathname = usePathname() ?? "/";
  const cfg = useSettingsStore((s) => s.settings.transitionBanner);
  const number = useSettingsStore((s) => s.settings.whatsappNumber);
  // Decidido só no navegador: data de hoje e sessionStorage não existem no
  // HTML do servidor.
  const [ready, setReady] = useState(false);
  const [closed, setClosed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    setClosed(readClosed());
    setReady(true);
  }, []);

  if (!ready || closed || pathname.startsWith("/admin")) return null;
  const text = transitionBannerText(cfg, Date.now());
  if (!text) return null;

  const close = () => {
    setClosed(true);
    try {
      sessionStorage.setItem(CLOSED_KEY, "1");
    } catch {
      // Navegador sem sessionStorage: fecha só nesta tela.
    }
  };

  return (
    <div role="region" aria-label="Aviso da loja" className="border-b border-amber-200 bg-amber-50 text-amber-950">
      <div className="mx-auto flex max-w-7xl items-start gap-2 px-4 py-2">
        <div className="min-w-0 flex-1 text-xs sm:text-sm">
          <p className={expanded ? undefined : "line-clamp-2 sm:line-clamp-none"}>{text}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-4">
            <a
              href={storeWhatsAppUrl(number, pageHelloText(`${SITE_URL}${pathname}`))}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 font-semibold text-green-800 underline underline-offset-2"
            >
              <MessageCircle size={14} aria-hidden="true" />
              Falar no WhatsApp
              <span className="sr-only"> (abre em nova aba)</span>
            </a>
            {!expanded && (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="min-h-11 font-medium underline underline-offset-2 sm:hidden"
              >
                Ver mais
              </button>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Fechar aviso"
          className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-800"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
