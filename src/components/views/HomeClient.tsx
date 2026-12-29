"use client";

import { RibbonUsageCarousel } from "@/components/features/RibbonUsageCarousel";
import { useEffect, useRef, useState } from "react";
// Stores
import { useSettingsStore } from "@/store/settingsStore";
// Components Layout & Features
import { StoreHeader } from "@/components/layout/StoreHeader";
// Novos Componentes de Seção e Hooks
import { SectionRenderer } from "@/components/sections/SectionRenderer";
import { EmptyStoreState } from "@/components/views/EmptyStoreState";
import { HomeTrustBlocks } from "@/components/views/HomeTrustBlocks";
import { useStoreHydration } from "@/hooks/useStoreHydration";
import { useThemeStyles } from "@/hooks/useThemeStyles";
// Types & Utils
import { StoreSettings, StoreSection } from "@/types";
import type { ShelfProducts } from "@/lib/shelves";
import { cn } from "@/lib/utils";

interface HomeClientProps {
  initialSettings: StoreSettings;
  // Produtos de cada vitrine, já resolvidos no servidor (#399): a home não
  // recebe nem carrega o catálogo inteiro.
  initialShelves: ShelfProducts;
}

export default function HomeClient({
  initialSettings,
  initialShelves,
}: HomeClientProps) {
  // 1. Hook de Hidratação
  useStoreHydration(initialSettings);

  // 2. Acesso às Stores
  const { settings, isLoading: settingsLoading } = useSettingsStore();
  // O fallback só sai no build. Recupera os produtos já recortados pelo
  // servidor sem transferir toda a coleção para o visitante.
  const serverFailed = !initialSettings?.id;
  const [recoveredShelves, setRecoveredShelves] = useState<ShelfProducts | null>(null);
  const [recoveryFailed, setRecoveryFailed] = useState(false);
  useEffect(() => {
    if (!serverFailed || recoveryFailed || recoveredShelves !== null) return;
    const controller = new AbortController();
    (async () => {
      const response = await fetch("/catalogo/vitrines", { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { shelves }: { shelves: ShelfProducts } = await response.json();
      if (!controller.signal.aborted) setRecoveredShelves(shelves);
    })().catch(() => {
      if (!controller.signal.aborted) setRecoveryFailed(true);
    });
    return () => controller.abort();
  }, [serverFailed, recoveryFailed, recoveredShelves]);

  // 3. Dados Computados
  // A store nasce com DEFAULT_SETTINGS (já com id "general" e sem seções):
  // só vale depois de carregada. Antes disso — inclusive no HTML do servidor,
  // que é o que o Google lê — usa as configurações reais que vieram do
  // Firestore. Sem isso a home saía como "vitrine vazia" no primeiro render.
  const settingsToRender = settingsLoading ? initialSettings : settings;
  // Servidor falhou ({} sem id) e o navegador ainda está buscando: não
  // mostra o aviso de vitrine vazia antes de saber.
  const awaitingSettings = settingsLoading && !initialSettings?.id;
  const activeSections = (settingsToRender.homeSections ?? []).filter(
    (s: StoreSection) => s.isActive
  );

  const themeStyles = useThemeStyles(settingsToRender);

  // 4. Referência e Scroll
  const shelvesRef = useRef<HTMLDivElement>(null);
  const handleScrollToShelves = () => {
    shelvesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <main className="min-h-screen bg-slate-50 pb-8" style={themeStyles}>
      <StoreHeader />
      <div className="mx-auto max-w-6xl">
        <RibbonUsageCarousel page="home" />
      </div>

      {serverFailed && recoveryFailed && (
        <div className="mx-auto max-w-6xl px-4 pt-4">
          <p role="alert">Não foi possível carregar os produtos da vitrine.</p>
          <button type="button" className="min-h-11 font-medium underline" onClick={() => setRecoveryFailed(false)}>
            Tentar novamente
          </button>
        </div>
      )}

      {/* GRID DE SEÇÕES */}
      <div id="vitrines" ref={shelvesRef} className="max-w-6xl mx-auto px-4 mt-4 mb-6 scroll-mt-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {activeSections.map((section: StoreSection) => (
              <div
                key={section.id}
                className={cn(
                  "h-full",
                  section.width === "full" ? "md:col-span-2" : "md:col-span-1"
                )}
              >
                <SectionRenderer
                  section={section}
                  products={((serverFailed ? recoveredShelves : initialShelves)?.[section.id]) ?? []}
                  preResolved
                  onScrollRequest={handleScrollToShelves}
                  inGrid
                />
              </div>
            ))}

          {activeSections.length === 0 && !awaitingSettings && (
            <EmptyStoreState />
          )}
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 mt-8">
        <HomeTrustBlocks />
      </div>
    </main>
  );
}
