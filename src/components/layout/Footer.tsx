"use client";
import { STORE_ADDRESS, STORE_CITY_LINE } from "@/lib/storeAddress";
import {
  MapPin,
  Phone,
  Clock,
  Instagram,
  Package,
  Scissors,
  Home,
  PartyPopper,
  Gift,
  Lock,
} from "lucide-react";
import Link from "next/link";
import { useSettingsStore } from "@/store/settingsStore";
import { STORE_HOURS_DISPLAY } from "@/lib/storeHours";

export function Footer() {
  const storeName = useSettingsStore((state) => state.settings.storeName);
  const publicMapUrl =
    "https://maps.google.com/maps?q=Mix%20Novidades%20Boa%20Vista&t=&z=15&ie=UTF8&iwloc=&output=embed";

  return (
    <footer className="bg-slate-900 text-slate-300 py-12 border-t border-slate-800">
      <div className="max-w-6xl mx-auto px-4 grid md:grid-cols-3 gap-12">
        {/* Coluna 1: Sobre */}
        <div className="space-y-6">
          <div>
            <h3 className="text-2xl font-bold text-white mb-2">
              {storeName}
            </h3>
            <p className="text-slate-400 text-sm">
              Sua loja de presentes, Natura e utilidades em Boa Vista.
            </p>
          </div>

          {/* Links Rápidos (NOVO) */}
          <div className="flex flex-col text-sm">
            <h4 className="font-bold text-white uppercase text-xs tracking-wider mb-1">
              Acesso Rápido
            </h4>
            <Link
              href="/"
              className="hover:text-purple-400 flex min-h-11 items-center gap-2"
            >
              <Home size={14} /> Início
            </Link>
            <Link
              href="/fitas"
              className="hover:text-purple-400 flex min-h-11 items-center gap-2"
            >
              <Scissors size={14} /> Central de Fitas
            </Link>
            <Link
              href="/baloes"
              className="hover:text-purple-400 flex min-h-11 items-center gap-2"
            >
              <PartyPopper size={14} /> Orçamento de Balões
            </Link>
            <Link
              href="/fitas?aba=service" // Atalho direto
              className="hover:text-purple-400 flex min-h-11 items-center gap-2"
            >
              <Gift size={14} /> Criar Laço Personalizado
            </Link>
            <Link
              href="/meu-pedido"
              className="hover:text-purple-400 flex min-h-11 items-center gap-2"
            >
              <Package size={14} /> Rastrear Pedido
            </Link>
          </div>
        </div>

        {/* Coluna 2: Contato */}
        <div className="space-y-4">
          <h3 className="text-lg font-bold text-white">Contato</h3>
          <a
            href="https://maps.google.com/?q=Mix+Novidades+Boa+Vista"
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-start gap-3 group cursor-pointer hover:text-white transition-colors"
          >
            <div className="bg-slate-800 p-2 rounded-lg group-hover:bg-purple-600 transition-colors">
              <MapPin className="text-white shrink-0" size={20} />
            </div>
            <p className="text-sm leading-relaxed mt-1">
              {STORE_ADDRESS.street}
              <br />
              {STORE_ADDRESS.neighborhood}
              <br />
              {STORE_CITY_LINE}
            </p>
          </a>
          <a
            href="https://wa.me/5595984244194"
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-center gap-3 group cursor-pointer hover:text-white transition-colors"
          >
            <div className="bg-slate-800 p-2 rounded-lg group-hover:bg-green-600 transition-colors">
              <Phone className="text-white shrink-0" size={20} />
            </div>
            <p className="text-sm mt-1 font-medium">+55 95 98424-4194</p>
          </a>
          <div className="flex items-start gap-3 hover:text-white transition-colors">
            <div className="bg-slate-800 p-2 rounded-lg">
              <Clock className="text-white shrink-0" size={20} />
            </div>
            <div className="text-sm mt-1">
              {STORE_HOURS_DISPLAY.map((row) => (
                <p key={row.label}>
                  <span className="font-semibold text-purple-400">
                    {row.label}:
                  </span>{" "}
                  {row.open} às {row.close}
                </p>
              ))}
            </div>
          </div>
        </div>

        {/* Coluna 3: Mapa */}
        <div className="rounded-2xl overflow-hidden shadow-2xl border border-slate-700 h-64 md:h-full bg-slate-800 relative group">
          <iframe
            title="Mapa: localização da Mix Novidades em Boa Vista"
            src={publicMapUrl}
            width="100%"
            height="100%"
            style={{ border: 0 }}
            allowFullScreen={true}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="absolute inset-0 w-full h-full grayscale group-hover:grayscale-0 transition-all duration-700 opacity-80 group-hover:opacity-100"
          ></iframe>
          <div className="absolute bottom-4 left-4 bg-white/90 backdrop-blur text-slate-900 px-3 py-1 rounded-full text-xs font-bold shadow-lg pointer-events-none flex items-center gap-1">
            📍 Mix Novidades
          </div>
        </div>
      </div>
      <div className="border-t border-slate-800 mt-12 pt-8 text-center">
        <p className="text-xs text-slate-400 flex justify-center items-center gap-2">
          © {new Date().getFullYear()} {storeName}. Todos os direitos reservados.
          <Link
            href="/admin"
            className="ml-1 inline-flex min-h-11 min-w-11 items-center justify-center text-slate-500 hover:text-slate-300 transition-colors"
            aria-label="Acesso Administrativo"
          >
            <Lock size={12} />
          </Link>
        </p>
      </div>
    </footer>
  );
}
