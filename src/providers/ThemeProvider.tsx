"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { StoreSettings } from "@/types";
import { useSettingsStore } from "@/store/settingsStore";
import { resolveStorefrontColors } from "@/lib/storefront-theme";

interface ThemeSettings {
  primaryColor: string;
  secondaryColor?: string;
  activeTheme?: StoreSettings["theme"]["activeTheme"];
}

const ThemeContext = createContext<ThemeSettings | null>(null);

// settings/general já é escutado aqui pra aplicar o tema em toda a loja —
// exposto também via contexto (useGlobalSettings) pra quem mais precisar do
// documento inteiro (ex: admin/page.tsx) reaproveitar essa mesma leitura em
// vez de abrir um segundo onSnapshot redundante no mesmo doc.
const SettingsContext = createContext<StoreSettings | null>(null);

// Rotas do admin (src/app/admin/layout.tsx, marcadas com data-mix-admin) não
// recebem os tokens de marca configurados na loja (#539): lá valem só os
// padrões de globals.css. Checagem por pathname porque o efeito abaixo roda
// depois do commit de cada navegação client-side, sem depender de quando o
// marcador entra ou sai do DOM.
function isAdminPath(pathname: string | null) {
  return pathname === "/admin" || !!pathname?.startsWith("/admin/");
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeSettings>({
    primaryColor: "#1d11889e",
    secondaryColor: "#459cff",
  });
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  // Tema bruto do Firestore para as variáveis CSS. undefined = snapshot ainda
  // não chegou: não mexe nas variáveis (mesmo comportamento de antes).
  const [cssTheme, setCssTheme] = useState<ThemeSettings | null | undefined>(
    undefined
  );
  const pathname = usePathname();

  useEffect(() => {
    // Escuta mudanças no Admin em tempo real
    const unsub = onSnapshot(doc(db, "settings", "general"), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as StoreSettings;
        setSettings(data);
        // Alimenta a store também: telas que não chamam fetchSettings
        // (Balões, Meu Pedido…) passam a mostrar o nome real da loja (#283).
        useSettingsStore.getState().applySettings(data);
        if (data.theme) {
          setTheme(data.theme);
        }
        setCssTheme(data.theme ?? null);
      }
    });
    return () => unsub();
  }, []);

  // Reaplica a cada snapshot e a cada navegação: entra no admin → remove os
  // tokens inline (valem os padrões do globals.css); volta pra loja → reaplica.
  useEffect(() => {
    if (cssTheme === undefined) return;
    const root = document.documentElement;
    if (isAdminPath(pathname)) {
      root.style.removeProperty("--brand-primary");
      root.style.removeProperty("--brand-secondary");
      return;
    }
    const { primary, secondary } = resolveStorefrontColors(cssTheme);
    root.style.setProperty("--brand-primary", primary);
    root.style.setProperty("--brand-secondary", secondary);
  }, [cssTheme, pathname]);

  return (
    <ThemeContext.Provider value={theme}>
      <SettingsContext.Provider value={settings}>
        {children}
      </SettingsContext.Provider>
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
export const useGlobalSettings = () => useContext(SettingsContext);
