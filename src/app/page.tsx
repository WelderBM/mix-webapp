import type { Metadata } from "next";
import HomeClient from "@/components/views/HomeClient";
import { getHomeStorefront } from "@/lib/homeStorefront";
import type { StoreSettings } from "@/types";
import type { ShelfProducts } from "@/lib/shelves";

// O canônico fica na home porque, no layout raiz, seria herdado
// pelas rotas filhas sem canônico próprio (#1021).
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

// ISR: home servida do cache (rápida em celular fraco), mas refeita no
// máximo a cada 10 min (#458; era 60 s, decisão do dono de 28/11). Sem isto a rota vira estática PARA SEMPRE após o
// #155 remover o `force-dynamic` — nome da loja, vitrine, produtos e
// preços editados no admin só apareciam no próximo deploy. Mesmo valor
// de /natura.
export const revalidate = 600;

async function getInitialData(): Promise<{ settings: StoreSettings; shelves: ShelfProducts }> {
  try {
    return await getHomeStorefront();
  } catch (error) {
    // Fora do build, relança: numa revalidação com falha o Next mantém a
    // última página boa em vez de guardar uma home sem vitrine. No
    // build não há versão anterior, então sai o fallback e o navegador
    // busca só as vitrines resolvidas numa rota do servidor (#399).
    if (process.env.NEXT_PHASE !== "phase-production-build") throw error;
    console.error(
      `Erro ao buscar dados iniciais: ${
        (error as any)?.message || "Erro desconhecido"
      }`
    );
    return { settings: {} as StoreSettings, shelves: {} };
  }
}

export default async function Page() {
  const { settings, shelves } = await getInitialData();

  return <HomeClient initialSettings={settings} initialShelves={shelves} />;
}
