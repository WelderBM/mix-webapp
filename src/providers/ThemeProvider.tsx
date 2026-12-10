"use client";

import { createContext, useContext, useEffect, useState } from "react";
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

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeSettings>({
    primaryColor: "#1d11889e",
    secondaryColor: "#459cff",
  });
  const [settings, setSettings] = useState<StoreSettings | null>(null);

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
        updateCssVariables(data.theme);
      }
    });
    return () => unsub();
  }, []);

  const updateCssVariables = (theme?: ThemeSettings) => {
    const { primary, secondary } = resolveStorefrontColors(theme);
    const root = document.documentElement;
    root.style.setProperty("--brand-primary", primary);
    root.style.setProperty("--brand-secondary", secondary);
  };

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
