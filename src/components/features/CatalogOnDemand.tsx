"use client";

import { useEffect } from "react";
import { useKitBuilderStore } from "@/store/kitBuilderStore";
import { useProductStore } from "@/store/productStore";

// O catálogo inteiro só desce quando alguém precisa dele (#399): o montador
// de kit lista as peças. Antes a Navbar baixava tudo em toda página; o
// carrinho agora lê só os próprios produtos (cartLiveProducts).
export function CatalogOnDemand() {
  const kitOpen = useKitBuilderStore((s) => s.isOpen);

  useEffect(() => {
    if (kitOpen) useProductStore.getState().ensureProducts();
  }, [kitOpen]);

  return null;
}
